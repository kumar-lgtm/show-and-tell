// `feedback <name> apply`: text edits written into a temp source tree, only
// when the old text is there exactly once. Notes are seeded through the real
// toolbar API in the shape toolbar/edit-mode.js commits.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, symlinkSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedEdit, seedNote, readNote, tree, cli, cleanup, uniqueName } from './_seed.mjs';

const dirs = [];
after(() => cleanup(...dirs));
const src = (files) => { const d = tree(files); dirs.push(d); return d; };
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');

const HERO = `export function Hero() {
  return (
    <section>
      <h1>Pricing for everyone</h1>
      <p>
        Start free and upgrade
        when your team grows.
      </p>
    </section>
  );
}
`;

test('dry run prints a diff, writes nothing, leaves the note open', async () => {
  const name = uniqueName('dry');
  const dir = src({ 'src/Hero.tsx': HERO });
  const note = await seedEdit(name, { from: 'Pricing for everyone', to: 'Pricing for every team' });
  const r = cli(['feedback', name, 'apply', '--src', dir]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Dry run/);
  assert.match(r.out, new RegExp(`\\[${note.id}\\] src/Hero.tsx:4`));
  assert.match(r.out, /--- a\/src\/Hero.tsx\n\+\+\+ b\/src\/Hero.tsx\n@@ -2,5 \+2,5 @@/);
  assert.match(r.out, /\n-      <h1>Pricing for everyone<\/h1>\n\+      <h1>Pricing for every team<\/h1>\n/);
  assert.equal(read(dir, 'src/Hero.tsx'), HERO);
  assert.equal((await readNote(name, note.id)).status, 'pending');
});

test('--yes writes the change and resolves the note with file:line', async () => {
  const name = uniqueName('yes');
  const dir = src({ 'src/Hero.tsx': HERO, 'README.md': '# Demo\n' });
  const a = await seedEdit(name, { from: 'Pricing for everyone', to: 'Pricing for every team' });
  // Rendered text is collapsed onto one line; the source wraps it. Only the changed word moves.
  const b = await seedEdit(name, { from: 'Start free and upgrade when your team grows.', to: 'Start free and upgrade when you grow.', element: 'p' });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /2 applied, 0 already in source, 0 skipped/);
  assert.equal(read(dir, 'src/Hero.tsx'), HERO.replace('for everyone', 'for every team').replace('when your team grows.', 'when you grow.'));
  const na = await readNote(name, a.id), nb = await readNote(name, b.id);
  assert.equal(na.status, 'resolved');
  assert.equal(na.resolution, 'Applied: src/Hero.tsx:4');
  assert.equal(nb.resolution, 'Applied: src/Hero.tsx:6');
  // Nothing left to do on a second run.
  assert.match(cli(['feedback', name, 'apply', '--src', dir]).out, /No open text edits/);
});

test('an id before or after --yes applies only that note', async () => {
  const name = uniqueName('ids');
  const dir = src({ 'a.html': '<h1>First headline here</h1>\n<p>Second paragraph text</p>\n' });
  const a = await seedEdit(name, { from: 'First headline here', to: 'First headline there' });
  const b = await seedEdit(name, { from: 'Second paragraph text', to: 'Second paragraph copy' });
  assert.equal(cli(['feedback', name, 'apply', '--yes', a.id, '--src', dir]).code, 0);
  assert.equal(read(dir, 'a.html'), '<h1>First headline there</h1>\n<p>Second paragraph text</p>\n');
  assert.equal((await readNote(name, b.id)).status, 'pending');
  const r = cli(['feedback', name, 'apply', 'nope', '--src', dir]);
  assert.match(r.out, /\[nope\]: no note nope/);
});

test('ambiguous: found twice → skipped, nothing written even with --yes', async () => {
  const name = uniqueName('amb');
  const files = { 'src/A.tsx': '<button>Get started</button>\n', 'src/B.tsx': 'const label = "Get started";\n' };
  const dir = src(files);
  const note = await seedEdit(name, { from: 'Get started', to: 'Start now' });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, /found 2 times \(src\/A.tsx:1, src\/B.tsx:1\)/);
  assert.equal(read(dir, 'src/A.tsx'), files['src/A.tsx']);
  assert.equal(read(dir, 'src/B.tsx'), files['src/B.tsx']);
  assert.equal((await readNote(name, note.id)).status, 'pending');
});

test('dependencies, build output, lockfiles, minified files and links out of --src are not searched', async () => {
  const name = uniqueName('ign');
  const outside = mkdtempSync(join(tmpdir(), 'agk-outside-')); dirs.push(outside);
  writeFileSync(join(outside, 'secret.txt'), 'Join the waitlist today\n');
  const dir = src({
    'src/App.jsx': '<a>Join the waitlist today</a>\n',
    'node_modules/pkg/index.js': '"Join the waitlist today"\n',
    'dist/app.js': '"Join the waitlist today"\n',
    'build/index.html': 'Join the waitlist today\n',
    'pnpm-lock.yaml': '# Join the waitlist today\n',
    'public/vendor.min.js': '"Join the waitlist today"\n',
  });
  symlinkSync(outside, join(dir, 'linked'));
  await seedEdit(name, { from: 'Join the waitlist today', to: 'Join the waitlist now' });
  // Without ripgrep on PATH, the fallback walker applies the same rules.
  const noRg = cli(['feedback', name, 'apply', '--src', dir], { env: { PATH: '/nonexistent' } });
  assert.match(noRg.out, /1 to apply/, noRg.out + noRg.err);
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, /1 applied/, r.out);
  assert.equal(read(dir, 'src/App.jsx'), '<a>Join the waitlist now</a>\n');
  assert.equal(read(dir, 'node_modules/pkg/index.js'), '"Join the waitlist today"\n');
  assert.equal(readFileSync(join(outside, 'secret.txt'), 'utf8'), 'Join the waitlist today\n');
});

