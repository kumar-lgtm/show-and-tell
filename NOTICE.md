# Third-party notices

## This source distribution

The [MIT licence](LICENSE) covers Show and tell’s code, documentation and
brand artwork. The fonts retain the terms below. The [engine notes](docs/engine-origin.md)
describe the browser build, its origins and how to check the source.

The browser toolbar uses local JavaScript modules. The optional React
adapter uses the host application’s React installation.

## Fonts

`server/fonts/` holds three typefaces, served to the toolbar by the review
server, each under the SIL Open Font License 1.1 (https://openfontlicense.org):

- **DM Sans** (`dm-sans.woff2`), Copyright 2014 The DM Sans Project Authors.
- **DM Mono** (`dm-mono.woff2`), Copyright 2020 The DM Mono Project Authors.
- **Bricolage Grotesque** (`bricolage-grotesque.woff2`), Copyright 2022 The
  Bricolage Grotesque Project Authors.

They are the Latin subsets published by Fontsource, unmodified. The licence text travels with them as `OFL.txt` in each fonts folder. `docs/assets/fonts/` holds
copies of the same three files for the demo page (`docs/index.html`). In the page
they are declared under the family names "ST Sans", "ST Mono" and "ST Display"
so nothing on the page under review can pick them up by accident.

## Media outside the source distribution

The older explainer film and its separately licensed soundtrack are excluded
from the source and runtime packages. The voice test fixture in the source archive
is synthetic speech.
