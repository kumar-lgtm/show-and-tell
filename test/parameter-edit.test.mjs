// A picked preview is written only where one plain :root block provably sets
// it. Every fixture is a throwaway folder; the example page is a copy.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { applyParameters } from '../server/parameter-edit.js';

const dirs = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function project(files) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agk-parameters-')));
  dirs.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return { dir, read: (rel) => readFileSync(join(dir, rel), 'utf8') };
}
const yes = () => true;
const GAP = { property: '--plan-gap', from: '20px', to: '30px' };
const CSS = '/* Tokens */\n:root {\n  --plan-gap: 20px; /* roomy */\n  --plan-fade: .5s;\n  --font: "A; B", serif;\n  --space: clamp(20px, 5vw, 120px)\n}\n.plans { gap: var(--plan-gap); }\n';
const page = (style, { before = '', after: rest = '' } = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Plans</title>
${before}<style>${style}</style>
</head>
<body><main><h1>Plans</h1>${rest}</main></body>
</html>
`;

/** Null, with every file as it was and nothing left behind. */
function refuses(files, changes = [GAP], valid = yes, label = '') {
  const p = project(files), names = readdirSync(p.dir);
  assert.equal(applyParameters(p.dir, changes, valid), null, label);
  for (const [rel, text] of Object.entries(files)) assert.equal(p.read(rel), text, `${label}: ${rel} is untouched`);
  assert.deepEqual(readdirSync(p.dir), names, label);
}
const refusesEach = (cases, files) => {
  for (const [label, value] of Object.entries(cases)) refuses(files(value), [GAP], yes, label);
};

test('a copy of the example page takes all three picks, and only those bytes change', () => {
  const html = readFileSync(new URL('../example/fieldnote.html', import.meta.url), 'utf8');
  const p = project({ 'example/fieldnote.html': html });
  const result = applyParameters(p.dir, [
    { property: '--plan-radius', from: '12px', to: '4px' }, GAP, { property: '--plan-padding', from: '22px', to: '16px' },
  ], yes);
  assert.deepEqual(result, {
    message: 'Changed --plan-radius from 12px to 4px, --plan-gap from 20px to 30px, --plan-padding from 22px to 16px in example/fieldnote.html:12.',
    verification: 'Exact values replaced in the one :root block that sets them.',
  });
  assert.equal(p.read('example/fieldnote.html'), html.replace('--plan-gap: 20px; --plan-padding: 22px; --plan-radius: 12px;', '--plan-gap: 30px; --plan-padding: 16px; --plan-radius: 4px;'));
});

test('a stylesheet keeps its comments, line endings and mode', () => {
  const css = CSS.replaceAll('\n', '\r\n'), p = project({ 'src/tokens.css': css, 'index.html': page('main { gap: var(--plan-gap, 8px) }') });
  chmodSync(join(p.dir, 'src/tokens.css'), 0o640);
  const result = applyParameters(p.dir, [GAP, { property: '--plan-fade', from: '.5s', to: '0.75s' }], yes);
  assert.match(result.message, /in src\/tokens\.css:3\.$/);
  assert.equal(p.read('src/tokens.css'), css.replace('gap: 20px', 'gap: 30px').replace('.5s', '0.75s'));
  assert.equal(statSync(join(p.dir, 'src/tokens.css')).mode & 0o777, 0o640);
  assert.deepEqual(readdirSync(join(p.dir, 'src')), ['tokens.css']);
});

test('changes that are not plain numbers are refused before the source is read', () => {
  const bad = {
    'not a list': GAP, none: [], 'too many': Array.from({ length: 13 }, (_, i) => ({ ...GAP, property: `--p${i}` })),
    'an empty slot': [null], twice: [GAP, GAP], 'the same number': [{ ...GAP, to: '20.0px' }],
  };
  for (const to of ['30', '30em', '30rem', '30.px', '1e2px', '+30px', 'Infinitypx', '1000001px', ' 30px', '30px\n', '30px;color:red', '30px}*{color:red', '30px/**/', '</style>', 'calc(30px)', 'var(--x)', '30px !important', '', 30, null, ['30px']]) bad[`to ${JSON.stringify(to)}`] = [{ ...GAP, to }];
  for (const property of ['gap', '--', '--1a', '--plan gap', '--plan-gap:', '--plan.gap', '--plan-gap\n', '--é', '--a' + 'b'.repeat(61), '__proto__', null]) bad[`name ${JSON.stringify(property)}`] = [{ ...GAP, property }];
  for (const [label, changes] of Object.entries(bad)) refuses({ 'a.css': CSS }, changes, () => assert.fail('asked'), label);
});

test('values that moved on, or are written another way, are stale', () => {
  refusesEach({ changed: '21px', unit: '20rem', spelled: '20.0px', important: '20px !important', calc: 'calc(20px)', longer: '20px 20px', empty: '' },
    (value) => ({ 'a.css': `:root { --plan-gap: ${value}; }` }));
  refuses({ 'a.css': CSS }, [GAP, { property: '--plan-fade', from: '1s', to: '2s' }], yes, 'one stale value holds them all');
  refuses({ 'a.css': CSS }, [GAP, { property: '--missing', from: '1px', to: '2px' }]);
});

test('only the plain :root block a stylesheet opens with', () => {
  refusesEach({
    'a list': ':root, .dark { --plan-gap: 20px }', 'a state': ':root:hover { --plan-gap: 20px }', 'a descendant': ':root .x { --plan-gap: 20px }',
    html: 'html { --plan-gap: 20px }', 'an escape': ':\\72oot { --plan-gap: 20px }', 'a hard space': '\u00a0:root { --plan-gap: 20px }',
    media: '@media (min-width: 1px) { :root { --plan-gap: 20px } }', layer: '@layer a { :root { --plan-gap: 20px } }',
    'a later rule': 'a { color: red } :root { --plan-gap: 20px }', nested: ':root { a { color: red } --plan-gap: 20px }',
    'split names': ':ro/**/ot { --plan-gap: 20px }', unclosed: ':root { --plan-gap: 20px', 'inside a comment': '/* :root { --plan-gap: 20px } */',
    'inside a string': ':root { --a: "; --plan-gap: 20px;" }', 'inside brackets': ':root { --a: (; --plan-gap: 20px; ) }',
    'crossed brackets': ':root { --a: )(; --plan-gap: 20px; --b: )( }', 'inside a url': ':root { --a: url(x\'y); --plan-gap: 20px; --b: \' }',
    'a url that looks like a comment': ':root { --a: url(/*); --plan-gap: 20px; /*) }', 'a broken string': ':root { --a: "x\n; --plan-gap: 20px }',
    'a missing semicolon': ':root { --a: 1px\n --plan-gap: 20px }', 'an escaped quote': ':root { --a: "\\"; --plan-gap: 20px; --b: "\\"" }',
  }, (css) => ({ 'a.css': css }));
});

test('a second mention that is not a read is a doubt, wherever it is', () => {
  const other = {
    'same block': { 'a.css': CSS.replace('--plan-fade', '--plan-gap: 20px; --plan-fade') }, 'same file': { 'a.css': CSS + '.x { --plan-gap: 1px }' },
    'commented out': { 'a.css': CSS + '/* --plan-gap: 24px */' }, 'another scope': { 'b.css': '.dark{--plan-gap:1px}' },
    escaped: { 'b.css': '.dark { --plan\\2d gap: 1px }' }, 'escaped letter': { 'b.css': '.dark { --\\plan-gap: 1px }' },
    registered: { 'b.css': '@property --plan-gap { syntax: "<length>"; inherits: true; initial-value: 0px }' },
    script: { 'a.js': "document.body.style.setProperty('--plan-gap', '1px')" }, 'script text': { 'a.js': 'const css = ":root { --plan-gap: 20px }"' },
    'a property key without the opt-in': { 'a.js': "animate({ property: '--plan-gap' })" },
    inline: { 'a.html': '<main style="--plan-gap: 1px"></main>' }, 'inline as a reference': { 'a.html': '<main style="--plan&#45;gap: 1px"></main>' },
    'a file that cannot be read': { 'a.dat': 'a\0b' },
  };
  for (const [label, files] of Object.entries(other)) refuses({ 'a.css': CSS, ...files }, [GAP], yes, label);
  refuses({ 'a.css': ':root { --plan-gap: 20px }', 'b.css': ':root { --plan-fade: 1s }' }, [GAP, { property: '--plan-fade', from: '1s', to: '2s' }], yes, 'two files');
  const longer = project({ 'a.css': CSS, 'b.css': ':root { --plan-gap-wide: 1px; --my--plan-gap: 2px }' });
  assert.ok(applyParameters(longer.dir, [GAP], yes), 'a longer name is another property');
});

test('only a <style> that is certainly live in the head of a static page', () => {
  const root = ':root { --plan-gap: 20px }';
  assert.ok(applyParameters(project({ 'a.html': page(root, { before: '<!-- note -->\n<link rel="icon" href="a.svg">\n<script>if (1 < 2) {}</script>\n' }) }).dir, [GAP], yes));
  const pages = {
    'in a script': page('', { before: `<script>const t = '<style>${root}'</script>` }), 'in a comment': page(root, { before: '<!-- ', after: '-->' }),
    'after a comment that closed early': page(root, { before: '<!--> <template> -->' }), 'in a template': page(root, { before: '<template>' }),
    'after an odd script end': page(root, { before: '<script>1</script x><template><script>2</script>' }),
    'in a title': page(root).replace('Plans</title>', 'Plans').replace('</head>', '</title></head>'), 'in noscript': page(root, { before: '<noscript>' }),
    'in the body': `<!doctype html><html><head></head><body><style>${root}</style></body></html>`, 'two styles': page(root, { after: '<style>a {}</style>' }),
    'a media attribute': page(root).replace('<style>', '<style media="print">'), 'a template page': page(root, { after: '{{ title }}' }), unclosed: page(root).replace('</style>', ''),
    'a comment cut by the end tag': page(`/* </style> */ ${root}`),
  };
  refusesEach(pages, (html) => ({ 'a.html': html }));
  for (const rel of ['a.vue', 'a.php', 'a.scss', 'a.js', 'scripts/a.css', 'server/a.css', 'dist/a.css', 'a.min.css']) {
    refuses({ [rel]: /css$/.test(rel) ? root : page(root) }, [GAP], yes, rel);
  }
});

test('only a predicate that says true, asked once and last, allows the write', () => {
  for (const valid of [null, true, () => false, () => 1, () => undefined, async () => true, () => { throw new Error('gone'); }]) refuses({ 'a.css': CSS }, [GAP], valid, String(valid));
  const p = project({ 'a.css': CSS }), changes = [{ ...GAP }];
  let asked = 0;
  assert.ok(applyParameters(p.dir, changes, () => { asked++; changes[0].to = '30px}'; return p.read('a.css') === CSS; }));
  assert.equal(asked, 1);
  assert.equal(p.read('a.css'), CSS.replace('20px;', '30px;'));
  assert.equal(applyParameters(p.dir, [GAP], yes), null, 'the same pick again is stale');
});

test('a file that changes, or becomes a link, while asking is left alone', () => {
  const p = project({ 'a.css': CSS }), file = join(p.dir, 'a.css'), newer = CSS + '/* newer */\n';
  assert.equal(applyParameters(p.dir, [GAP], () => { writeFileSync(file, newer); return true; }), null);
  assert.equal(p.read('a.css'), newer);
  const moved = join(p.dir, 'moved.txt');
  assert.equal(applyParameters(p.dir, [GAP], () => { renameSync(file, moved); symlinkSync(moved, file); return true; }), null);
  assert.equal(readFileSync(moved, 'utf8'), newer);
});

test('a link is never written through, and the folder must be a real path', () => {
  const outside = project({ 'a.css': CSS }), p = project({ 'index.html': page('') });
  symlinkSync(join(outside.dir, 'a.css'), join(p.dir, 'a.css'));
  symlinkSync(outside.dir, join(p.dir, 'linked'));
  for (const root of [p.dir, join(p.dir, 'linked'), join(p.dir, 'none'), join(outside.dir, 'a.css'), '.', '', null]) assert.equal(applyParameters(root, [GAP], yes), null, String(root));
  assert.equal(outside.read('a.css'), CSS);
});
