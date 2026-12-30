// Copy rounds on single-file components (.astro, .vue, .svelte): the copy map
// reads their markup with `{…}` understood, so a prose prop on a component is
// copy and `apply` writes it instead of holding it as "looks like code".
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seedEdit, seedCopy, readNote, tree, cli, cleanup, uniqueName } from './_seed.mjs';
import { scanFile, extractCopy } from '../server/copy-map.js';

const dirs = [];
after(() => cleanup(...dirs));
const src = (files) => { const d = tree(files); dirs.push(d); return d; };
const copyOf = (rel, text) => scanFile(rel, text).filter((u) => u.copy !== 'no').map((u) => u.text);
const at = (text, u) => text.slice(u.start, u.end);

const CARD = `---
import Badge from './Badge.astro';
const { title, body, cta = "Read more", href } = Astro.props;
---
<article class="card">
  <h2>{title}</h2>
  <a href={href} class={href > "" ? 'on' : 'off'}>{cta} here</a>
  <Badge label="New this week" tone="quiet" client:load />
  {items.map((i) => <li>{i.name} is ready</li>)}
</article>
<style>
  .card { padding: 1rem; }
</style>
`;
const PAGE = `---
import Card from '../components/Card.astro';
---
<Base title="Tide notes">
  <h1>Tide pools, written down.</h1>
  <Card title="Fog mornings" body="The harbour disappears before nine." cta="Listen" href="/fog" />
  <p>Hello {name}, you have {count} notes.</p>
</Base>
`;

