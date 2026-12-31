/**
 * @fileoverview The URLs of the Omnia add-on's own loopback service.
 *
 * Plain Node with `assert`, like the rest of tests/. The class is evaluated as SOURCE because it
 * is a classic script that attaches itself to the `OmniaClipper` namespace.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', '..', '..', 'src', 'background', 'omnia',
  'omnia_endpoints.js');

/** Load the class into this realm. */
function loadEndpoints() {
  const scope = {};
  vm.compileFunction(fs.readFileSync(FILE, 'utf8'), ['self'], {filename: FILE})(scope);
  return scope.OmniaClipper.OmniaEndpoints;
}

const OmniaEndpoints = loadEndpoints();

const tests = {
  'the features URL names the client': () => {
    assert.strictEqual(
      new OmniaEndpoints('http://127.0.0.1:8766/').features(),
      'http://127.0.0.1:8766/features?client=web_clipper'
    );
  },

  'the translate URL is the same service, a different path': () => {
    assert.strictEqual(
      new OmniaEndpoints('http://127.0.0.1:8766/').translate(), 'http://127.0.0.1:8766/translate'
    );
  },

  'the lookup URL names the client': () => {
    const url = new OmniaEndpoints('http://127.0.0.1:8766/').lookup('give up');
    assert.ok(
      url.indexOf('client=web_clipper') !== -1,
      'the add-on keys its per-clipper settings on this; without it the web clipper is anonymous'
    );
    assert.ok(url.indexOf('word=give%20up') !== -1, 'the word must be encoded');
    assert.strictEqual(
      url.indexOf('http://127.0.0.1:8766/lookup?'),
      0,
      'a configured URL with a trailing slash must not produce a double slash'
    );
    assert.strictEqual(OmniaEndpoints.CLIENT, 'web_clipper');
  },

  'the generate URL is the same service, a different path': () => {
    assert.strictEqual(
      new OmniaEndpoints('http://127.0.0.1:8766/').generate(),
      'http://127.0.0.1:8766/generate'
    );
  },

  'the check URL hangs off the configured base, trailing slash or not': () => {
    assert.strictEqual(
      new OmniaEndpoints('http://127.0.0.1:8766/').check(),
      'http://127.0.0.1:8766/check'
    );
    assert.strictEqual(
      new OmniaEndpoints('http://127.0.0.1:8766').check(),
      'http://127.0.0.1:8766/check'
    );
  },

  'a correction is saved under the check endpoint': () => {
    assert.strictEqual(
      new OmniaEndpoints('http://127.0.0.1:8766//').save(),
      'http://127.0.0.1:8766/check/save'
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
