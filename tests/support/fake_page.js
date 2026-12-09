/**
 * @fileoverview A fake page for the content script: the smallest DOM and `chrome` it runs
 * against, the loader that runs it, and the fixtures and gestures the content tests share.
 *
 * Not a test file (CI runs `*.test.js` only); required by the tests under tests/content/ that
 * drive the real content script end to end. Plain Node, no framework.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const CONTENT_SCRIPTS = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')
).content_scripts[0].js;
const PANEL_ID = 'omnia-clipper-lookup-panel';
const CORRECT_PANEL_ID = 'omnia-clipper-correct-panel';
const TOOLTIP_ID = 'omnia-clipper-tooltip';

// -- the smallest DOM the content script can run against -------------------------------------

/** One element: enough of the surface the content script touches, and nothing more. */
class FakeElement {
  /** @param {string} tag The tag name. */
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.style = {};
    this.dataset = {};
    this.children = [];
    this.parentElement = null;
    this.textContent = '';
    this.title = '';
    this.id = '';
    this.disabled = false;
    this.shadowRoot = null;
    this.isConnected = false;
    // Enough of a classList for code that marks a control as having succeeded. A Set rather
    // than a string, because `toggle(name, force)` is what the code calls and re-implementing
    // its two-argument form over a string is how a harness starts lying.
    this._classes = new Set();
    this.classList = {
      add: (name) => this._classes.add(name),
      remove: (name) => this._classes.delete(name),
      contains: (name) => this._classes.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !this._classes.has(name) : !!force;
        if (on) {
          this._classes.add(name);
        } else {
          this._classes.delete(name);
        }
        return on;
      },
    };
    this._listeners = {};
  }

  setAttribute(name, value) {
    if (name === 'id') {
      this.id = String(value);
    }
  }

  appendChild(child) {
    this.children.push(child);
    child.parentElement = this;
    markConnected(child, this.isConnected);
    return child;
  }

  replaceWith(other) {
    const parent = this.parentElement;
    if (!parent) {
      return;
    }
    parent.children[parent.children.indexOf(this)] = other;
    other.parentElement = parent;
    markConnected(other, parent.isConnected);
    markConnected(this, false);
    this.parentElement = null;
  }

  remove() {
    const parent = this.parentElement;
    if (parent) {
      parent.children.splice(parent.children.indexOf(this), 1);
      this.parentElement = null;
    }
    markConnected(this, false);
  }

  contains(node) {
    if (node === this) {
      return true;
    }
    return this.children.some(function (child) {
      return child.contains(node);
    });
  }

  attachShadow() {
    this.shadowRoot = new FakeShadowRoot();
    return this.shadowRoot;
  }

  addEventListener(type, handler) {
    (this._listeners[type] = this._listeners[type] || []).push(handler);
  }

  /** Fire one event at this element (the test's stand-in for a real click). */
  fire(type, event) {
    (this._listeners[type] || []).slice().forEach(function (handler) {
      handler(event || {preventDefault: function () {}, stopPropagation: function () {}});
    });
  }
}

/** Flip `isConnected` down a subtree, so the pill's probe guard means what it means. */
function markConnected(element, connected) {
  element.isConnected = connected;
  element.children.forEach(function (child) {
    markConnected(child, connected);
  });
}

/**
 * The panel's shadow root.
 *
 * `querySelectorAll` reads the markup the panel just assigned, exactly as the real one does --
 * so a control the renderer stopped emitting simply stops being wired, and the test can press
 * only what a user could press. The elements handed out are remembered until the next render,
 * which is what lets a test click them.
 */
class FakeShadowRoot {
  constructor() {
    this._html = '';
    this.bound = [];
  }

  set innerHTML(html) {
    this._html = String(html);
    this.bound = [];
  }

  get innerHTML() {
    return this._html;
  }

  querySelector(selector) {
    return selector === '.omnia-panel' && this._html ? {scrollTop: 0} : null;
  }

