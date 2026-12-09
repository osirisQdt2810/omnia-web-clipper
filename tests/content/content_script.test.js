/**
 * @fileoverview The content script as a whole: the pill and the two panels it arbitrates.
 *
 * Driven against a fake DOM and a fake `chrome`, every file the manifest lists
 * (tests/support/fake_page.js). Plain Node with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {contentScripts, readSource} = require('../support/classic_scripts');
const {
  PANEL_ID,
  CORRECT_PANEL_ID,
  TOOLTIP_ID,
  pending,
  answer,
  loadContentScript,
  settle,
  panel,
  correctPanel,
  openCorrect,
  correctionPayload,
  openLookup,
  clipResult,
  run,
} = require('../support/fake_page');

/** Answer the content script's question about the buttons, as the worker would. */
function serveFeatures(page, features) {
  answer(page.chrome, pending(page.chrome, 'omnia-features'), {ok: true, features: features});
}

/** The pill's buttons, by their tooltips. */
function pillTitles(page) {
  const pill = page.document.getElementById(TOOLTIP_ID);
  return pill ? pill.children.map((button) => button.title) : [];
}

const tests = {
  'the content script never talks to the network itself': function () {
    // Every file the manifest injects into the page, not one entry file: a request moved into
    // any of them would be a request from the page.
    const offenders = contentScripts().filter(function (file) {
      const source = readSource(file);
      return /\bfetch\s*\(/.test(source) || /XMLHttpRequest/.test(source);
    });
    assert.deepStrictEqual(
      offenders,
      [],
      'a page-context request to 127.0.0.1 carries an Origin header and the add-on refuses ' +
        'it by design: /generate mutates notes and spends LLM credits, so anything a web ' +
        'page could have initiated is refused. Every request goes through the service worker.'
    );
  },

  'a new selection clears the correction panel, not just the lookup one': async () => {
    // An open panel is an answer about the text that WAS selected. Left up over a new
    // selection it is not stale decoration -- it is a wrong answer to the question on screen.
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();
    assert.ok(correctPanel(page), 'nothing was open to clear');

    page.document.fire('mouseup', {clientX: 90, clientY: 90, target: page.document.body});
    await settle();

    assert.strictEqual(
      page.document.getElementById(CORRECT_PANEL_ID), null,
      'the correction outlived the selection it was about'
    );
  },

  'the pill stays on screen at the right edge, whatever it carries': async () => {
    // The clamp was tuned for two buttons. A third put 14 of its 22px past the edge, where a
    // fixed element is clipped rather than scrollable-to -- and the right-hand column is a
    // common place to be selecting text.
    const page = loadContentScript();
    page.window.innerWidth = 400;

    page.document.fire('mouseup', {clientX: 399, clientY: 60, target: page.document.body});
    await settle();

    const pill = page.document.getElementById(TOOLTIP_ID);
    assert.ok(pill, 'no pill appeared');
    const left = parseInt(pill.style.left, 10);
    const width = 22 * pill.children.length + 4 * (pill.children.length - 1);
    assert.ok(
      left + width <= page.window.innerWidth,
      'the pill runs ' + (left + width - page.window.innerWidth) + 'px off the right edge ' +
        '(left ' + left + ', ' + pill.children.length + ' buttons)'
    );
  },

  'it asks Omnia which buttons to show as soon as it loads': async () => {
    const page = loadContentScript();
    assert.ok(pending(page.chrome, 'omnia-features'), 'Omnia was never asked');
  },

  'a clipper switched off asks Omnia nothing': async () => {
    const page = loadContentScript(undefined, {enabled: false});
    page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
    await settle();

    assert.strictEqual(pending(page.chrome, 'omnia-features'), null);
    assert.strictEqual(page.chrome.sent.length, 0, 'a switched-off clipper sent a message');
  },

  'a button switched off in Omnia is not on the pill': async () => {
    const page = loadContentScript();
    serveFeatures(page, {lookup: true, add_note: false, regenerate: false, fix_phrase: false});

    page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
    await settle();

    const titles = pillTitles(page);
    assert.strictEqual(titles.length, 1, 'only the magnifier is on: ' + titles.join(' | '));
    assert.ok(/Look this word up/.test(titles[0]));
  },

  'with every button off there is no pill at all': async () => {
    const page = loadContentScript();
    serveFeatures(page, {lookup: false, add_note: false, regenerate: false, fix_phrase: false});

    page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
    await settle();

    assert.strictEqual(page.document.getElementById(TOOLTIP_ID), null);
  },

  'a selection with every button off gets its pill once a switch is turned on': async () => {
    const page = loadContentScript();
    serveFeatures(page, {lookup: false, add_note: false, regenerate: false, fix_phrase: false});
    page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
    await settle();
    assert.strictEqual(page.document.getElementById(TOOLTIP_ID), null);

    page.window.fire('focus');  // back from Anki, where "New notes" was switched on
    serveFeatures(page, {lookup: false, add_note: true, regenerate: false, fix_phrase: false});

    const titles = pillTitles(page);
    assert.strictEqual(titles.length, 1, 'the pill did not come back: ' + titles.join(' | '));
    assert.ok(/Add to Anki/.test(titles[0]));
  },

  'a switch turned on after the selection is gone brings no pill back': async () => {
    const page = loadContentScript();
    serveFeatures(page, {lookup: false, add_note: false, regenerate: false, fix_phrase: false});
    page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
    await settle();

    page.window.getSelection = () => ({rangeCount: 1, isCollapsed: true, toString: () => ''});
    page.window.fire('focus');
    serveFeatures(page, {lookup: false, add_note: true, regenerate: false, fix_phrase: false});

    assert.strictEqual(page.document.getElementById(TOOLTIP_ID), null);
  },

  'an Omnia that cannot answer leaves every button, as before': async () => {
    const page = loadContentScript();
    answer(page.chrome, pending(page.chrome, 'omnia-features'), {
      ok: false, error: 'Features answered 404.',
    });

    page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
    await settle();

    assert.strictEqual(pillTitles(page).length, 3);
  },

  'a pill on screen follows the answer from Omnia when it arrives': async () => {
    const page = loadContentScript();
    page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
    await settle();
    assert.strictEqual(pillTitles(page).length, 3);

    serveFeatures(page, {lookup: true, add_note: true, regenerate: true, fix_phrase: false});

    assert.strictEqual(pillTitles(page).length, 2, 'the wand stayed after Omnia hid it');
  },

  'regenerate switched off takes every regenerate control out of the panel': async () => {
    const page = loadContentScript();
    serveFeatures(page, {lookup: true, add_note: true, regenerate: false, fix_phrase: true});
    await openLookup(page);
    answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {ok: true, result: clipResult()});
    await settle();

    const html = panel(page).innerHTML;
    assert.ok(html.indexOf('data-omnia-generate') === -1, 'a regenerate button is still there');
    assert.ok(html.indexOf('Generate all') === -1);
    assert.ok(html.indexOf('Open in Anki') !== -1, 'the rest of the panel is still drawn');
  },

  'new notes switched off takes "Add to Anki" out of the not-found state': async () => {
    const page = loadContentScript();
    serveFeatures(page, {lookup: true, add_note: false, regenerate: false, fix_phrase: true});
    page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
    await settle();
    answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {ok: true, result: {cards: []}});
    page.document.getElementById(TOOLTIP_ID).children[0].fire('mousedown');
    answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {
      ok: true, result: {word: 'run', found: false, cards: []},
    });
    await settle();

    assert.ok(/No card for this word/.test(panel(page).innerHTML));
    assert.ok(panel(page).innerHTML.indexOf('data-omnia-add') === -1);
  },

  'the two panels never share the screen': async () => {
    // They answer different questions about the same selection, and both carry controls. Two
    // stacked popovers at the pointer is not a layout anybody meant.
    const page = loadContentScript();
    await openLookup(page);
    answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {
      ok: true, result: {word: 'run', found: false, cards: []},
    });
    await settle();
    assert.ok(panel(page), 'the lookup panel did not open');

    await openCorrect(page);

    assert.ok(correctPanel(page), 'the correction panel did not open');
    assert.strictEqual(
      page.document.getElementById(PANEL_ID), null,
      'the lookup panel was left underneath the correction panel'
    );
  },
};

run(tests);
