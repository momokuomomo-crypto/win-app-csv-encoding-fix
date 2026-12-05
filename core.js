// CSV文字化け修復 - コアロジック（ブラウザ / Node 共通）
(function (global) {
  'use strict';

  var MAX_FILE_BYTES = 50 * 1024 * 1024;
  var PREVIEW_MAX_COLS = 20;
  var PREVIEW_MAX_CELL_LENGTH = 200;

  function startsWith(bytes, prefix) {
    if (bytes.length < prefix.length) return false;
    for (var i = 0; i < prefix.length; i++) {
      if (bytes[i] !== prefix[i]) return false;
    }
    return true;
  }

  function isBomOnly(bytes) {
    return (bytes.length === 3 && startsWith(bytes, [0xef, 0xbb, 0xbf])) ||
      (bytes.length === 2 && (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])));
  }

  function hasIso2022JpEscape(bytes) {
    // ISO-2022-JPで使われる代表的なエスケープシーケンス。
    // ESC $ B / ESC $ @ / ESC $ ( D、ESC ( B / ESC ( J / ESC ( I
    for (var i = 0; i + 2 < bytes.length; i++) {
      if (bytes[i] !== 0x1b) continue;
      var a = bytes[i + 1], b = bytes[i + 2];
      if (a === 0x24 && (b === 0x42 || b === 0x40)) return true;
      if (a === 0x24 && b === 0x28 && i + 3 < bytes.length && bytes[i + 3] === 0x44) return true;
      if (a === 0x28 && (b === 0x42 || b === 0x4a || b === 0x49)) return true;
    }
    return false;
  }

  function isProbablyBinary(bytes) {
    if (!bytes || bytes.length === 0) return false;
    // UTF-16 BOM付きはNULを多く含むため、バイナリ判定から除外する。
    if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) return false;
    var sampleLength = Math.min(bytes.length, 8192);
    var nul = 0;
    var control = 0;
    for (var i = 0; i < sampleLength; i++) {
      var b = bytes[i];
      if (b === 0x00) nul++;
      else if ((b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x1b) || b === 0x7f) control++;
    }
    return nul > 0 || control / sampleLength > 0.02;
  }

  // 日本語CSVとして自然かどうかを評価する。
  // 置換文字だけでなく、かな・漢字の多さと、半角カタカナや制御文字などの不自然さを見る。
  function scoreJapaneseText(text) {
    var score = 0;
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (code === 0xfffd) score -= 100; // 置換文字
      else if (code >= 0x3040 && code <= 0x309f) score += 9; // ひらがな
      else if (code >= 0x30a0 && code <= 0x30ff) score += 7; // 全角カタカナ・長音など
      else if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf)) score += 6; // 漢字
      else if (code >= 0xff66 && code <= 0xff9f) score -= 7; // 半角カタカナ（誤判定で増えやすい）
      else if (code >= 0x3000 && code <= 0x303f) score += 3; // 日本語の句読点など
      else if (code >= 0xff01 && code <= 0xff60) score += 1; // 全角英数・記号
      else if (code === 0x09 || code === 0x0a || code === 0x0d) score += 0.2;
      else if (code >= 0x20 && code <= 0x7e) score += 0.2; // ASCII
      else if (code < 0x20 || code === 0x7f) score -= 60; // 制御文字
      else if (code >= 0xe000 && code <= 0xf8ff) score -= 25; // 私用領域
      else if (code >= 0x00c0 && code <= 0x024f) score -= 4; // ラテン拡張（文字化けで出やすい）
      else if ((code >= 0x0370 && code <= 0x03ff) || (code >= 0x0400 && code <= 0x04ff)) score -= 3;
      else score -= 1;
    }
    return score;
  }

  function confidenceFromScores(bestScore, otherScore, replacementCount, textLength) {
    if (replacementCount > 0) {
      return replacementCount >= 10 || replacementCount / Math.max(1, textLength) >= 0.01 ? 'low' : 'medium';
    }
    var margin = bestScore - otherScore;
    if (margin >= 20) return 'high';
    if (margin >= 5) return 'medium';
    return 'low';
  }

  // バイト列から文字コードを推定する
  // 戻り値: { encoding, bom, confidence: 'high'|'medium'|'low', scores? }
  function detectEncoding(bytes) {
    if (startsWith(bytes, [0xef, 0xbb, 0xbf])) {
      return { encoding: 'utf-8', bom: true, confidence: 'high' };
    }
    if (startsWith(bytes, [0xff, 0xfe])) {
      return { encoding: 'utf-16le', bom: true, confidence: 'high' };
    }
    if (startsWith(bytes, [0xfe, 0xff])) {
      return { encoding: 'utf-16be', bom: true, confidence: 'high' };
    }
    if (hasIso2022JpEscape(bytes)) {
      return { encoding: 'iso-2022-jp', bom: false, confidence: 'high' };
    }
    // UTF-8として厳密に読めるか
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      var hasNonAscii = false;
      for (var i = 0; i < bytes.length; i++) { if (bytes[i] >= 0x80) { hasNonAscii = true; break; } }
      return { encoding: 'utf-8', bom: false, confidence: hasNonAscii ? 'high' : 'medium' };
    } catch (e) { /* fall through */ }

    var sjisText = new TextDecoder('shift_jis').decode(bytes);
    var eucText = new TextDecoder('euc-jp').decode(bytes);
    var sjisScore = scoreJapaneseText(sjisText);
    var eucScore = scoreJapaneseText(eucText);
    var scores = { 'shift_jis': sjisScore, 'euc-jp': eucScore };

    if (eucScore > sjisScore) {
      return {
        encoding: 'euc-jp', bom: false, scores: scores,
        confidence: confidenceFromScores(eucScore, sjisScore, countReplacement(eucText), eucText.length)
      };
    }
    return {
      encoding: 'shift_jis', bom: false, scores: scores,
      confidence: confidenceFromScores(sjisScore, eucScore, countReplacement(sjisText), sjisText.length)
    };
  }

  function countReplacement(text) {
    var n = 0;
    for (var i = 0; i < text.length; i++) { if (text.charCodeAt(i) === 0xfffd) n++; }
    return n;
  }

  // 変換後テキストの警告要否を返す。
  function assessText(text, confidence) {
    var replacementCount = countReplacement(text || '');
    var replacementRatio = replacementCount / Math.max(1, (text || '').length);
    var warnings = [];
    if (replacementCount >= 10 || replacementRatio >= 0.01) {
      warnings.push('置換文字（�）が多く含まれています。文字コードの判定が合っていない可能性があります。');
    } else if (replacementCount > 0) {
      warnings.push('置換文字（�）が' + replacementCount + '件含まれています。保存前にプレビューを確認してください。');
    }
    if (confidence === 'low') {
      warnings.push('文字コード判定の信頼度が低めです。プレビューがおかしい場合は、文字コードを手動で切り替えてください。');
    } else if (confidence === 'medium' && replacementCount === 0) {
      warnings.push('文字コード判定は推定です。保存前にプレビューを確認してください。');
    }
    return {
      replacementCount: replacementCount,
      replacementRatio: replacementRatio,
      warnings: warnings
    };
  }

  function decode(bytes, encoding) {
    var text = new TextDecoder(encoding).decode(bytes);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return text;
  }

  // UTF-8バイト列へ変換（表計算ソフト向けにBOMを付けるか選べる）
  function encodeUtf8(text, withBom) {
    var body = new TextEncoder().encode(text);
    if (!withBom) return body;
    var out = new Uint8Array(body.length + 3);
    out[0] = 0xef; out[1] = 0xbb; out[2] = 0xbf;
    out.set(body, 3);
    return out;
  }

  // 区切り文字の推定（カンマ / タブ / セミコロン）
  function detectDelimiter(text) {
    var firstLine = text.split(/\r\n|\r|\n/)[0] || '';
    var counts = { ',': 0, '\t': 0, ';': 0 };
    var inQuote = false;
    for (var i = 0; i < firstLine.length; i++) {
      var c = firstLine[i];
      if (c === '"') inQuote = !inQuote;
      else if (!inQuote && counts.hasOwnProperty(c)) counts[c]++;
    }
    var best = ',', bestN = -1;
    for (var k in counts) { if (counts[k] > bestN) { bestN = counts[k]; best = k; } }
    return best;
  }

  // プレビュー用に先頭 maxRows 行をセル配列へ（引用符対応の簡易パーサ）。
  // 列数とセル表示長にも上限を付け、巨大CSVでも画面が重くならないようにする。
  function parsePreview(text, delimiter, maxRows, maxCols, maxCellLength) {
    maxRows = maxRows || 11;
    maxCols = maxCols || PREVIEW_MAX_COLS;
    maxCellLength = maxCellLength || PREVIEW_MAX_CELL_LENGTH;
    var rows = [], row = [], cell = '', cellTruncated = false, inQuote = false;

    function appendChar(c) {
      if (row.length >= maxCols) return;
      if (cell.length < maxCellLength) cell += c;
      else cellTruncated = true;
    }
    function pushCell() {
      if (row.length < maxCols) row.push(cellTruncated ? cell + '…' : cell);
      cell = '';
      cellTruncated = false;
    }
    function pushRow() {
      pushCell();
      rows.push(row);
      row = [];
    }

    for (var i = 0; i < text.length && rows.length < maxRows; i++) {
      var c = text[i];
      if (inQuote) {
        if (c === '"') {
          if (text[i + 1] === '"') { appendChar('"'); i++; }
          else inQuote = false;
        } else appendChar(c);
      } else if (c === '"') {
        inQuote = true;
      } else if (c === delimiter) {
        pushCell();
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        pushRow();
      } else appendChar(c);
    }
    if (rows.length < maxRows && (cell !== '' || cellTruncated || row.length > 0)) pushRow();
    return rows;
  }

  function countLines(text) {
    if (!text) return 0;
    var n = text.split(/\r\n|\r|\n/).length;
    if (/\r\n$|\r$|\n$/.test(text)) n--;
    return n;
  }

  var api = {
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    PREVIEW_MAX_COLS: PREVIEW_MAX_COLS,
    PREVIEW_MAX_CELL_LENGTH: PREVIEW_MAX_CELL_LENGTH,
    detectEncoding: detectEncoding,
    decode: decode,
    encodeUtf8: encodeUtf8,
    detectDelimiter: detectDelimiter,
    parsePreview: parsePreview,
    countLines: countLines,
    countReplacement: countReplacement,
    scoreJapaneseText: scoreJapaneseText,
    assessText: assessText,
    isBomOnly: isBomOnly,
    isProbablyBinary: isProbablyBinary,
    hasIso2022JpEscape: hasIso2022JpEscape
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.CsvEncodingCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