  querySelectorAll(selector) {
    const attribute = selector.replace(/^\[|\]$/g, '');
    const pattern = new RegExp(attribute + '="([^"]*)"', 'g');
    const found = [];
    let match;
    while ((match = pattern.exec(this._html)) !== null) {
      const element = new FakeElement('button');
      element.attribute = attribute;
      element.value = match[1];
      // The label the renderer gave it. Blank would hide the bug where a retry restores the
      // button to whatever it said at the top of the click — i.e. to "unavailable".
      element.textContent = attribute === 'data-omnia-audio' ? '▶ Play' : '';
      element.dataset[datasetKey(attribute)] = match[1];
      found.push(element);
      this.bound.push(element);
    }
    return found;
  }
}

/** `data-omnia-generate-all` -> `omniaGenerateAll`, the way a real dataset key reads. */
function datasetKey(attribute) {
  return attribute
    .replace(/^data-/, '')
    .replace(/-([a-z])/g, function (_all, letter) {
      return letter.toUpperCase();
    });
}

/** The document, with a body, a listener registry and getElementById over the real tree. */
function makeDocument() {
  const body = new FakeElement('body');
  body.isConnected = true;
  body.textContent = 'I run home every day. It was a good run.';
  const listeners = {};
  return {
    title: 'A page about running',
    body: body,
    createElement: function (tag) {
      return new FakeElement(tag);
    },
    getElementById: function (id) {
      return findById(body, id);
    },
    addEventListener: function (type, handler) {
      (listeners[type] = listeners[type] || []).push(handler);
    },
    removeEventListener: function (type, handler) {
      const kept = (listeners[type] || []).filter(function (fn) {
        return fn !== handler;
      });
      listeners[type] = kept;
    },
    /** Fire a document-level event at every listener registered for it. */
    fire: function (type, event) {
      (listeners[type] || []).slice().forEach(function (handler) {
        handler(event);
      });
    },
  };
}

/** Depth-first search for an element by id, like getElementById. */
function findById(element, id) {
  if (element.id === id) {
    return element;
  }
  for (let i = 0; i < element.children.length; i += 1) {
    const found = findById(element.children[i], id);
    if (found) {
      return found;
    }
  }
  return null;
}

// -- the fake extension ----------------------------------------------------------------------

/**
 * A `chrome` that records every message and lets the test answer them in any order.
 * @param {!Object=} stored What `storage.sync` holds over the caller's defaults.
 */
function makeChrome(stored) {
  const sent = [];
  return {
    sent: sent,
    runtime: {
      id: 'omnia-test-extension',
      lastError: null,
      sendMessage: function (message, callback) {
        sent.push({message: message, callback: callback, answered: false});
      },
      onMessage: {addListener: function () {}, removeListener: function () {}},
    },
    storage: {
      sync: {
        get: function (defaults, callback) {
          callback(Object.assign({}, defaults, stored));
        },
      },
      onChanged: {addListener: function () {}, removeListener: function () {}},
    },
  };
}

/**
 * The first message of `type` nobody has answered yet.
 * @param {!Object} chrome The fake chrome.
 * @param {string} type The message type.
 * @param {?number=} noteId Only a request about this note, when given.
 * @return {?Object} The pending entry.
 */
function pending(chrome, type, noteId) {
  return (
    chrome.sent.filter(function (entry) {
      if (entry.answered || entry.message.type !== type) {
        return false;
      }
      return noteId === undefined || entry.message.noteId === noteId;
    })[0] || null
  );
}

/** Answer a pending message, as the service worker eventually would. */
function answer(chrome, entry, response) {
  assert.ok(entry, 'nothing was waiting for an answer');
  entry.answered = true;
  chrome.runtime.lastError = null; // a delivered answer leaves none behind
  entry.callback(response);
}

/** Answer a pending message with a dropped channel (a terminated service worker). */
function loseAnswer(chrome, entry) {
  assert.ok(entry, 'nothing was waiting for an answer');
  entry.answered = true;
  chrome.runtime.lastError = {message: 'The message port closed before a response was received.'};
  try {
    entry.callback(undefined);
  } finally {
    chrome.runtime.lastError = null;
  }
}

