// A sent note that is already an exact edit is written without an agent, and
// anything less certain is left alone. Notes are seeded through the real
// toolbar API and read back through openProject, as the live queue reads them.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, renameSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seedCopy, seedEdit, seedNote, tree, cleanup, uniqueName } from './_seed.mjs';
const { openProject } = await import('../server/agent.js');
const { localEdit } = await import('../server/local-edit.js');
const { scanFile } = await import('../server/copy-map.js');

const dirs = [];
after(() => cleanup(...dirs));
const PAGE = '<main>\n  <h1>Pricing for everyone</h1>\n  <img src="a.png" alt="A red bicycle">\n</main>\n';
const CSS = '/* .cta { padding: 1px } */\n.cta {\n  color: #1e63dd;\n  padding: 12px 20px; /* roomy */\n}\n.card > h2 { font-size: 20px }\n';
const TWEAK = {
  selector: 'a.cta', property: 'padding', from: '12px 20px', to: '16px 24px', onScale: false,
  ruleSource: { href: 'styles.css', selector: '.cta' },
};

/** A project on disk with one note in its store. `run` checks that the note itself never changes. */
async function setup(files, seed) {
  const name = uniqueName('local'), dir = tree(files);
  dirs.push(dir);
  const { id } = await seed(name), project = openProject(name, { src: dir });
  const note = project.get(id);
  const read = (rel) => readFileSync(join(dir, rel), 'utf8');
  const run = async (change = {}, options) => {
    const result = await localEdit(project, { ...note, ...change }, options);
    assert.deepEqual(project.get(id), note, 'the note is untouched');
    return result;
  };
  const refuses = async (change, options) => {
    assert.equal(await run(change, options), null);
    for (const [rel, text] of Object.entries(files)) assert.equal(read(rel), text, `${rel} is untouched`);
  };
  return { dir, project, note, read, run, refuses };
}
const edit = (files, from, to) => setup(files, (name) => seedEdit(name, { from, to }));
const line = (t) => `Tweak: ${t.selector} ${t.property} ${t.from} → ${t.to}` +
  ` (${t.token || (t.onScale ? 'a value the page already uses' : 'off scale')}), rule in ${t.ruleSource?.href} ${t.ruleSource?.selector}`;
const tweak = (files, change = {}, extra = {}) => {
  const t = { ...TWEAK, ...change };
  return setup(files, (name) => seedNote(name, { comment: line(t), extra: { kind: 'tweak', tweak: t, ...extra } }));
};
const rule = (selector, href = 'styles.css') => ({ ruleSource: { href, selector } });

test('a text edit is written once, reported, and the note stays open', async () => {
  const p = await edit({ 'index.html': PAGE }, 'Pricing for everyone', 'Pricing for every team');
  const result = await p.run();
  assert.equal(result.message, 'Changed the text to "Pricing for every team" in index.html:2.');
  assert.ok(result.verification);
  assert.equal(p.read('index.html'), PAGE.replace('for everyone', 'for every team'));
  const again = await p.run();
  assert.match(again.message, /^The source already says "Pricing for every team" in index\.html:2/);
});

test('copy edits write an element\'s text or an alt, encoded', async () => {
  const units = scanFile('index.html', PAGE);
  for (const [kind, to, now] of [['html-text', 'Plans & pricing', 'Plans &amp; pricing'], ['html-attr', 'A "fast" bicycle', 'A &quot;fast&quot; bicycle']]) {
    const unit = units.find((u) => u.kind === kind);
    const p = await setup({ 'index.html': PAGE }, (name) => seedCopy(name, { unit, to }));
    assert.match((await p.run()).message, /^Changed the text/);
    assert.equal(p.read('index.html'), PAGE.replace(unit.raw, now));
    assert.match((await p.run()).message, /^The source already says/);
  }
});

