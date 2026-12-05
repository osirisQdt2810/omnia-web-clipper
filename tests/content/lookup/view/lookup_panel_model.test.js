/**
 * @fileoverview The lookup panel's view model, with no browser.
 *
 * What is checked here is the part a screenshot cannot: which note the switcher points at, why a
 * field says it cannot be regenerated, and what an older add-on's payload degrades to. Plain Node
 * with `assert`, no framework; the classic scripts are evaluated as SOURCE
 * (tests/support/classic_scripts.js).
 */

'use strict';

const assert = require('assert');
const {loadScripts, contentScripts} = require('../../../support/classic_scripts');
const {twoNoteResult, field} = require('../../../support/lookup_payloads');

// The view modules, in the manifest's order (each reads the ones before it at load).
const {LookupMessages, LookupPanelModel} = loadScripts(
  contentScripts((file) => file.indexOf('/lookup/view/') !== -1 || /ui\/html\.js$/.test(file))
);

const tests = {
  'the switcher names every match and marks the one on screen': function () {
    const model = LookupPanelModel.build(twoNoteResult(), 0, {});
    assert.strictEqual(model.switcher.length, 2, 'both matches must be reachable');
    assert.deepStrictEqual(
      model.switcher.map(function (s) {
        return s.label;
      }),
      ['run', 'Phrasal Verb'],
      'the label is the title, falling back to the note type (desktop _switcher)'
    );
    assert.deepStrictEqual(
      model.switcher.map(function (s) {
        return s.active;
      }),
      [true, false],
      'without a highlight the switcher cannot say which note you are reading'
    );
  },

  'switching shows THAT note, not the top hit': function () {
    const result = twoNoteResult();
    const model = LookupPanelModel.build(result, 1, {});
    assert.strictEqual(model.noteId, 22, 'the panel still rendered the first match');
    assert.strictEqual(model.index, 1);
    assert.deepStrictEqual(
      model.fields.map(function (f) {
        return f.name;
      }),
      ['Meaning'],
      'the fields must come from the SELECTED note; the right note is not always the top hit'
    );
    assert.deepStrictEqual(
      model.switcher.map(function (s) {
        return s.active;
      }),
      [false, true]
    );
  },

  'an out-of-range index falls back to the first note': function () {
    const result = twoNoteResult();
    assert.strictEqual(LookupPanelModel.build(result, 7, {}).noteId, 11);
    assert.strictEqual(LookupPanelModel.build(result, -1, {}).noteId, 11);
  },

  'a switcher label is truncated exactly as the desktop panel truncates it': function () {
    assert.strictEqual(LookupPanelModel.truncateLabel('x'.repeat(22)), 'x'.repeat(22), '22 fits');
    assert.strictEqual(
      LookupPanelModel.truncateLabel('x'.repeat(23)),
      'x'.repeat(21) + '…',
      'past 22 the desktop keeps 21 characters and an ellipsis'
    );
    assert.strictEqual(
      LookupPanelModel.switcherLabel({note_id: 99}),
      'note 99',
      'a note with neither title nor type still needs a label you can press'
    );
  },

  'a single match gets no switcher': function () {
    const result = twoNoteResult();
    result.cards = [result.cards[0]];
    assert.deepStrictEqual(
      LookupPanelModel.build(result, 0, {}).switcher,
      [],
      'a switcher with nothing to switch to is just a second title'
    );
  },

  'a field with no content is rendered, not dropped': function () {
    const model = LookupPanelModel.build(twoNoteResult(), 0, {});
    const example = field(model, 'Example');
    assert.ok(example, 'a never-filled field is the main thing anyone wants to regenerate');
    assert.strictEqual(example.empty, true, 'it must be marked so the panel can look hollow');
    assert.strictEqual(field(model, 'Definition').empty, false);
  },

  'a field that cannot be generated keeps its button and says why': function () {
    const model = LookupPanelModel.build(twoNoteResult(), 0, {});
    const audio = field(model, 'Audio');
    assert.strictEqual(audio.canGenerate, false, 'state "blocked" must not fire a request');
    assert.strictEqual(audio.title, LookupMessages.FIELD_STATE.blocked);
    assert.ok(/before this one/.test(audio.title), 'the tooltip has to explain the block');

    const meaning = field(LookupPanelModel.build(twoNoteResult(), 1, {}), 'Meaning');
    assert.strictEqual(meaning.canGenerate, false);
    assert.strictEqual(meaning.title, LookupMessages.FIELD_STATE.no_rule);
    assert.ok(
      /Smart Notes/.test(meaning.title) && /Configure/.test(meaning.title),
      'a reason with no remedy is a dead end: name where the rule is added'
    );
    assert.notStrictEqual(
      LookupMessages.FIELD_STATE.no_rule,
      LookupMessages.FIELD_STATE.rule_off,
      '"there is no rule" and "the rule is off" have different fixes'
    );
  },

  'a ready field is the only one that acts': function () {
    const model = LookupPanelModel.build(twoNoteResult(), 0, {});
    assert.strictEqual(field(model, 'Definition').canGenerate, true);
    assert.strictEqual(field(model, 'Example').canGenerate, true, 'empty but generatable');
    assert.strictEqual(model.generateAll.enabled, true);
  },

  'an unknown field state does not silently become generatable': function () {
    const action = LookupPanelModel.fieldAction({name: 'X', state: 'something-new'}, true);
    assert.strictEqual(action.canGenerate, false);
    assert.ok(action.title.length > 0, 'an inert button with no tooltip explains nothing');
  },

  'can_regenerate: false makes every control inert, with the remedy': function () {
    const result = twoNoteResult();
    result.can_regenerate = false;
    const model = LookupPanelModel.build(result, 0, {});
    assert.strictEqual(model.canRegenerate, false);
    assert.ok(
      model.fields.every(function (f) {
        return f.canGenerate === false;
      }),
      'with the option off NOTHING may fire a request, not even a "ready" field'
    );
    assert.ok(
      model.fields.every(function (f) {
        return f.title === LookupMessages.REGENERATE_OFF;
      }),
      'every button must say which switch to flip'
    );
    assert.strictEqual(model.generateAll.enabled, false);
    assert.strictEqual(model.generateAll.title, LookupMessages.REGENERATE_OFF);
    assert.ok(
      /Regenerate from clippers/.test(LookupMessages.REGENERATE_OFF),
      'the tooltip has to NAME the Smart Notes option, or it cannot be found'
    );
  },

  'a payload from an older add-on degrades to inert rather than to a broken request': function () {
    const legacy = {
      word: 'run',
      found: true,
      cards: [{note_id: 5, fields: [{name: 'Definition', text: 'x'}]}],
    };
    const model = LookupPanelModel.build(legacy, 0, {});
    assert.strictEqual(model.canRegenerate, false, 'no can_regenerate means no regenerating');
    assert.strictEqual(field(model, 'Definition').canGenerate, false);
    assert.strictEqual(field(model, 'Definition').empty, false, 'derived when not stated');
  },

  'a spinner shows only on the fields that are running': function () {
    const model = LookupPanelModel.build(twoNoteResult(), 0, {busy: ['Definition']});
    assert.strictEqual(field(model, 'Definition').busy, true);
    assert.strictEqual(field(model, 'Audio').busy, false);
    assert.strictEqual(model.generateAll.busy, false);
    const all = LookupPanelModel.build(twoNoteResult(), 0, {busy: 'all'});
    assert.ok(
      all.fields.every(function (f) {
        return f.busy;
      }),
      '"Generate all" puts a spinner on every field'
    );
    assert.strictEqual(all.generateAll.busy, true);
  },

  'a message about a field the panel does not show is still surfaced': function () {
    // "Generate all" runs over the whole note; a lookup only shows the top few fields.
    const model = LookupPanelModel.build(twoNoteResult(), 0, {
      notes: {Definition: 'kept', 'Hidden Field': 'no rule for this one'},
    });
    assert.deepStrictEqual(model.extraNotes, [
      {field: 'Hidden Field', note: 'no rule for this one'},
    ]);
    assert.strictEqual(field(model, 'Definition').note, 'kept');
  },

  'the not-found state carries the word and no controls': function () {
    const model = LookupPanelModel.build({word: 'zzz', found: false, cards: []}, 0, {word: 'zzz'});
    assert.strictEqual(model.found, false);
    assert.strictEqual(model.word, 'zzz');
    assert.deepStrictEqual(model.fields, []);
    assert.deepStrictEqual(model.switcher, []);
  },

  // can_regenerate:false has two causes and only one of them names a control the user can
  // reach: with Smart Notes disabled the "Regenerate from clippers" checkbox does not exist,
  // so sending them to hunt for it is a dead end wearing the clothes of a remedy. The payload
  // says which, and these pin that the panel reads it.
  'the refusal names Smart Notes when Smart Notes is what is missing': function () {
    const result = twoNoteResult();
    result.can_regenerate = false;
    result.regenerate_reason = 'unavailable';
    const model = LookupPanelModel.build(result, 0, {});

    assert.strictEqual(model.generateAll.title, LookupMessages.REGENERATE_UNAVAILABLE);
    assert.ok(/Smart Notes/.test(model.fields[0].title));
    assert.ok(
      !/Regenerate from clippers/.test(model.fields[0].title),
      'that checkbox is not reachable while Smart Notes is off'
    );
  },

  'the refusal names the checkbox when the checkbox is what is off': function () {
    const result = twoNoteResult();
    result.can_regenerate = false;
    result.regenerate_reason = 'off';
    const model = LookupPanelModel.build(result, 0, {});

    assert.strictEqual(model.generateAll.title, LookupMessages.REGENERATE_OFF);
    assert.ok(/Regenerate from clippers/.test(model.fields[0].title));
  },

  'an older Omnia that sends no reason still names a real control': function () {
    const result = twoNoteResult();
    result.can_regenerate = false;
    const model = LookupPanelModel.build(result, 0, {});

    assert.strictEqual(model.generateAll.title, LookupMessages.REGENERATE_OFF);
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
