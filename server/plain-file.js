// Reading a file that something else could swap while we look at it. The path
// is opened once, and everything after that (is it a file, how big, its bytes)
// is asked of the open file, never of the path again.
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

// Not through a link at the end of the path, and never waiting on a pipe with
// no writer. Windows has neither flag.
const FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const refuse = (code, message) => Object.assign(new Error(message), { code });

/** Opens a regular file: `{ fd, stat }`, and the caller closes `fd`. Throws for a link, a folder or anything else. */
export function openPlainFile(path) {
  const fd = openSync(path, FLAGS);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw refuse('ENOTFILE', 'Not a regular file');
    return { fd, stat };
  } catch (e) { closeSync(fd); throw e; }
}

/** The bytes of a regular file, or a throw: also when there are more than `max`. */
export function readPlainFile(path, { max = Infinity } = {}) {
  const { fd, stat } = openPlainFile(path);
  try {
    if (stat.size > max) throw refuse('EFBIG', 'File too large');
    const bytes = readFileSync(fd);
    if (bytes.length > max) throw refuse('EFBIG', 'File too large'); // it grew after it was opened
    return bytes;
  } finally { closeSync(fd); }
}

/** Compare with the canonical root fixed at startup, even after a rebuild replaces the directory. */
export function realPathInside(root, path) {
  const file = realpathSync(join(root, path)), inside = relative(root, file);
  return inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside) ? null : file;
}