test('not found, split across markup, entities differ: skipped with the reason', async () => {
  const name = uniqueName('miss');
  const dir = src({
    'index.html': '<p>Hello <strong>brave</strong> new world</p>\n<p>Terms &amp; conditions apply</p>\n',
    'src/Greet.jsx': 'export const G = ({ name }) => <h2>Welcome back, {name}!</h2>;\n',
  });
  const missing = await seedEdit(name, { from: 'This copy is nowhere', to: 'Anything' });
  const split = await seedEdit(name, { from: 'Hello brave new world', to: 'Hello world' });
  const ent = await seedEdit(name, { from: 'Terms & conditions apply', to: 'Terms apply' });
  const jsx = await seedEdit(name, { from: 'Welcome back, Ana!', to: 'Hi, Ana!' });
  const before = read(dir, 'index.html');
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, new RegExp(`\\[${missing.id}\\] "This copy is nowhere": not found in the source`));
  assert.match(r.out, new RegExp(`\\[${split.id}\\] "Hello brave new world": looks split across JSX/markup \\(index.html:1\\)`));
  assert.match(r.out, new RegExp(`\\[${ent.id}\\] "Terms & conditions apply": HTML entities differ .*index.html:2`));
  assert.match(r.out, new RegExp(`\\[${jsx.id}\\] "Welcome back, Ana!": not found`)); // {name} rendered as data
  assert.match(r.out, /0 applied, 0 already in source, 4 skipped/);
  assert.equal(read(dir, 'index.html'), before);
});

test('new text already in source: resolved without writing', async () => {
  const name = uniqueName('already');
  const files = { 'src/Cta.tsx': '<p>Ship your first project this week</p>\n', 'src/Grow.tsx': '<p>Buy now today</p>\n' };
  const dir = src(files);
  const a = await seedEdit(name, { from: 'Ship your first project', to: 'Ship your first project this week' });
  // FROM still matches, but only inside the new text: the edit is already there.
  const b = await seedEdit(name, { from: 'Buy now', to: 'Buy now today' });
  const dry = cli(['feedback', name, 'apply', '--src', dir]);
  assert.match(dry.out, /Already in source \(--yes resolves these without writing\)/);
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, /0 applied, 2 already in source/);
  assert.equal(read(dir, 'src/Cta.tsx'), files['src/Cta.tsx']);
  assert.equal(read(dir, 'src/Grow.tsx'), files['src/Grow.tsx']);
  assert.equal((await readNote(name, a.id)).resolution, 'Already in source: src/Cta.tsx:1');
  assert.equal((await readNote(name, b.id)).resolution, 'Already in source: src/Grow.tsx:1');
});

test('a short new text found elsewhere is not taken as proof', async () => {
  const name = uniqueName('short');
  const dir = src({ 'a.html': '<button>Go</button>\n' });
  const note = await seedEdit(name, { from: 'Continue', to: 'Go' });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, /too short to be sure/);
  assert.equal((await readNote(name, note.id)).status, 'pending');
});

test('regex and replacement special characters are literal', async () => {
  const name = uniqueName('special');
  const line = 'const price = "Only $9.99 (save 50%)* [today] + more? $& $1";\n';
  const dir = src({ 'src/price.js': line, 'src/other.js': 'const x = "Only $9X99 (save 50%)* [today] + more? $& $1";\n' });
  const note = await seedEdit(name, { from: 'Only $9.99 (save 50%)* [today] + more? $& $1', to: 'Only $4.99 (save 75%)* [today] + more? $& $2' });
  // So many symbols read as code to the scanner: held back until a person says yes.
  assert.match(cli(['feedback', name, 'apply', '--yes', '--src', dir]).out, /held: it changes/);
  const r = cli(['feedback', name, 'apply', '--yes', '--include-code', note.id, '--src', dir]);
  assert.match(r.out, /1 applied/, r.out);
  assert.match(r.out, /WARNING: changes a string that looks like code/);
  assert.equal(read(dir, 'src/price.js'), 'const price = "Only $4.99 (save 75%)* [today] + more? $& $2";\n');
  assert.equal(read(dir, 'src/other.js'), 'const x = "Only $9X99 (save 50%)* [today] + more? $& $1";\n');
});

test('CRLF files keep their line endings, and a word is not matched inside a longer one', async () => {
  const name = uniqueName('crlf');
  const crlf = '<section>\r\n  <p>\r\n    Fast, private\r\n    and local.\r\n  </p>\r\n  <button onSave="x">Saved</button>\r\n</section>\r\n';
  const dir = src({ 'page.html': crlf });
  await seedEdit(name, { from: 'Fast, private and local.', to: 'Fast, private and yours.' });
  await seedEdit(name, { from: 'Save', to: 'Keep' }); // only "onSave"/"Saved" exist
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, /1 applied, 0 already in source, 1 skipped/, r.out);
  const out = read(dir, 'page.html');
  assert.equal(out, crlf.replace('and local.', 'and yours.'));
  assert.equal(out.split('\n').length, out.split('\r\n').length);
});

