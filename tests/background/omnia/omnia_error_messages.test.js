/**
 * @fileoverview What a failed request to Omnia actually tells the user.
 *
 * Every lookup failure used to come back as one sentence: "Can't reach Anki's lookup service.
 * Make sure Anki is running with Omnia's Word Lookup feature switched on." That sentence is about
 * ONE cause and was printed for all of them — including the case that produced the first half of
 * this file, where the service address had been typed into the wrong box on the options page.
 * The user was told to go and check a feature that was already on, and the thing that was
 * actually wrong was never mentioned. The /generate and /check halves pin the same rule: a
 * status code on its own is not something a person can act on.
 *
 * Plain Node with `assert`, like the rest of tests/.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const OMNIA = path.join(__dirname, '..', '..', '..', 'src', 'background', 'omnia');

/** Load the endpoints and the messages (which read them) into this realm, in worker order. */
function loadMessages() {
  const scope = {};
  ['omnia_endpoints.js', 'omnia_error_messages.js'].forEach((file) => {
    const source = fs.readFileSync(path.join(OMNIA, file), 'utf8');
    vm.compileFunction(source, ['self'], {filename: file})(scope);
  });
  return scope.OmniaClipper.OmniaErrorMessages;
}

const OmniaErrorMessages = loadMessages();
const {LOOKUP_UNREACHABLE} = OmniaErrorMessages;
const DEFAULT = 'http://127.0.0.1:8766';

