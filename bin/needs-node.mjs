// node:sqlite works without a flag from 22.13. Said before anything loads it,
// and for --help too, so the first command says what is wrong.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Show and tell needs Node 22.13 or newer. This is Node ${process.versions.node}.`);
  process.exit(1);
}