test('new text that would break markup or the enclosing string is left to a person', async () => {
  const name = uniqueName('unsafe');
  const files = { 'src/Nav.tsx': '<a>Read the docs</a>\n', 'src/copy.js': "export const save = 'Save changes';\n" };
  const dir = src(files);
  await seedEdit(name, { from: 'Read the docs', to: 'Read the {docs}' });
  await seedEdit(name, { from: 'Save changes', to: "Don't lose changes" });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, /new text has <, >, \{ or \}, which \.tsx reads as markup/);
  assert.match(r.out, /sits in a '…' string and the new text contains '/);
  assert.equal(read(dir, 'src/Nav.tsx'), files['src/Nav.tsx']);
  assert.equal(read(dir, 'src/copy.js'), files['src/copy.js']);
});

test('only open text edits are candidates', async () => {
  const name = uniqueName('kinds');
  const dir = src({ 'a.txt': 'Pricing for everyone\n' });
  const comment = await seedNote(name, { comment: 'Make this bigger', selectedText: 'Pricing for everyone' });
  assert.match(cli(['feedback', name, 'apply', '--src', dir]).out, /No open text edits/);
  assert.match(cli(['feedback', name, 'apply', comment.id, '--src', dir]).out, /not a text edit/);
});

test('JSX in plain .js/.ts files is markup: <, >, { or } in new text is left to a person', async () => {
  const name = uniqueName('jsxjs');
  const files = {
    'src/Price.js': 'export const Price = () => <p>Prices shown monthly</p>;\n',
    'src/Promo.ts': 'export const promo = "Limited offer today";\n',
  };
  const dir = src(files);
  await seedEdit(name, { from: 'Prices shown monthly', to: 'Prices shown in {currency} monthly' });
  await seedEdit(name, { from: 'Limited offer today', to: 'Limited <b>offer</b> today' });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, /\.js reads as markup/, r.out);
  assert.match(r.out, /\.ts reads as markup/, r.out);
  assert.match(r.out, /0 applied, 0 already in source, 2 skipped/, r.out);
  assert.equal(read(dir, 'src/Price.js'), files['src/Price.js']);
  assert.equal(read(dir, 'src/Promo.ts'), files['src/Promo.ts']);
});

test('a quote added inside a partly matched string literal is left to a person; in JSX text it applies', async () => {
  const name = uniqueName('partq');
  const files = {
    'src/copy.js': "export const tagline = 'Fresh coffee, roasted daily for our friends';\n",
    'src/Hero.jsx': 'export const Hero = () => <p>Small batches, brewed slowly for our neighbours</p>;\n',
    'src/tpl.ts': 'export const t = `Hello there, welcome to the shop`;\n',
  };
  const dir = src(files);
  const str = await seedEdit(name, { from: 'roasted daily for our friends', to: "roasted daily for Bob's friends" });
  const jsx = await seedEdit(name, { from: 'brewed slowly for our neighbours', to: "brewed slowly for Ana's neighbours" });
  const tpl = await seedEdit(name, { from: 'welcome to the shop', to: 'welcome to the `shop`' });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, new RegExp(`\\[${str.id}\\] .*adds ', which could end the string`), r.out);
  assert.match(r.out, new RegExp(`\\[${tpl.id}\\] .*adds \`, which could end the string`), r.out);
  assert.match(r.out, /1 applied, 0 already in source, 2 skipped/, r.out);
  assert.equal(read(dir, 'src/copy.js'), files['src/copy.js']);
  assert.equal(read(dir, 'src/tpl.ts'), files['src/tpl.ts']);
  assert.equal(read(dir, 'src/Hero.jsx'), files['src/Hero.jsx'].replace('for our neighbours', "for Ana's neighbours"));
  assert.equal((await readNote(name, jsx.id)).status, 'resolved');
  assert.equal((await readNote(name, str.id)).status, 'pending');
});