// -- loading the content script ---------------------------------------------------------------

/**
 * A Web Audio stack that records what it was asked to do.
 *
 * `decode` decides whether `decodeAudioData` resolves, which is how a test says "this build
 * cannot decode that container" and makes the element fallback the only way through.
 *
 * @param {{decode: boolean}} options How it should behave.
 * @return {!Object} `{Ctx, plays, contexts}`.
 */
function makeWebAudio(options) {
  const plays = [];
  const contexts = [];
  class FakeAudioContext {
    constructor() {
      this.state = 'suspended';
      this.destination = {};
      this.closed = false;
      contexts.push(this);
    }

    resume() {
      this.state = 'running';
      return Promise.resolve();
    }

    decodeAudioData(buffer) {
      return options.decode
        ? Promise.resolve({duration: 1.5, bytes: buffer.byteLength})
        : Promise.reject(new Error('unsupported container'));
    }

    createBufferSource() {
      const source = {
        buffer: null,
        connect: function () {},
        start: function () {
          plays.push(source.buffer);
        },
      };
      return source;
    }

    close() {
      this.closed = true;
      return Promise.resolve();
    }
  }
  return {Ctx: FakeAudioContext, plays: plays, contexts: contexts};
}

/** An `<audio>` element that records every URL it was asked to play. */
function makeAudioElement(options) {
  const played = [];
  function FakeAudio(url) {
    this.src = url;
    played.push(url);
    this.addEventListener = function () {};
    this.play = function () {
      return options.play
        ? Promise.resolve()
        : Promise.reject(new Error('NotSupportedError: blocked by the page'));
    };
  }
  return {Audio: FakeAudio, played: played};
}

/**
 * Load the content script against a fresh fake page: every file the manifest lists, in the
 * manifest's order.
 *
 * In THAT order because the content script is a chain of classic scripts: each attaches its
 * class to the `OmniaClipper` namespace and later ones read those classes at load, so a file
 * loaded out of order leaves a binding undefined and every panel dead. Reading the list from the
 * manifest means a file moved or added without being listed fails here, not in the browser.
 *
 * Each file is compiled with `vm.compileFunction` into THIS realm, so everything it builds is
 * comparable with a plain literal here, with the globals it reaches for passed in as arguments.
 *
 * @param {{audio: ?Object, element: ?Object}=} media What the page can play, if anything.
 * @param {!Object=} stored What the extension's settings hold (`storage.sync`).
 * @return {!Object} `{document, chrome, window}` — the page the content script now drives.
 */
function loadContentScript(media, stored) {
  const scope = {};
  const document = makeDocument();
  const chrome = makeChrome(stored);
  const win = scope;
  win.innerWidth = 1280;
  win.innerHeight = 800;
  if (media && media.audio) {
    win.AudioContext = media.audio.Ctx;
  }
  if (media && media.element) {
    win.Audio = media.element.Audio;
  }
  // Window listeners (focus), fired by hand: `page.window.fire('focus')`.
  const windowListeners = {};
  win.addEventListener = function (type, listener) {
    (windowListeners[type] = windowListeners[type] || []).push(listener);
  };
  win.removeEventListener = function (type, listener) {
    windowListeners[type] = (windowListeners[type] || []).filter((each) => each !== listener);
  };
  win.fire = function (type) {
    (windowListeners[type] || []).slice().forEach((listener) => listener({type: type}));
  };
  win.getSelection = function () {
    return {
      rangeCount: 1,
      isCollapsed: false,
      toString: function () {
        return 'run';
      },
      getRangeAt: function () {
        return {commonAncestorContainer: document.body};
      },
    };
  };

  const location = {href: 'https://example.test/running'};
  CONTENT_SCRIPTS.forEach((file) => {
    vm.compileFunction(
      fs.readFileSync(path.join(ROOT, file), 'utf8'),
      ['self', 'window', 'document', 'chrome', 'location', 'Node'],
      {filename: file}
    )(scope, win, document, chrome, location, {TEXT_NODE: 3});
  });

  return {document: document, chrome: chrome, window: win};
}

