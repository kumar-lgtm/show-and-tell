import { readConfig } from "../page-key.js";

/** What the "MCP and webhooks" page says: read from the page's own configuration, never sent or stored. */
const NAME = /^[\w.-]+$/;

/** The loader's configuration, as entry.jsx reads it. */
export function pageLinks(win = globalThis) {
  const config = readConfig(win);
  const name = config.name || win.__SAT_PROJECT__;
  return { webhookUrl: config.webhookUrl, project: typeof name === 'string' && NAME.test(name) ? name : '' };
}

/**
 * Enough of an address to recognise it, none of what makes it a secret. Hook
 * services put the key in the path, the query, the sign-in part or the first
 * labels of the host, so only the last two labels of the host are shown.
 */
export function redactUrl(raw, base) {
  let u; try { u = new URL(raw, base); } catch { return 'Set, but not a valid address'; }
  if (!/^https?:$/.test(u.protocol)) return 'Set, but not a web address';
  const labels = u.hostname.split('.'), plain = labels.length < 3 || /^[\d.]+$/.test(u.hostname);
  const host = (plain ? u.hostname : '….' + labels.slice(-2).join('.')) + (u.port ? ':' + u.port : '');
  return `${u.protocol}//${host}${u.pathname !== '/' || u.search || u.hash ? '/…' : ''}`;
}

export function describeLinks({ webhookUrl, project } = {}, base) {
  const on = !!webhookUrl;
  return {
    command: `show-and-tell mcp --project ${project || '<project>'}`,
    on, address: on ? redactUrl(webhookUrl, base) : 'Not set',
    webhook: on
      ? 'Notes added, changed, deleted or cleared in this browser are also posted to this address, with the page’s URL. Delivery is not confirmed here.'
      : 'Off. Nothing is posted to another service from here.',
    managed: on
      ? 'Part of the address is hidden because it can hold a key. Change or remove it as webhookUrl in the project’s toolbar configuration, then reload.'
      : 'To turn it on, set webhookUrl in the project’s toolbar configuration, then reload.',
  };
}
