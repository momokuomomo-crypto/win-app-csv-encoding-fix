const { test } = require('node:test');
const assert = require('node:assert');
const core = require('../core.js');

// "氏名,住所\n山田太郎,東京都\n" の Shift_JIS バイト列
const SJIS = new Uint8Array([
  0x8e,0x81,0x96,0xbc,0x2c,0x8f,0x5a,0x8f,0x8a,0x0a,
  0x8e,0x52,0x93,0x63,0x91,0xbe,0x98,0x59,0x2c,0x93,0x8c,0x8b,0x9e,0x93,0x73,0x0a
]);

test('Shift_JISを検出して正しく読める', () => {
  const d = core.detectEncoding(SJIS);
  assert.strictEqual(d.encoding, 'shift_jis');
  assert.strictEqual(core.decode(SJIS, d.encoding), '氏名,住所\n山田太郎,東京都\n');
});

test('UTF-8（BOMなし）を検出する', () => {
  const bytes = new TextEncoder().encode('氏名,住所\n山田太郎,東京都\n');
  const d = core.detectEncoding(bytes);
  assert.strictEqual(d.encoding, 'utf-8');
  assert.strictEqual(d.bom, false);
});

test('UTF-8（BOMあり）を検出する', () => {
  const bytes = core.encodeUtf8('氏名,住所\n', true);
  const d = core.detectEncoding(bytes);
  assert.strictEqual(d.encoding, 'utf-8');
  assert.strictEqual(d.bom, true);
  assert.strictEqual(core.decode(bytes, 'utf-8'), '氏名,住所\n');
});

test('BOM付きUTF-8への変換で先頭3バイトがBOMになる', () => {
  const out = core.encodeUtf8('あ', true);
  assert.deepStrictEqual([...out.slice(0, 3)], [0xef, 0xbb, 0xbf]);
});