test('copy edits outside page text are left to the agent', async () => {
  const html = '<p>Hello there</p>\n<script>const label = "Save your work now";</script>\n';
  const unit = scanFile('index.html', html).find((u) => u.inScript);
  await (await setup({ 'index.html': html }, (name) => seedCopy(name, { unit, to: 'Save it now' }))).refuses();
  const text = scanFile('index.html', PAGE).find((u) => u.kind === 'html-text');
  for (const file of ['../index.html', '/etc/hosts', 'missing.html']) {
    await (await setup({ 'index.html': PAGE }, (name) => seedCopy(name, { unit: { ...text, file }, to: 'New words' }))).refuses();
  }
  const p = await setup({ 'index.html': PAGE }, (name) => seedCopy(name, { unit: text, to: 'New words' }));
  await p.refuses({ copy: { ...p.note.copy, from: 'Something else' } });
});

test('text that is ambiguous, held, partial or in code is left to the agent', async () => {
  const cases = {
    twice: [{ 'a.html': '<p>Get started</p>', 'b.html': '<a>Get started</a>' }, 'Get started', 'Start now'],
    'also in a script file': [{ 'a.html': '<p>Get started</p>', 'b.js': 'x = "Get started"' }, 'Get started', 'Start now'],
    'only in JSX': [{ 'A.jsx': 'export const A = () => <h1>Get started</h1>;\n' }, 'Get started', 'Start now'],
    'an inline script': [{ 'a.html': '<script>const x = "Get started today";</script>' }, 'Get started today', 'Start now'],
    'a comment': [{ 'a.html': '<!-- Get started --><p>Hi</p>' }, 'Get started', 'Start now'],
    'part of a longer text': [{ 'a.html': '<p>Save your work today</p>' }, 'Save', 'Keep'],
    'an attribute': [{ 'a.html': '<img alt="Get started">' }, 'Get started', 'Start now'],
    'split across tags': [{ 'a.html': '<p>Get <b>started</b> now</p>' }, 'Get started now', 'Get going now'],
    'a held address': [{ 'a.html': '<p>Write to hi@example.com</p>' }, 'Write to hi@example.com', 'Write to me@example.org'],
    markup: [{ 'a.html': '<p>Get started</p>' }, 'Get started', 'Get <b>started</b>'],
    'an entity': [{ 'a.html': '<p>Get started</p>' }, 'Get started', 'Get &copy; started'],
    'config and Markdown': [{ 'package.json': '{"name":"Get started"}', 'README.md': 'Get started\n' }, 'Get started', 'Start now'],
    missing: [{ 'a.html': '<p>Hi</p>' }, 'Get started', 'Start now'],
  };
  for (const [why, [files, from, to]] of Object.entries(cases)) {
    await assert.doesNotReject((await edit(files, from, to)).refuses(), why);
  }
});

test('each tweak property is written in place, and nothing else moves', async () => {
  const p = await tweak({ 'src/styles.css': CSS }, rule('.cta', 'src/styles.css'));
  assert.equal((await p.run()).message, 'Changed padding from 12px 20px to 16px 24px in src/styles.css:4 (.cta).');
  assert.equal(p.read('src/styles.css'), CSS.replace('12px 20px', '16px 24px'));
  assert.match((await p.run()).message, /^The source already says padding: 16px 24px in src\/styles\.css:4/);

  for (const [property, source, from, to] of [
    ['font-size', '16px', '16px', '17.5px'], ['font-weight', '400', '400', '600'], ['gap', '8px 8px', '8px', '12px'],
    ['border-radius', '4px 4px 0 0', '4px 4px 0px 0px', '8px'], ['padding', '8px 12px 8px 12px', '8px 12px', '0px'],
    ['color', '#FFF', '#ffffff', '#1e63dd'], ['background-color', 'rgb(30, 99, 221)', '#1e63dd', '#00000080'],
  ]) {
    const css = `.cta { ${property}: ${source} }\n`;
    const q = await tweak({ 'styles.css': css }, { property, from, to });
    assert.ok(await q.run(), property);
    assert.equal(q.read('styles.css'), css.replace(source, to));
  }
  const child = await tweak({ 'styles.css': CSS }, { property: 'font-size', from: '20px', to: '24px', ...rule('.card > h2') });
  assert.ok(await child.run());
  assert.equal(child.read('styles.css'), CSS.replace('font-size: 20px', 'font-size: 24px'));
});

