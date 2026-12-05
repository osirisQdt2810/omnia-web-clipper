/**
 * @fileoverview Omnia Web Clipper - the correction panel's markup (pure).
 *
 * No DOM, no chrome.*, no network. It turns a /check answer, plus what is on screen beyond it
 * (which explanations are open, where a save has got to), into the panel's markup.
 *
 * The shape is the feature. A correction is a LIST of small fixes, each with its own reason, and
 * then the whole phrase rewritten with the changed words marked. "Your sentence should be X"
 * teaches nothing, and one paragraph explaining six unrelated problems is read by nobody — so the
 * reasons sit behind a button per fix rather than inline, and the rewrite shows exactly which
 * words moved.
 *
 * Built as a STRING with no handlers attached; the correction panel binds those by data
 * attribute, so nothing here can smuggle in an inline `on*` a page's CSP would refuse — and every
 * branch is checkable with plain Node.
 *
 * Loaded as a content script after html.js and correction.js. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {Correction, Html} = ns;
  const MODES = Correction.MODES;
  const MODE_LABELS = Correction.MODE_LABELS;

  // What each register means, on hover over its toggle button.
  const MODE_TITLES = {
    written: 'Judge it as writing — essays, email, anything read',
    spoken: 'Judge it as speech — conversation, where contractions are correct',
  };

  // Said in ONE place so the badge, its colour and the tests quote the same word.
  const KIND_LABELS = {
    grammar: 'grammar',
    'word choice': 'word choice',
    naturalness: 'naturalness',
    spelling: 'spelling',
    punctuation: 'punctuation',
  };

  /** Draws the correction panel's states. */
  class CorrectRenderer {
    /**
     * The whole panel for one correction.
     *
     * @param {!Object} correction A /check payload.
     * @param {{open: (Set|Array|undefined), saved: (string|undefined),
     *          saving: (boolean|undefined), saveError: (string|undefined)}=} state
     *     What is on screen beyond the answer itself: which fixes have their reason showing, and
     *     where the save has got to. Every part of it is rendered FROM here rather than written
     *     into the DOM afterwards, because this subtree is rebuilt on every redraw.
     * @return {string} Markup for the panel body.
     */
    static render(correction, state) {
      const open = CorrectRenderer._openSet(state);
      const mode = Correction.modeOf(correction);
      const fixes = Correction.fixesOf(correction);
      const header =
        '<div class="omnia-correct-head">' +
          '<span class="omnia-correct-title">Correction</span>' +
          CorrectRenderer._modeToggle(mode) +
        '</div>';

      if (!Correction.copyText(correction) && !fixes.length) {
        // Neither a correction nor an approval: the payload carries nothing to show. Saying so
        // beats an empty panel under a "Correction" heading, which reads as the tool being broken
        // rather than as the answer being empty. The desktop panel says the same thing.
        return (
          header +
          '<p class="omnia-correct-error">Omnia did not return a correction for that phrase.</p>'
        );
      }

      if (correction && correction.already_good && !fixes.length) {
        // A real answer, and a different one from "nothing came back". Saying "no changes" beside
        // the sentence is what stops the reader wondering whether it worked.
        return (
          header +
          '<p class="omnia-correct-good">This reads correctly as ' +
            Html.escape(MODE_LABELS[mode].toLowerCase()) + '. Nothing to change.</p>' +
          CorrectRenderer._finalBlock(correction, false, state)
        );
      }

      const hidden = Correction.hiddenCount(correction);
      return (
        header +
        '<ul class="omnia-correct-fixes">' +
          fixes
            .map((fix, index) => CorrectRenderer._fixCard(fix, index, open.indexOf(index) !== -1))
            .join('') +
        '</ul>' +
        // Said out loud rather than silently cut: a list that stops without explanation reads as
        // the tool having found that many, and the rest are on the card.
        (hidden
          ? '<p class="omnia-correct-more">' +
              hidden + (hidden === 1 ? ' more fix' : ' more fixes') +
              ' — all of them are kept if you save this.</p>'
          : '') +
        CorrectRenderer._finalBlock(correction, true, state)
      );
    }

    /**
     * What the panel shows while it is waiting.
     * @param {string} mode
     * @return {string}
     */
    static pending(mode) {
      return (
        '<div class="omnia-correct-head">' +
          '<span class="omnia-correct-title">Correction</span>' +
          CorrectRenderer._modeToggle(MODES.indexOf(mode) === -1 ? 'written' : mode) +
        '</div>' +
        '<p class="omnia-correct-pending">Checking…</p>'
      );
    }

    /**
     * What the panel shows when the check could not run.
     *
     * The message comes from the add-on and is shown AS-IS: it names the thing only the user can
     * fix — a switch to turn on, a key to check, credit to top up — and rewording it here would
     * flatten three different problems into one.
     *
     * @param {string} message
     * @param {string} mode
     * @return {string}
     */
    static failed(message, mode) {
      return (
        '<div class="omnia-correct-head">' +
          '<span class="omnia-correct-title">Correction</span>' +
          CorrectRenderer._modeToggle(MODES.indexOf(mode) === -1 ? 'written' : mode) +
        '</div>' +
        '<p class="omnia-correct-error">' + Html.escape(message) + '</p>'
      );
    }

    /**
     * One fix, as a card.
     *
     * The reason is IN the markup but hidden, not fetched on demand: it already arrived with the
     * answer, and a button that had to ask for it would be a spinner on a string that is already
     * in memory.
     *
     * @param {!Object} fix
     * @param {number} index
     * @param {boolean} open Whether its explanation is showing.
     * @return {string}
     * @private
     */
    static _fixCard(fix, index, open) {
      const kind = KIND_LABELS[String(fix.kind || '').toLowerCase()] || String(fix.kind || '');
      const after = fix.is_deletion
        ? '<span class="omnia-correct-gone">removed</span>'
        : '<span class="omnia-correct-after">' + Html.escape(fix.after) + '</span>';
      const why = String(fix.why || '').trim();
      return (
        '<li class="omnia-correct-fix" data-fix="' + index + '">' +
          '<div class="omnia-correct-change">' +
            '<span class="omnia-correct-before">' + Html.escape(fix.before) + '</span>' +
            '<span class="omnia-correct-arrow" aria-hidden="true">→</span>' +
            after +
          '</div>' +
          '<div class="omnia-correct-meta">' +
            (kind ? '<span class="omnia-correct-kind">' + Html.escape(kind) + '</span>' : '') +
            (why
              ? '<button type="button" class="omnia-correct-why-btn" data-why="' + index + '"' +
                ' aria-expanded="' + (open ? 'true' : 'false') + '">' +
                (open ? 'Hide' : 'Why?') + '</button>'
              : '') +
          '</div>' +
          (why
            ? '<p class="omnia-correct-why" data-why-text="' + index + '"' +
              (open ? '' : ' hidden') + '>' + Html.escape(why) + '</p>'
            : '') +
        '</li>'
      );
    }

    /**
     * The register toggle.
     * @param {string} mode The one currently shown.
     * @return {string}
     * @private
     */
    static _modeToggle(mode) {
      return (
        '<div class="omnia-correct-modes" role="group" aria-label="Judge it as">' +
          MODES.map((name) =>
            '<button type="button" class="omnia-correct-mode' +
              (name === mode ? ' omnia-correct-mode-on' : '') +
              '" data-mode="' + name + '" title="' + Html.escape(MODE_TITLES[name]) + '"' +
              (name === mode ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' +
              Html.escape(MODE_LABELS[name]) +
            '</button>'
          ).join('') +
        '</div>'
      );
    }

    /**
     * The rewritten phrase, with the changed words marked, and the Copy/Save controls.
     *
     * @param {!Object} correction
     * @param {boolean} marked Whether to bold the differences.
     * @param {{saved: (string|undefined), saving: (boolean|undefined),
     *          saveError: (string|undefined)}=} state Where the save has got to. Every part of
     *     it is rendered FROM here rather than poked into the DOM afterwards, because this whole
     *     subtree is rebuilt whenever an explanation opens or the register changes — a label
     *     written onto the button is wiped by the next redraw, and a re-enabled Save button is a
     *     second note in somebody's collection.
     * @return {string}
     * @private
     */
    static _finalBlock(correction, marked, state) {
      // Nothing to show. An `already_good` answer may legitimately omit the rewrite -- nothing was
      // rewritten -- and an empty "Corrected" box above a Copy button that does nothing and says
      // nothing is worse than no box at all.
      const runs = Correction.runsOf(correction);
      if (!Correction.copyText(correction) && !runs.some((run) => run[0])) {
        return '';
      }
      const body = runs
        .map((run) =>
          marked && run[1]
            ? '<mark class="omnia-correct-new">' + Html.escape(run[0]) + '</mark>'
            : Html.escape(run[0])
        )
        .join('');
      // The button only when there is something for it to put on the clipboard. `copyText` hands
      // over `rewritten`, so a payload with runs but no rewrite can still be READ and simply has
      // nothing to copy.
      const copy = Correction.copyText(correction)
        ? '<button type="button" class="omnia-correct-copy" data-copy="1">Copy</button>'
        : '';
      // Keeping it is offered whenever there is a correction to keep — including one that was
      // already correct, which is a perfectly good card to be asked again.
      // All three of "Save to Anki" / "Saving…" / "Saved" are drawn from STATE. `Saved` was from
      // the start; `Saving…` was not, and that was the hole: it was written onto the button at
      // press time, so opening any explanation mid-save rebuilt this subtree, brought the button
      // back enabled, and a second press wrote a second note for one phrase.
      const kept = !!(state && state.saved);
      const saving = !kept && !!(state && state.saving);
      const label = kept ? 'Saved' : saving ? 'Saving…' : 'Save to Anki';
      const save = Correction.copyText(correction)
        ? '<button type="button" class="omnia-correct-save' +
          (kept ? ' omnia-correct-saved' : '') + '" data-save="1"' +
          (kept || saving ? ' disabled' : '') +
          '>' + label + '</button>'
        : '';
      return (
        '<div class="omnia-correct-final">' +
          '<div class="omnia-correct-final-head">' +
            '<span class="omnia-correct-final-label">Corrected</span>' +
            save +
            copy +
          '</div>' +
          '<p class="omnia-correct-text">' + body + '</p>' +
          // Where a save reports what it did. Empty until then, and hidden while empty — Omnia's
          // sentence names the deck, and says when the note type had to be renamed, which is the
          // one thing about a save nobody can see for themselves.
          //
          // A FAILED save reports here too, rather than replacing the panel: the correction is
          // what the user asked for and it is still correct, so throwing away six fixes and the
          // explanations they had opened to show one sentence about Anki being busy costs them
          // the answer and the button they would retry with.
          (state && state.saveError
            ? '<p class="omnia-correct-said omnia-correct-said-bad">' +
                Html.escape(state.saveError) + '</p>'
            : '<p class="omnia-correct-said">' +
                Html.escape((state && state.saved) || '') + '</p>') +
        '</div>'
      );
    }

    /**
     * The open-explanation indexes as a plain array, whatever the caller keeps them in.
     * @param {!Object=} state
     * @return {!Array<number>}
     * @private
     */
    static _openSet(state) {
      const open = (state && state.open) || [];
      if (Array.isArray(open)) {
        return open;
      }
      return typeof open.forEach === 'function' ? Array.from(open) : [];
    }
  }

  ns.CorrectRenderer = CorrectRenderer;
})(typeof self !== 'undefined' ? self : this);
