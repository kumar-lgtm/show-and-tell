import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import * as THREE from 'three';
import { tree, cli, cleanup, CLI, STORE, uniqueName } from './_seed.mjs';
import { planSetup } from '../server/setup.js';
import { splitParts } from '../toolbar/three-parts.js';

const dirs = [];
const project = (files) => {
  const dir = tree(files);
  dirs.push(dir);
  return dir;
};
after(() => cleanup(...dirs));

test('setup plans without loading user config, recognizes frameworks and avoids double installation', () => {
  const dir = project({
    'package.json': JSON.stringify({ devDependencies: { vite: '8' }, dependencies: { three: '1', lenis: '1' } }),
    'vite.config.js': 'throw new Error("do not import this")',
    'index.html': '<head></head><canvas></canvas>',
  });
  const result = cli(['setup', dir, '--check']);
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /vite, three, lenis, canvas/);
  assert.equal(planSetup(dir).mode, 'vite');
  assert.equal(planSetup(dir, 'http://localhost:5173').mode, 'server');
  assert.equal(planSetup(project({ 'package.json': '{"dependencies":{"next":"15"}}' })).mode, 'server');
  assert.equal(planSetup(project({ 'index.html': '<h1>Hello</h1>' })).mode, 'static');
  assert.throws(() => planSetup(project({ 'index.html': '<!-- show-and-tell:start -->' })), /already has/);
  assert.throws(() => planSetup(project({})), /No index/);
  assert.equal(cli(['setup', dir, '--check', '--name', 'not ok']).code, 2);
});

test('setup from a relative path injects only into served HTML, before project modules, including subframes', { timeout: 20000 }, async (t) => {
  const html =
    '<!doctype html><head><script type="module" src="./demo.js"></script></head><iframe src="sub/child.html"></iframe>';
  const dir = project({ 'index.html': html, 'sub/child.html': '<head></head><canvas></canvas>', 'demo.js': '// demo' });
  const child = spawn(process.execPath, [CLI, 'setup', basename(dir), '--name', uniqueName('setup')], {
    cwd: dirname(dir),
    env: { ...process.env, SHOW_AND_TELL_STORE: STORE },
  });
  t.after(() => {
    if (child.exitCode == null) child.kill();
  });
  let output = '';
  const url = await new Promise((yes, no) => {
    child.stdout.on('data', (d) => {
      output += d;
      const found = output.match(/Review at\s+(http:\/\/\S+)\n/);
      if (found) yes(found[1]);
    });
    child.stderr.on('data', (d) => {
      output += d;
    });
    child.on('exit', () => no(new Error(output)));
  });
  const text = async (path) => (await fetch(new URL(path, url))).text();
  const page = await text('index.html');
  assert.match(page, /__SAT_THREE__/);
  assert.ok(page.indexOf('__SAT_THREE__') < page.indexOf('type="module"'));
  assert.match(await text('sub/child.html'), /parent\.__SAT_SETUP__/);
  assert.equal(await text('demo.js'), '// demo');
  const base = page.match(/http:\/\/127\.0\.0\.1:\d+(?=\/loader\.js)/)[0];
  const copy = await fetch(base + '/__ag/copy-map', { headers: { Origin: new URL(url).origin } });
  assert.equal(copy.status, 200);
  assert.equal((await copy.json()).root, realpathSync(dir));
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), html);
  const stopped = once(child, 'exit');
  child.kill('SIGTERM');
  await stopped;
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), html);
});

function merged(ids) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      ids.flatMap((_, i) => [i % 3, Number(i % 3 === 1), 0]),
      3,
    ),
  );
  geo.setAttribute('aPieceId', new THREE.Float32BufferAttribute(ids, 1));
  return new THREE.Mesh(geo, new THREE.ShaderMaterial());
}

test('separate part IDs on identical triangles, ignore malformed or unsupported geometry', () => {
  const mesh = merged([12, 12, 12, 33, 33, 33]);
  const pieces = splitParts(mesh);
  assert.equal(pieces.length, 2);
  assert.notEqual(pieces[0].id, pieces[1].id);
  assert.equal(pieces[0].id, splitParts(merged([33, 33, 33, 12, 12, 12]))[1].id);
  assert.equal(splitParts(merged([1, 1, 1, 1, 1, 1])), undefined);
  assert.equal(splitParts(merged([1, 1, 2, 2, 2, 2])), undefined);
  mesh.geometry.setIndex([0, 1, 2]);
  assert.equal(splitParts(mesh), undefined);
  assert.equal(splitParts(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())), undefined);
});
