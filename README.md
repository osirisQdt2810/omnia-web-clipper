# Omnia Web Clipper

A **Chrome/Edge (Manifest V3) extension** that captures a **word or phrase plus its
sentence/context** from any web page and sends it to your running Anki via
[AnkiConnect](https://ankiweb.net/shared/info/2055492159) — where the
[Omnia](https://github.com/osirisQdt2810/omnia) add-on's **Smart Notes / integration gateway**
auto-generates the rest of the card. It is the browser sibling of the
[Omnia Desktop Clipper](https://github.com/osirisQdt2810/omnia-desktop-clipper) and speaks the
same AnkiConnect contract.

- **Double-click** a word (or **select** a phrase) on any page → a floating **"+"** appears.
- Click it → the word + the surrounding sentence are read from the page DOM and sent to Anki.
- Or **right-click a selection → "Send to Anki (Omnia)"** via the context menu.
- The note is tagged so Omnia **auto-generates** definition / example / TTS / image fields.

---

## Install (load unpacked)

1. Open **`chrome://extensions`** (or `edge://extensions`).
2. Turn on **Developer mode** (top-right).
3. **Load unpacked** → select this `omnia-web-clipper/` folder.
4. Pin the **Omnia Web Clipper** icon if you like (puzzle-piece menu → pin).

To build a distributable zip instead, run `./package.sh` — it writes an upload-ready zip for the
Chrome Web Store next to this folder. Chrome can't sideload a raw `.zip` by drag-and-drop;
to sideload, unzip it and use **Load unpacked** on the extracted folder.

> The extension needs no build step — it is plain MV3 JS/HTML.

### On each of your machines
Repeat the four steps above on every computer (the extension is per-browser-profile). Two ways to
avoid re-doing it by hand:
- **Chrome Sync** — sign into Chrome with the same Google account and an installed extension
  follows you; or
- **Publish once as an _Unlisted_ Chrome Web Store item** and open the install link on each machine.

An unpacked install gets a **random extension ID per machine**, so its `chrome-extension://<id>`
origin differs everywhere. If you whitelist the ID (the strict CORS option below) rather than `*`,
**pin the ID** with a manifest `"key"` so it is identical on every machine and you configure
AnkiConnect only once.

---

## AnkiConnect setup (required)

1. Install **AnkiConnect** in Anki (add-on code `2055492159`) and **restart Anki**.
2. Keep **Anki running** while you clip.
3. **Let AnkiConnect accept the extension's origin.** The desktop app works with no config because
   `urllib` sends **no `Origin` header**, and AnkiConnect allows origin-less requests. A browser
   always attaches `Origin: chrome-extension://<id>`, so AnkiConnect's `webCorsOriginList` gate
   applies. (The clipper calls AnkiConnect from its *service worker*, which — with the
   `host_permissions` this manifest declares — is exempt from *Chrome-side* CORS; the only gate left
   is AnkiConnect's own allowlist.) So you must change AnkiConnect config in **one** of two ways
   (**Tools → Add-ons → AnkiConnect → Config**, then restart Anki):

   - **Simplest, ID-free (recommended for local use):** allow any origin. AnkiConnect binds to
     `127.0.0.1` only, so a remote page still can't reach it.

     ```json
     { "webCorsOriginList": ["http://localhost", "*"] }
     ```

   - **Strict:** whitelist this one extension. You do *not* have to use the ID if you prefer `*`;
     the ID is only for pinning down exactly one extension:

     ```json
     { "webCorsOriginList": ["http://localhost", "chrome-extension://<YOUR_EXTENSION_ID>"] }
     ```

     Find `<YOUR_EXTENSION_ID>` on `chrome://extensions`. Note it **changes on every unpacked
     re-install** unless you pin it with a manifest `"key"`; for dev use, `*` avoids that churn.

   If the origin isn't allowed, the clipper shows an actionable error pointing here.
4. If you set an AnkiConnect **`apiKey`**, enter the same key in the extension **Options**.

---

## Options

Click the extension icon → **Options** (or right-click → Options). Everything is populated live
from AnkiConnect:

- **Enabled**, **Double-click "+"** and **Look up in Anki** — switch the whole clipper, the
  floating **+**, and the magnifier (with the wand and Translate) off on this browser.
- **Translate into** — the language the translate button gives you; Vietnamese by default.
- **AnkiConnect URL** — default `http://127.0.0.1:8765`.
- **API key** — only if your AnkiConnect config sets one.
- **Deck** — dropdown from `deckNames` (created if missing on add).
- **Note type** — dropdown from `modelNames`; changing it reloads the field list.
- **Allow duplicate notes** — on by default; off makes AnkiConnect refuse a note whose first field already exists.
- **Field mapping** — each captured value (`selection`, `sentence`, `context`, `context_full`,
  `url`, `pageTitle`) goes to one of the note type's fields, or is skipped. Map `selection` to
  Omnia's base field. If the first field is left empty, the selection auto-fills it so Anki never
  rejects an "empty" note.
- **Tags** — extra tags added to every note (comma-separated).
- **Auto-generate (Omnia)** — when on, tags the note `omnia-autogen` so the add-on's gateway
  generates the remaining fields. On by default.
- **Lookup service URL** — where Omnia's own loopback service listens; default
  `http://127.0.0.1:8766`. This is *not* AnkiConnect. Change it only when you changed the
  **Port** under **Connection service** on Omnia's **Clippers** page.

---

## Look up a word — and regenerate its fields

The pill next to the "+" is a **magnifier**: it asks Omnia what your collection already holds for
the word and shows it in a floating panel, without opening Anki. Everything the desktop clipper's
panel does, this one does:

- **A note switcher** — when more than one note matches, one small button per match; pressing one
  re-renders from the answer already in hand (no second request). The right note is not always the
  top hit.
- **Open in Anki** — reveals the shown note in Anki's card browser (`nid:<id>`, so it can never
  land on the wrong note).
- **Add to Anki** — offered on the "no card for this word yet" state, so the panel is never a dead
  end.
- **Regenerate** — a small ⟳ at the head of **every** field, plus one **Generate all** for the
  whole note. Fields with nothing in them are shown too (hollow, dashed) — a never-filled field is
  the one you most want to regenerate. Clicking spins in place and the value updates *in the panel
  you are looking at*.

A ⟳ that cannot act is dimmed rather than hidden, and it says why: no Smart Notes rule fills this
field, the rule is switched off, another field has to be generated first, and so on. When Smart Notes'
**"Regenerate from clippers"** option is off, every control is inert and says so — that is the one
switch that turns the whole feature on.

---

## Translate a selection

Select text and press the indigo **translate** button on the pill: a panel shows the translation, with
**Copy** under it. It opens in the language set as **Translate into** in Options; the picker at the
top of the panel translates the same text into another language, for that panel only. The button
shows only when the Omnia in Anki can translate and its switch is on.

---

## Which buttons show (Omnia's Clippers page)

Omnia decides which of this clipper's buttons appear. In Anki, open **Tools → Omnia → AI →
Features → Clippers**; the **Web clipper** panel has these switches:

- **🔍 Look words up** — the magnifier on the pill.
- **(+) New notes with Smart Notes** — the **+** on the pill (and **Add to Anki** in the lookup
  panel's "no card yet" state).
- **↻ Regenerate from the lookup panel** — the ⟳ buttons and **Generate all** in the lookup
  panel. It can only be on while the two switches above are on.
- **🪄 Fix a phrase** — the wand. A phrase you save from the correction panel goes to the deck and
  note type set under this switch.
- **Translate** — the translate button.

The clipper asks Omnia when a page loads, when the browser window comes back into focus, and at
most every 30 seconds as the pill opens. If Omnia is not running, or is older than these
switches, every button except Translate shows, as before. The extension's own **Look up in Anki**
toggle in Options still hides the magnifier, the wand and Translate on this browser.

---

## Usage

- **Double-click** a word → "+" appears near it → click to send just that word (with its sentence
  as context).
- **Select** a phrase → "+" appears → click to send the phrase (+ surrounding context).
- **Right-click a selection → "Send to Anki (Omnia)"** — same flow via the context menu.
- The extension **popup** (toolbar icon) shows status and a quick enable/disable toggle.

The selection goes into the field mapped to it (Omnia's **base field**); the sentence and context
go into the fields mapped to them.

---

## How the note flows into Omnia auto-generation (the tags)

The clipper tags each note with its **source tag `omnia-web-clipper`** plus **`omnia-autogen`**
(when Auto-generate is on):

```
["omnia-web-clipper", "omnia-autogen"]
```

The Omnia add-on ships a `web_clipper` integration keyed on that source tag. On Omnia's
**Clippers** page (**Tools → Omnia → AI → Features → Clippers**), tick the box under
**(+) New notes with Smart Notes** in the Web clipper's panel: it is off until you tick it. Smart
Notes then fills the card from the base word + context, for the note types it is set up for. (The
desktop clipper uses `omnia-desktop-clipper` with its own box.)

---

## Troubleshooting

- **"Failed to reach Anki" / CORS error** → Anki isn't running, or your extension origin is not in
  `webCorsOriginList` (see AnkiConnect setup). Restart Anki after editing its config.
- **"cannot create note because it is empty"** → the note type's first field wasn't mapped; the
  clipper auto-fills it with the word, but double-check the field map in Options.
- **No card fields generated** → tick the box under **(+) New notes with Smart Notes** in the Web
  clipper's panel on Omnia's **Clippers** page, and set Smart Notes up for that note type.
- **"+" doesn't appear** → the extension can't inject into some pages (e.g. `chrome://` pages, the
  Web Store, PDFs opened in the built-in viewer). Reload the page after installing/updating.
- **Regenerating says "Regenerate from clippers" is off** → turn that option on in Smart Notes'
  **⚙ Options → General**, then look the word up again.
- **Regenerating says Smart Notes is not available** → the Smart Notes plugin is off in **Tools →
  Omnia**, or Anki is busy with something else. Enable it and retry.
- **Regenerating says Omnia asked it to authenticate (401)** → the Omnia in Anki is older than
  this extension. Nothing authenticates `/generate` any more and there is no token to enter;
  update the add-on (**Tools → Add-ons → Check for Updates**).
- **Regenerating says Omnia refused the request (403)** → the add-on accepts `/generate` from an
  extension (any `chrome-extension://` origin, by scheme) but never from a web page, so a 403 here
  means the request did not come from this extension's service worker. Reload the extension on
  `chrome://extensions` and retry; if it persists, regenerate from Anki itself and open an issue.
  (Looking a word up is unaffected — the add-on does not gate reads on the header.)
- **The translate button is missing** → update Omnia, and turn **Translate** on in its **Clippers**
  page. It is also hidden while Anki is closed.
- **Regenerating gives up after 5 minutes** → the request is budgeted like the desktop clipper's.
  Omnia may well finish it anyway; look the word up again to see what the note holds.

---

## Files

```
omnia-web-clipper/
├── manifest.json            # MV3 manifest (must stay at the root; paths point into src/ + assets/)
├── src/
│   ├── options.html         # options page (Omnia's installer opens it by this exact path)
│   ├── popup.html           # toolbar popup (status + enable toggle)
│   ├── shared/              # loaded by the worker AND the pages: settings, AnkiConnect, reload handshake,
│   │                        #   translation languages (also loaded by the content script)
│   ├── background/          # the service worker
│   │   ├── worker.js        #   entry point: importScripts + wiring
│   │   ├── message_router.js, keep_alive.js
│   │   ├── capture/         #   addNote flow, right-click menu
│   │   ├── lifecycle/       #   re-injection, legacy cleanup, the worker's half of Reload
│   │   └── omnia/           #   the Omnia lookup service: endpoints, client, error wording
│   ├── pages/
│   │   ├── options/         #   options form + the page's half of Reload
│   │   └── popup/
│   └── content/             # the content script (a chain of classic scripts)
│       ├── content_script.js  # entry point, listed LAST in the manifest
│       ├── extension_context.js, clipper_flags.js
│       ├── capture/         #   selection -> capture payload, sending it
│       ├── ui/              #   pill, toast, panel shell + styles, escaping
│       ├── lookup/          #   the lookup panel; view/ (pure model + markup), media/
│       ├── correct/         #   the correction panel; view/ (pure)
│       └── translate/       #   the translation panel; view/ (pure)
├── assets/
│   └── icons/               # extension icons
├── tests/                   # plain Node + `assert` (no framework), mirroring src/; support/ holds fixtures
└── package.sh               # build a distributable zip
```

## Code layout

The extension is plain classic scripts: no bundler, no npm dependencies, no build step. The rules
the source follows:

- **One class per file, named after it.** `lookup_panel_model.js` holds `LookupPanelModel`.
  Classes own their state and behaviour; a file of loose helper functions is a class waiting to be
  named.
- **One namespace.** Every file attaches its class to the global `OmniaClipper` object
  (`OmniaClipper.LookupPanel`, …) and reads the classes it needs from it. That makes **load order
  part of the code**: a file must load after the files it reads. The order lives in three places,
  each listed by hand: `manifest.json` → `content_scripts` (the page), `importScripts(…)` in
  `src/background/worker.js` (the service worker, paths relative to that file), and the
  `<script>` tags of `options.html` / `popup.html`. Each entry point comes last.
- **At most seven files per folder.** Past that, split the folder into subfolders named after a
  responsibility (`capture/`, `lookup/`, `omnia/`), never a grab-bag (`utils/`, `helpers/`,
  `shared-stuff/`). Split **before** adding the eighth file.
- **Pure where it can be.** Everything under a `view/` folder, the text and URL logic, and the error
  wording touch no DOM and no `chrome.*`, so the tests run them in plain Node.
- **Tests mirror the tree.** `tests/<path>/<name>.test.js` tests `src/<path>/<name>.js`; shared
  fixtures live in `tests/support/`.

`tests/layout.test.js` enforces the folder size, the mirroring, and that every script on disk is
listed where it has to be loaded (and every listed script exists). Run every test with:

```
for f in $(find tests -name '*.test.js' | sort); do node "$f" || break; done
```
