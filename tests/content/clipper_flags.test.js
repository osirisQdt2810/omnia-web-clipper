/**
 * @fileoverview The content script's copy of the "Translate into" setting stays current.
 *
 * Plain Node with `assert`, like the rest of tests/.
 */

'use strict';

const assert = require('assert');
const {loadScripts} = require('../support/classic_scripts');
const {run} = require('../support/fake_page');

const {ClipperFlags} = loadScripts([
  'src/shared/translate_languages.js',
  'src/content/omnia_features.js',
  'src/content/clipper_flags.js',
]);

run({
  'a language changed on the options page reaches a page already open': () => {
    const flags = new ClipperFlags({alive: () => true}, {});
    assert.strictEqual(flags.translateInto, 'Vietnamese');
    flags.onStorageChanged({translateInto: {newValue: 'Korean'}}, 'sync');
    assert.strictEqual(flags.translateInto, 'Korean');
    flags.onStorageChanged({translateInto: {}}, 'sync');
    assert.strictEqual(flags.translateInto, 'Vietnamese', 'a cleared setting is the default');
  },
});
