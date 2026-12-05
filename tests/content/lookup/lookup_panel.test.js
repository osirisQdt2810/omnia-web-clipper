/**
 * @fileoverview The lookup panel's glue, driven against a fake DOM and a fake `chrome`.
 *
 * The view tests exercise the pure halves. This one exercises the GLUE, because that is where
 * the panel's worst bug lived: a regenerate request whose answer came back after the user had
 * switched to another matched note landed on whichever note was on screen. Nothing about that is
 * visible from the view modules alone -- it is a property of how LookupPanel holds the state,
 * sends the request and folds the answer back in -- and it cannot be seen in a screenshot
 * either, because the wrong message looks exactly like a right one.
 *
 * The real content script runs, every file the manifest lists (tests/support/fake_page.js).
 * Plain Node with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {
  PANEL_ID,
  TOOLTIP_ID,
  pending,
  answer,
  loseAnswer,
  loadContentScript,
  panel,
  press,
  openLookup,
  twinNoteResult,
  openPanel,
  run,
} = require('../../support/fake_page');

const tests = {
  'the panel opens on the note the lookup found': async function () {
    const page = await openPanel();
    const html = panel(page).innerHTML;
    assert.ok(html.indexOf('run (verb)') !== -1, 'the first match should be on screen: ' + html);
    assert.ok(html.indexOf('data-omnia-switch="1"') !== -1, 'the second match must be reachable');
  },

  'a regenerate answer for the note you LEFT does not touch the note on screen':
    async function () {
      const page = await openPanel();
      press(page, 'data-omnia-generate', 'Audio');
      const first = pending(page.chrome, 'omnia-generate');
      assert.ok(first, 'pressing ⟳ sent no request');
      assert.strictEqual(first.message.noteId, 11);

      press(page, 'data-omnia-switch', '1');
      assert.ok(
        panel(page).innerHTML.indexOf('run (noun)') !== -1,
        'the switcher did not move to the second match'
      );

      // Note 11's answer comes back NOW, while note 22 is the one being read. Both have "Audio".
      answer(page.chrome, first, {
        ok: true,
        result: {
          note_id: 11,
          results: [{field: 'Audio', status: 'blocked', message: 'needs Definition'}],
        },
      });

      const html = panel(page).innerHTML;
      assert.ok(
        html.indexOf('needs Definition') === -1,
        'a reason Omnia gave about note 11 was printed under note 22: ' + html
      );
      assert.ok(html.indexOf('run (noun)') !== -1, 'and the panel stayed on the note being read');

      press(page, 'data-omnia-switch', '0');
      assert.ok(
        panel(page).innerHTML.indexOf('needs Definition') !== -1,
        'the answer must still be there for the note it was actually about'
      );
    },

  'switching notes does not cancel the run you left behind': async function () {
    const page = await openPanel();
    press(page, 'data-omnia-generate', 'Audio');
    press(page, 'data-omnia-switch', '1');
    press(page, 'data-omnia-switch', '0');

    const html = panel(page).innerHTML;
    assert.ok(
      html.indexOf('class="spin"') !== -1,
      'the spinner was lost while the request was still in flight, so the field sits there ' +
        'looking idle: ' + html
    );
    assert.ok(
      html.indexOf('data-omnia-generate="Audio"') === -1,
      'and the button came back with it, offering a second run of a generation already in ' +
        'flight — the same work, paid for twice'
    );
    assert.ok(
      html.indexOf('data-omnia-generate="Example"') !== -1,
      'only the field that is running is held; the rest of the note stays usable'
    );
  },

  'a different note may generate while the first one is still running': async function () {
    const page = await openPanel();
    press(page, 'data-omnia-generate', 'Audio');
    press(page, 'data-omnia-switch', '1');
    press(page, 'data-omnia-generate', 'Audio');

    const requests = page.chrome.sent
      .filter(function (entry) {
        return entry.message.type === 'omnia-generate';
      })
      .map(function (entry) {
        return entry.message.noteId;
      });
    assert.deepStrictEqual(
      requests,
      [11, 22],
      'the second note was refused because the FIRST one was busy; they are different notes, ' +
        'and the switcher is the only way to reach the second at all'
    );

    answer(page.chrome, pending(page.chrome, 'omnia-generate', 22), {
      ok: true,
      result: {note_id: 22, results: [{field: 'Audio', status: 'generated', text: 'rʌn (noun)'}]},
    });
    assert.ok(
      panel(page).innerHTML.indexOf('rʌn (noun)') !== -1,
      "note 22's own answer must land on note 22"
    );
    assert.ok(
      panel(page).innerHTML.indexOf('class="spin"') === -1,
      'and stop its spinner'
    );
  },

  'a lost /generate answer says so, and goes to find out what the note holds':
    async function () {
      const page = await openPanel();
      press(page, 'data-omnia-generate', 'Audio');
      loseAnswer(page.chrome, pending(page.chrome, 'omnia-generate'));

      const html = panel(page).innerHTML;
      assert.ok(
        html.indexOf('reload this page') === -1,
        'the page is fine and the extension was not updated: the service worker was terminated ' +
          'mid-fetch, and Omnia carries on generating. Sending the user to reload the page ' +
          'tells them to fix nothing: ' + html
      );
      assert.ok(
        /still be generating/.test(html),
        'the work may well be running right now, and the message has to say so: ' + html
      );

      const refresh = pending(page.chrome, 'omnia-lookup');
      assert.ok(
        refresh,
        'nothing asked what the note holds now, so the panel keeps showing the stale copy of a ' +
          'note Omnia may have finished writing'
      );
      const fresher = twinNoteResult();
      fresher.cards[0].fields[0] = {
        name: 'Audio',
        text: 'rʌn',
        audio: ['run.mp3'],
        images: [],
        empty: false,
        state: 'ready',
      };
      answer(page.chrome, refresh, {ok: true, result: fresher});
      assert.ok(
        panel(page).innerHTML.indexOf('run.mp3') !== -1,
        'the refreshed answer was not drawn'
      );
    },

  'an answer that arrives after the panel is dismissed does not resurrect it': async function () {
    const page = loadContentScript();
    await openLookup(page);
    assert.ok(panel(page), 'the loading panel should be up while the lookup is in flight');

    page.document.fire('keydown', {key: 'Escape'});
    assert.strictEqual(panel(page), null, 'Escape must close the panel');

    answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {ok: true, result: twinNoteResult()});
    assert.strictEqual(
      page.document.getElementById(PANEL_ID),
      null,
      'the answer built a NEW panel at the pointer, resurrecting one the user had dismissed — ' +
        'and this panel carries buttons that rewrite notes'
    );
  },

  'a failed lookup does not resurrect a dismissed panel either': async function () {
    const page = loadContentScript();
    await openLookup(page);
    page.document.fire('mousedown', {target: page.document.body, clientX: 5, clientY: 5});
    assert.strictEqual(panel(page), null, 'a click outside must close the panel');

    answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {ok: false, error: 'nope'});
    assert.strictEqual(page.document.getElementById(PANEL_ID), null, 'an error state was drawn');
  },

  'a dead extension context takes the panel down with it': async function () {
    const page = await openPanel();
    assert.ok(page.document.getElementById(PANEL_ID), 'expected an open panel to tear down');

    // What a re-injection does first: tear the previous instance down (the content script's own
    // double-injection guard calls exactly this).
    page.window.__omniaClipperTeardown();

    assert.strictEqual(
      page.document.getElementById(PANEL_ID),
      null,
      'the panel outlived the instance that built it. A panel ADOPTS an existing host ' +
        'by id, so the next instance inherits this one whole — handlers, shadow root and all — ' +
        'and draws live answers into a node wired to a context that can no longer reach Anki.'
    );
    assert.strictEqual(page.document.getElementById(TOOLTIP_ID), null, 'the pill goes too');
  },

  'an inert control still explains itself, on its own note': async function () {
    const page = loadContentScript();
    await openLookup(page);
    const off = twinNoteResult();
    off.can_regenerate = false;
    answer(page.chrome, pending(page.chrome, 'omnia-lookup'), {ok: true, result: off});

    press(page, 'data-omnia-generate', 'Audio');
    assert.strictEqual(
      pending(page.chrome, 'omnia-generate'),
      null,
      'a request went out for a note Omnia has said it will refuse'
    );
    // The reason rides on a panel note. (Every button's TOOLTIP carries it too, on every note,
    // which is why the printed line is what has to be counted here.)
    assert.ok(
      /class="fnote panel-note"/.test(panel(page).innerHTML),
      'the click has to print the reason; saying nothing is what the inert button exists to avoid'
    );

    press(page, 'data-omnia-switch', '1');
    assert.ok(
      !/class="fnote panel-note"/.test(panel(page).innerHTML),
      'the explanation belonged to the note it was asked about, not to the panel'
    );
  },
};

run(tests);
