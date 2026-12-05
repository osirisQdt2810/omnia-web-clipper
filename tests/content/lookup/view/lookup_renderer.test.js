/**
 * @fileoverview The lookup panel's markup, with no browser.
 *
 * Which controls exist, what an inert one carries, and that nothing from the collection can
 * reach the panel as markup. Plain Node with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {loadScripts, contentScripts, readSource} = require('../../../support/classic_scripts');
const {twoNoteResult, field, count} = require('../../../support/lookup_payloads');

// The view modules, in the manifest's order (each reads the ones before it at load).
const {LookupPanelModel, LookupRenderer} = loadScripts(
  contentScripts((file) => file.indexOf('/lookup/view/') !== -1 || /ui\/html\.js$/.test(file))
);

/** The glue that wires the panel's controls. */
const LOOKUP_PANEL = 'src/content/lookup/lookup_panel.js';

/** Render a result the way the lookup panel does: model first, then markup. */
function render(result, index, options) {
  return LookupRenderer.panel(LookupPanelModel.build(result, index, options || {}));
}

const tests = {
  'EVERY field gets a generate button, generatable or not': function () {
    const html = render(twoNoteResult(), 0, {});
    assert.strictEqual(
      count(html, /data-omnia-generate="/g),
      3,
      'a field whose state is not "ready" must still show the button — hiding it answers ' +
        '"why is this empty?" with silence'
    );
    assert.ok(
      html.indexOf('data-omnia-generate="Audio"') !== -1,
      'the blocked field lost its button'
    );
    assert.strictEqual(
      count(html, /data-omnia-generate-all="/g),
      1,
      'exactly one "Generate all" for the note'
    );
  },

  'an inert control looks inert and carries its reason': function () {
    const result = twoNoteResult();
    result.can_regenerate = false;
    const html = render(result, 0, {});
    assert.strictEqual(
      count(html, /class="gen inert"/g),
      3,
      'with the option off every field button must render blurred/dimmed'
    );
    assert.ok(/class="genall inert"/.test(html), '"Generate all" must be inert too');
    assert.strictEqual(
      count(html, /Regenerate from clippers/g),
      4,
      'each control carries the tooltip naming the switch to flip'
    );
  },

  'an empty field renders hollow, a filled one does not': function () {
    const html = render(twoNoteResult(), 0, {});
    assert.strictEqual(count(html, /class="field empty"/g), 2, 'Audio and Example are empty');
    assert.strictEqual(count(html, /class="fval placeholder"/g), 2);
    assert.ok(html.indexOf('to move fast on foot') !== -1, 'a filled field still shows its text');
  },

  'a busy field shows a spinner instead of a button': function () {
    const html = render(twoNoteResult(), 0, {busy: ['Definition']});
    assert.strictEqual(
      count(html, /class="spin"/g),
      1,
      'the spinner belongs on the field that is running, in place'
    );
    assert.ok(
      html.indexOf('data-omnia-generate="Definition"') === -1,
      'a field mid-generation must not offer to start a second run'
    );
    assert.ok(
      html.indexOf('data-omnia-generate="Audio"') !== -1,
      'the other fields stay as they were'
    );
  },

  'the switcher and "Open in Anki" are wired by data attribute': function () {
    const html = render(twoNoteResult(), 1, {});
    assert.strictEqual(count(html, /data-omnia-switch="/g), 2);
    assert.ok(/class="seg active" data-omnia-switch="1"/.test(html), 'the shown note is filled');
    assert.ok(
      html.indexOf('data-omnia-open="22"') !== -1,
      '"Open in Anki" must carry the note on screen, not the top hit'
    );
    assert.ok(
      html.indexOf('+1 more note') === -1,
      'the old "+N more note(s)" line named a number and offered no way to see any of them'
    );
  },

  'a note with no id is not offered an "Open in Anki" that cannot work': function () {
    const result = twoNoteResult();
    delete result.cards[0].note_id;
    const html = render(result, 0, {});
    assert.ok(
      html.indexOf('data-omnia-open') === -1,
      '"Open in Anki" reveals the note by `nid:<id>`, so without one the button can only ask ' +
        'Anki for `nid:NaN`. A control guaranteed to fail teaches nothing but that it fails.'
    );
    assert.ok(html.indexOf('data-omnia-generate="Definition"') !== -1, 'the rest still renders');
    assert.ok(
      render(twoNoteResult(), 0, {}).indexOf('data-omnia-open="11"') !== -1,
      'and a real note still gets the button'
    );
  },

  'the not-found state offers to add the word, but only with a capture in hand': function () {
    const missing = {word: 'zzz', found: false, cards: []};
    const offered = render(missing, 0, {word: 'zzz', canAdd: true});
    assert.ok(offered.indexOf('data-omnia-add="1"') !== -1, 'the obvious next action is missing');
    const bare = render(missing, 0, {word: 'zzz', canAdd: false});
    assert.ok(
      bare.indexOf('data-omnia-add') === -1,
      'a button that cannot capture anything must not be offered'
    );
  },

  'a panel-wide failure is shown, not swallowed': function () {
    const html = render(twoNoteResult(), 0, {error: 'Smart Notes is not available right now.'});
    assert.ok(html.indexOf('Smart Notes is not available right now.') !== -1);
  },

  'a field name that would break out of an attribute is escaped': function () {
    const result = twoNoteResult();
    result.cards[0].fields = [
      {name: '" onmouseover="x', text: '<b>hi</b>', audio: [], images: [], state: 'ready'},
    ];
    const html = render(result, 0, {});
    assert.ok(html.indexOf('onmouseover="x') === -1, 'a note type can name a field anything');
    assert.ok(html.indexOf('&quot; onmouseover=&quot;x') !== -1, 'it must be escaped, not dropped');
    assert.ok(html.indexOf('<b>hi</b>') === -1, 'field text is text, never markup');
  },

  'every control the panel wires is a control the panel draws': function () {
    // Wiring an attribute the renderer never emits is a promise to a reader that some control
    // exists. [data-omnia-close] was wired for a close button that was never drawn.
    const content = readSource(LOOKUP_PANEL);
    const markup =
      LookupRenderer.panel(LookupPanelModel.build(twoNoteResult(), 0, {canAdd: true})) +
      LookupRenderer.panel(LookupPanelModel.build({word: 'zzz', cards: []}, 0, {canAdd: true})) +
      LookupRenderer.field({name: 'X', text: '', audio: ['a.mp3'], images: ['b.png'], busy: false,
        canGenerate: true, title: '', note: '', empty: false});
    const wired = (content.match(/\[data-omnia-[a-z-]+\]/g) || []).map(function (selector) {
      return selector.slice(1, -1);
    });
    assert.ok(wired.length >= 6, 'the panel wires its controls by data attribute: ' + wired);
    wired.forEach(function (attribute) {
      assert.ok(
        markup.indexOf(attribute + '=') !== -1,
        'LookupPanel binds a handler to [' + attribute + '], which the renderer never emits'
      );
    });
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
