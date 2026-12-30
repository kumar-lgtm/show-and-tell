import assert from 'node:assert/strict';

// Both offline generators emit a fixed shell with one style block, static
// controls, then one script. Check those boundaries before testing their bytes.
export function offlinePage(html) {
  let start = 0;
  const take = delimiter => {
    const end = html.indexOf(delimiter, start);
    assert.ok(end >= start, 'Missing ' + delimiter);
    assert.equal(html.lastIndexOf(delimiter), end, 'Expected a single ' + delimiter);
    const text = html.slice(start, end);
    start = end + delimiter.length;
    return text;
  };
  take('<style>');
  const style = take('</style>');
  take('<body>');
  const controls = take('<script>');
  const script = take('</script>');
  assert.equal(take('</body>').trim(), '');
  return { style, controls, script };
}
