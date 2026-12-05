/**
 * @fileoverview The Omnia "Reload" handshake, exercised with a mock `chrome`.
 *
 * This repo carries no test framework and this file deliberately adds none: it is plain Node
 * with `assert`, run by the same CI job that already syntax-checks every file under `src/`.
 *
 * The protocol lives in src/shared/reload_handshake.js and has two halves: the options page asks
 * (pages/options/reload_request.js) and the service worker answers (background/lifecycle/
 * reload_resume.js). Both are evaluated as SOURCE in a sandbox rather than imported, because
 * neither is importable: the page's scripts are classic scripts that start themselves, and the
 * worker is a service worker whose work happens at top level. Running the real files is also
 * what makes the test meaningful -- it catches the handshake being edited out, which a
 * re-implementation in the test could not.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', '..', 'src');
const WORKER_DIR = path.join(SRC, 'background');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(SRC, '..', 'manifest.json'), 'utf8'));
const REOPEN_KEY = 'omniaReopenOptionsAfterReload';
const TTL_MS = 30000;

/** The shared classes, as the pages' <script src="shared/..."> tags load them. */
const SHARED_FILES = ['settings_store.js', 'anki_connect_client.js', 'reload_handshake.js'];

/**
 * The scripts options.html loads, in its order, relative to src/.
 * @return {!Array<string>}
 */
function optionsScripts() {
  const html = fs.readFileSync(path.join(SRC, 'options.html'), 'utf8');
  const found = [];
  const pattern = /<script src="([^"]+)"><\/script>/g;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    found.push(match[1]);
  }
  return found;
}

/** Every .js file under `dir`, relative to src/. */
function sourceFiles(dir) {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(function (entry) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.js') ? [path.relative(SRC, full)] : [];
  });
}

