/**
 * @fileoverview The panel's requests, as the SERVICE WORKER actually makes them.
 *
 * Plain Node with `assert`, like the other test files. The worker (src/background/worker.js and
 * the classes it importScripts, MessageRouter among them) is evaluated as SOURCE in a sandbox
 * because a service worker is not importable -- its work happens at top level -- and running the
 * real files is what makes this meaningful: it catches the branch being edited out, which a
 * re-implementation in the test could not.
 *
 * Why the worker at all: a page-context fetch to 127.0.0.1 carries an `Origin` header, and the
 * add-on refuses those on /generate by design (that endpoint mutates notes and spends the
 * user's LLM credits, so anything a web page could have initiated is refused). So the content
 * script may only ASK, over runtime messaging, and this is the half that answers.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WORKER_DIR = path.join(__dirname, '..', '..', 'src', 'background');
const SEND_TIMEOUT_MS = 2000;

/** A fetch answer shaped like the slice of Response that the clients use. */
function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status: status,
    statusText: 'test',
    json: async function () {
      if (body === undefined) {
        throw new Error('no body');
      }
      return body;
    },
  };
}

/**
 * Load the worker (and, for real, every script it imports) with a mock `chrome`.
 *
 * Both storage areas are modelled and every write to either is recorded, so a test can tell
 * "written to the right place" from "written wherever".
 *
 * @param {!Object=} options
 * @return {!Object} The worker's surface: send(), plus what it read and wrote.
 */
function runWorker(options) {
  const opts = options || {};
  const stored = Object.assign({}, opts.settings);
  const localStored = Object.assign({}, opts.local);
  const respond = opts.respond || function () {
    return jsonResponse(200, {});
  };
  const requests = [];
  const writes = [];
  const listeners = [];

  /** One storage area: reads merge over the caller's defaults, writes are recorded. */
  function area(name, backing) {
    return {
      get: function (defaults, cb) { cb(Object.assign({}, defaults, backing)); },
      set: function (values, cb) {
        writes.push({area: name, keys: Object.keys(values)});
        Object.assign(backing, values);
        if (cb) cb();
      },
      remove: function (key, cb) {
        writes.push({area: name, removed: key});
        delete backing[key];
        if (cb) cb();
      },
    };
  }

  const chrome = {
    runtime: {
      lastError: null,
      onInstalled: {addListener: function () {}},
      onStartup: {addListener: function () {}},
      onMessage: {addListener: function (fn) { listeners.push(fn); }},
      reload: function () {},
      openOptionsPage: function () {},
      getPlatformInfo: function (cb) { if (cb) cb({}); },
    },
    storage: {
      sync: area('sync', stored),
      local: area('local', localStored),
    },
    contextMenus: {
      onClicked: {addListener: function () {}},
      removeAll: function (cb) { if (cb) cb(); },
      create: function () {},
    },
    tabs: {
      query: function () { return Promise.resolve([]); },
      sendMessage: opts.tabMessage || function () {},
    },
    scripting: {executeScript: function () { return Promise.resolve(); }},
  };

  const sandbox = {
    chrome: chrome,
    self: {},
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    // The worker keeps itself alive during a slow request (KeepAlive).
    setInterval: setInterval,
    clearInterval: clearInterval,
    URL: URL,
    URLSearchParams: URLSearchParams,
    // OmniaClient budgets a /generate the way the desktop clipper does, and needs a real
    // AbortController to do it.
    AbortController: AbortController,
    Date: Date,
    fetch: async function (url, init) {
      requests.push({url: url, init: init || {}});
      return respond(url, init || {});
    },
  };
  sandbox.globalThis = sandbox;
  // The real importScripts, so the imported classes are the ones under test rather than
  // stand-ins. Paths are relative to the worker file, as a service worker resolves them.
  sandbox.importScripts = function () {
    for (let i = 0; i < arguments.length; i += 1) {
      vm.runInContext(fs.readFileSync(path.join(WORKER_DIR, arguments[i]), 'utf8'), sandbox);
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(WORKER_DIR, 'worker.js'), 'utf8'), sandbox);
  assert.strictEqual(listeners.length, 1, 'the worker must register its message handler');

  return {
    requests: requests,
    writes: writes,
    storage: {sync: stored, local: localStored},
    // The real namespace the worker imported, for the settings half that no message reaches.
    clipper: sandbox.self.OmniaClipper,
    send: function (message) {
      return new Promise(function (resolve, reject) {
        const timer = setTimeout(function () {
          reject(new Error('the worker never answered ' + message.type));
        }, SEND_TIMEOUT_MS);
        const kept = listeners[0](message, {}, function (response) {
          clearTimeout(timer);
          resolve(response);
        });
        if (!kept) {
          clearTimeout(timer);
          reject(new Error('the worker did not keep the channel open for ' + message.type));
        }
      });
    },
  };
}

