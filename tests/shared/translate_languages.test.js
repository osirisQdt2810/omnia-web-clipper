/**
 * @fileoverview The languages on offer, and how a stored one is read.
 *
 * Plain Node with `assert`, like the rest of tests/.
 */

'use strict';

const assert = require('assert');
const {loadScripts} = require('../support/classic_scripts');
const {run} = require('../support/fake_page');

const {TranslateLanguages, SettingsStore} = loadScripts([
  'src/shared/translate_languages.js', 'src/shared/settings_store.js',
]);

run({
  'the default is Vietnamese, in the list and in the settings alike': () => {
    assert.strictEqual(TranslateLanguages.DEFAULT, 'Vietnamese');
    assert.strictEqual(SettingsStore.DEFAULTS.translateInto, TranslateLanguages.DEFAULT);
    assert.strictEqual(TranslateLanguages.ALL.length, 13);
    assert.ok(TranslateLanguages.ALL.includes(TranslateLanguages.DEFAULT));
  },

  'a stored language outside the list is kept; a blank one is the default': () => {
    assert.strictEqual(TranslateLanguages.read('Dutch'), 'Dutch');
    [undefined, null, '', '  ', 7].forEach((stored) =>
      assert.strictEqual(TranslateLanguages.read(stored), 'Vietnamese'));
  },

  'a picker also offers what is not in the list, once': () => {
    const choices = TranslateLanguages.choices('Dutch', 'Dutch', 'French', '');
    assert.deepStrictEqual(choices, TranslateLanguages.ALL.concat(['Dutch']));
  },
});
