# Gotchas

- **Toolbar shows "offline":** the review server isn't running, or its `--port` doesn't match the installed line.
- **403 from the review server:** the page's origin isn't the `--origin` you passed. `localhost` and `127.0.0.1` both count.
- **Ports:** 55930 is the review server, and is often taken by another project's (check `st servers`). 55940 is `share`, and 55945 the voice bridge.
- **Panels and the page:**
  - On a wide screen, panels float over the page and never push it around. A panel moves aside, or narrows, rather than cover the element the reviewer is working on.
  - On a phone, panels are bottom sheets that leave room to scroll past them.
  - If the app has its own fixed header or footer, mark it with `data-show-and-tell-reserve="top|bottom"` so the toolbar stays clear of it.
- **Corner widgets:** the toolbar starts collapsed in the bottom-right, and lifts itself clear of fixed corner widgets (chat bubbles, subscribe buttons) until the reviewer drags it.
- **Device mode:** a browser's device toolbar is fine. The bar stays on screen and in its corner as the width changes.
- **Microphone access needs a secure context.** `localhost` and `127.0.0.1` count; a LAN IP doesn't. Use `share --tunnel` for another device.
- **Kit tests:** `cd "$KIT" && pnpm test` and `pnpm test:browser`. The browser tests need Chromium, and both bind local ports, so they need the port restriction lifted.
- **Automated browsers:** a browser driven by automation (`navigator.webdriver`) hides the toolbar unless the URL has `?show-and-tell=1`.
- **Repeated components:** when a note's selector matches several elements (cards from one component), the note has a `which` row (`2nd of 3 that match this selector, in “Team”`): change that one, not the shared rule, unless they asked for all. Check and `--shot` pick the one whose words and position match the note. Two identical cards at the same place on the page can still be confused: look at the picture before resolving, and use `--shot-file` with your own screenshot if it outlines the wrong one.
- **Export after a resolved round:** `export` lists open notes; add `--all` for a finished round.