const tests = {
  // -- lookup: nothing answered, the one case the original sentence was written for ----------
  'a dead connection keeps the old sentence, and names the address': () => {
    // `fetch` rejects with a TypeError when the connection never happened at all: Anki closed,
    // the wrong port, the feature switched off.
    const message = OmniaErrorMessages.lookup(new TypeError('Failed to fetch'), DEFAULT);
    assert.ok(message.startsWith(LOOKUP_UNREACHABLE), 'a dead connection keeps the old sentence');
    assert.ok(
      message.includes(DEFAULT),
      'and now names the address it tried, so a wrong port is visible: ' + message,
    );
  },

  // -- lookup: the address is not an address ---------------------------------------------------
  'a non-URL address says so rather than blaming the add-on': () => {
    // The case that produced this file: a value pasted into the Lookup service box that is not
    // a URL at all. Every fetch fails, and "make sure Word Lookup is on" sends the user to a
    // switch that is already on.
    const message = OmniaErrorMessages.lookup(new TypeError('Failed to parse URL'), 'a1b2c3d4e5');
    assert.ok(
      message.includes('not a URL'),
      'a non-URL address says so rather than blaming the add-on: ' + message,
    );
    assert.ok(message.includes('options'), 'and says where to fix it: ' + message);
    assert.ok(
      message.includes('http://127.0.0.1:8766'),
      'and what it should say: ' + message,
    );
    assert.ok(
      !message.includes(LOOKUP_UNREACHABLE),
      'and does NOT also claim the service is unreachable',
    );
  },

  // -- lookup: the service answered, and said no -----------------------------------------------
  'an HTTP status is a fact about a service that IS running': () => {
    // Reporting it as unreachable throws away the only piece of information there was.
    const message = OmniaErrorMessages.lookup(new Error('Lookup service answered 500.'), DEFAULT);
    assert.ok(message.includes('answered 500'), 'the status survives: ' + message);
    assert.ok(!message.includes(LOOKUP_UNREACHABLE), 'and is not called unreachable');
    assert.ok(message.includes(DEFAULT), 'and names where: ' + message);
  },

  // -- lookup: it took too long ----------------------------------------------------------------
  'a lookup timeout says so': () => {
    const aborted = new Error('aborted');
    aborted.name = 'AbortError';
    const message = OmniaErrorMessages.lookup(aborted, DEFAULT);
    assert.ok(message.includes('too long'), 'a timeout says so: ' + message);
    assert.ok(!message.includes(LOOKUP_UNREACHABLE), 'a slow service is not a missing one');
  },

  // -- lookup: a trailing slash is not a different address -------------------------------------
  'the address a lookup names is normalised': () => {
    const message = OmniaErrorMessages.lookup(new TypeError('Failed to fetch'), DEFAULT + '/');
    assert.ok(message.includes(DEFAULT + '.'), 'the address is normalised: ' + message);
  },

  // -- /generate -------------------------------------------------------------------------------
  '409 and 503 are different sentences, each naming its own remedy': () => {
    const conflict = OmniaErrorMessages.generate(409, null);
    const unavailable = OmniaErrorMessages.generate(503, null);
    assert.notStrictEqual(conflict, unavailable, 'two different problems, two different fixes');
    assert.ok(
      /Regenerate from clippers/.test(conflict),
      '409 means ONE checkbox in Anki; the message has to name it'
    );
    assert.ok(
      /Smart Notes/.test(unavailable) && /Anki/.test(unavailable),
      '503 means the Smart Notes plugin is off (or Anki is busy) — say so'
    );
    assert.ok(!/409/.test(conflict), 'a bare status code is not something a person can act on');
  },

  '403 says something that is true, and something that can be done': () => {
    const message = OmniaErrorMessages.generate(403, null);
    assert.ok(
      !/allow this extension/.test(message),
      'the add-on allows EVERY chrome-extension:// origin, by scheme and deliberately (the id ' +
        'differs between an unpacked load and a Web Store install). "The add-on has to allow ' +
        'this extension explicitly" describes an allowlist that does not exist: ' + message
    );
    assert.ok(
      /background worker|service worker/.test(message),
      'a 403 reaching this extension means the request was not the one the service worker ' +
        'makes — that is what the message has to say, because it is the only true thing ' +
        'about it: ' + message
    );
  },

  "the server's own detail is kept alongside the mapped sentence": () => {
    const message = OmniaErrorMessages.generate(503, {error: 'collection is busy'});
    assert.ok(/Smart Notes/.test(message), 'the actionable sentence still leads');
    assert.ok(/collection is busy/.test(message), 'and the detail is not thrown away');
  },

  // -- /check ----------------------------------------------------------------------------------
  'an Anki without Phrase Check is an update, not a setting': () => {
    // The one failure nobody would think to test and everybody will hit: the extension updates
    // from the Web Store on its own, the add-on does not. A 404 here means the endpoint does
    // not exist, and no amount of looking through Omnia's settings will produce it.
    const message = OmniaErrorMessages.check(404, null);
    assert.ok(/update the add-on/i.test(message), message);
    assert.ok(!/switched off/i.test(message), 'it sent them hunting for a toggle');
  },

  'off and broken are told apart, and broken keeps the provider s words': () => {
    const off = OmniaErrorMessages.check(503, null);
    assert.ok(/switched off/i.test(off) && /Tools/.test(off), off);

    const broke = OmniaErrorMessages.check(502, {error: 'HTTP 401: invalid api key'});
    assert.ok(broke.includes('invalid api key'), 'the provider’s reason was swallowed: ' + broke);
    assert.ok(!/switched off/i.test(broke), 'a failed check was reported as a disabled one');
  },

  'an unknown status still says something rather than nothing': () => {
    assert.ok(OmniaErrorMessages.check(418, null).includes('418'));
  },

  // -- /translate ------------------------------------------------------------------------------
  'an Omnia without Translate says to update, whatever its body says': () => {
    for (const payload of [null, {error: 'unknown endpoint'}]) {
      const message = OmniaErrorMessages.translate(404, payload);
      assert.ok(/^Update Omnia to translate/.test(message), message);
      assert.ok(!/unknown endpoint/.test(message), message);
    }
  },

  'the other translate failures are Omnia s own sentence, as it is': () => {
    for (const status of [400, 502, 503]) {
      assert.strictEqual(OmniaErrorMessages.translate(status, {error: 'What Omnia said'}),
        'What Omnia said');
      assert.ok(OmniaErrorMessages.translate(status, null), status + ' has no fallback');
    }
    assert.ok(/switched off/.test(OmniaErrorMessages.translate(503, null)));
  },

  // -- /check/save -----------------------------------------------------------------------------
  'a save Omnia could not do says so in Omnia s words, and only once': () => {
    // Omnia's 503 sentence is the accurate half (off, or busy?), so it wins over the fallback;
    // and a remedy Omnia already gave is not appended a second time.
    assert.strictEqual(
      OmniaErrorMessages.save(503, {error: 'Anki is busy.'}),
      'Anki is busy.'
    );
    const remedy = 'Reload the extension (or the page) and try again.';
    assert.strictEqual(OmniaErrorMessages.save(403, {error: 'Refused. ' + remedy}),
      'Refused. ' + remedy);
  },

  'a save remedy follows a full stop, even when Omnia left one out': () => {
    assert.strictEqual(
      OmniaErrorMessages.save(404, {error: 'No such endpoint'}),
      'No such endpoint. Update it (Tools → Add-ons → Check for Updates), then try again.'
    );
    assert.strictEqual(
      OmniaErrorMessages.save(404, null),
      'The Omnia add-on in Anki cannot save corrections yet. ' +
        'Update it (Tools → Add-ons → Check for Updates), then try again.'
    );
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