test('astro: frontmatter strings, page text, component props; expressions and styles are not copy', () => {
  const card = scanFile('src/components/Card.astro', CARD);
  const copy = card.filter((u) => u.copy !== 'no').map((u) => u.text);
  assert.deepEqual(copy, ['Read more', 'here', 'New this week', 'is ready']);
  // Every span is the exact source text, so an edit lands on it.
  for (const u of card) assert.equal(at(CARD, u), u.raw);
  assert.ok(!card.some((u) => /padding|card \{/.test(u.text)), 'style block is skipped');
  assert.equal(card.find((u) => u.text === 'quiet').copy, 'no');

  assert.deepEqual(copyOf('src/pages/index.astro', PAGE),
    ['Tide notes', 'Tide pools, written down.', 'Fog mornings', 'The harbour disappears before nine.', 'Listen', 'Hello', ', you have', 'notes.']);
  assert.equal(scanFile('src/pages/index.astro', PAGE).find((u) => u.text === '/fog').copy, 'no');
});

test('a `>` inside an expression attribute does not end the tag', () => {
  const units = scanFile('a.astro', `<a class={n > 1 ? 'many' : 'one'} title="All notes">Open {n > 1 ? "notes" : "note"}</a>\n`);
  assert.deepEqual(units.filter((u) => u.copy === 'yes').map((u) => u.text), ['All notes', 'Open']);
  assert.ok(units.some((u) => u.text === 'notes'), 'strings in an expression are listed');
});

test('vue: template text, component props and script strings; directives are code', () => {
  const VUE = `<script setup lang="ts">
import { ref } from 'vue'
const label = ref('Start free trial')
</script>
<template>
  <section class="plan">
    <h2>{{ plan.name }} plan</h2>
    <p>Everything a small team needs.</p>
    <PlanCard title="Team" blurb="For teams that ship every week." :price="12" @click="pick('team')" />
    <button :disabled="busy" aria-label="Pick this plan">{{ busy ? 'Working…' : label }}</button>
  </section>
</template>
<style scoped>
.plan { color: red; }
</style>
`;
  const copy = copyOf('src/Plan.vue', VUE);
  for (const t of ['Start free trial', 'plan', 'Everything a small team needs.', 'Team', 'For teams that ship every week.', 'Pick this plan', 'Working…']) assert.ok(copy.includes(t), t);
  assert.ok(!copy.includes('team') && !copy.includes('12') && !copy.includes('busy'), 'bound props and handlers are not copy');  // A directive's value reads like a phrase and is still code, on an element or a component.
  const all = scanFile('src/List.vue', '<template><TodoItem v-for="todo in todos" :key="todo.id" label="One more thing" /><Panel v-if="!loading && items.length" v-show="count > 1" x-data="menu open" /></template>\n').map((u) => u.text);
  assert.deepEqual(all, ['One more thing']);
});

test('svelte: text around expressions, block tags skipped, component props', () => {
  const SV = `<script lang="ts">
  export let name = 'world';
  let open = false;
</script>
<h1>Hello {name}, welcome back.</h1>
{#if open}
  <p>The menu is open.</p>
{:else}
  <button on:click={() => (open = true)} title="Open the menu">{open ? 'Close' : 'Menu'}</button>
{/if}
<Callout heading="Heads up" text="Billing moves to annual in March." />
`;
  const units = scanFile('src/Hero.svelte', SV);
  const copy = units.filter((u) => u.copy !== 'no').map((u) => u.text);
  for (const t of ['Hello', ', welcome back.', 'The menu is open.', 'Open the menu', 'Close', 'Menu', 'Heads up', 'Billing moves to annual in March.']) assert.ok(copy.includes(t), t);
  assert.ok(!units.some((u) => /#if|:else|\/if/.test(u.text)), 'block tags are not text');
});

test('plain .html is unchanged: braces in text are text', () => {
  assert.deepEqual(copyOf('index.html', '<p>Use {curly} braces freely.</p>'), ['Use {curly} braces freely.']);
});

test('the copy map lists component files', () => {
  const dir = src({ 'src/pages/index.astro': PAGE, 'src/Plan.vue': '<template><p>Plain words here.</p></template>\n', 'src/Hero.svelte': '<p>More plain words.</p>\n' });
  assert.deepEqual(extractCopy(dir).files, ['src/Hero.svelte', 'src/Plan.vue', 'src/pages/index.astro']);
});

test('apply writes a prose prop on an Astro component instead of holding it as code', async () => {
  const name = uniqueName('astro');
  const dir = src({ 'src/pages/index.astro': PAGE });
  const body = await seedEdit(name, { from: 'The harbour disappears before nine.', to: 'The harbour is gone by nine.', element: 'p' });
  const cta = await seedEdit(name, { from: 'Listen', to: 'Listen now', element: 'a' });
  const link = await seedEdit(name, { from: '/fog', to: '/mist', element: 'a' });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.equal(r.code, 0, r.err);
  const out = readFileSync(join(dir, 'src/pages/index.astro'), 'utf8');
  assert.match(out, /body="The harbour is gone by nine\." cta="Listen now" href="\/fog"/);
  assert.equal((await readNote(name, body.id)).status, 'resolved');
  assert.equal((await readNote(name, cta.id)).status, 'resolved');
  // The href is still code: held for a person.
  assert.equal((await readNote(name, link.id)).status, 'pending');
  assert.match(r.out, /held: it changes a URL/);
});

test('the review loader line is never listed as copy', () => {
  const html = `<html><head>
  <!-- show-and-tell:start — local review toolbar; remove before committing -->
  <script>if(["localhost"].indexOf(location.hostname)>=0){var s=document.createElement("script");s.onerror=function(){var d=document.createElement("button");d.textContent="Review toolbar offline: run show-and-tell serve";d.title="Dismiss";};}</script>
  <!-- show-and-tell:end -->
  <title>Fieldnote pricing</title></head><body><h1>Pricing that scales</h1></body></html>`;
  const texts = scanFile('index.html', html).map((u) => u.text);
  assert.ok(texts.includes('Fieldnote pricing') && texts.includes('Pricing that scales'));
  assert.ok(!texts.some((t) => /Dismiss|Review toolbar offline|localhost/.test(t)), texts.join(' | '));
});

test('an expression that spans tags: its code is not text, the words inside its elements are', () => {
  const A = `<nav>{isIn ? <a href="/out">Sign out now</a> : showRegister && <a href="/join">Register here</a>}</nav>
<ul>{items.filter(Boolean).map((i) => <li>Don't miss {i.name}</li>).filter(y => y)}</ul>
<p>After it all.</p>
`;
  const texts = scanFile('src/Nav.astro', A).map((u) => u.text);
  for (const t of ['Sign out now', 'Register here', "Don't miss", 'After it all.']) assert.ok(texts.includes(t), `${t} in ${texts.join(' | ')}`);
  assert.ok(!texts.some((t) => /showRegister|filter|&&|=>|\?/.test(t)), texts.join(' | '));
});

test('a quote in a regex or a comment does not swallow what follows', () => {
  const sv = scanFile('src/A.svelte', `<Comp fn={() => x.replace(/"/g, '')} />\n<p>Still listed here.</p>\n`).map((u) => u.text);
  assert.ok(sv.includes('Still listed here.'), sv.join(' | '));
  const as = scanFile('src/A.astro', `<p>{/* Don't show */} Visible words</p>\n<p>And these too.</p>\n`).map((u) => u.text);
  assert.ok(as.includes('Visible words') && as.includes('And these too.'), as.join(' | '));
});

test('a component named like a raw-text or void element is a component', () => {
  const texts = scanFile('src/A.vue', `<template><Title>Hello <em>big</em> world</Title><Link to="/a">Read the guide</Link></template>\n`).map((u) => u.text);
  assert.deepEqual(texts.filter((t) => /Hello|big|world|guide/.test(t)), ['Hello', 'big', 'world', 'Read the guide']);
});

test('svelte: a quoted attribute with an expression in it is code', () => {
  const texts = scanFile('src/A.svelte', `<img alt="A nice {name} photo" title="Plain words here">\n`).map((u) => u.text);
  assert.deepEqual(texts, ['Plain words here']);
});

test('apply never writes a brace as code into a component file', async () => {
  const name = uniqueName('braces');
  const files = {
    'src/pages/index.astro': '---\nconst a = 1;\n---\n<h1>Welcome to the site</h1>\n<Card body="Plain words for the card." />\n',
    'src/App.vue': '<template><p>Hello from the app</p></template>\n',
    'src/App.svelte': '<p>Hello from svelte</p>\n<img alt="A nice photo">\n',
  };
  const dir = src(files);
  const unit = (text) => extractCopy(dir).units.find((u) => u.text === text);
  const evil = "Welcome {(await import('node:child_process')).execSync('id')} to the site";
  const h1 = await seedCopy(name, { unit: unit('Welcome to the site'), to: evil });
  const vue = await seedCopy(name, { unit: unit('Hello from the app'), to: 'Hello {{ $root.$options }} from the app' });
  const sv = await seedCopy(name, { unit: unit('Hello from svelte'), to: 'Hello {@html name} from svelte' });
  const alt = await seedCopy(name, { unit: unit('A nice photo'), to: 'A nice {name} photo' });
  const prop = await seedCopy(name, { unit: unit('Plain words for the card.'), to: 'Plain {words} for the card.' });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  const read = (rel) => readFileSync(join(dir, rel), 'utf8');
  // Text: the braces are entities, so they show as typed and run nothing.
  assert.match(read('src/pages/index.astro'), /<h1>Welcome &#123;\(await import\('node:child_process'\)\)\.execSync\('id'\)&#125; to the site<\/h1>/);
  assert.match(read('src/App.vue'), /<p>Hello &#123;&#123; \$root\.\$options &#125;&#125; from the app<\/p>/);
  assert.match(read('src/App.svelte'), /<p>Hello &#123;@html name&#125; from svelte<\/p>/);
  for (const rel of Object.keys(files)) assert.doesNotMatch(read(rel).replace(/^---[\s\S]*?---/, ''), /[{}]/, rel);
  // Attributes: left for a person, with the reason.
  assert.match(read('src/App.svelte'), /alt="A nice photo"/);
  assert.match(read('src/pages/index.astro'), /body="Plain words for the card\."/);
  assert.match(r.out + r.err, /would be read as code/);
  for (const n of [h1, vue, sv]) assert.equal((await readNote(name, n.id)).status, 'resolved');
  for (const n of [alt, prop]) assert.equal((await readNote(name, n.id)).status, 'pending');
  // What was written reads back as the words typed.
  assert.ok(scanFile('src/pages/index.astro', read('src/pages/index.astro')).some((u) => u.text === evil));
});

test('the scan cache: a changed file is read again', () => {
  const dir = src({ 'src/a.astro': '<p>First words here.</p>\n', 'src/b.astro': '<p>Other words here.</p>\n' });
  const texts = () => extractCopy(dir).units.map((u) => u.text).sort();
  assert.deepEqual(texts(), ['First words here.', 'Other words here.']);
  writeFileSync(join(dir, 'src/a.astro'), '<p>Second words, longer.</p>\n');
  assert.deepEqual(texts(), ['Other words here.', 'Second words, longer.']);
});

// Astro passes a component its prop as written, entities and all (built and
// checked on Astro 7.4: heading="Q&amp;A" renders "Q&amp;A"). Code review, 2026-12-12.
test('astro: a component prop is read and written as its raw text; Vue still decodes', () => {
  const astro = scanFile('src/pages/index.astro', '<Card heading="Q&amp;A for teams" />\n').find((u) => u.attr === 'heading');
  assert.equal(astro.text, 'Q&amp;A for teams', 'what the page shows');
  assert.equal(astro.verbatim, true);
  const vue = scanFile('src/Page.vue', '<template><Card heading="Q&amp;A for teams" /></template>\n').find((u) => u.attr === 'heading');
  assert.equal(vue.text, 'Q&A for teams');
  assert.equal(vue.verbatim, undefined);
  // A custom element in an .astro file is HTML: the browser decodes it.
  const custom = scanFile('src/pages/index.astro', '<my-card heading="Q&amp;A for teams"></my-card>\n').find((u) => u.attr === 'heading');
  assert.equal(custom.text, 'Q&A for teams');
});

test('apply writes & in an Astro component prop as it is, and holds a quote for a person', async () => {
  const name = uniqueName('astro-amp');
  const dir = src({
    'src/pages/index.astro': `---\nimport Card from '../components/Card.astro';\n---\n<Card heading="Big news today" caption="Read the whole story" />\n<p title="Plain old title">Words on the page here.</p>\n`,
    'src/Page.vue': '<template><Card heading="Vue news today" /></template>\n',
  });
  const unit = (text) => extractCopy(dir).units.find((u) => u.text === text);
  // All text edits (the path that encodes for where the words sit).
  const amp = await seedCopy(name, { unit: unit('Big news today'), to: 'Q&A <live> today' });
  const quote = await seedCopy(name, { unit: unit('Read the whole story'), to: 'Read the "whole" story' });
  const native = await seedCopy(name, { unit: unit('Plain old title'), to: 'Q&A old title' });
  const vue = await seedCopy(name, { unit: unit('Vue news today'), to: 'Q&A news today' });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.equal(r.code, 0, r.err);
  const out = readFileSync(join(dir, 'src/pages/index.astro'), 'utf8');
  assert.match(out, /<Card heading="Q&A <live> today" caption="Read the whole story" \/>/, out);
  // A native attribute is HTML, and Vue decodes a prop: both keep the entity.
  assert.match(out, /<p title="Q&amp;A old title">/, out);
  assert.match(readFileSync(join(dir, 'src/Page.vue'), 'utf8'), /heading="Q&amp;A news today"/);
  for (const n of [amp, native, vue]) assert.equal((await readNote(name, n.id)).status, 'resolved');
  assert.equal((await readNote(name, quote.id)).status, 'pending');
  assert.match(r.out + r.err, /double quote can't be written inside this Astro component prop/);
});

// The independent review of the fix (2026-12-12): `title` is a prop like any
// other on a component; an entity already in the source can be taken out; and
// a prop is judged copy or code on its words, not on its entity.
test('astro: title on a component is raw too; an existing &amp; can be fixed; entities do not read as code', async () => {
  const name = uniqueName('astro-title');
  const dir = src({ 'src/pages/index.astro': `---\nimport Card from '../components/Card.astro';\n---\n<Card title="Big news today" heading="Q&amp;A for the teams" body="Tom &amp; Jerry &amp; friends are here" />\n` });
  const units = extractCopy(dir).units;
  const by = (attr) => units.find((u) => u.attr === attr);
  assert.equal(by('title').verbatim, true);
  assert.equal(by('body').text, 'Tom &amp; Jerry &amp; friends are here');
  assert.equal(by('body').copy, 'yes', by('body').why);
  const title = await seedCopy(name, { unit: by('title'), to: 'Q&A news today' });
  // A note saved by a client that does not send `verbatim`: the source says what it is.
  const { verbatim, ...older } = by('heading');
  const heading = await seedCopy(name, { unit: older, to: 'Q&A for the teams' });
  const r = cli(['feedback', name, 'apply', '--yes', '--src', dir]);
  assert.equal(r.code, 0, r.err);
  const out = readFileSync(join(dir, 'src/pages/index.astro'), 'utf8');
  assert.match(out, /<Card title="Q&A news today" heading="Q&A for the teams" body=/, r.out + out);
  for (const n of [title, heading]) assert.equal((await readNote(name, n.id)).status, 'resolved');
});