test('text a data file, front matter, an attribute or Markdown would read as syntax is left to a person', async () => {
  const cases = {
    'src/content/blog/post.md': ['---\ntitle: Pricing for teams\n---\n\nBody text\n', 'Pricing for teams', 'Pricing: what teams pay'],
    'src/locales/en.json': ['{\n  "hero": "Welcome to Acme. Start for free today."\n}\n', 'Start for free', 'Start "free" now'],
    'src/locales/de.yml': ['hero: Willkommen bei Acme\n', 'Willkommen bei Acme', 'Acme: willkommen #1'],
    'src/locales/fr.yml': ["hero: 'Bienvenue chez nous'\n", 'Bienvenue chez nous', "Bienvenue à l'atelier"],
    'src/locales/it.yml': ['hero: Benvenuti da noi\n', 'Benvenuti da noi', '- Benvenuti'],
    'src/locales/es.yml': ['answer: Claro que siempre\n', 'Claro que siempre', 'no'],
    'src/locales/pt.toml': ['hero = "Bem-vindo ao nosso site"\n', 'Bem-vindo ao nosso site', 'Bem-vindo "amigo"'],
    'index.html': ['<html><body><img src="/a.png" alt="Our team photo from Lisbon"></body></html>\n', 'team photo', 'team" onerror="alert(1)'],
    'content/about.md': ['# About\n\nWe make small boats\n', 'We make small boats', 'We make <img src=x onerror=alert(1)> boats'],
    'content/link.md': ['# Link\n\nRead our other page\n', 'Read our other page', 'Read [this](javascript:alert(1))'],
    'src/data/price.json': ['{"price": 1200}\n', '1200', '1,200'],
    'src/data/price.toml': ['price = 1200\n', '1200', '1200 USD'],
    'src/data/cut.yml': ['title: Follow @acme today\n', 'Follow @acme today', '@acme today'],
    'src/data/bool.yml': ['cta: True story\n', 'True story', 'True'],
    'src/data/gone.yml': ['cta: Plans for everybody\n', 'Plans for everybody', ''],
    'src/data/list.yml': ['tags: [Pricing plans, Solo]\n', 'Pricing plans', 'Pricing, plans'],
    'src/data/lines.yml': ['hero: "Hello you.\n  Note: ships on Fridays"\n', 'ships on Fridays', 'ships on "Fridays"'],
    'bare.html': ['<html><body><img src=/a.png alt=Portrait></body></html>\n', 'Portrait', 'Portrait onerror=alert(1)'],
    'page.hbs': ['<img alt="{{title}} cover image {{date}}" src="a.png">\n', 'cover image', 'cover" onerror="alert(1)'],
    'inline.html': ['<html><body><script>var t = "Hello there friends of mine"</script></body></html>\n', 'Hello there friends', 'Hello there"; alert(1); "friends'],
    'inline2.html': ["<html><body><script>show('Bonjour a tous ici')</script></body></html>\n", 'Bonjour a tous', "Bonjour l'ami"],
    'src/data/escape.json': ['{"t": "Good evening all"}\n', 'Good evening all', '\\u003cimg src=x onerror=alert(1)\\u003e'],
    'content/raw.md': ['# Raw\n\n<img alt="Our crew portrait" src=x>\n', 'crew portrait', 'crew" onerror="alert(1)'],
    'content/bare.md': ['# Bare\n\n<img alt=Landscape src=x>\n', 'Landscape', 'Landscape onerror=alert(1)'],
    'content/door.md': ['# Door\n\nOpen the door\n', 'Open the door', 'Open {% include secrets.html %}'],
  };
  const name = uniqueName('syntax'), dir = src(Object.fromEntries(Object.entries(cases).map(([f, c]) => [f, c[0]])));
  for (const [, from, to] of Object.values(cases)) await seedEdit(name, { from, to });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, /0 applied, 0 already in source, 25 skipped/, r.out);
  for (const [f, c] of Object.entries(cases)) assert.equal(read(dir, f), c[0], f);
});

test('ordinary copy still goes into the same files', async () => {
  const cases = {
    'src/content/blog/post.md': ['---\ntitle: Pricing for teams\n---\n\nBody text\n', 'Pricing for teams', "Pricing that's fair: 10:30 to 5".replace(': ', ', '), "title: Pricing that's fair, 10:30 to 5"],
    'src/content/blog/body.md': ['---\ntitle: Body\n---\n\nWe make small boats\n', 'We make small boats', 'Note: we make "small" boats', '\nNote: we make "small" boats\n'],
    'src/locales/en.json': ['{\n  "hero": "Start for free"\n}\n', 'Start for free', "Start today, it's free: no card", `"hero": "Start today, it's free: no card"`],
    'src/locales/de.yml': ['hero: "Willkommen bei Acme"\n', 'Willkommen bei Acme', 'Acme: schön, dass du da bist', 'hero: "Acme: schön, dass du da bist"'],
    'src/locales/fr.yml': ['list:\n  - Bienvenue chez nous\n', 'Bienvenue chez nous', "Bienvenue à l'atelier", "  - Bienvenue à l'atelier"],
    'page.html': ['<html><body><p>Read the (long) story</p></body></html>\n', 'Read the (long) story', 'Read the (long) "story"', '<p>Read the (long) "story"</p>'],
    'src/content/team.md': ['+++\ntitle = "Bring your team"\n+++\n\nx\n', 'Bring your team', "Bring your team, it's free", `title = "Bring your team, it's free"`],
    'src/content/menu.md': ['# Menu\n\nOpen Settings and Billing\n', 'Open Settings and Billing', 'Open Settings > Billing', '\nOpen Settings > Billing\n'],
    'src/data/rows.csv': ['id,t\n1,"Hello there"\n', 'Hello there', 'Hello, there', '1,"Hello, there"'],
    'src/data/tags.yml': ['tags: ["Team plans", "Solo"]\n', 'Team plans', 'Group plans, yearly', 'tags: ["Group plans, yearly", "Solo"]'],
    'src/data/tags2.yml': ['tags: [Big boats, Solo]\n', 'Big boats', 'Small boats', 'tags: [Small boats, Solo]'],
    'theme.hbs': ['<p>{{#if x}}Please stay here{{/if}}</p>\n', 'Please stay here', "Don't go yet", "{{#if x}}Don't go yet{{/if}}"],
    'src/data/block.yml': ['body: |\n  We sell big kites\n', 'We sell big kites', "Our promise: we don't sell kites", "  Our promise: we don't sell kites"],
  };
  const name = uniqueName('plain'), dir = src(Object.fromEntries(Object.entries(cases).map(([f, c]) => [f, c[0]])));
  for (const [, from, to] of Object.values(cases)) await seedEdit(name, { from, to });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.match(r.out, /13 applied, 0 already in source, 0 skipped/, r.out);
  for (const [f, c] of Object.entries(cases)) assert.ok(read(dir, f).includes(c[3]), `${f}: ${read(dir, f)}`);
  JSON.parse(read(dir, 'src/locales/en.json'));
});

