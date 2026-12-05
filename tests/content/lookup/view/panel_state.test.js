/**
 * @fileoverview The open lookup panel's state, which is where the note switch used to lose track
 * of a request -- which NOTE an answer belongs to when the user has moved on.
 *
 * Plain Node with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {loadScripts, contentScripts} = require('../../../support/classic_scripts');
const {twinNoteResult, field} = require('../../../support/lookup_payloads');

// The view modules, in the manifest's order (each reads the ones before it at load).
const {PanelState} = loadScripts(
  contentScripts((file) => file.indexOf('/lookup/view/') !== -1 || /ui\/html\.js$/.test(file))
);

const tests = {
  'an answer for the note you left does not land on the note you are reading': function () {
    const state = new PanelState('run', twinNoteResult(), null);
    state.regeneration.start(11, ['Audio']);
    assert.strictEqual(state.showNote(1), true, 'the switcher must move to the second match');

    // Note 11's answer arrives NOW, while note 22 is the one on screen. Both have an "Audio".
    state.applyAnswer(11, ['Audio'], [
      {field: 'Audio', status: 'blocked', message: 'needs Definition'},
    ]);

    const shown = state.model();
    assert.strictEqual(shown.noteId, 22, 'the panel moved off the note that was generating');
    assert.strictEqual(
      field(shown, 'Audio').note,
      '',
      'note 11 was told its Audio needs a Definition, and the reason was printed under note ' +
        "22's Audio — a sentence about a note the user is not even looking at"
    );
    assert.deepStrictEqual(shown.extraNotes, [], 'nor as a loose line under the note');
    assert.strictEqual(shown.error, '', 'nor as a panel-wide failure');

    state.showNote(0);
    assert.strictEqual(
      field(state.model(), 'Audio').note,
      'needs Definition',
      'the answer still has to be there for the note it was actually about'
    );
  },

  "a note's in-flight run survives being switched away from": function () {
    const state = new PanelState('run', twinNoteResult(), null);
    state.regeneration.start(11, ['Audio']);
    state.showNote(1);

    assert.deepStrictEqual(
      state.regeneration.busy(11),
      ['Audio'],
      'switching notes cleared the marker of a request that is still in flight'
    );
    assert.strictEqual(
      state.regeneration.canStart(11, ['Audio']),
      false,
      'with the marker gone the button comes back to life, and a second press pays for the ' +
        'same generation twice'
    );
    assert.strictEqual(
      field(state.model(), 'Audio').busy,
      false,
      "note 22 is not generating, so its Audio must not spin on note 11's account"
    );

    state.showNote(0);
    assert.strictEqual(
      field(state.model(), 'Audio').busy,
      true,
      'and the spinner is still there on the note that IS generating'
    );
  },

  'the model draws the note on screen, with that note\'s state': function () {
    const state = new PanelState('run', twinNoteResult(), {selection: 'run'});
    state.regeneration.setMessage(11, 'Audio', 'note 11 says so');
    state.regeneration.setError(22, 'note 22 says so');

    const first = state.model();
    assert.strictEqual(field(first, 'Audio').note, 'note 11 says so');
    assert.strictEqual(first.error, '', "note 22's panel message is not note 11's");
    assert.strictEqual(first.canAdd, true, 'the capture is in hand, so "Add to Anki" is offered');

    state.showNote(1);
    const second = state.model();
    assert.strictEqual(second.error, 'note 22 says so');
    assert.strictEqual(field(second, 'Audio').note, '', 'and note 11\'s message stayed behind');
  },

  'switching to nowhere is not a switch': function () {
    const state = new PanelState('run', twinNoteResult(), null);
    assert.strictEqual(state.showNote(0), false, 'the note already on screen has not changed');
    assert.strictEqual(state.showNote(9), false, 'there is no ninth match to show');
    assert.strictEqual(state.showNote(-1), false);
    assert.strictEqual(state.index, 0, 'and none of that moved the panel');
    assert.strictEqual(state.noteId(), 11);
  },

  'a fresher answer keeps the reader on the same NOTE, not the same slot': function () {
    const state = new PanelState('run', twinNoteResult(), null);
    state.showNote(1);
    assert.strictEqual(state.noteId(), 22);

    // The lookup is run again (a lost /generate answer) and comes back ordered differently.
    const fresher = twinNoteResult();
    fresher.cards.reverse();
    state.adoptResult(fresher);
    assert.strictEqual(
      state.noteId(),
      22,
      'the reader was moved to a different note by a refresh they did not ask for'
    );

    // And a note that has GONE falls back to the first match rather than to nothing.
    const without = twinNoteResult();
    without.cards = [without.cards[0]];
    state.adoptResult(without);
    assert.strictEqual(state.noteId(), 11);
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
