/**
 * @fileoverview The correction panel's markup, with no browser.
 *
 * What is checked here is the part a screenshot cannot: that a phrase carrying markup cannot
 * reach the panel as markup, that "nothing to change" is a different answer from "nothing came
 * back", and that every state of a save is drawn from state. Plain Node with `assert`, no
 * framework; the classic scripts are evaluated as SOURCE (tests/support/classic_scripts.js).
 */

'use strict';

const assert = require('assert');
const {loadScripts, contentScripts} = require('../../../support/classic_scripts');
const {correction, text} = require('../../../support/correction_payloads');

// The view modules, in the manifest's order (each reads the ones before it at load).
const {Correction, CorrectRenderer} = loadScripts(
  contentScripts((file) => file.indexOf('/correct/view/') !== -1 || /ui\/html\.js$/.test(file))
);

const tests = {
  // -- what the panel says -------------------------------------------------------------
  'every fix is its own card, in the order they arrived': () => {
    const html = CorrectRenderer.render(correction(), {open: []});
    const cards = html.match(/class="omnia-correct-fix"/g) || [];
    assert.strictEqual(cards.length, 2, 'one card per fix');
    assert.ok(
      html.indexOf('have went') < html.indexOf('for buy'),
      'the fixes were reordered'
    );
  },

  'a reason is in the markup but hidden until its button is pressed': () => {
    const shut = CorrectRenderer.render(correction(), {open: []});
    assert.ok(/data-why-text="0"[^>]* hidden/.test(shut), 'the reason is showing unasked');
    assert.ok(shut.includes('The simple past'), 'the reason was not sent with the card');
    assert.ok(shut.includes('>Why?<'), 'no button to ask with');

    const open = CorrectRenderer.render(correction(), {open: [0]});
    assert.ok(!/data-why-text="0"[^>]* hidden/.test(open), 'the reason stayed hidden');
    assert.ok(open.includes('aria-expanded="true"'), 'the button did not report its state');
    assert.ok(open.includes('>Hide<'), 'an open reason still offers to open');
    // Only the one asked for.
    assert.ok(/data-why-text="1"[^>]* hidden/.test(open), 'opening one opened them all');
  },

  'a fix with no reason gets no button rather than an empty one': () => {
    const payload = correction();
    payload.fixes[0].why = '   ';
    const html = CorrectRenderer.render(payload, {open: []});
    assert.ok(!html.includes('data-why="0"'), 'a button that would explain nothing');
    assert.ok(html.includes('data-why="1"'), 'it took the other one down with it');
  },

  'a deletion says the words went, not that they became nothing': () => {
    const payload = correction();
    payload.fixes[0] = {
      before: 'very',
      after: '',
      why: 'It adds nothing.',
      kind: 'naturalness',
      is_deletion: true,
    };
    const html = CorrectRenderer.render(payload, {open: []});
    assert.ok(html.includes('omnia-correct-gone'), 'a deletion rendered as an empty box');
    assert.ok(text(html).includes('removed'));
  },

  // -- the rewrite ---------------------------------------------------------------------
  'the marked rewrite reads as exactly the sentence that arrived': () => {
    const payload = correction();
    const shown = text(CorrectRenderer.render(payload, {open: []}));
    assert.ok(
      shown.includes(payload.rewritten),
      'the runs did not join back to the rewrite:\n' + shown
    );
  },

  'the changed words, and only those, are marked': () => {
    const html = CorrectRenderer.render(correction(), {open: []});
    const marked = (html.match(/<mark class="omnia-correct-new">([^<]*)<\/mark>/g) || []).map(
      (m) => m.replace(/<[^>]*>/g, '')
    );
    assert.deepStrictEqual(marked, ['went', 'to buy']);
  },

  'a payload with no highlight runs shows the plain sentence, not a guess': () => {
    // An older add-on, or one that could not diff. Showing the rewrite unmarked is a smaller
    // failure than inventing which words moved.
    const payload = correction({highlight: []});
    const html = CorrectRenderer.render(payload, {open: []});
    assert.ok(!html.includes('<mark'), 'it marked words it could not know about');
    assert.ok(text(html).includes(payload.rewritten));
  },

  'nothing to change is a real answer, not an empty panel': () => {
    const payload = correction({
      already_good: true,
      changed: false,
      fixes: [],
      rewritten: 'I went to the store yesterday to buy milk.',
      highlight: [],
    });
    const shown = text(CorrectRenderer.render(payload, {open: []}));
    assert.ok(/nothing to change/i.test(shown), 'a correct sentence produced a blank panel');
    assert.ok(shown.includes('milk.'), 'it did not show the sentence it approved of');
  },

  'an approved sentence marks nothing, even if runs came with it': () => {
    // Nothing changed, so nothing is new; marking here would point at words nobody touched.
    const payload = correction({
      already_good: true,
      fixes: [],
      highlight: [['I went.', true]],
    });
    assert.ok(!CorrectRenderer.render(payload, {open: []}).includes('<mark'));
  },

  // -- the register ---------------------------------------------------------------------
  'the toggle lights the register the answer was judged in': () => {
    const html = CorrectRenderer.render(correction({mode: 'spoken'}), {open: []});
    assert.ok(
      /data-mode="spoken"[^>]*aria-pressed="true"/.test(html.replace(/\n/g, '')) ||
        /omnia-correct-mode-on"? data-mode="spoken"/.test(html),
      'the spoken answer did not light the spoken button'
    );
    assert.ok(html.includes('data-mode="written"'), 'the other register vanished');
  },

  // -- escaping --------------------------------------------------------------------------
  'a phrase carrying markup cannot reach the panel as markup': () => {
    // The phrase is whatever the user selected on an arbitrary page, and the reasons are a
    // model's prose. Both are interpolated into a string of HTML.
    const payload = correction({
      rewritten: '<img src=x onerror=alert(1)>',
      highlight: [['<img src=x onerror=alert(1)>', true]],
      fixes: [
        {
          before: '<script>a</script>',
          after: '"><b>b</b>',
          why: "it's <i>wrong</i>",
          kind: 'grammar',
          is_deletion: false,
        },
      ],
    });
    const html = CorrectRenderer.render(payload, {open: [0]});
    assert.ok(!html.includes('<img'), 'an img tag survived into the panel');
    assert.ok(!html.includes('<script'), 'a script tag survived into the panel');
    assert.ok(!html.includes('<i>wrong</i>'), 'the reason was rendered as markup');
    assert.ok(html.includes('&lt;img'), 'it was dropped rather than escaped');
    // The attribute break is the one that matters: `"` closing data-why early would let the
    // rest be read as attributes.
    assert.ok(!/<b>b<\/b>/.test(html), 'a quote broke out of an attribute');
  },

  'an approved sentence says so, and shows the sentence it approved of': () => {
    // What `already_good` actually looks like on the wire: the add-on derives it from the two
    // sentences matching, so the rewrite is the original echoed back rather than absent.
    const payload = {
      already_good: true,
      changed: false,
      fixes: [],
      mode: 'written',
      rewritten: 'I went to the shop.',
      highlight: [['I went to the shop.', false]],
    };
    const html = CorrectRenderer.render(payload, {open: []});

    assert.ok(/nothing to change/i.test(text(html)), 'it said nothing about the verdict');
    assert.ok(text(html).includes('I went to the shop.'), 'it hid the approved sentence');
    assert.ok(!html.includes('<mark'), 'it marked words in a sentence nobody changed');
  },

  'what is shown and what is copied can never disagree': () => {
    // The property the two rules above exist to hold, asserted directly.
    [
      {rewritten: 'I went.', highlight: [['I ', false], ['went.', true]]},
      {rewritten: 'I went.', highlight: [['wrong', true]]},
      {rewritten: 'I went.', highlight: []},
    ].forEach((payload) => {
      const shown = text(CorrectRenderer.render(Object.assign({fixes: []}, payload), {open: []}));
      assert.ok(
        shown.includes(Correction.copyText(payload)),
        'the panel showed one sentence and Copy would hand over another: ' + shown
      );
    });
  },

  'a payload carrying nothing at all says so': () => {
    const html = CorrectRenderer.render({fixes: [], mode: 'written'}, {open: []});

    assert.ok(/did not return a correction/i.test(text(html)), 'an empty panel');
    assert.ok(!html.includes('data-copy'), 'a Copy button with nothing behind it');
  },

  'a rewrite with no fixes still gets its box and its button': () => {
    const html = CorrectRenderer.render(
      {rewritten: 'I went.', highlight: [['I went.', false]], fixes: [], mode: 'written'},
      {open: []}
    );
    assert.ok(html.includes('data-copy'), 'there was something to copy and no button for it');
  },

  // -- the display limit -------------------------------------------------------------------
  'only the first few fixes are listed': () => {
    // Omnia decides how many and sends every fix regardless, because the same answer is what a
    // saved card is built from. The slice is the panel's.
    const payload = correction();
    payload.shown = 1;

    const html = CorrectRenderer.render(payload, {open: []});

    assert.strictEqual((html.match(/class="omnia-correct-fix"/g) || []).length, 1);
    assert.ok(html.includes('have went'), 'it listed the wrong one');
    assert.ok(!html.includes('for buy'), 'it listed one it was told to hold back');
  },

  'the ones held back are counted out loud': () => {
    // A list that stops without explanation reads as the tool having found that many.
    const payload = correction();
    payload.shown = 1;

    const shown = text(CorrectRenderer.render(payload, {open: []}));

    assert.ok(/1 more fix\b/.test(shown), shown);
    assert.ok(/kept if you save/.test(shown), 'it did not say where the rest went');
  },

  'nothing held back says nothing': () => {
    const payload = correction();
    payload.shown = 99;

    assert.ok(!/more fix/.test(text(CorrectRenderer.render(payload, {open: []}))));
  },

  'the limit never touches the rewrite': () => {
    const payload = correction();
    payload.shown = 1;

    const shown = text(CorrectRenderer.render(payload, {open: []}));

    assert.ok(shown.includes(payload.rewritten), 'the corrected sentence was cut too');
  },

  // -- saving ---------------------------------------------------------------------------
  'a correction offers to be kept': () => {
    assert.ok(CorrectRenderer.render(correction(), {open: []}).includes('data-save'));
  },

  'an approved sentence can be kept too': () => {
    // Being right is worth being asked again.
    const payload = {
      already_good: true, changed: false, fixes: [], mode: 'written',
      rewritten: 'I went to the shop.', highlight: [['I went to the shop.', false]],
    };

    assert.ok(CorrectRenderer.render(payload, {open: []}).includes('data-save'));
  },

  'nothing to keep offers no button': () => {
    const html = CorrectRenderer.render({fixes: [], mode: 'written'}, {open: []});

    assert.ok(!html.includes('data-save'));
  },

  'there is somewhere for Anki to say where the note went': () => {
    assert.ok(CorrectRenderer.render(correction(), {open: []}).includes('omnia-correct-said'));
  },

  // -- the states before an answer --------------------------------------------------------
  'the pending panel still offers the toggle, so the wait can be redirected': () => {
    const html = CorrectRenderer.pending('spoken');
    assert.ok(html.includes('omnia-correct-pending'));
    assert.ok(html.includes('data-mode="written"'), 'no way to switch while waiting');
  },

  'a failure is shown in the words the add-on chose': () => {
    const message = 'Phrase Check is switched off. Turn it on in Anki…';
    const html = CorrectRenderer.failed(message, 'written');
    assert.ok(text(html).includes(message), 'the panel reworded the reason');
  },

  'a malformed payload renders a panel rather than throwing': () => {
    // A truthful "nothing useful came back" beats an exception that leaves a spinner forever.
    [null, {}, {fixes: 'no'}, {fixes: [null, 3]}, {highlight: 'no'}].forEach((payload) => {
      assert.doesNotThrow(() => CorrectRenderer.render(payload, {open: []}), String(payload));
    });
    assert.deepStrictEqual(Correction.fixesOf({fixes: [null, 3, {before: 'a'}]}), [{before: 'a'}]);
  },

  'open explanations may be tracked in a Set as readily as an array': () => {
    const html = CorrectRenderer.render(correction(), {open: new Set([1])});
    assert.ok(!/data-why-text="1"[^>]* hidden/.test(html), 'a Set was ignored');
    assert.ok(/data-why-text="0"[^>]* hidden/.test(html));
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
