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
  run,
} = require('../support/fake_page');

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
