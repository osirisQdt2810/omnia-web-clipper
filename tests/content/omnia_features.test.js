/**
 * @fileoverview Reading Omnia's answer about which buttons this clipper shows.
 *
 * Plain Node with `assert`, like the rest of tests/.
 */

'use strict';

const assert = require('assert');
const {loadScripts} = require('../support/classic_scripts');

const {OmniaFeatures} = loadScripts(['src/content/omnia_features.js']);
const ALL_ON = {lookup: true, addNote: true, regenerate: true, fixPhrase: true};

const tests = {
  'the switches Omnia serves are the ones shown': () => {
    const features = OmniaFeatures.fromAnswer({
      ok: true,
      features: {lookup: false, add_note: true, regenerate: false, fix_phrase: true},
    });
    assert.deepStrictEqual(features, {
      lookup: false, addNote: true, regenerate: false, fixPhrase: true,
    });
  },

  'no answer, a failure or an older Omnia shows every button': () => {
    [undefined, null, {ok: false, error: 'Features answered 404.'}, {ok: true},
      {ok: true, features: 'nope'}].forEach((response) => {
      assert.deepStrictEqual(OmniaFeatures.fromAnswer(response), ALL_ON, String(response));
    });
  },

  'a key Omnia does not send is on; only an explicit false hides': () => {
    const features = OmniaFeatures.fromAnswer({ok: true, features: {fix_phrase: 0}});
    assert.deepStrictEqual(features, ALL_ON);
  },

  'two answers that show the same buttons are the same': () => {
    assert.ok(OmniaFeatures.same(OmniaFeatures.ALL_ON, ALL_ON));
    assert.ok(!OmniaFeatures.same(ALL_ON, Object.assign({}, ALL_ON, {lookup: false})));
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