test('区切り文字を推定する', () => {
  assert.strictEqual(core.detectDelimiter('a,b,c\n1,2,3'), ',');
  assert.strictEqual(core.detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
  assert.strictEqual(core.detectDelimiter('"a;b";c\n1;2'), ';');
});

test('プレビュー解析（引用符内のカンマ・改行）', () => {
  const rows = core.parsePreview('氏名,備考\n"山田,太郎","1行目\n2行目"\n佐藤,なし\n', ',', 10);
  assert.deepStrictEqual(rows[0], ['氏名', '備考']);
  assert.deepStrictEqual(rows[1], ['山田,太郎', '1行目\n2行目']);
  assert.deepStrictEqual(rows[2], ['佐藤', 'なし']);
});

test('行数を数える', () => {
  assert.strictEqual(core.countLines('a\nb\nc\n'), 3);
  assert.strictEqual(core.countLines('a\r\nb\r\n'), 2);
  assert.strictEqual(core.countLines(''), 0);
});

// "あいうえお,かきくけこ\n" の EUC-JP バイト列（かな中心）
const EUC_KANA = new Uint8Array([
  0xa4,0xa2,0xa4,0xa4,0xa4,0xa6,0xa4,0xa8,0xa4,0xaa,0x2c,
  0xa4,0xab,0xa4,0xad,0xa4,0xaf,0xa4,0xb1,0xa4,0xb3,0x0a
]);

test('かな中心のEUC-JPをShift_JISと誤判定しない', () => {
  const d = core.detectEncoding(EUC_KANA);
  assert.strictEqual(d.encoding, 'euc-jp');
  assert.strictEqual(core.decode(EUC_KANA, d.encoding), 'あいうえお,かきくけこ\n');
});

test('短いEUC-JPも検出できる', () => {
  // "あ,い\n" の EUC-JP
  const bytes = new Uint8Array([0xa4,0xa2,0x2c,0xa4,0xa4,0x0a]);
  const d = core.detectEncoding(bytes);
  assert.strictEqual(d.encoding, 'euc-jp');
  assert.strictEqual(core.decode(bytes, d.encoding), 'あ,い\n');
});

test('漢字とかなが混ざるEUC-JPを検出できる', () => {
  // "名前,住所\nさとう,とうきょう\n" の EUC-JP
  const bytes = new Uint8Array([
    0xcc,0xbe,0xc1,0xb0,0x2c,0xbd,0xbb,0xbd,0xea,0x0a,
    0xa4,0xb5,0xa4,0xc8,0xa4,0xa6,0x2c,0xa4,0xc8,0xa4,0xa6,0xa4,0xad,0xa4,0xe7,0xa4,0xa6,0x0a
  ]);
  const d = core.detectEncoding(bytes);
  assert.strictEqual(d.encoding, 'euc-jp');
  assert.strictEqual(core.decode(bytes, d.encoding), '名前,住所\nさとう,とうきょう\n');
});

test('UTF-16LE（BOMあり）を検出して読める', () => {
  // BOM + "あ,い\n" の UTF-16LE
  const bytes = new Uint8Array([0xff,0xfe,0x42,0x30,0x2c,0x00,0x44,0x30,0x0a,0x00]);
  const d = core.detectEncoding(bytes);
  assert.strictEqual(d.encoding, 'utf-16le');
  assert.strictEqual(d.bom, true);
  assert.strictEqual(core.decode(bytes, d.encoding), 'あ,い\n');
  assert.strictEqual(core.isProbablyBinary(bytes), false);
});

test('UTF-16BE（BOMあり）を検出して読める', () => {
  const bytes = new Uint8Array([0xfe,0xff,0x30,0x42,0x00,0x2c,0x30,0x44,0x00,0x0a]);
  const d = core.detectEncoding(bytes);
  assert.strictEqual(d.encoding, 'utf-16be');
  assert.strictEqual(core.decode(bytes, d.encoding), 'あ,い\n');
});

test('ISO-2022-JPを検出して読める', () => {
  // ESC $ B あ ESC ( B , ESC $ B い ESC ( B \n
  const bytes = new Uint8Array([
    0x1b,0x24,0x42,0x24,0x22,0x1b,0x28,0x42,0x2c,
    0x1b,0x24,0x42,0x24,0x24,0x1b,0x28,0x42,0x0a
  ]);
  const d = core.detectEncoding(bytes);
  assert.strictEqual(d.encoding, 'iso-2022-jp');
  assert.strictEqual(core.decode(bytes, d.encoding), 'あ,い\n');
});

test('空・BOMのみ・バイナリを判定できる', () => {
  assert.strictEqual(core.isBomOnly(new Uint8Array([0xef,0xbb,0xbf])), true);
  assert.strictEqual(core.isBomOnly(new Uint8Array([0xff,0xfe])), true);
  assert.strictEqual(core.isBomOnly(SJIS), false);
  assert.strictEqual(core.isProbablyBinary(new Uint8Array([0x89,0x50,0x4e,0x47,0x00,0x01,0x02])), true);
  assert.strictEqual(core.isProbablyBinary(SJIS), false);
});

test('置換文字が多い場合と信頼度が低い場合に警告する', () => {
  const many = core.assessText('�'.repeat(20) + 'abc', 'high');
  assert.ok(many.warnings.some((w) => w.includes('置換文字')));
  const low = core.assessText('abc', 'low');
  assert.ok(low.warnings.some((w) => w.includes('信頼度')));
  const ok = core.assessText('氏名,住所\n', 'high');
  assert.deepStrictEqual(ok.warnings, []);
});

test('プレビューの列数とセル表示長に上限がある', () => {
  const header = Array.from({ length: 30 }, (_, i) => '列' + i).join(',');
  const longCell = 'あ'.repeat(500);
  const rows = core.parsePreview(header + '\n' + longCell + ',x\n', ',', 11);
  assert.strictEqual(rows[0].length, core.PREVIEW_MAX_COLS);
  assert.strictEqual(rows[1][0].length, core.PREVIEW_MAX_CELL_LENGTH + 1); // 省略記号付き
  assert.ok(rows[1][0].endsWith('…'));
});

test('ファイル上限は50MB', () => {
  assert.strictEqual(core.MAX_FILE_BYTES, 50 * 1024 * 1024);
});