const SETTINGS = {
  ankiConnectUrl: 'http://127.0.0.1:8765',
  apiKey: '',
  lookupUrl: 'http://127.0.0.1:8766',
};

/** The machine-local half. Nothing lives here any more, and the tests still model it so a
 * future setting that belongs here has somewhere to go — and so "written to sync" stays a thing
 * a test can catch. */
const LOCAL = {};

/** The header value, whatever case the header was written in. */
function header(init, name) {
  const headers = init.headers || {};
  const key = Object.keys(headers).filter(function (k) {
    return k.toLowerCase() === name.toLowerCase();
  })[0];
  return key === undefined ? undefined : headers[key];
}

const tests = {
  'a regenerate request goes out from the WORKER, as a POST to /generate': async function () {
    const answer = {
      note_id: 7,
      results: [{field: 'Definition', status: 'generated', message: '', text: 'ok'}],
    };
    const worker = runWorker({
      settings: SETTINGS,
      local: LOCAL,
      respond: function () { return jsonResponse(200, answer); },
    });
    const response = await worker.send({
      type: 'omnia-generate',
      noteId: 7,
      fields: ['Definition'],
    });
    assert.strictEqual(worker.requests.length, 1, 'the worker made no request at all');
    const request = worker.requests[0];
    assert.strictEqual(request.url, 'http://127.0.0.1:8766/generate');
    assert.strictEqual(request.init.method, 'POST');
    assert.strictEqual(header(request.init, 'Content-Type'), 'application/json');
    assert.strictEqual(
      header(request.init, 'X-Omnia-Token'),
      undefined,
      'the access token is gone; sending a header the add-on no longer reads is dead weight ' +
        'that the next reader will think is authentication'
    );
    assert.deepStrictEqual(JSON.parse(request.init.body), {
      client: 'web_clipper',
      note_id: 7,
      fields: ['Definition'],
    });
    assert.strictEqual(response.ok, true);
    assert.strictEqual(response.result.results[0].text, 'ok');
  },

  'no field list means the whole note': async function () {
    const worker = runWorker({
      settings: SETTINGS,
      respond: function () { return jsonResponse(200, {note_id: 7, results: []}); },
    });
    await worker.send({type: 'omnia-generate', noteId: 7, fields: null});
    assert.strictEqual(
      JSON.parse(worker.requests[0].init.body).fields,
      null,
      '"Generate all" sends null, which the add-on reads as every field'
    );
  },

  'the worker sets no Origin header of its own': async function () {
    // Chrome attaches `Origin: chrome-extension://<id>` at the network layer for an extension's
    // cross-origin POST, and `Origin` is a forbidden header name so JS can neither set nor
    // remove it. This only pins the half we control: nothing in our code adds one, so a 403
    // from the add-on is about Chrome's header, not about a stray line here.
    const worker = runWorker({
      settings: SETTINGS,
      respond: function () { return jsonResponse(200, {note_id: 7, results: []}); },
    });
    await worker.send({type: 'omnia-generate', noteId: 7, fields: ['Definition']});
    const headers = worker.requests[0].init.headers || {};
    assert.ok(
      !Object.keys(headers).some(function (k) { return k.toLowerCase() === 'origin'; }),
      'the clipper must not send an Origin header itself'
    );
  },

  'a 409 comes back as the switch to flip, a 503 as a different fix': async function () {
    const conflict = runWorker({
      settings: SETTINGS,
      respond: function () { return jsonResponse(409, {error: 'regenerate_from_clippers off'}); },
    });
    const conflictResponse = await conflict.send({type: 'omnia-generate', noteId: 7});
    assert.strictEqual(conflictResponse.ok, false);
    assert.ok(
      /Regenerate from clippers/.test(conflictResponse.error),
      '409 has ONE remedy and the panel has to name it: ' + conflictResponse.error
    );

    const busy = runWorker({
      settings: SETTINGS,
      respond: function () { return jsonResponse(503, {error: 'smart notes disabled'}); },
    });
    const busyResponse = await busy.send({type: 'omnia-generate', noteId: 7});
    assert.strictEqual(busyResponse.ok, false);
    assert.ok(/Smart Notes/.test(busyResponse.error), busyResponse.error);
    assert.notStrictEqual(
      busyResponse.error,
      conflictResponse.error,
      'two different problems must not read as the same sentence'
    );
  },

  'a /generate is given a deadline, and a missed one says so': async function () {
    const worker = runWorker({
      settings: SETTINGS,
      local: LOCAL,
      respond: function () { return jsonResponse(200, {note_id: 7, results: []}); },
    });
    await worker.send({type: 'omnia-generate', noteId: 7, fields: ['Definition']});
    assert.ok(
      worker.requests[0].init.signal,
      'a fetch with no AbortSignal has no deadline at all: if the answer never comes the ' +
        "panel spins for as long as the browser keeps the worker alive, and the user's own " +
        'request is what they are waiting on'
    );

    const slow = runWorker({
      settings: SETTINGS,
      local: LOCAL,
      // What an aborted fetch rejects with, which is NOT the same as an unreachable service.
      respond: function () {
        const err = new Error('The user aborted a request.');
        err.name = 'AbortError';
        throw err;
      },
    });
    const response = await slow.send({type: 'omnia-generate', noteId: 7});
    assert.strictEqual(response.ok, false);
    assert.ok(
      !/Word Lookup/.test(response.error),
      'a request Omnia spent minutes on must not be reported as "Anki is not running": ' +
        response.error
    );
    assert.ok(
      /still be generating/.test(response.error),
      'the work carries on inside Anki after the clipper gives up, and the message has to say ' +
        'so or the user regenerates it a second time: ' + response.error
    );
  },

  'a service that is not there is reported, not thrown': async function () {
    const worker = runWorker({
      settings: SETTINGS,
      respond: function () { throw new TypeError('Failed to fetch'); },
    });
    const response = await worker.send({type: 'omnia-generate', noteId: 7});
    assert.strictEqual(response.ok, false);
    assert.ok(
      /Word Lookup/.test(response.error),
      'Anki being closed is the commonest failure; say what to switch on: ' + response.error
    );
  },

  'the lookup goes out naming the client': async function () {
    const worker = runWorker({
      settings: SETTINGS,
      respond: function () { return jsonResponse(200, {word: 'run', found: false, cards: []}); },
    });
    const response = await worker.send({type: 'omnia-lookup', word: 'run'});
    assert.strictEqual(response.ok, true);
    assert.ok(
      worker.requests[0].url.indexOf('client=web_clipper') !== -1,
      'the add-on keys per-clipper settings on this parameter: ' + worker.requests[0].url
    );
  },

  'the feature switches are asked for naming the client, and handed on': async function () {
    const served = {lookup: false, add_note: true, regenerate: false, fix_phrase: true};
    const worker = runWorker({
      settings: SETTINGS,
      respond: function () { return jsonResponse(200, served); },
    });
    const response = await worker.send({type: 'omnia-features'});
    assert.deepStrictEqual(JSON.parse(JSON.stringify(response)), {ok: true, features: served});
    assert.ok(/\/features\?client=web_clipper$/.test(worker.requests[0].url));
  },

  'an older Omnia without the switches is an answer, not a throw': async function () {
    const worker = runWorker({
      settings: SETTINGS,
      respond: function () { return jsonResponse(404, {error: 'unknown endpoint'}); },
    });
    const response = await worker.send({type: 'omnia-features'});
    assert.strictEqual(response.ok, false);
  },

  'right-click adds no note while New notes is off in Omnia': async function () {
    const toasts = [];
    const worker = runWorker({
      settings: Object.assign({enabled: true}, SETTINGS),
      respond: function () {
        return jsonResponse(200, {lookup: true, add_note: false, regenerate: false,
          fix_phrase: true});
      },
      tabMessage: function (_tab, message, cb) {
        if (message.type === 'omnia-toast') toasts.push(message.message);
        if (cb) cb();
      },
    });
    const ns = worker.clipper;
    let added = 0;
    const menu = new ns.ContextMenu(new ns.SettingsStore(), {add: async () => { added += 1; }});

    await menu._send({selectionText: 'run'}, {id: 3});

    assert.strictEqual(added, 0, 'a note was added with the switch off');
    assert.ok(/switched off/.test(toasts.join(' ')), toasts.join(' | '));
    assert.ok(/\/features\?client=web_clipper$/.test(worker.requests[0].url));
  },

  'right-click still adds against an Omnia without the switches': async function () {
    const worker = runWorker({
      settings: Object.assign({enabled: true}, SETTINGS),
      respond: function () { return jsonResponse(404, {error: 'unknown endpoint'}); },
      tabMessage: function (_tab, message, cb) {
        if (!cb) return;
        cb(message.type === 'omnia-get-context'
          ? {ok: true, context: {selection: 'run', sentence: 'I run.'}} : undefined);
      },
    });
    const ns = worker.clipper;
    let added = 0;
    const menu = new ns.ContextMenu(new ns.SettingsStore(), {add: async () => { added += 1; }});

    await menu._send({selectionText: 'run'}, {id: 3});

    assert.strictEqual(added, 1, 'an older Omnia must not stop the right-click path');
  },

  'a translation goes out from the worker, and its answer comes back whole': async function () {
    const served = {text: 'run', translation: 'chạy', target: 'Vietnamese', source: 'English'};
    const worker = runWorker({
      settings: SETTINGS,
      respond: function () { return jsonResponse(200, served); },
    });
    const response = await worker.send({
      type: 'omnia-translate', text: 'run', target: 'Vietnamese', refresh: false,
    });
    assert.strictEqual(worker.requests[0].url, 'http://127.0.0.1:8766/translate');
    assert.deepStrictEqual(JSON.parse(worker.requests[0].init.body),
      {text: 'run', target: 'Vietnamese', client: 'web_clipper', refresh: false});
    assert.deepStrictEqual(JSON.parse(JSON.stringify(response)), {ok: true, result: served});
  },

  'each way a translation fails reaches the panel as its own sentence': async function () {
    const fail = async (respond) => {
      const worker = runWorker({settings: SETTINGS, respond: respond});
      const response = await worker.send({type: 'omnia-translate', text: 'x', target: 'Thai'});
      assert.strictEqual(response.ok, false);
      return response.error;
    };
    assert.ok(/^Update Omnia to translate/.test(
      await fail(() => jsonResponse(404, {error: 'unknown endpoint'}))));
    assert.strictEqual(
      await fail(() => jsonResponse(502, {error: 'The model is out of credit.'})),
      'The model is out of credit.');
    assert.strictEqual(
      await fail(() => jsonResponse(503, {error: 'Translate is off.'})), 'Translate is off.');
    assert.ok(/Make sure Anki is running/.test(
      await fail(() => { throw new TypeError('Failed to fetch'); })));
  },

  '"Open in Anki" asks AnkiConnect for the note BY ID': async function () {
    const worker = runWorker({
      settings: SETTINGS,
      respond: function () { return jsonResponse(200, {result: null, error: null}); },
    });
    const response = await worker.send({type: 'omnia-gui-browse', noteId: 42});
    assert.strictEqual(response.ok, true);
    assert.strictEqual(worker.requests[0].url, 'http://127.0.0.1:8765');
    const body = JSON.parse(worker.requests[0].init.body);
    assert.strictEqual(body.action, 'guiBrowse');
    assert.deepStrictEqual(body.params, {query: 'nid:42'});
  },

  'a refused AnkiConnect call is reported to the panel': async function () {
    const worker = runWorker({
      settings: SETTINGS,
      respond: function () {
        return jsonResponse(200, {result: null, error: 'collection is not open'});
      },
    });
    const response = await worker.send({type: 'omnia-gui-browse', noteId: 42});
    assert.strictEqual(response.ok, false);
    assert.strictEqual(response.error, 'collection is not open');
  },

  'the capture path still answers': async function () {
    // The regenerate branches were inserted ahead of it; a `return false` in the wrong place
    // would silence the "+" everywhere.
    const worker = runWorker({
      settings: Object.assign({}, SETTINGS, {enabled: false}),
    });
    const response = await worker.send({type: 'omnia-capture', payload: {selection: 'run'}});
    assert.strictEqual(response.ok, false);
    assert.ok(/disabled/.test(response.error), response.error);
  },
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
