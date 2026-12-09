/**
 * @fileoverview Omnia Web Clipper - what the open lookup panel is showing (pure).
 *
 * No DOM, no chrome.*, no network. Loaded as a content script after the lookup view modules it
 * composes. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {GenerateResults, LookupPanelModel, RegenerationState} = ns;

  /**
   * What the open lookup panel is showing: the answer in hand, which of its notes is on screen,
   * and -- through {@link RegenerationState} -- what each of those notes is generating.
   *
   * The content script used to hold this as a plain object it mutated in place, and a note
   * switch rewrote that object rather than replacing it. An in-flight request could therefore
   * not tell "the panel moved on" from "nothing changed", because the object it captured was
   * the same one either way. The rule here is that switching notes changes ONE number and
   * nothing else, and that everything an answer touches is filed under the note the answer
   * names.
   */
  class PanelState {
    /**
     * @param {string} word The word that was looked up.
     * @param {?Object} result The /lookup payload.
     * @param {?Object=} capture The capture behind the lookup ("Add to Anki" needs it).
     */
    constructor(word, result, capture) {
      this.word = String(word == null ? '' : word);
      this.result = result;
      this.capture = capture || null;
      this.regeneration = new RegenerationState();
      /** @private {number} */
      this._index = 0;
    }

    /**
     * The matched notes the answer holds.
     * @return {!Array<!Object>} The cards (never null; nothing falsy in it).
     */
    cards() {
      return (this.result && Array.isArray(this.result.cards) ? this.result.cards : []).filter(
        Boolean
      );
    }

    /** @return {number} Which match is on screen, clamped exactly as the model clamps it. */
    get index() {
      return LookupPanelModel.cardPosition(this.cards(), this._index);
    }

    /** @return {number} The id of the note on screen (0 when the answer holds no notes). */
    noteId() {
      const card = this.cards()[this.index];
      return (card && card.note_id) || 0;
    }

    /**
     * Show another matched note.
     *
     * Moves the index and NOTHING else: what note 1 is generating, and what Omnia said about
     * it, belong to note 1 and have to survive being looked away from.
     *
     * @param {number} index Which of the matched notes to show.
     * @return {boolean} Whether the panel moved (a redraw is only needed when it did).
     */
    showNote(index) {
      if (!(index >= 0 && index < this.cards().length) || index === this.index) {
        return false;
      }
      this._index = index;
      return true;
    }

    /**
     * @param {{addNote: boolean, regenerate: boolean}=} offers What Omnia lets the panel offer
     *     (its Clippers page's switches); absent, both.
     * @return {!Object} The view model for the note on screen.
     */
    model(offers) {
      const noteId = this.noteId();
      const allowed = offers || {addNote: true, regenerate: true};
      return LookupPanelModel.build(this.result, this._index, {
        word: this.word,
        notes: this.regeneration.messages(noteId),
        busy: this.regeneration.busy(noteId),
        error: this.regeneration.error(noteId),
        canAdd: !!this.capture && allowed.addNote !== false,
        showRegenerate: allowed.regenerate !== false,
      });
    }

    /**
     * Fold a /generate answer into the payload and record what it said.
     *
     * @param {(number|string)} noteId The note the answer is about -- not necessarily the one
     *     on screen, because the user may have switched while it was in flight.
     * @param {?Array<string>} fields The fields that were asked for (null = the whole note).
     * @param {?Array<!Object>} results The answer's per-field results.
     */
    applyAnswer(noteId, fields, results) {
      const applied = GenerateResults.apply(this.result, noteId, results);
      this.result = applied.result;
      this.regeneration.settle(noteId, fields, applied.notes);
    }

    /**
     * Adopt a fresher answer for the same word, keeping the reader where they are.
     *
     * Used when a /generate answer is LOST: the generation carries on inside Anki regardless, so
     * asking again is the only way to show what the note actually holds. The note on screen is
     * found again BY ID, because a fresh lookup may order its matches differently or no longer
     * hold that note at all.
     *
     * @param {?Object} result The newer /lookup payload.
     */
    adoptResult(result) {
      const shown = this.noteId();
      this.result = result;
      const cards = this.cards();
      let position = 0;
      for (let i = 0; i < cards.length; i += 1) {
        if (Number(cards[i].note_id) === Number(shown)) {
          position = i;
          break;
        }
      }
      this._index = position;
    }
  }

  ns.PanelState = PanelState;
})(typeof self !== 'undefined' ? self : this);
