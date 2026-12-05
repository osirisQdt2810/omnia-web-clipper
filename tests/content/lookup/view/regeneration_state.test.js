/**
 * @fileoverview What each matched note is generating, keyed by note, with no browser.
 *
 * Plain Node with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {loadScripts, contentScripts} = require('../../../support/classic_scripts');

// The view modules, in the manifest's order (each reads the ones before it at load).
const {RegenerationState} = loadScripts(
  contentScripts((file) => file.indexOf('/lookup/view/') !== -1 || /ui\/html\.js$/.test(file))
);

const tests = {
  'two notes may generate at once; one field of one note may not run twice': function () {
    const regen = new RegenerationState();
    regen.start(11, ['Audio']);

    assert.strictEqual(
      regen.canStart(22, ['Audio']),
      true,
      'two notes are two requests against two notes; the panel can only send them by ' +
        'switching, and refusing the second would make the switcher a trap'
    );
    assert.strictEqual(
      regen.canStart(11, ['Audio']),
      false,
      'the same field of the same note is ONE generation — a second request pays twice'
    );
    assert.strictEqual(
      regen.canStart(11, ['Example']),
      true,
      'a different field of the same note is a different generation'
    );
    assert.strictEqual(
      regen.canStart(11, null),
      false,
      '"Generate all" covers the field already running, so it waits for the note'
    );

    regen.settle(11, ['Audio'], {});
    assert.strictEqual(regen.canStart(11, ['Audio']), true, 'an answered field may be asked again');
  },

  'a whole-note run holds the note, and settles all of it': function () {
    const regen = new RegenerationState();
    regen.start(11, null);
    assert.strictEqual(regen.busy(11), 'all', 'every field of the note spins for "Generate all"');
    assert.strictEqual(regen.canStart(11, ['Audio']), false);
    assert.strictEqual(regen.canStart(22, null), true, 'a different note is untouched');

    regen.settle(11, null, {Audio: 'needs Definition'});
    assert.deepStrictEqual(
      regen.busy(11),
      [],
      'a whole-note request asked for every field, so a field the answer never named has to ' +
        'stop spinning too — otherwise it spins for ever'
    );
    assert.strictEqual(regen.messages(11).Audio, 'needs Definition');
  },

  'a failed request reports on its own note, in the right place': function () {
    const regen = new RegenerationState();
    regen.start(11, ['Audio']);
    regen.start(22, null);

    regen.fail(11, ['Audio'], 'Omnia did not answer.');
    assert.strictEqual(regen.messages(11).Audio, 'Omnia did not answer.');
    assert.strictEqual(regen.error(11), '', 'a single-field failure belongs under that field');
    assert.deepStrictEqual(
      regen.messages(22),
      {},
      "note 22 must learn nothing about a request that was not about it"
    );
    assert.strictEqual(regen.busy(22), 'all', "and its own run must not be settled by note 11's");

    regen.fail(22, null, 'Smart Notes is not available right now.');
    assert.strictEqual(
      regen.error(22),
      'Smart Notes is not available right now.',
      'a whole-note failure has nowhere to sit but the note'
    );
    assert.strictEqual(regen.error(11), '', 'and not on any other note');
  },

  'asking again drops the reason the last answer gave': function () {
    const regen = new RegenerationState();
    regen.setMessage(11, 'Audio', 'needs Definition');
    regen.setError(11, 'Regenerating is switched off.');
    regen.start(11, ['Audio']);
    assert.deepStrictEqual(
      regen.messages(11),
      {},
      'leaving "needs Definition" under a spinner claims an answer that no longer applies'
    );
    assert.strictEqual(regen.error(11), '', 'and the same goes for the note-wide reason');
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