/** Let the selection debounce (10ms) and any promise chain settle. */
function settle() {
  return new Promise(function (resolve) {
    setTimeout(resolve, 30);
  });
}

/** The open panel's shadow root, or null. */
function panel(page) {
  const host = page.document.getElementById(PANEL_ID);
  return host ? host.shadowRoot : null;
}

/** Press the control carrying `attribute="value"` in the open panel. */
function press(page, attribute, value) {
  const root = panel(page);
  assert.ok(root, 'no panel is open');
  const control = root.bound.filter(function (element) {
    return element.attribute === attribute && (value === undefined || element.value === value);
  })[0];
  assert.ok(control, 'the panel has no ' + attribute + '="' + value + '" to press');
  control.fire('click');
}

/** The open CORRECTION panel's shadow root, or null. */
function correctPanel(page) {
  const host = page.document.getElementById(CORRECT_PANEL_ID);
  return host ? host.shadowRoot : null;
}

/**
 * The Save button's opening tag, exactly as rendered.
 *
 * Asserting `disabled` against the panel's whole innerHTML is not a test: the shadow root
 * carries the stylesheet too, and that contains `.omnia-correct-save[disabled] { ... }`. A
 * naive /omnia-correct-save[^>]*disabled/ matches the CSS and passes whatever the button says.
 */
function saveButtonTag(page) {
  const match = /<button[^>]*data-save="1"[^>]*>/.exec(correctPanel(page).innerHTML);
  assert.ok(match, 'the panel has no Save button');
  return match[0];
}

/** Press the control carrying `attribute="value"` in the open correction panel. */
function pressCorrect(page, attribute, value) {
  const root = correctPanel(page);
  assert.ok(root, 'no correction panel is open');
  const control = root.bound.filter(function (element) {
    return element.attribute === attribute && (value === undefined || element.value === value);
  })[0];
  assert.ok(control, 'the panel has no ' + attribute + '="' + value + '" to press');
  control.fire('click');
}

/**
 * Select a phrase and press the wand, then answer the pill's own probe.
 * @param {!Object} page The loaded page.
 * @return {!Promise<void>} Resolves with the correction panel open on "Checking…".
 */
async function openCorrect(page) {
  page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
  await settle();
  const pill = page.document.getElementById(TOOLTIP_ID);
  assert.ok(pill, 'no pill appeared for the selection');
  answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {ok: true, result: {cards: []}});
  pill.children[2].fire('mousedown');
}

/**
 * The unanswered /check request for `text` (and `mode`, when two are in flight for one phrase).
 *
 * `pending` only ever offers the OLDEST unanswered request, which is precisely the wrong one
 * whenever the point of the test is that an older request is still outstanding.
 */
function checkFor(chrome, text, mode) {
  return (
    chrome.sent.filter(function (entry) {
      return (
        !entry.answered &&
        entry.message.type === 'omnia-check' &&
        entry.message.text === text &&
        (mode === undefined || entry.message.mode === mode)
      );
    })[0] || null
  );
}

/** A correction the add-on might send back. */
function correctionPayload(mode) {
  return {
    original: 'I have went.',
    rewritten: 'I went.',
    mode: mode || 'written',
    already_good: false,
    changed: true,
    fixes: [
      {
        before: 'have went',
        after: 'went',
        why: 'The simple past is what a finished action takes.',
        kind: 'grammar',
        is_deletion: false,
      },
    ],
    highlight: [['I ', false], ['went.', true]],
  };
}

/**
 * Select a word and press the magnifier, then answer the pill's own probe.
 * @param {!Object} page The loaded page.
 * @return {!Promise<void>} Resolves with the panel open on "Searching…".
 */
