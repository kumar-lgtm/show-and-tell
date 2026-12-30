// Shared by review tabs and CLI/MCP. Fragments and query strings often hold
// transient state. Split sessions on them only when the host opts in.
export function routeOf(url, { routeKey, routeHash } = {}, session = false) {
  const keys = Array.isArray(routeKey) ? routeKey : routeKey ? [routeKey] : [];
  const selected = new URLSearchParams();
  for (const name of keys) {
    if (url.searchParams.has(name)) selected.set(name, url.searchParams.get(name));
  }
  const query = routeKey === 'search' ? url.search : selected.size ? '?' + selected : '';
  // An empty fragment marker in the wire key tells the store to compare
  // fragments even when returning from #slide-1 to the unfragmented URL.
  const hash = routeHash === true ? url.hash || (session ? '#' : '') : '';
  return url.pathname + query + hash;
}
