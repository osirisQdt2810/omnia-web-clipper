/**
 * @fileoverview The Omnia client's requests: budgets, and what each way of failing says.
 *
 * /generate, /check and /check/save are one request shape with three budgets and three
 * vocabularies. These pin that each keeps its OWN: a timed-out check must not claim to be a
 * regenerate, and a save's non-JSON answer must name the save. Plain Node with `assert`; fetch
 * is a stand-in the test scripts, so nothing touches the network.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const OMNIA = path.join(__dirname, '..', '..', '..', 'src', 'background', 'omnia');

/**
 * Load the client (and the two classes it reads at load) with a scripted fetch.
 * @param {function(string, !Object): *} respond What fetch does.
 * @return {{OmniaClient: !Function, OmniaErrorMessages: !Function, requests: !Array}}
 */
function loadClient(respond) {
  const requests = [];
  const sandbox = {
    self: {},
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    AbortController: AbortController,
    fetch: async function (url, init) {
      requests.push({url: url, init: init});
      return respond(url, init);
    },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  ['omnia_endpoints.js', 'omnia_error_messages.js', 'omnia_client.js'].forEach((file) => {
    vm.runInContext(fs.readFileSync(path.join(OMNIA, file), 'utf8'), sandbox);
  });
  const ns = sandbox.self.OmniaClipper;
  return {OmniaClient: ns.OmniaClient, OmniaErrorMessages: ns.OmniaErrorMessages, requests};
}

/** An error shaped like the one an aborted fetch or body read rejects with. */
function abortError() {
  const err = new Error('The user aborted a request.');
  err.name = 'AbortError';
  return err;
}

/** The message a call rejects with. */
async function rejection(promise) {
  try {
    await promise;
  } catch (err) {
    return err.message;
  }
  throw new Error('the call did not reject');
}

const BASE = 'http://127.0.0.1:8766';
const notJson = () => ({ok: true, status: 200, json: async () => { throw new SyntaxError('x'); }});

const tests = {
  'the check gets its own budget, far shorter than a whole note s': () => {
    const {OmniaClient} = loadClient(() => ({}));
    // The user is watching a spinner over a selected phrase; /generate's five minutes would be
    // the panel lying about being busy for four and a half of them.
    assert.ok(
      OmniaClient.CHECK_TIMEOUT_MS < OmniaClient.GENERATE_TIMEOUT_MS,
      'a phrase check may run as long as a whole note'
    );
    assert.ok(OmniaClient.CHECK_TIMEOUT_MS >= 30000, 'too eager to let a slow model answer');
  },

  'each request names itself when its answer is not JSON': async () => {
    const {OmniaClient} = loadClient(notJson);
    const client = new OmniaClient(BASE);
    assert.strictEqual(
      await rejection(client.generate(7, null)),
      'Omnia returned a non-JSON answer to the regenerate request.'
    );
    assert.strictEqual(
      await rejection(client.check('x', '', false)),
      'Omnia returned a non-JSON answer to the correction request.'
    );
    assert.strictEqual(
      await rejection(client.save('x', 'written')),
      'Omnia returned a non-JSON answer to the save request.'
    );
  },

  'each request reports its OWN missed deadline': async () => {
    const {OmniaClient, OmniaErrorMessages} = loadClient(() => { throw abortError(); });
    const client = new OmniaClient(BASE);
    assert.strictEqual(await rejection(client.generate(7)), OmniaErrorMessages.GENERATE_TIMED_OUT);
    assert.strictEqual(await rejection(client.check('x')), OmniaErrorMessages.CHECK_TIMED_OUT);
    assert.strictEqual(await rejection(client.save('x')), OmniaErrorMessages.SAVE_TIMED_OUT);
  },

  'a deadline missed while reading the answer is still a missed deadline': async () => {
    const {OmniaClient, OmniaErrorMessages} = loadClient(() => ({
      ok: true, status: 200, json: async () => { throw abortError(); },
    }));
    assert.strictEqual(
      await rejection(new OmniaClient(BASE).check('x')),
      OmniaErrorMessages.CHECK_TIMED_OUT
    );
  },

  'nothing answering is the unreachable sentence, whichever request it was': async () => {
    const {OmniaClient, OmniaErrorMessages} = loadClient(() => {
      throw new TypeError('Failed to fetch');
    });
    const client = new OmniaClient(BASE);
    for (const call of [client.generate(7), client.check('x'), client.save('x')]) {
      assert.strictEqual(await rejection(call), OmniaErrorMessages.LOOKUP_UNREACHABLE);
    }
  },

  'an HTTP failure is worded by the request that failed': async () => {
    const {OmniaClient, OmniaErrorMessages} = loadClient(() => ({
      ok: false, status: 404, json: async () => { throw new Error('no body'); },
    }));
    const client = new OmniaClient(BASE);
    assert.strictEqual(await rejection(client.generate(7)), OmniaErrorMessages.generate(404, null));
    assert.strictEqual(await rejection(client.check('x')), OmniaErrorMessages.check(404, null));
    assert.strictEqual(await rejection(client.save('x')), OmniaErrorMessages.save(404, null));
  },

  'a check and a save post what Omnia reads, and nothing else': async () => {
    const {OmniaClient, requests} = loadClient(() => ({
      ok: true, status: 200, json: async () => ({}),
    }));
    const client = new OmniaClient(BASE + '/');
    await client.check('  a phrase ', 'spoken', 1);
    await client.save('a phrase', undefined);
    assert.strictEqual(requests[0].url, BASE + '/check');
    assert.deepStrictEqual(JSON.parse(requests[0].init.body),
      {text: '  a phrase ', mode: 'spoken', refresh: true});
    assert.strictEqual(requests[1].url, BASE + '/check/save');
    // The save names the clipper: each one saves to its own deck and note type in Omnia.
    assert.deepStrictEqual(JSON.parse(requests[1].init.body),
      {text: 'a phrase', mode: '', client: 'web_clipper'});
    assert.ok(requests.every((r) => r.init.method === 'POST' && r.init.signal));
  },

  'a translation posts the text, the language and the clipper': async () => {
    const {OmniaClient, requests} = loadClient(() => ({
      ok: true, status: 200, json: async () => ({translation: 'x'}),
    }));
    await new OmniaClient(BASE + '/').translate('one\ntwo', 'Vietnamese');
    assert.strictEqual(requests[0].url, BASE + '/translate');
    assert.strictEqual(requests[0].init.method, 'POST');
    assert.deepStrictEqual(JSON.parse(requests[0].init.body),
      {text: 'one\ntwo', target: 'Vietnamese', client: 'web_clipper', refresh: false});
  },

  'a translation has its own words for a missed deadline and a bad answer': async () => {
    const late = loadClient(() => { throw abortError(); });
    assert.strictEqual(
      await rejection(new late.OmniaClient(BASE).translate('x', 'Thai')),
      late.OmniaErrorMessages.TRANSLATE_TIMED_OUT
    );
    const odd = loadClient(notJson);
    assert.strictEqual(
      await rejection(new odd.OmniaClient(BASE).translate('x', 'Thai')),
      'Omnia returned a non-JSON answer to the translation request.'
    );
  },

  'the feature switches are a GET naming the clipper, under a deadline': async () => {
    const served = {lookup: true, add_note: false, regenerate: false, fix_phrase: true};
    const {OmniaClient, requests} = loadClient(() => ({
      ok: true, status: 200, json: async () => served,
    }));
    assert.deepStrictEqual(await new OmniaClient(BASE).features(), served);
    assert.strictEqual(requests[0].url, BASE + '/features?client=web_clipper');
    assert.strictEqual(requests[0].init.method, 'GET');
    assert.ok(requests[0].init.signal, 'a service that never answers must not hang the pill');
  },

  'an Omnia without the route is a failure the caller turns into every button': async () => {
    const {OmniaClient} = loadClient(() => ({ok: false, status: 404}));
    assert.strictEqual(
      await rejection(new OmniaClient(BASE).features()), 'Features answered 404.'
    );
  },

  'a lookup that is answered with a failure says the status': async () => {
    const {OmniaClient, requests} = loadClient(() => ({ok: false, status: 500}));
    assert.strictEqual(
      await rejection(new OmniaClient(BASE).lookup('run')),
      'Lookup service answered 500.'
    );
    assert.strictEqual(requests[0].init.method, 'GET');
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