/** The shared namespace both halves read. Loaded for real below. */
function sharedExports() {
  // A function loaded here keeps THIS sandbox's globals, not the caller's, so anything the
  // shared classes reach for at call time has to be here -- a missing global does not throw at
  // load, it throws (or quietly reads as absent) at the moment the handshake needs it.
  const sandbox = {
    self: {},
    fetch: async function () { return {}; },
    console: console,
    URL: URL,
    URLSearchParams: URLSearchParams
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  SHARED_FILES.forEach(function (file) {
    vm.runInContext(fs.readFileSync(path.join(SRC, 'shared', file), 'utf8'), sandbox);
  });
  return sandbox.self.OmniaClipper;
}

/** A recording stand-in for the slice of `chrome.*` these two files touch. */
function makeChrome(initialStorage) {
  const store = Object.assign({}, initialStorage);
  const calls = [];
  return {
    calls: calls,
    store: store,
    runtime: {
      lastError: null,
      reload: function () { calls.push('runtime.reload'); },
      openOptionsPage: function () { calls.push('runtime.openOptionsPage'); },
      getURL: function (p) { return 'chrome-extension://testid/' + p; },
      // The content-script re-injection reads its file list from here.
      getManifest: function () { return MANIFEST; },
      onInstalled: {addListener: function () {}},
      onStartup: {addListener: function () {}},
      onMessage: {addListener: function () {}}
    },
    storage: {
      local: {
        get: function (key, cb) {
          calls.push('storage.get:' + key);
          const out = {};
          if (Object.prototype.hasOwnProperty.call(store, key)) out[key] = store[key];
          cb(out);
        },
        set: function (obj, cb) {
          calls.push('storage.set:' + Object.keys(obj).join(','));
          Object.assign(store, obj);
          if (cb) cb();
        },
        remove: function (key, cb) {
          calls.push('storage.remove:' + key);
          delete store[key];
          if (cb) cb();
        }
      }
    },
    contextMenus: {
      onClicked: {addListener: function () {}},
      removeAll: function (cb) { calls.push('contextMenus.removeAll'); if (cb) cb(); },
      create: function () { calls.push('contextMenus.create'); }
    },
    tabs: {
      // One open tab, so re-injection has something to act on and is observable.
      query: function () { calls.push('tabs.query'); return Promise.resolve([{id: 42}]); },
      create: function () { calls.push('tabs.create'); }
    },
    scripting: {
      executeScript: function (arg) {
        calls.push('scripting.executeScript:' + ((arg && arg.files) || []).join(','));
        return Promise.resolve();
      }
    }
  };
}

/** Evaluate the worker's top level with a mock chrome, and return what it did. */
function runBackground(initialStorage) {
  const chrome = makeChrome(initialStorage);
  // The worker's own importScripts, for real: nothing it runs at load reaches the settings
  // (chrome.storage.sync, which this mock does not provide), so there is nothing to stub.
  const sandbox = {
    chrome: chrome,
    self: {},
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    URL: URL,
    URLSearchParams: URLSearchParams,
    Date: Date,
    fetch: async function () { return {json: async function () { return {}; }}; }
  };
  sandbox.globalThis = sandbox;
  // Paths relative to the worker file, as a service worker resolves them.
  sandbox.importScripts = function () {
    for (let i = 0; i < arguments.length; i += 1) {
      vm.runInContext(fs.readFileSync(path.join(WORKER_DIR, arguments[i]), 'utf8'), sandbox);
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(WORKER_DIR, 'worker.js'), 'utf8'), sandbox);
  return chrome;
}

/** Same, but drained: reinjectContentScript is async, so let its microtasks run. */
async function runBackgroundSettled(initialStorage) {
  const chrome = runBackground(initialStorage);
  await new Promise(function (resolve) { setTimeout(resolve, 0); });
  return chrome;
}

/** Build a DOM element stub that swallows everything the options page does to one. */
function stubElement() {
  return {
    addEventListener: function () {},
    appendChild: function () {},
    setAttribute: function () {},
    classList: {add: function () {}, remove: function () {}, toggle: function () {}},
    style: {},
    value: '',
    textContent: '',
    options: [],
    dataset: {}
  };
}

/**
 * Evaluate the options page's own scripts and fire DOMContentLoaded, with a mock chrome + DOM.
 * @return {{chrome: !Object, body: !Object, saved: !Array<!Object>}} The recorder, the page's
 *     body (for the reload notice), and every settings patch the page wrote.
 */
function runOptions(search) {
  const chrome = makeChrome({});
  const saved = [];
  const listeners = {};
  const body = {textContent: ''};
  const document = {
    body: body,
    addEventListener: function (name, fn) { listeners[name] = fn; },
    getElementById: stubElement,
    createElement: stubElement,
    querySelectorAll: function () { return []; },
    querySelector: function () { return null; }
  };
  const sandbox = {
    chrome: chrome,
    document: document,
    location: {search: search},
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    URLSearchParams: URLSearchParams,
    alert: function () {},
    fetch: async function () { return {json: async function () { return {}; }}; },
    // The page reads these two classes off `self.OmniaClipper`, which their shared scripts
    // normally define. The reload branch runs before either is called, so stubs are enough --
    // and the real SettingsStore would reach chrome.storage.sync, which this mock does not
    // provide. Every other script the page loads, the handshake included, runs for real below.
    Date: Date,
    self: {OmniaClipper: {
      SettingsStore: class {
        async load() { return {}; }
        async save(patch) {
          // Recorded, not swallowed: what the page writes has to happen in a particular order
          // relative to the reload, and an ignored stub cannot show that.
          saved.push(patch);
          chrome.calls.push('saveSettings');
        }
      },
      AnkiConnectClient: class {
        async call() { return {}; }
      }
    }}
  };
  sandbox.window = sandbox;
  sandbox.history = {
    replaceState: function () { chrome.calls.push('history.replaceState'); }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  // Every script options.html loads, in its order, except the two stubbed above.
  const stubbed = ['shared/settings_store.js', 'shared/anki_connect_client.js'];
  optionsScripts()
    .filter(function (src) { return stubbed.indexOf(src) === -1; })
    .forEach(function (src) {
      vm.runInContext(fs.readFileSync(path.join(SRC, src), 'utf8'), sandbox);
    });
  assert.ok(listeners.DOMContentLoaded, 'the options page never registered DOMContentLoaded');
  listeners.DOMContentLoaded();
  return {chrome: chrome, body: body, saved: saved};
}

/** Let the page's promise chain settle (the flag is stored asynchronously). */
function settle() {
  return new Promise(function (resolve) { setTimeout(resolve, 0); });
}

const tests = {
  'background: no flag means no reopen': function () {
    const chrome = runBackground({});
    assert.ok(
      !chrome.calls.includes('runtime.openOptionsPage'),
      'Settings was reopened on an ordinary service-worker start. The worker restarts on ' +
        'the browser own schedule, so this would open a tab out of nowhere.'
    );
  },

  'background: the flag reopens Settings exactly once': function () {
    const chrome = runBackground({[REOPEN_KEY]: Date.now()});
    assert.ok(chrome.calls.includes('runtime.openOptionsPage'), 'Settings was not reopened');
    assert.strictEqual(chrome.store[REOPEN_KEY], undefined, 'the flag survived the reopen');
  },

  'background: the flag is cleared BEFORE Settings opens': function () {
    const chrome = runBackground({[REOPEN_KEY]: Date.now()});
    const cleared = chrome.calls.indexOf('storage.remove:' + REOPEN_KEY);
    const opened = chrome.calls.indexOf('runtime.openOptionsPage');
    assert.ok(cleared !== -1 && opened !== -1, 'expected both a clear and an open');
    assert.ok(
      cleared < opened,
      'clearing after opening leaves the flag set if opening throws, and Settings then ' +
        'reopens on every later worker start'
    );
  },

  'options: an ordinary open does not reload': function () {
    const result = runOptions('');
    assert.ok(
      !result.chrome.calls.includes('runtime.reload'),
      'opening Settings reloaded the extension'
    );
    assert.ok(
      !result.chrome.calls.some(function (c) {
        return c.indexOf('storage.set:' + REOPEN_KEY) === 0;
      }),
      'an ordinary open wrote the reopen flag'
    );
  },

  'options: the reload parameter stores the flag and reloads': function () {
    const result = runOptions('?omnia-reload=1');
    assert.ok(result.chrome.calls.includes('runtime.reload'), 'the extension was not reloaded');
    assert.ok(
      typeof result.chrome.store[REOPEN_KEY] === 'number',
      'the reopen flag must be a TIMESTAMP so a missed handoff can decay'
    );
  },

  'options: the flag is stored BEFORE the reload': function () {
    const result = runOptions('?omnia-reload=1');
    const stored = result.chrome.calls.indexOf('storage.set:' + REOPEN_KEY);
    const reloaded = result.chrome.calls.indexOf('runtime.reload');
    assert.ok(
      stored !== -1 && reloaded !== -1 && stored < reloaded,
      'reloading before the flag is stored destroys this page with nothing written, so the ' +
        'fresh worker has nothing to act on and Settings never comes back'
    );
  },

  'options: the user is told what is happening': function () {
    const result = runOptions('?omnia-reload=1');
    assert.ok(
      /reload/i.test(result.body.textContent),
      'the page went blank with no explanation while the extension restarted'
    );
  },

  'options: an unrelated query string is ignored': function () {
    const result = runOptions('?omnia-reload=0&other=1');
    assert.ok(!result.chrome.calls.includes('runtime.reload'), 'reloaded on omnia-reload=0');
  },

  'background: a stale request is dropped, not honoured': function () {
    const chrome = runBackground({[REOPEN_KEY]: Date.now() - (TTL_MS + 1000)});
    assert.ok(
      !chrome.calls.includes('runtime.openOptionsPage'),
      'a request whose handoff was missed reopened Settings out of nowhere. The worker ' +
        'restarts on the browser own schedule, possibly hours after Reload was pressed.'
    );
    assert.strictEqual(chrome.store[REOPEN_KEY], undefined, 'the stale flag was left behind');
  },

  'background: a fresh request is still honoured': function () {
    const chrome = runBackground({[REOPEN_KEY]: Date.now() - 1000});
    assert.ok(chrome.calls.includes('runtime.openOptionsPage'), 'a fresh request was dropped');
  },

  'background: a reload RESTORES the context menu and the content scripts': async function () {
    const chrome = await runBackgroundSettled({[REOPEN_KEY]: Date.now() - 1000});
    assert.ok(
      chrome.calls.includes('contextMenus.create'),
      'the right-click "Send to Anki (Omnia)" item was not re-created. A reload drops it and ' +
        'neither onInstalled nor onStartup fires for one, so capture path #2 is simply gone.'
    );
    assert.ok(
      chrome.calls.some(function (c) { return c.indexOf('scripting.executeScript') === 0; }),
      'open tabs were not re-injected, so every already-open page "+" fails with "Omnia was ' +
        'updated - reload this page" until the user refreshes it'
    );
  },

  'background: a re-injection carries the manifest\'s content scripts, in its order':
  async function () {
    // The content script is a chain of classic scripts that read each other's classes at load,
    // so a re-injection with a file missing, or in another order, leaves the page's "+" dead.
    const chrome = await runBackgroundSettled({[REOPEN_KEY]: Date.now() - 1000});
    const injected = chrome.calls.filter(function (c) {
      return c.indexOf('scripting.executeScript:') === 0;
    });
    assert.deepStrictEqual(
      injected,
      ['scripting.executeScript:' + MANIFEST.content_scripts[0].js.join(',')],
      'the open tab was not given exactly the manifest\'s content scripts'
    );
  },

  'background: an EXPIRED request still repairs the extension': async function () {
    const chrome = await runBackgroundSettled({[REOPEN_KEY]: Date.now() - (TTL_MS + 1000)});
    assert.ok(
      chrome.calls.includes('contextMenus.create'),
      'an expired flag skipped the repair. Expired means the reload DID happen and this ' +
        'worker started late, so the torn-down state is real and nobody else will fix it.'
    );
    assert.ok(
      !chrome.calls.includes('runtime.openOptionsPage'),
      'only the Settings tab is gated on freshness; opening one half an hour later ambushes ' +
        'the user, whereas repairing silently never does'
    );
  },

  'options: the reload parameter is stripped before reloading': function () {
    const result = runOptions('?omnia-reload=1');
    assert.ok(
      result.chrome.calls.includes('history.replaceState'),
      'if a future Chrome reloads this tab in place rather than closing it, the parameter ' +
        'would re-trigger the handshake for ever'
    );
  },

  'the two halves share ONE key definition': function () {
    const shared = sharedExports();
    assert.strictEqual(shared.ReloadHandshake.KEY, REOPEN_KEY);
    assert.strictEqual(typeof shared.ReloadHandshake.TTL_MS, 'number');
    const definition = path.join('shared', 'reload_handshake.js');
    const copies = sourceFiles(SRC).filter(function (file) {
      return file !== definition &&
        fs.readFileSync(path.join(SRC, file), 'utf8').indexOf("'" + REOPEN_KEY + "'") !== -1;
    });
    assert.deepStrictEqual(
      copies,
      [],
      'the key is hardcoded again outside ' + definition + '; a typo in either copy would ' +
        'break the handshake silently, with each half looking correct on its own'
    );
  }
};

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