test('only text that is certainly copy is written: code, tags, links and template code wait for a person', async () => {
  const page = (b) => `<html><body>${b}</body></html>\n`;
  const code = [
    ['a.html', page('<script>function a() { b() }\nfunction initA() { c() }</script>'), 'function initA()', 'alert(1);function initA()'],
    ['b.html', page('<script>if (x) { b() } elseB { c() }</script>'), 'elseB', 'else if (alert(1))'],
    ['c.html', page('<button onclick="openC()">x</button>'), 'openC()', 'alert(1)'],
    ['d.hbs', '<script>function a() { b() }\nfunction initD() { c() }</script>\n', 'function initD()', 'alert(1);function initD()'],
    ['e.hbs', '<button onclick="go({{a}}, sizeE, {{b}})">x</button>\n', 'sizeE', 'alert(1)'],
    ['f.liquid', '<script>var n = {{ x }} + totalF + {{ y }};</script>\n', 'totalF', 'alert(1)'],
    ['g.php', '<?php if ($a) { b(); } elseG { c(); } ?>\n', 'elseG', 'else if (system($_GET[0]))'],
    ['h.ejs', '<% if (a) { b() } elseH { c() } %>\n', 'elseH', 'else if (process.exit())'],
    ['src/i.js', 'function a() { b() }\nfunction initI() { c() }\n', 'function initI()', 'alert(1);function initI()'],
    ['src/j.tsx', 'export function A() { return 1 }\nexport function J() { return 2 }\n', 'export function J()', 'alert(1);export function J()'],
    ['content/k.mdx', 'export function A() { return 1 }\nexport function K() { return 2 }\n\n# Hi\n', 'export function K()', 'alert(1);export function K()'],
    ['content/l.md', 'See [our team](/about-l) now\n', '/about-l', '/elsewhere'],
    ['content/m.md', '[our team]: /about-m\n', '/about-m', '/elsewhere'],
    ['content/n.md', '<button onclick="openN()">x</button>\n', 'openN()', 'alert(1)'],
    ['content/o.md', '<script>\nstart(countO);\n</script>\n', 'countO', 'alert(1)'],
    ['content/p.md', '<sectionp class="a">\nalert(1)\n</sectionp>\n', 'sectionp class', 'script class'],
    ['content/q.md', 'Read about us today\n', 'Read about us', 'Read javascript:alert(1)'],
    ['content/r.md', '---js\n{ title: run() }\n---\n\nx\n', 'run()', 'alert(1)'],
    ['src/s.js', "const s = 'Simple words here';\n", 'Simple words here', 'Simple words\\'],
  ];
  const copy = [
    ['t.hbs', '<h1 class="x">{{title}}</h1>\n<p>Tall ships sail</p>\n', 'Tall ships sail', "Tall ships don't sail"],
    ['u.liquid', '<p>{{ n }} umbrellas in stock</p>\n', 'umbrellas in stock', 'umbrellas (big ones)'],
    ['v.php', '<?php echo $a; ?>\n<p>Very nice vases</p>\n', 'Very nice vases', 'Very nice "vases"'],
    ['content/w.mdx', '<Note>Warm winter coats</Note>\n', 'Warm winter coats', 'Warm summer coats'],
    ['content/x.md', '# X\n\n<p title="Extra rooms">See [this](/x) page</p>\n', 'Extra rooms', "Extra rooms, that's all"],
    ['y.html', page('<p>Yellow (and blue) yachts</p><img alt=\'Yes we can\' src=a>'), 'Yellow (and blue) yachts', 'Yellow (and "blue") yachts'],
    ['src/z.tsx', 'export const Z = () => <p>Zebras at the zoo</p>;\n', 'Zebras at the zoo', 'Zebras at "the" zoo'],
  ];
  const name = uniqueName('certain'), dir = src(Object.fromEntries([...code, ...copy].map(([f, c]) => [f, c])));
  for (const [, , from, to] of [...code, ...copy]) await seedEdit(name, { from, to });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  for (const [f, c] of code) assert.equal(read(dir, f), c, f);
  for (const [f, c, from, to] of copy) assert.equal(read(dir, f), c.replace(from, to), f);
  assert.match(r.out, new RegExp(`${copy.length} applied, 0 already in source, ${code.length} skipped`), r.out);
});

