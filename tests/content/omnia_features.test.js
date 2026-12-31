/**
 * @fileoverview Reading Omnia's answer about which buttons this clipper shows.
 *
 * Plain Node with `assert`, like the rest of tests/.
 */

'use strict';

const assert = require('assert');
const {loadScripts} = require('../support/classic_scripts');

const {OmniaFeatures} = loadScripts(['src/content/omnia_features.js']);
// What shows when Omnia said nothing: everything but Translate, which needs an Omnia that has it.
const DEFAULTS = {
  lookup: true, addNote: true, regenerate: true, fixPhrase: true, translate: false,
};

const tests = {
  'the switches Omnia serves are the ones shown': () => {
    const features = OmniaFeatures.fromAnswer({
      ok: true,
      features: {lookup: false, add_note: true, regenerate: false, fix_phrase: true,
        translate: true},
    });
    assert.deepStrictEqual(features, {
      lookup: false, addNote: true, regenerate: false, fixPhrase: true, translate: true,
    });
  },

  'no answer, a failure or an older Omnia shows every button but Translate': () => {
    [undefined, null, {ok: false, error: 'Features answered 404.'}, {ok: true},
      {ok: true, features: 'nope'}].forEach((response) => {
      assert.deepStrictEqual(OmniaFeatures.fromAnswer(response), DEFAULTS, String(response));
    });
  },

  'a key Omnia does not send is on; only an explicit false hides': () => {
    const features = OmniaFeatures.fromAnswer({ok: true, features: {fix_phrase: 0}});
    assert.deepStrictEqual(features, DEFAULTS);
  },

  'only an explicit true shows Translate': () => {
    [undefined, null, false, 1, 'true'].forEach((translate) => {
      const features = OmniaFeatures.fromAnswer({ok: true, features: {translate: translate}});
      assert.strictEqual(features.translate, false, String(translate));
    });
    assert.ok(OmniaFeatures.fromAnswer({ok: true, features: {translate: true}}).translate);
  },

  'two answers that show the same buttons are the same': () => {
    assert.ok(OmniaFeatures.same(OmniaFeatures.DEFAULTS, DEFAULTS));
    assert.ok(!OmniaFeatures.same(DEFAULTS, Object.assign({}, DEFAULTS, {lookup: false})));
    assert.ok(!OmniaFeatures.same(DEFAULTS, Object.assign({}, DEFAULTS, {translate: true})));
  },
};

let failed = 0;
Object.keys(tests).forEach((name) => {
  try {
    tests[name]();
    console.log('  ok   ' + name);
  } catch (err) {
    failed += 1;
    console.log('  FAIL ' + name + '\n       ' + err.message);
  }
});
if (failed) {
  console.log('\n' + failed + ' failing');
  process.exit(1);
}
