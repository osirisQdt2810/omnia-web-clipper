/**
 * @fileoverview What the lookup panel says about regenerating, and that it says it once.
 *
 * Plain Node with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {loadScripts, contentScripts, readSource} = require('../../../support/classic_scripts');

// The view modules, in the manifest's order (each reads the ones before it at load).
const {LookupMessages} = loadScripts(
  contentScripts((file) => file.indexOf('/lookup/view/') !== -1 || /ui\/html\.js$/.test(file))
);

/** The one file the panel's sentences are defined in. */
const DEFINITION = 'src/content/lookup/view/lookup_messages.js';

/** The worker's /generate wording, which the panel's wording is held against below. */
const {OmniaErrorMessages} = loadScripts([
  'src/background/omnia/omnia_endpoints.js',
  'src/background/omnia/omnia_error_messages.js',
]);

const tests = {
  'the "Regenerate from clippers" remedy names the tab that holds it': function () {
    // The switch is on the GENERAL tab of Smart Notes' options (sn-opt-regen-clippers sits in
    // the general pane, and omnia's own word_lookup message says "Smart Notes → General"). The
    // Integrations tab holds the per-clipper integration toggles and nothing else, so a user
    // sent there finds a list of clippers with no switch of that name anywhere on it.
    [LookupMessages.REGENERATE_OFF, OmniaErrorMessages.generate(409, null)].forEach(
      function (message) {
        assert.ok(/Regenerate from clippers/.test(message), message);
        assert.ok(
          /General/.test(message) && !/Integrations/.test(message),
          'the remedy points at the wrong tab: ' + message
        );
      }
    );
  },

  'the two halves share ONE definition of the panel messages': function () {
    // Every content script but the one that defines them: a copy anywhere else drifts, and the
    // tests only pin one of them.
    const copies = contentScripts((file) => file !== DEFINITION).filter(function (file) {
      return readSource(file).indexOf('Regenerate from clippers') !== -1;
    });
    assert.deepStrictEqual(
      copies,
      [],
      'the reason is re-worded outside ' + DEFINITION + '; two copies drift, and the tests ' +
        'only pin one of them'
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