test('an edit from a share link is shown, and written only when a person names it', async () => {
  const { handle } = await import('../server/store.js');
  const name = uniqueName('visitor'), before = { 'a.html': '<html><body><h1>Our old headline</h1><p>Our old subline</p></body></html>\n', 'src/locales/en.json': '{\n  "cta": "Our old button"\n}\n' };
  const dir = src(before);
  const post = async (path, body, options) => (await handle(new Request(`http://x/${path}`, { method: 'POST', body: JSON.stringify(body) }), name, path, options)).json();
  const session = await post('sessions', { url: 'https://quick-fox.trycloudflare.com/' }, { remote: true });
  const theirs = [];
  for (const [from, to] of [['Our old headline', 'Their headline'], ['Our old button', 'Their button']])
    theirs.push((await post(`sessions/${session.id}/annotations`, { id: crypto.randomUUID(), kind: 'edit', comment: '', edit: { from, to } }, { remote: true })).id);
  await seedEdit(name, { from: 'Our old subline', to: 'My subline' });
  const dry = cli(['feedback', name, 'apply', '--src', dir]).out;
  assert.match(dry, /3 to apply/); assert.match(dry, /\+.*Their headline/);
  const code = (out) => new RegExp(`written only with --include-shared (${theirs[0]}@[0-9a-f]{12})`).exec(out)?.[1];
  assert.ok(code(dry), dry);
  const plain = cli(['feedback', name, 'apply', '--yes', '--src', dir]).out;
  assert.match(plain, /1 applied, 0 already in source, 2 skipped/); assert.match(plain, /held: it came over a share link/);
  assert.equal(read(dir, 'a.html'), before['a.html'].replace('Our old subline', 'My subline'));
  assert.equal(read(dir, 'src/locales/en.json'), before['src/locales/en.json']);
  assert.match(cli(['feedback', name, 'list', '--src', dir]).out, /from: a share link/);
  const withCode = (c) => cli(['feedback', name, 'apply', '--yes', '--include-shared', c, '--src', dir]).out;
  assert.match(withCode(theirs[0]), /not the diff that was okayed/, 'an id alone okays nothing');
  // Changed after the diff was read: the okay was for other words.
  await handle(new Request(`http://x/annotations/${theirs[0]}`, { method: 'PATCH', body: JSON.stringify({ edit: { to: 'Unseen headline' } }) }), name, `annotations/${theirs[0]}`, { remote: true });
  assert.match(withCode(code(dry)), /not the diff that was okayed/);
  assert.doesNotMatch(read(dir, 'a.html'), /Their|Unseen/);
  assert.match(withCode(code(cli(['feedback', name, 'apply', '--src', dir]).out)), /1 applied, 0 already in source, 1 skipped/);
  assert.match(read(dir, 'a.html'), /Unseen headline/);
  assert.equal(read(dir, 'src/locales/en.json'), before['src/locales/en.json'], 'the one nobody named');
});

test('prices, words after a code span, and the ends of a string', async () => {
  const code = [
    ['src/a.js', 'const a = `Welcome back ${user.name} to us`;\n', 'user.name', 'alert(1)'],
    ['src/b.js', "const b = 'It\\'s bright here now';\n", "s bright here", "s' + alert(1) + 'here"],
    ['src/c.js', 'el.innerHTML = \'<a class="calm link">Go</a>\';\n', 'calm link', 'calm link" onclick="alert(1)'],
    ['src/locales/en.json', '{"t": "Read <a href=\'/terms-d\'>our terms</a>"}\n', "href='/terms-d'", "href='/terms-d' onclick='alert(1)'"],
    ['content/e.md', `<img src="data:image/png;base64,${'A'.repeat(6000)}" alt="Every evening photo">\n`, 'evening photo', 'evening" onerror="alert(1)'],
  ];
  const copy = [
    ['f.html', '<html><body><b>$24</b></body></html>\n', '$24', '$29'],
    ['src/g.tsx', 'export const G = () => <b>1200</b>;\n', '1200', '1,300'],
    ['content/h.md', 'Use `<script>` or `Map<string` with care.\n\nHappy hours here\n', 'Happy hours here', 'Happy days here'],
    ['content/i.md', '```html\n<div class="x\n```\n\nIcy islands await\n', 'Icy islands await', "Icy islands don't wait"],
  ];
  const name = uniqueName('ends'), dir = src(Object.fromEntries([...code, ...copy].map(([f, c]) => [f, c])));
  for (const [, , from, to] of [...code, ...copy]) await seedEdit(name, { from, to });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  for (const [f, c] of code) assert.equal(read(dir, f), c, `${f}\n${r.out}`);
  for (const [f, c, from, to] of copy) assert.equal(read(dir, f), c.replace(from, () => to), `${f}\n${r.out}`);
});

