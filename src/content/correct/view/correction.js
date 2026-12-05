/**
 * @fileoverview Omnia Web Clipper - reading a /check answer (pure).
 *
 * No DOM, no chrome.*, no network. What a correction payload says -- its register, the fixes
 * worth listing, the rewrite and its marked runs -- read defensively, because a version skew
 * with the add-on must never reach the reader's clipboard. Loaded as a content script before
 * correct_renderer.js. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  const MODES = ['written', 'spoken'];

  // What each register means, in the words the toggle shows. Short because it is a two-item
  // switch and a sentence on each would be longer than the thing it labels.
  const MODE_LABELS = {written: 'Writing', spoken: 'Speaking'};

  /** Reads a correction payload; every method is pure and tolerates a malformed one. */
  class Correction {
    /** @return {!Array<string>} The registers a phrase can be judged in. */
    static get MODES() {
      return MODES;
    }

    /** @return {!Object<string, string>} Each register, in the words the toggle shows. */
    static get MODE_LABELS() {
      return MODE_LABELS;
    }

    /**
     * Which register a payload was judged in, defaulting rather than guessing.
     * @param {!Object} correction
     * @return {string}
     */
    static modeOf(correction) {
      const mode = (correction && correction.mode) || '';
      return MODES.indexOf(mode) === -1 ? 'written' : mode;
    }

    /**
     * The fixes worth rendering.
     *
     * The add-on already drops the ones that change nothing, so this only guards against a payload
     * that is not shaped like one — a panel is not the place to re-litigate what a fix is.
     *
     * @param {!Object} correction
     * @return {!Array<!Object>}
     */
    static fixesOf(correction) {
      const fixes = (correction && correction.fixes) || [];
      const kept = Array.isArray(fixes)
        ? fixes.filter((fix) => fix && typeof fix === 'object')
        : [];
      // The panel lists the first few, most important first; Omnia decides how many and sends
      // every fix regardless, because the same answer is what a saved card is built from. So the
      // slice is HERE and nothing is dropped upstream.
      const limit = Number((correction && correction.shown) || 0);
      return limit > 0 ? kept.slice(0, limit) : kept;
    }

    /**
     * How many fixes were left out of the list.
     * @param {!Object} correction The payload.
     * @return {number} Zero when everything is on screen.
     */
    static hiddenCount(correction) {
      const all = (correction && correction.fixes) || [];
      const total = Array.isArray(all)
        ? all.filter((fix) => fix && typeof fix === 'object').length
        : 0;
      return Math.max(0, total - Correction.fixesOf(correction).length);
    }

    /**
     * The rewrite as runs, marked where it differs from what the user wrote.
     *
     * Computed by the ADD-ON and sent, never derived here: two implementations of "which words
     * changed" is two answers to a question with one right one, and the web and desktop panels
     * would slowly disagree. A payload without them falls back to the plain sentence rather than
     * to a guess.
     *
     * @param {!Object} correction
     * @return {!Array<!Array>} `[[text, isNew], …]`
     */
    static runsOf(correction) {
      const rewritten = (correction && correction.rewritten) || '';
      const runs = (correction && correction.highlight) || [];
      if (!Array.isArray(runs) || !runs.length) {
        // With no rewrite either, this is [['', false]] -- one empty run, which the renderer reads
        // as "there is nothing here" rather than as a sentence.
        return [[rewritten, false]];
      }
      const kept = runs.filter((run) => Array.isArray(run) && run.length >= 1);
      // Refused unless they spell EXACTLY the sentence Copy would hand over. The panel renders
      // the runs and the button copies `rewritten`, so runs that disagree put something on the
      // clipboard other than what is on screen -- to a user who by definition did not proofread
      // it, which is who this feature is for. Better unmarked and honest than marked and wrong.
      //
      // The add-on computes the runs and guarantees this, which is exactly why it is cheap to
      // check: a version skew or a bug upstream should not reach someone's clipboard. The desktop
      // panel makes the same call in `check.py::_as_runs`, and the two must not diverge.
      if (kept.map((run) => run[0]).join('') !== rewritten) {
        return [[rewritten, false]];
      }
      return kept;
    }

    /**
     * The text a Copy button should put on the clipboard.
     *
     * The rewrite, plain — not the marked-up version. What the user wants is the sentence they
     * can paste somewhere, and markers pasted into an email are worse than no button at all.
     *
     * @param {!Object} correction
     * @return {string}
     */
    static copyText(correction) {
      return String((correction && correction.rewritten) || '');
    }
  }

  ns.Correction = Correction;
})(typeof self !== 'undefined' ? self : this);
