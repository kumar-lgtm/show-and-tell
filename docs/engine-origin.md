# Where the annotation engine comes from

The [MIT licence](../LICENSE) covers Show and tell’s own work.
The [third-party notices](../NOTICE.md) include the font licences.

## Implementation

- The entry point is `toolbar/entry.jsx`. The DOM picker, composer, outlines,
  markers, shortcuts, settings, note cache, output and delivery use local
  browser modules. The page supplies no annotation library.
- `toolbar/arrange.js`, `arrange-blank.js` and `arrange-drafts.js` implement
  geometry, page sketches and recovery. The server stores and describes
  proposals alongside the other review notes.
- The toolbar uses local styles, inline geometry and Show and tell’s own
  brand artwork. Panel styles live in `toolbar/native/panel-styles.js`.
- Existing Show and tell tools carry forward text editing, voice, Tweak,
  agent activity, critique, media, games, Studio and the local notes API.
  Loaders use `__SAT_CONFIG__`, the toolbar uses `data-sat-toolbar`, and
  internal events use the `show-and-tell:` prefix.
- The React adapter uses the host application’s React installation.
  The toolbar runs without a framework. The shared store uses the
  `show-and-tell-` prefix. Local reviewer state stays in the browser.

## Checking the distribution

Use a clean checkout or unpack the source archive. Use Node 24, pnpm
11.24.0 and the committed lockfile. Save the included browser file before
rebuilding and compare it byte for byte.

```sh
pnpm install --frozen-lockfile
before=$(mktemp)
cp dist/show-and-tell.js "$before"
pnpm build
cmp "$before" dist/show-and-tell.js
pnpm test
pnpm pack
```

The build restricts browser inputs to local toolbar and server files. The
verifier checks the manifest, lockfile, required modules, obsolete selectors
and exact output. The browser suite is described in the
[engine guide](annotation-engine.md). To try a packaged build, extract the
tarball and run `node scripts/prototype.mjs` in its package directory.

Source archives include editable modules, tests and a prebuilt browser
script. Runtime tarballs contain the browser script and runtime files.
The private package flag prevents an accidental npm publish. It does not
change the licence.

For upgrade instructions, see [Upgrading](../README.md#upgrading).
