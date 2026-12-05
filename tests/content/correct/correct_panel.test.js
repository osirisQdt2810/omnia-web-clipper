/**
 * @fileoverview The correction panel's glue, driven against a fake DOM and a fake `chrome`.
 *
 * What the renderer cannot see: which panel is open, whether an answer still belongs to the
 * phrase on screen, what a second press of the register toggle actually does, and where a save
 * reports. The real content script runs, every file the manifest lists
 * (tests/support/fake_page.js). Plain Node with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {
  CORRECT_PANEL_ID,
  pending,
  answer,
  loadContentScript,
  settle,
  panel,
  correctPanel,
  saveButtonTag,
  pressCorrect,
  openCorrect,
  checkFor,
  correctionPayload,
  run,
} = require('../../support/fake_page');

const tests = {
  'the wand opens the correction panel and asks the worker, not the page': async () => {
    const page = loadContentScript();
    await openCorrect(page);

    assert.ok(correctPanel(page), 'the wand opened nothing');
    assert.ok(
      /<p class="omnia-correct-pending">/.test(correctPanel(page).innerHTML),
      'it did not say it was working'
    );
    const asked = pending(page.chrome, 'omnia-check');
    assert.ok(asked, 'the check never left the page');
    assert.strictEqual(asked.message.text, 'run');
    assert.strictEqual(asked.message.mode, '', 'the page overrode Omnia’s configured register');
  },

  'the answer replaces the spinner, in the register Omnia judged it in': async () => {
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true,
      result: correctionPayload('spoken'),
    });
    await settle();

    const html = correctPanel(page).innerHTML;
    assert.ok(
      !/<p class="omnia-correct-pending">/.test(html), 'the spinner outlived the answer'
    );
    assert.ok(html.indexOf('have went') !== -1, 'the fix never made it to the panel');
    assert.ok(
      /omnia-correct-mode-on" data-mode="spoken"/.test(html),
      'the panel lit the register it ASKED for rather than the one that came back'
    );
  },

  'the explanation button opens only its own reason, without asking again': async () => {
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();
    assert.ok(/data-why-text="0"[^>]* hidden/.test(correctPanel(page).innerHTML));

    pressCorrect(page, 'data-why', '0');
    await settle();

    assert.ok(
      !/data-why-text="0"[^>]* hidden/.test(correctPanel(page).innerHTML),
      'the reason stayed shut'
    );
    assert.strictEqual(
      pending(page.chrome, 'omnia-check'), null,
      'opening a reason that was already in hand cost another request'
    );
  },

  'switching register asks again, because it is a different question': async () => {
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload('written'),
    });
    await settle();

    pressCorrect(page, 'data-mode', 'spoken');
    await settle();

    const second = pending(page.chrome, 'omnia-check');
    assert.ok(second, 'the toggle re-rendered instead of asking');
    assert.strictEqual(second.message.mode, 'spoken');
    assert.strictEqual(second.message.text, 'run', 'it checked something other than the phrase');
  },

  'pressing the register already showing does nothing at all': async () => {
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload('written'),
    });
    await settle();

    pressCorrect(page, 'data-mode', 'written');
    await settle();

    assert.strictEqual(
      pending(page.chrome, 'omnia-check'), null,
      'the panel re-asked for the answer it was already showing'
    );
  },

  'the register the panel remembers is the one that came back, not the one asked for': async () => {
    // Nothing on screen shows this: the answer's own mode is what gets rendered either way. It
    // surfaces one press later -- the toggle compares against what the panel THINKS it is in,
    // so a stale value makes the lit button do nothing and the unlit one re-ask for what is
    // already up.
    const page = loadContentScript();
    await openCorrect(page);  // asks with mode '' -- Omnia decides
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload('spoken'),
    });
    await settle();

    pressCorrect(page, 'data-mode', 'written');
    await settle();

    const second = checkFor(page.chrome, 'run');
    assert.ok(second, 'pressing the OTHER register did nothing');
    assert.strictEqual(second.message.mode, 'written');
  },

  'a slow answer cannot revert a panel the user has since switched': async () => {
    // Two requests for the SAME phrase, which is what the register toggle makes. The phrase
    // guard passes for both, so without a per-request ticket the slow first answer lands
    // twenty seconds late, overwrites the second, and flips the toggle back under the reader.
    const page = loadContentScript();
    await openCorrect(page);
    const slow = checkFor(page.chrome, 'run', '');     // request A, mode '' -- still in flight

    pressCorrect(page, 'data-mode', 'spoken');         // request B, same phrase
    await settle();
    answer(page.chrome, checkFor(page.chrome, 'run', 'spoken'), {
      ok: true,
      result: Object.assign(correctionPayload('spoken'), {
        rewritten: 'SPOKEN ANSWER', highlight: [['SPOKEN ANSWER', false]],
      }),
    });
    await settle();
    assert.ok(correctPanel(page).innerHTML.indexOf('SPOKEN ANSWER') !== -1, 'B never landed');

    answer(page.chrome, slow, {
      ok: true,
      result: Object.assign(correctionPayload('written'), {
        rewritten: 'WRITTEN ANSWER', highlight: [['WRITTEN ANSWER', false]],
      }),
    });
    await settle();

    const html = correctPanel(page).innerHTML;
    assert.ok(html.indexOf('WRITTEN ANSWER') === -1, 'the abandoned answer took the panel back');
    assert.ok(html.indexOf('SPOKEN ANSWER') !== -1, 'it lost the answer the user was reading');
    assert.ok(
      /omnia-correct-mode-on" data-mode="spoken"/.test(html),
      'the toggle flipped back to the register the user had left'
    );
  },

  'a late FAILURE cannot overwrite the answer on screen either': async () => {
    // The same trap on the error path: an abandoned request that times out would replace a
    // perfectly good correction with a red message about a request nobody is waiting for.
    const page = loadContentScript();
    await openCorrect(page);
    const slow = checkFor(page.chrome, 'run', '');

    pressCorrect(page, 'data-mode', 'spoken');
    await settle();
    answer(page.chrome, checkFor(page.chrome, 'run', 'spoken'), {
      ok: true, result: correctionPayload('spoken'),
    });
    await settle();

    answer(page.chrome, slow, {ok: false, error: 'Omnia did not finish checking that phrase'});
    await settle();

    assert.ok(
      !/<p class="omnia-correct-error">/.test(correctPanel(page).innerHTML),
      'a failure from an abandoned request wiped the answer on screen'
    );
  },

  'opening an explanation keeps the scroll and settles the animation': async () => {
    // The panel scrolls, and every redraw rebuilds the subtree. Without this, pressing Why? on
    // a fix far down the list throws the reader back to the top of a list that just flashed.
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();
    assert.ok(
      !/class="omnia-panel correct settled"/.test(correctPanel(page).innerHTML),
      'a fresh answer came up pre-settled, so its cards never animated in'
    );

    pressCorrect(page, 'data-why', '0');
    await settle();

    assert.ok(
      /class="omnia-panel correct settled"/.test(correctPanel(page).innerHTML),
      'opening an explanation replayed the entry animation over what was being read'
    );
  },

  'saving sends the phrase, not the correction': async () => {
    // Omnia looks it up again (a cache hit) and builds the note itself. Letting a page post
    // note content into somebody's collection is a different feature with a different risk.
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload('spoken'),
    });
    await settle();

    pressCorrect(page, 'data-save', '1');
    await settle();

    const sent = page.chrome.sent.filter((e) => e.message.type === 'omnia-save-check');
    assert.strictEqual(sent.length, 1, 'the save never left the page');
    assert.strictEqual(sent[0].message.text, 'run');
    assert.strictEqual(sent[0].message.mode, 'spoken', 'the card would record the wrong register');
    assert.ok(!('fixes' in sent[0].message), 'the page posted note content');
  },

  'a saved correction says where Anki put it': async () => {
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();
    pressCorrect(page, 'data-save', '1');

    answer(page.chrome, pending(page.chrome, 'omnia-save-check'), {
      ok: true,
      result: {summary: 'Saved to Omnia::Phrase Check.', deck: 'Omnia::Phrase Check'},
    });
    await settle();

    assert.ok(
      correctPanel(page).innerHTML.indexOf('Saved to Omnia::Phrase Check.') !== -1,
      'the deck it went to was never said'
    );
  },

  'a save that failed says why and lets you try again': async () => {
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();
    pressCorrect(page, 'data-save', '1');

    answer(page.chrome, pending(page.chrome, 'omnia-save-check'), {
      ok: false, error: 'Anki was busy — nothing was saved. Try again.',
    });
    await settle();

    assert.ok(
      correctPanel(page).innerHTML.indexOf('nothing was saved') !== -1,
      'the reason was swallowed'
    );
  },

  'what Anki said survives a redraw': async () => {
    // The panel re-renders for its own reasons — opening an explanation, for one. A label poked
    // onto the button, or a sentence written straight into the DOM, is wiped by the next one of
    // those without anybody noticing, so both live in the panel's state.
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();
    pressCorrect(page, 'data-save', '1');
    answer(page.chrome, pending(page.chrome, 'omnia-save-check'), {
      ok: true, result: {summary: 'Saved to Omnia::Phrase Check.'},
    });
    await settle();

    pressCorrect(page, 'data-why', '0');
    await settle();

    const html = correctPanel(page).innerHTML;
    assert.ok(html.indexOf('Saved to Omnia::Phrase Check.') !== -1, 'the sentence was wiped');
    assert.ok(html.indexOf('>Saved<') !== -1, 'the button forgot it had saved');
  },

  'switching register clears what the last answer saved': async () => {
    // A different answer is a different card. A disabled "Saved" button over a correction
    // nobody has kept would be a lie about the collection.
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload('written'),
    });
    await settle();
    pressCorrect(page, 'data-save', '1');
    answer(page.chrome, pending(page.chrome, 'omnia-save-check'), {
      ok: true, result: {summary: 'Saved.'},
    });
    await settle();

    pressCorrect(page, 'data-mode', 'spoken');
    await settle();
    answer(page.chrome, checkFor(page.chrome, 'run', 'spoken'), {
      ok: true, result: correctionPayload('spoken'),
    });
    await settle();

    const html = correctPanel(page).innerHTML;
    assert.ok(html.indexOf('>Save to Anki<') !== -1, 'it still claimed to be saved');
    assert.ok(html.indexOf('Saved.') === -1);
  },

  'a redraw during a save does not re-arm the button': async () => {
    // "Saving…" used to be written ONTO the button. This subtree is rebuilt whenever an
    // explanation opens, so the label went with it and the button came back enabled — and the
    // second press wrote a second note for one phrase. It is the one control in this panel
    // that writes to the collection, so it is the one where a double-fire costs something.
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();

    pressCorrect(page, 'data-save', '1');
    await settle();
    pressCorrect(page, 'data-why', '0');  // redraw while Anki is still writing
    await settle();

    const html = correctPanel(page).innerHTML;
    assert.ok(html.indexOf('Saving…') !== -1, 'the redraw forgot a save was in flight');
    assert.ok(/disabled/.test(saveButtonTag(page)), 'the button came back live');

    pressCorrect(page, 'data-save', '1');
    await settle();
    const sent = page.chrome.sent.filter((e) => e.message.type === 'omnia-save-check');
    assert.strictEqual(sent.length, 1, 'one phrase became two notes');
  },

  'a failed save reports beside the correction instead of replacing it': async () => {
    // The state's `error` is the FATAL channel — the redraw short-circuits on it and
    // renders the failure alone. Routing a failed SAVE through it threw away the fixes, the
    // explanations the reader had opened, and the button they would retry with, to show one
    // sentence about Anki being busy.
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();
    const before = correctPanel(page).innerHTML;
    assert.ok(before.indexOf('omnia-correct-fixes') !== -1, 'the fixture had no fixes to lose');

    pressCorrect(page, 'data-save', '1');
    answer(page.chrome, pending(page.chrome, 'omnia-save-check'), {
      ok: false, error: 'Anki was busy — nothing was saved. Try again.',
    });
    await settle();

    const html = correctPanel(page).innerHTML;
    assert.ok(html.indexOf('nothing was saved') !== -1, 'the reason was swallowed');
    assert.ok(html.indexOf('omnia-correct-fixes') !== -1, 'the correction was thrown away');
    assert.ok(html.indexOf('>Save to Anki<') !== -1, 'there was no button left to retry with');
    assert.ok(!/disabled/.test(saveButtonTag(page)), 'the retry button was dead');
  },

  'a save answering after a register switch does not stamp the new correction': async () => {
    // The ticket covers what the phrase cannot: switching register re-asks about the SAME
    // phrase, so matching on text alone let this answer write "Saved" onto the spoken state
    // that replaced it — a disabled Saved button over a correction nobody kept.
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload('written'),
    });
    await settle();

    pressCorrect(page, 'data-save', '1');   // in flight...
    await settle();
    pressCorrect(page, 'data-mode', 'spoken');  // ...and the question changes underneath it
    await settle();
    answer(page.chrome, pending(page.chrome, 'omnia-save-check'), {
      ok: true, result: {summary: 'Saved to Omnia::Phrase Check.'},
    });
    await settle();
    answer(page.chrome, checkFor(page.chrome, 'run', 'spoken'), {
      ok: true, result: correctionPayload('spoken'),
    });
    await settle();

    const html = correctPanel(page).innerHTML;
    assert.ok(
      html.indexOf('Saved to Omnia::Phrase Check.') === -1,
      'it claimed to have saved the correction that replaced the one it saved'
    );
    assert.ok(html.indexOf('>Save to Anki<') !== -1, 'the spoken correction could not be saved');
  },

  'a save answering after the panel is dismissed does not reopen it': async () => {
    // The note is written either way; this only decides whether anyone is told.
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();
    pressCorrect(page, 'data-save', '1');
    page.document.fire('keydown', {key: 'Escape'});

    answer(page.chrome, pending(page.chrome, 'omnia-save-check'), {
      ok: true, result: {summary: 'Saved.'},
    });
    await settle();

    assert.strictEqual(page.document.getElementById(CORRECT_PANEL_ID), null);
  },

  'a correction that arrives after the panel is dismissed does not resurrect it': async () => {
    // The same trap the lookup panel has, and worse: the panel would BUILD a host at
    // wherever the pointer has since moved, putting a panel back that the user closed.
    const page = loadContentScript();
    await openCorrect(page);
    page.document.fire('keydown', {key: 'Escape'});
    assert.strictEqual(correctPanel(page), null, 'Escape did not close the correction panel');

    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: true, result: correctionPayload(),
    });
    await settle();

    assert.strictEqual(
      page.document.getElementById(CORRECT_PANEL_ID), null,
      'a dismissed correction panel came back'
    );
  },

  'an answer for a phrase the user has moved on from is dropped': async () => {
    // Two checks in flight and the slow one lands last. Without the phrase guard it would
    // overwrite the newer answer with a correction of something else entirely.
    const page = loadContentScript();
    await openCorrect(page);
    const first = pending(page.chrome, 'omnia-check');

    // A new selection, then the wand again: this is now a different phrase.
    page.window.getSelection = function () {
      return {
        rangeCount: 1,
        isCollapsed: false,
        toString: function () { return 'walked'; },
        getRangeAt: function () { return {commonAncestorContainer: page.document.body}; },
      };
    };
    await openCorrect(page);
    // By phrase, not by `pending`: that hands back the OLDEST unanswered request, which is the
    // one still in flight -- answering THAT here would never exercise the guard.
    answer(page.chrome, checkFor(page.chrome, 'walked'), {
      ok: true,
      result: Object.assign(correctionPayload(), {
        rewritten: 'I walked.', fixes: [], highlight: [['I walked.', false]],
      }),
    });
    await settle();
    assert.ok(correctPanel(page).innerHTML.indexOf('I walked.') !== -1, 'the new answer is not up');

    const stale = correctionPayload();
    stale.rewritten = 'STALE ANSWER';
    stale.highlight = [['STALE ANSWER', false]];
    answer(page.chrome, first, {ok: true, result: stale});
    await settle();

    assert.ok(
      correctPanel(page).innerHTML.indexOf('STALE ANSWER') === -1,
      'an answer to the previous phrase overwrote the one on screen'
    );
  },

  'a failed check says why, in the words the worker sent': async () => {
    const page = loadContentScript();
    await openCorrect(page);
    answer(page.chrome, pending(page.chrome, 'omnia-check'), {
      ok: false,
      error: 'Phrase Check is switched off. Turn it on in Anki (Tools → Omnia → Phrase Check).',
    });
    await settle();

    const html = correctPanel(page).innerHTML;
    assert.ok(
      /<p class="omnia-correct-error">/.test(html), 'a failure rendered as an answer'
    );
    assert.ok(html.indexOf('switched off') !== -1, 'the panel reworded the reason');
    assert.ok(!/omnia-correct-fixes">\s*<li/.test(html), 'it showed fixes it never received');
  },

  'a dead extension context takes the correction panel down too': async () => {
    // Not tidiness: a panel ADOPTS a host by id, so one left behind would be inherited
    // whole by the instance a re-injection starts -- wired to a context that cannot talk to Anki.
    const page = loadContentScript();
    await openCorrect(page);
    assert.ok(correctPanel(page));

    page.window.__omniaClipperTeardown();

    assert.strictEqual(page.document.getElementById(CORRECT_PANEL_ID), null);
  },
};

run(tests);
