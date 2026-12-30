// Settings' "MCP and webhooks" page never shows a webhook's secret, and the panel stays on screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { describeLinks, pageLinks, redactUrl } from '../toolbar/native/settings-links.js';
import { placeSettings } from '../toolbar/native/settings.js';

test('a webhook address is shown without anything that could be a key', () => {
  assert.equal(redactUrl('https://hooks.example.com/services/T0/B0/s3cret'), 'https://….example.com/…');
  assert.equal(redactUrl('https://user:s3cret@example.com/?key=s3cret#s3cret'), 'https://example.com/…');
  assert.equal(redactUrl('https://s3cret.m.example.net'), 'https://….example.net');
  assert.equal(redactUrl('http://127.0.0.1:4100/hook'), 'http://127.0.0.1:4100/…');
  assert.equal(redactUrl('/s3cret', 'http://localhost:3000/'), 'http://localhost:3000/…');
  for (const bad of ['http://[s3cret', 'data:text/plain,s3cret']) assert.doesNotMatch(redactUrl(bad), /s3cret/);
  assert.doesNotMatch(JSON.stringify(describeLinks({ webhookUrl: 'https://s3cret.a.example.com/s3cret?s3cret' })), /s3cret/);
});

test('the page says what is configured, and only that', () => {
  const off = describeLinks(pageLinks({ __SAT_PROJECT__: 'my-app' }));
  assert.deepEqual([off.on, off.address, off.command], [false, 'Not set', 'show-and-tell mcp --project my-app']);
  const on = describeLinks(pageLinks({ __SAT_CONFIG__: { webhookUrl: 'https://example.com/x' } }));
  assert.deepEqual([on.on, on.address, on.command], [true, 'https://example.com/…', 'show-and-tell mcp --project <project>']);
  assert.match(describeLinks(pageLinks({ __SAT_PROJECT__: 'a; rm -rf' })).command, /<project>$/);
});

test('the panel fits beside the bar on a short window, a phone and a bar dragged to the top left', () => {
  const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });
  for (const [width, height, bar, touch] of [[800, 356, rect(400, 298, 380, 38), false], [390, 844, rect(20, 772, 350, 52), true], [800, 356, rect(12, 12, 200, 38), false], [844, 390, rect(500, 326, 324, 44), true]]) {
    const at = placeSettings({ bar, shell: bar, width, height, touch });
    const left = bar.left + at.left, edge = at.under ? bar.top + at.offset : bar.bottom - at.offset;
    assert.ok(left >= 12 && left + at.width <= width - 12, `${width}: ${left} + ${at.width}`);
    assert.ok(at.under ? edge >= bar.bottom && edge + at.maxHeight <= height - 12 : edge <= bar.top && edge - at.maxHeight >= 12, `${width}x${height}`);
    assert.ok(at.maxHeight >= 200, String(at.maxHeight));
    if (touch) assert.ok(at.maxHeight <= height * 0.55);
  }
});