test('a stylesheet that could be read two ways is left to the agent', async () => {
  const base = '.cta { padding: 12px 20px }';
  const cases = {
    'the selector twice': `${base}\n${base}`,
    'again in @media': `${base}\n@media (max-width: 600px) { ${base} }`,
    'only in @media': `@media (min-width: 1px) { ${base} }`,
    'a selector list': '.cta, .buy { padding: 12px 20px }',
    'the property twice': '.cta { padding: 12px 20px; padding: 12px 20px }',
    'a longhand too': '.cta { padding: 12px 20px; padding-left: 4px }',
    all: '.cta { all: unset; padding: 12px 20px }',
    'another value': '.cta { padding: 12px 21px }',
    'another unit': '.cta { padding: .75rem 1.25rem }',
    'a variable': '.cta { padding: var(--space) }',
    important: '.cta { padding: 12px 20px !important }',
    nesting: '.cta { padding: 12px 20px; &:hover { color: red } }',
    'an @apply': '.cta { @apply p-4; padding: 12px 20px }',
    'open braces': `${base}\n.x {`,
    'an open string': `${base}\n.x { content: "a }`,
    'only in a comment': `/* ${base} */`,
    'only in a string': `.x { content: "${base}" }`,
    'a comment in the value': '.cta { padding: 12px/**/ 20px }',
  };
  for (const [why, css] of Object.entries(cases)) await assert.doesNotReject((await tweak({ 'styles.css': css })).refuses(), why);
});

test('a tweak outside the allow-list is left to the agent', async () => {
  const cases = [
    { property: 'width', from: '10px', to: '20px' }, { property: 'constructor' }, { to: '16px;color:red' }, { to: 'url(x)' },
    { to: 'calc(1px + 2px)' }, { to: '9999px' }, { to: '-4px' }, { to: '1rem' }, { to: '12px 20px' }, { to: '16px }' },
    { token: '--space-4' }, { property: 'color', from: '#1e63dd', to: 'red' }, { ruleSource: undefined },
    { ruleSource: { ...TWEAK.ruleSource, inherited: true } }, rule('.cta:hover'), rule('.cta, .buy'), rule('a'), rule('*'),
    ...['style attribute', '<style> on /', 'https://cdn.example.com/styles.css', '../styles.css', '/styles.css', 'x/../styles.css',
      './styles.css', 'yles.css', 'other.css', 'styles.scss', 'styles.css?x'].map((href) => rule('.cta', href)),
  ];
  for (const change of cases) await assert.doesNotReject((await tweak({ 'styles.css': CSS }, change)).refuses(), JSON.stringify(change));
  await (await tweak({ 'styles.css': CSS }, {}, { nth: { index: 1, of: 3 } })).refuses();
});

test('two stylesheets with that name, or one in a tooling, server, build or hidden folder, are left to the agent', async () => {
  await (await tweak({ 'a/styles.css': CSS, 'b/styles.css': CSS })).refuses();
  for (const folder of ['scripts', 'server', 'dist', 'node_modules/kit', '.storybook']) await (await tweak({ [`${folder}/styles.css`]: CSS })).refuses();
});

test('links and ignored files are never written', async () => {
  const outside = tree({ 'styles.css': CSS, 'index.html': PAGE });
  dirs.push(outside);
  const words = ['Pricing for everyone', 'Pricing for every team'];
  for (const p of [await tweak({ 'x.txt': '' }), await edit({ 'x.txt': '' }, ...words)]) {
    symlinkSync(join(outside, 'styles.css'), join(p.dir, 'styles.css'));
    symlinkSync(outside, join(p.dir, 'linked'));
    await p.refuses();
  }
  assert.equal(readFileSync(join(outside, 'styles.css'), 'utf8'), CSS);
  assert.equal(readFileSync(join(outside, 'index.html'), 'utf8'), PAGE);
  await (await tweak({ 'styles.css': CSS, '.gitignore': 'styles.css\n' })).refuses();
  await (await edit({ 'index.html': PAGE, '.gitignore': 'index.html\n' }, ...words)).refuses();
});