async function openLookup(page) {
  page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
  await settle();
  const pill = page.document.getElementById(TOOLTIP_ID);
  assert.ok(pill, 'no "+" pill appeared for the selection');
  assert.strictEqual(
    pill.children.length, 3, 'the pill should carry "+", the magnifier and the wand'
  );
  // The magnifier probes on its own ("2 cards match"); answer it so it is out of the way.
  answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {ok: true, result: {cards: []}});
  pill.children[1].fire('mousedown');
}

/** One note whose field carries a clip, so the panel renders a ▶ Play button. */
function clipResult() {
  return {
    word: 'run',
    found: true,
    can_regenerate: true,
    cards: [
      {
        note_id: 11,
        note_type: 'Vocabulary',
        deck: 'English::Verbs',
        title: 'run (verb)',
        state: 'review',
        fields: [
          {
            name: 'Word (audio)',
            text: '',
            audio: ['run.mp3'],
            images: [],
            empty: false,
            state: 'ready',
          },
        ],
      },
    ],
  };
}

/**
 * Open a panel on a note with a clip and press its ▶ Play.
 * @param {!Object} media What the page can play (see makeWebAudio / makeAudioElement).
 * @return {!Promise<!Object>} The page, with the media request pending.
 */
async function pressPlay(media) {
  const page = loadContentScript(media);
  await openLookup(page);
  answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {ok: true, result: clipResult()});
  press(page, 'data-omnia-audio', 'run.mp3');
  return page;
}

/** The ▶ Play button the panel is currently showing. */
function playButton(page) {
  return panel(page).bound.filter(function (element) {
    return element.attribute === 'data-omnia-audio';
  })[0];
}

/** Two matches that share a field name, so a leaked message reads as an answer. */
function twinNoteResult() {
  return {
    word: 'run',
    found: true,
    can_regenerate: true,
    cards: [
      {
        note_id: 11,
        note_type: 'Vocabulary',
        deck: 'English::Verbs',
        title: 'run (verb)',
        state: 'review',
        fields: [
          {name: 'Audio', text: '', audio: [], images: [], empty: true, state: 'ready'},
          {name: 'Example', text: '', audio: [], images: [], empty: true, state: 'ready'},
        ],
      },
      {
        note_id: 22,
        note_type: 'Vocabulary',
        deck: 'English::Nouns',
        title: 'run (noun)',
        state: 'new',
        fields: [{name: 'Audio', text: '', audio: [], images: [], empty: true, state: 'ready'}],
      },
    ],
  };
}

/** Open a panel on the two-note answer, ready to regenerate. */
async function openPanel() {
  const page = loadContentScript();
  await openLookup(page);
  answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {ok: true, result: twinNoteResult()});
  assert.ok(panel(page), 'the lookup answer did not open a panel');
  return page;
}


/**
 * Run a file's named tests in order and exit non-zero on any failure.
 * @param {!Object<string, function(): (void|!Promise<void>)>} tests The tests, by name.
 */
function run(tests) {
  let failed = 0;
  const names = Object.keys(tests);
  (async function () {
    for (const name of names) {
      try {
        await tests[name]();
        console.log('  ok   ' + name);
      } catch (err) {
        failed += 1;
        console.error('  FAIL ' + name + '\n       ' + err.message);
      }
    }
    console.log(failed ? '\n' + failed + ' failing' : '\n' + names.length + ' passing');
    process.exit(failed ? 1 : 0);
  })();
}

module.exports = {
  CONTENT_SCRIPTS,
  PANEL_ID,
  CORRECT_PANEL_ID,
  TOOLTIP_ID,
  FakeElement,
  markConnected,
  FakeShadowRoot,
  datasetKey,
  makeDocument,
  findById,
  makeChrome,
  pending,
  answer,
  loseAnswer,
  makeWebAudio,
  makeAudioElement,
  loadContentScript,
  settle,
  panel,
  press,
  correctPanel,
  saveButtonTag,
  pressCorrect,
  openCorrect,
  checkFor,
  correctionPayload,
  openLookup,
  clipResult,
  pressPlay,
  playButton,
  twinNoteResult,
  openPanel,
  run,
};
