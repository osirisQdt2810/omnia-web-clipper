/**
 * @fileoverview The AnkiConnect client: what it sends, and what each failure says.
 *
 * Plain Node with `assert`. AnkiConnectClient is evaluated as SOURCE (a classic script) with a
 * scripted fetch, so nothing touches the network.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', '..', 'src', 'shared', 'anki_connect_client.js');

/** Load the client with a scripted fetch; returns the class and the requests it made. */
function loadClient(respond) {
  const requests = [];
  const sandbox = {
    self: {},
    fetch: async (url, init) => {
      requests.push({url: url, init: init});
      return respond();
    },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(FILE, 'utf8'), sandbox);
  return {AnkiConnectClient: sandbox.self.OmniaClipper.AnkiConnectClient, requests: requests};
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

const answer = (body) => () => ({ok: true, status: 200, json: async () => body});

const tests = {
  'a call is a v6 POST carrying the key only when there is one': async () => {
    const {AnkiConnectClient, requests} = loadClient(answer({result: 6, error: null}));
    assert.strictEqual(await new AnkiConnectClient('http://a', 'k').call('version'), 6);
    assert.deepStrictEqual(JSON.parse(requests[0].init.body),
      {action: 'version', version: 6, params: {}, key: 'k'});
    await AnkiConnectClient.fromSettings({ankiConnectUrl: 'http://b', apiKey: ''})
      .call('deckNames', {x: 1});
    assert.strictEqual(requests[1].url, 'http://b');
    assert.deepStrictEqual(JSON.parse(requests[1].init.body),
      {action: 'deckNames', version: 6, params: {x: 1}});
  },

  'AnkiConnect s own error is raised in its own words': async () => {
    const {AnkiConnectClient} = loadClient(answer({result: null, error: 'deck was not found'}));
    assert.strictEqual(await rejection(new AnkiConnectClient('http://a').call('x')),
      'deck was not found');
  },

  'nothing answering names the likely causes and the address': async () => {
    const {AnkiConnectClient} = loadClient(() => { throw new TypeError('Failed to fetch'); });
    const message = await rejection(new AnkiConnectClient('http://127.0.0.1:8765').call('x'));
    assert.ok(message.startsWith('Could not reach AnkiConnect at http://127.0.0.1:8765.'), message);
    assert.ok(/webCorsOriginList/.test(message) && /Failed to fetch/.test(message), message);
  },

  'an HTTP failure and a non-JSON answer are told apart': async () => {
    const http = loadClient(() => ({ok: false, status: 403, statusText: 'Forbidden'}));
    assert.strictEqual(await rejection(new http.AnkiConnectClient('http://a').call('x')),
      'AnkiConnect HTTP 403 Forbidden');
    const garbled = loadClient(() => ({ok: true, json: async () => { throw new Error('x'); }}));
    assert.strictEqual(await rejection(new garbled.AnkiConnectClient('http://a').call('x')),
      'AnkiConnect returned a non-JSON response.');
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