test('without ripgrep, which knows the ignored files, nothing is written', async () => {
  const p = await tweak({ 'styles.css': CSS }), path = process.env.PATH;
  process.env.PATH = '';
  try { await p.refuses(); } finally { process.env.PATH = path; }
  assert.ok(await p.run());
});

test('a note that says more than its edit is left to the agent', async () => {
  const notes = [await tweak({ 'styles.css': CSS }), await edit({ 'index.html': PAGE }, 'Pricing for everyone', 'Pricing for all')];
  for (const p of notes) {
    for (const change of [
      { replies: [{ from: 'reviewer', message: 'On phones only' }] }, { revisedAt: Date.now() }, { reopenedAt: Date.now() },
      { reopenedFrom: {} }, { proof: { id: 'x' } }, { note: 'and make it blue' }, { comment: p.note.comment + ' and make it blue' },
      { media: { file: 'a.mp4' } }, { game: {} }, { playhead: { time: 1 } }, { point: {} }, { box: {} },
      { status: 'resolved' }, { status: 'dismissed' }, { author: 'agent' }, { kind: 'feedback' }, { kind: 'voice' },
    ]) await assert.doesNotReject(p.refuses(change), JSON.stringify(change));
  }
  assert.equal(await localEdit(notes[0].project, null), null);
});

test('valid() is asked right before a write, and only true allows it', async () => {
  for (const p of [await tweak({ 'styles.css': CSS }), await edit({ 'index.html': PAGE }, 'Pricing for everyone', 'Pricing for all')]) {
    let asked = 0;
    await p.refuses({}, { valid: () => { asked++; return false; } });
    assert.equal(asked, 1);
    await p.refuses({}, { valid: async () => true });
    assert.ok(await p.run({}, { valid: () => true }));
  }
});

test('a file that changes at the last moment is left as it is', async () => {
  for (const [p, rel] of [
    [await tweak({ 'styles.css': CSS }), 'styles.css'],
    [await edit({ 'index.html': PAGE }, 'Pricing for everyone', 'Pricing for all'), 'index.html'],
  ]) {
    const valid = () => { writeFileSync(join(p.dir, rel), 'someone else\n'); return true; };
    assert.equal(await p.run({}, { valid }), null);
    assert.equal(p.read(rel), 'someone else\n');
  }
});

test('a write that fails throws', async () => {
  for (const [p, rel] of [
    [await tweak({ 'styles.css': CSS }), 'styles.css'],
    [await edit({ 'index.html': PAGE }, 'Pricing for everyone', 'Pricing for all'), 'index.html'],
  ]) {
    const before = p.read(rel);
    // The file goes away between the last check and the write.
    const valid = () => { renameSync(join(p.dir, rel), join(p.dir, 'moved')); return true; };
    await assert.rejects(localEdit(p.project, p.note, { valid }), /ENOENT/);
    assert.equal(p.read('moved'), before);
  }
});

test('a write keeps the file\'s permissions', async () => {
  const p = await tweak({ 'styles.css': CSS });
  chmodSync(join(p.dir, 'styles.css'), 0o640);
  assert.ok(await p.run());
  assert.equal(statSync(join(p.dir, 'styles.css')).mode & 0o777, 0o640);
});

test('a decoded heading cannot authorize a substring change in a different paragraph', async () => {
  const {refuses} = await edit({'index.html':'<h1>Save&nbsp;now</h1><p>Save now please</p>'},'Save now','Buy now');
  await refuses();
});

test('an entity on the intended page and a literal on another page are ambiguous',async()=>{
  const {refuses}=await edit({'index.html':'<h1>Save&nbsp;now</h1>','other.html':'<h1>Save now</h1>'},'Save now','Buy now');
  await refuses();
});
