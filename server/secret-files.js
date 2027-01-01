// Files that hold keys and passwords, by name. One list for everything that must
// leave them alone: an agent run (claude.js) and a revision checkpoint (revisions.js).
import { posix } from 'node:path';

const NAMES = ['.env', '.env.*', '.envrc', '.dev.vars*', '.npmrc', '.netrc', '.pgpass', '*.pem', '*.key', '*.p12', '*.pfx', '*.jks', '*.keystore',
  'id_rsa*', 'id_dsa*', 'id_ecdsa*', 'id_ed25519*', 'credentials', '*credentials*.json', '*service-account*.json', '*service_account*.json'];
/** As globs, for Claude Code's permission rules. */
export const SECRET_GLOBS = NAMES.map((n) => '**/' + n);
const RE = new RegExp(`^(?:${NAMES.map((n) => n.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')).join('|')})$`, 'i');
/** A template with no values in it is meant to be shared, and a public key is public. */
export const looksSecret = (path) => { const name = posix.basename(path); return RE.test(name) && !/^\.env\.(?:example|sample|template)$|\.pub$/i.test(name); };
