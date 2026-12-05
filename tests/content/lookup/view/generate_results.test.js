/**
 * @fileoverview Folding a /generate answer back into the lookup payload, with no browser.
 *
 * Which fields an answer is allowed to touch, and what each per-field status says. Plain Node
 * with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {loadScripts, contentScripts} = require('../../../support/classic_scripts');
const {twoNoteResult, field} = require('../../../support/lookup_payloads');

// The view modules, in the manifest's order (each reads the ones before it at load).
const {GenerateResults, LookupMessages, LookupPanelModel} = loadScripts(
  contentScripts((file) => file.indexOf('/lookup/view/') !== -1 || /ui\/html\.js$/.test(file))
);

const tests = {
  'a generate answer updates ONLY the fields it names': function () {
    const before = twoNoteResult();
    const applied = GenerateResults.apply(before, 11, [
      {field: 'Example', status: 'generated', message: '', text: 'I run home.', audio: ['a.mp3']},
    ]);
    const model = LookupPanelModel.build(applied.result, 0, {notes: applied.notes});
    assert.strictEqual(field(model, 'Example').text, 'I run home.');
    assert.deepStrictEqual(field(model, 'Example').audio, ['a.mp3']);
    assert.strictEqual(field(model, 'Example').empty, false, 'it has content now');
    assert.strictEqual(
      field(model, 'Definition').text,
      'to move fast on foot',
      'a field the answer never mentioned must survive untouched'
    );
    assert.strictEqual(field(model, 'Audio').text, '');
    assert.strictEqual(
      before.cards[0].fields[2].text,
      '',
      'the payload in hand must not be mutated underneath the panel'
    );
  },

  'a generate answer for a different note is not applied to the one on screen': function () {
    const before = twoNoteResult();
    const applied = GenerateResults.apply(before, 999, [
      {field: 'Definition', status: 'generated', text: 'WRONG NOTE'},
    ]);
    assert.strictEqual(
      applied.result.cards[0].fields[0].text,
      'to move fast on foot',
      'an answer that arrives after a note switch must not rewrite the note now shown'
    );
  },

  'every non-generated status surfaces its message': function () {
    const applied = GenerateResults.apply(twoNoteResult(), 11, [
      {field: 'Definition', status: 'generated', text: 'ok'},
      {field: 'Audio', status: 'blocked', message: 'needs Definition'},
    ]);
    assert.strictEqual(
      applied.notes.Audio,
      'needs Definition',
      "the server's own message is the feature: it is the only half that knows WHY"
    );
    assert.deepStrictEqual(applied.generated, ['Definition']);
    assert.strictEqual(applied.notes.Definition, undefined, 'a success has nothing to report');

    const model = LookupPanelModel.build(applied.result, 0, {notes: applied.notes});
    assert.strictEqual(field(model, 'Audio').note, 'needs Definition');
    assert.strictEqual(field(model, 'Definition').note, '');
  },

  'a status that arrives with no message still says something': function () {
    assert.strictEqual(GenerateResults.statusMessage('error', ''), LookupMessages.STATUS.error);
    assert.strictEqual(GenerateResults.statusMessage('generated', ''), '', 'nothing to report on success');
    assert.ok(
      GenerateResults.statusMessage('brand-new-status', '').length > 0,
      'an unknown status must not render as an empty note the user cannot interpret'
    );
  },

  // -- the panel's state, which is where the note switch used to lose track of a request -----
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