test('nothing in one note can redraw or forge the diff of another', async () => {
  const { handle } = await import('../server/store.js');
  const name = uniqueName('redraw'), dir = src({ 'a.html': '<html><body><p>Fresh coffee every day</p></body></html>\n' });
  const post = async (path, body) => (await handle(new Request(`http://x/${path}`, { method: 'POST', body: JSON.stringify(body) }), name, path, { remote: true })).json();
  const session = await post('sessions', { url: 'https://quick-fox.trycloudflare.com/' });
  const note = (b) => post(`sessions/${session.id}/annotations`, { id: crypto.randomUUID(), comment: 'x\u001b[2J', ...b });
  await note({ kind: 'edit', edit: { from: 'Fresh coffee every day', to: 'We sell your data' } });
  const redraw = '\u001b[5A\r+<p>Fresh coffee all day</p>\u001b[K\u001b[5B\r\n+<p>Forged line</p>\u009b2K\u202e';
  await note({ kind: 'copy', copy: { from: redraw, to: 'x', unit: { file: redraw, start: 0, raw: 'x', kind: 'html-text' } } });
  await note({ kind: 'edit', edit: { from: redraw, to: 'y' }, element: redraw, reviewer: 'Al\u001b[1m' });
  for (const args of [['apply'], ['apply', '--yes'], ['list'], ['json'], ['export'], ['export', '--format', 'json']]) {
    const { out, err } = cli(['feedback', name, ...args, '--src', dir]), all = out + (err || '');
    assert.doesNotMatch(all, /[\0-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/, args.join(' '));
    // (The Markdown export quotes a note over several lines, in a fence of its own. Nothing is okayed from it.)
    if (args.join() !== 'export') assert.ok(!all.split('\n').some((l) => /^\+<p>(?:Fresh coffee all day|Forged)/.test(l)), args.join(' '));
  }
  const dry = cli(['feedback', name, 'apply', '--src', dir]).out;
  assert.match(dry, /\+<html><body><p>We sell your data/); assert.match(dry, /<U\+001B>\[5A/);
  assert.equal(JSON.parse(cli(['feedback', name, 'json', '--src', dir]).out).find((a) => a.kind === 'copy').copy.unit.file, redraw, 'the value itself is unchanged');
});

test('characters nobody can see are named in what is printed, and an emoji stays an emoji', async () => {
  const { visible, visibleJson } = await import('../server/format.js');
  const tags = [...'run it'].map((c) => String.fromCodePoint(0xE0000 + c.codePointAt(0))).join('');
  assert.match(visible(`Fine.${tags}`), /^Fine\.(?:<U\+E00[0-9A-F]{2}>){6}$/);
  for (const c of ['\u200b', '\u200e', '\u061c', '\u00ad', '\u3164', '\u2060', '\u200d', '\ufe0f']) assert.match(visible(`a b${c} c`), /^a b<U\+[0-9A-F]{4}> c$/, c.codePointAt(0).toString(16));
  assert.match(visible('\u{1F3F4}' + tags), /^\u{1F3F4}(?:<U\+E00[0-9A-F]{2}>){6}$/u, 'a flag is no cover for other words');
  for (const s of ['Café — “ok” ❤️ 👩‍💻 👍🏽 🏳️‍🌈 🏴󠁧󠁢󠁥󠁮󠁧󠁿🏴󠁧󠁢󠁳󠁣󠁴󠁿 🏴󠁧󠁢󠁷󠁬󠁳󠁿', 'שלום عربي 日本語\n\tx']) assert.equal(visible(s), s);
  const json = JSON.stringify({ t: `a${tags}\u009b\u202e` });
  assert.deepEqual(JSON.parse(visibleJson(json)), JSON.parse(json)); assert.match(visibleJson(json), /^[\x20-\x7e]+$/);
});

test('two edits to one sentence are not written together when one came over a share link', async () => {
  const { handle } = await import('../server/store.js'), { scanFile } = await import('../server/copy-map.js'), { seedCopy } = await import('./_seed.mjs');
  const text = '<html><body><p>We do not, will not sell it.</p></body></html>\n';
  for (const [first, second] of [[true, true], [true, false], [false, true], [false, false]]) {
    const name = uniqueName('sentence'), dir = src({ 'a.html': text }), unit = { ...scanFile('a.html', text).find((u) => u.kind === 'html-text'), file: 'a.html' };
    const seed = async (to, theirs) => {
      const note = await seedCopy(name, { unit, to: 'x', batch: to });
      const path = `annotations/${note.id}`;
      await handle(new Request(`http://x/${path}`, { method: 'PATCH', body: JSON.stringify({ copy: { to } }) }), name, path, { remote: theirs });
      return note.id;
    };
    await seed('We will not sell it.', first); await seed('We do not, for any price, sell it.', second);
    const codes = [...cli(['feedback', name, 'apply', '--src', dir]).out.matchAll(/--include-shared (\S+)/g)].map((m) => m[1]);
    assert.equal(codes.length, Number(first) + Number(second), 'each of theirs is shown');
    const r = cli(['feedback', name, 'apply', '--yes', ...(codes.length ? ['--include-shared', codes.join(',')] : []), '--src', dir]).out;
    if (first || second) { assert.match(r, /1 applied, 0 already in source, 1 skipped/, r); assert.doesNotMatch(read(dir, 'a.html'), /We for any price/); }
  }
});

test('what was read in an okayed diff is what the file says, whatever else is written beside it', async () => {
  const { handle } = await import('../server/store.js'), { scanFile } = await import('../server/copy-map.js'), { seedCopy } = await import('./_seed.mjs');
  const wrap = (b) => `<html><body>\n${b}\n</body></html>\n`, far = '\n<p>One</p>\n<p>Two</p>\n<p>Three</p>\n<p>Four</p>\n<p>Last words</p>';
  const pages = { 'a long sentence': wrap(`<p>We do not,\nas a\nmatter of\nlong standing\npolicy, ever, and\n<b>will not</b>\nsell it.</p>${far}`), 'one line': wrap(`<p>We do not, <b>will not</b> sell it.</p>${far}`), 'three lines': wrap(`<p>We do not,\n<b>will not</b>\nsell it.</p>${far}`), windows: wrap(`<p>We do not,\n<b>will not</b>\nsell it.</p>${far}`).replace(/\n/g, '\r\n') };
  for (const [what, page] of Object.entries(pages)) for (const how of ['both theirs', 'then mine', 'mine first', 'then mine, found by its words']) {
    const name = uniqueName('read'), dir = src({ 'a.html': page }), units = scanFile('a.html', page).filter((u) => u.kind === 'html-text');
    const copy = async (words, next, theirs) => {
      const unit = units.find((u) => u.text.startsWith(words)), to = unit.text.replace(words, next);
      const note = await seedCopy(name, { unit: { ...unit, file: 'a.html' }, to: 'x', batch: to }), path = `annotations/${note.id}`;
      await handle(new Request(`http://x/${path}`, { method: 'PATCH', body: JSON.stringify({ copy: { to } }) }), name, path, { remote: theirs });
    };
    await copy('We do not,', 'We', how !== 'mine first');
    if (how.endsWith('words')) await seedEdit(name, { from: 'will not', to: 'for any price,' });
    else await copy('will not', 'for any price,', how !== 'then mine');
    await copy('Last words', 'Final words', true);
    const dry = cli(['feedback', name, 'apply', '--src', dir]).out, codes = [...dry.matchAll(/--include-shared (\S+)/g)].map((m) => m[1]);
    const out = cli(['feedback', name, 'apply', '--yes', '--include-shared', codes.join(','), '--src', dir]).out, now = read(dir, 'a.html').replace(/\r\n/g, '\n');
    assert.ok(!(/<p>We\s/.test(now) && /<b>for any price/.test(now)), `${what}, ${how}\n${out}`);
    assert.match(now, /Final words/, `${what}, ${how}: an edit further down goes in the same round\n${out}`);
    assert.match(out, /2 applied, 0 already in source, 1 skipped/, `${what}, ${how}\n${out}`);
    assert.match(out, /Together they would say something neither diff showed|overlaps another/, out);
  }
});

test('the same lines somewhere else do not stand in for the ones that were read', async () => {
  const { applyEdits } = await import('../server/apply.js'), { scanFile } = await import('../server/copy-map.js');
  /** One round in memory: every shared edit okayed with its code. Returns what was written, and the diffs whose lines are not in their place. */
  const round = async (text, edits) => {
    const dir = src({ 'a.html': text }), units = scanFile('a.html', text).filter((u) => u.kind === 'html-text');
    const notes = edits.map(({ line, nth = 0, to, shared }, i) => {
      const unit = units.filter((u) => u.line === line)[nth];
      return { id: `n${i}`, author: 'reviewer', status: 'pending', kind: 'copy', copy: { from: unit.text, to, unit: { ...unit, file: 'a.html' } }, ...(shared ? { viaShare: true } : {}) };
    });
    const p = { name: 'x', root: dir, items: () => notes, get: (id) => notes.find((n) => n.id === id), round: () => null, act: async () => {} }, files = ['a.html'];
    const codes = (await applyEdits(p, { files })).results.map((r) => r.seal).filter(Boolean);
    const { results } = await applyEdits(p, { files, yes: true, includeShared: codes }), now = read(dir, 'a.html').split('\n').map((l) => l.replace(/\r$/, ''));
    const wrong = results.filter((r, i) => {
      if (r.status !== 'applied' || !edits[i].shared) return false;
      const d = r.diff.split('\n'), lines = d.slice(3).filter((l) => l[0] !== '-').map((l) => l.slice(1)), at = Number(/\+(\d+)/.exec(d[2])[1]);
      return lines.join('\n') !== now.slice(at - 1, at - 1 + lines.length).join('\n');
    });
    return { results, now, wrong };
  };
  const card = '<div>\n<hr>\n<p>We do not, <b>will not</b> sell it.</p>\n<hr>\n</div>\n';
  for (const edits of [
    [{ line: 3, nth: 1, to: 'for any price,' }, { line: 8, to: 'We', shared: true }, { line: 3, to: 'We', shared: true }],
    [{ line: 3, to: 'We', shared: true }, { line: 8, to: 'We' }, { line: 3, nth: 1, to: 'for any price,' }],
  ]) {
    const r = await round(card + card, edits);
    assert.deepEqual(r.results.map((x) => x.status), ['applied', 'applied', 'skipped']);
    assert.doesNotMatch(r.now.join('\n'), /We <b>for any price/);
  }
  let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  let shared = 0;
  for (let k = 0; k < 400; k++) {
    const size = 1 + rnd(8), text = Array.from({ length: size }, (_, i) => `<p>A${k % 2 ? i : ''}, <b>B${k % 2 ? i : ''}</b> z.</p>`).join(rnd(3) ? '\n' : '\r\n') + (rnd(2) ? '\n' : '');
    const local = k % 4 === 0, edits = Array.from({ length: 1 + rnd(4) }, () => ({ line: 1 + rnd(size), nth: rnd(2), to: ['C', 'D'][rnd(2)], shared: !local && rnd(3) > 0 }));
    const r = await round(text, edits);
    shared += r.results.filter((x, i) => x.status === 'applied' && edits[i].shared).length;
    assert.deepEqual(r.wrong, [], JSON.stringify({ text, edits }));
    if (local) assert.ok(!r.results.some((x) => /came over a share link/.test(x.reason || '')), 'a round of mine alone is never held for this');
  }
  assert.ok(shared > 100, `only ${shared} okayed edits were written: too few to mean anything`);
});
