/**
 * @fileoverview Omnia Web Clipper - the lookup panel: DOM, events and messaging.
 *
 * Every decision about WHAT to draw is made by the view modules (lookup/view/), where it is
 * testable; this class is the glue that asks the worker, holds the PanelState and redraws.
 *
 * Loaded as a content script after the lookup view and media modules and floating_panel.js.
 * Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {ExtensionContext, FloatingPanel, LookupRenderer, PanelState, PanelStyles} = ns;

  const PANEL_ID = 'omnia-clipper-lookup-panel';
  const PANEL_WIDTH = 362;

  // A regeneration whose answer never came back. Chrome terminates an idle MV3 service worker
  // on its own schedule, including mid-fetch, and Omnia goes on generating either way -- so
  // this is NOT "the extension was updated, reload the page": the page is fine, and the work
  // may well have succeeded. Saying the wrong one of those sends the user to fix nothing.
  const LOST_ANSWER_MSG =
    'Omnia never answered this request — it may still be generating. ' +
    'Looking the word up again to show what the note holds now.';

  /** The panel the magnifier opens: the matched notes, their fields, and regeneration. */
  class LookupPanel extends FloatingPanel {
    /**
     * @param {!PointerTracker} pointer Where the panel is anchored.
     * @param {!MediaButtons} media What the ▶ Play / 🖼 Show image buttons do.
     * @param {{onAdd: function(?Object)}} hooks What the not-found state's "Add to Anki" does.
     * @param {?ClipperFlags=} flags Whether Omnia lets this clipper add notes and regenerate;
     *     absent, both are offered.
     */
    constructor(pointer, media, hooks, flags) {
      super(PANEL_ID, pointer, PANEL_WIDTH);
      this._media = media;
      this._hooks = hooks;
      this._flags = flags || null;
      // What the open panel is showing: a PanelState, or null when no panel is open. It holds
      // the answer in hand (so a note switch re-renders without asking Anki again) and, keyed by
      // note id, what each matched note is generating and what Omnia said about it.
      /** @private {?PanelState} */
      this._state = null;
    }

    /** Draw the open panel again (Omnia changed which buttons this clipper shows). */
    redraw() {
      this._rerender(true);
    }

    /**
     * What Omnia lets the panel offer now.
     * @return {{addNote: boolean, regenerate: boolean}}
     * @private
     */
    _offers() {
      const flags = this._flags;
      return {
        addNote: !flags || flags.addAllowed(),
        regenerate: !flags || flags.regenerateAllowed(),
      };
    }

    /** @override */
    _forget() {
      this._state = null;
    }

    /**
     * Ask the background worker to look the capture's word up and render the answer.
     *
     * The whole capture is kept, not just the word: the panel's "Add to Anki" (the not-found
     * state) needs it, and by the time that button is clicked the pill's capture is long gone --
     * the mousedown that opened the panel is an outside click as far as the pill is concerned,
     * so it tears the pill down and clears the capture with it.
     *
     * @param {!Object} capture The capture payload behind the pill.
     */
    open(capture) {
      const word = ((capture && capture.selection) || '').trim();
      if (!word) {
        return;
      }
      this._state = null;
      this._show(LookupRenderer.loading(word), word);
      try {
        chrome.runtime.sendMessage({type: 'omnia-lookup', word: word}, (response) => {
          // Read BEFORE the guard below: an unread lastError is what Chrome logs as "Unchecked
          // runtime.lastError" on the page's console, and bailing out is not a reason to leave
          // one behind.
          const failure = chrome.runtime.lastError;
          // The panel this answer belongs to may be gone -- Escape, or a click outside it, while
          // the lookup was in flight. Showing it would then BUILD one at wherever the pointer
          // now is, resurrecting something the user dismissed; and the panel carries write
          // actions, so a stray one is not merely untidy.
          if (!this.isOpen()) {
            return;
          }
          if (failure) {
            this._show(
              LookupRenderer.message('Lookup unavailable', ExtensionContext.failureText(failure)),
              word
            );
            return;
          }
          if (!response || !response.ok) {
            this._show(
              LookupRenderer.message(
                'Lookup unavailable',
                (response && response.error) || 'Unknown error.'
              ),
              word
            );
            return;
          }
          this._showResult(response.result, word, capture);
        });
      } catch (err) {
        this._show(LookupRenderer.message('Lookup unavailable', String(err)), word);
      }
    }

    /**
     * Show ``inner`` in the panel, anchored beside the pointer.
     * @param {string} inner The panel's inner HTML.
     * @param {string} word The word being shown (for the aria label).
     * @private
     */
    _show(inner, word) {
      this._draw(this._host(`Omnia lookup: ${word}`), inner, false);
    }

    /**
     * Draw ``inner`` into the panel and wire every control it declares.
     *
     * @param {!ShadowRoot} shadow The panel's shadow root.
     * @param {string} inner The panel's inner HTML.
     * @param {boolean} keepScroll Whether to restore the scroll position. True when the SAME
     *     note is being redrawn; false when the content changes underneath, where the top is
     *     where you want to be.
     * @private
     */
    _draw(shadow, inner, keepScroll) {
      this._paint(shadow, PanelStyles.BASE, 'omnia-panel', inner, keepScroll);
      shadow.querySelectorAll('[data-omnia-audio]').forEach((el) => {
        el.addEventListener('click', () => this._media.play(el, el.dataset.omniaAudio));
      });
      shadow.querySelectorAll('[data-omnia-image]').forEach((el) => {
        el.addEventListener('click', () => this._media.showImage(el, el.dataset.omniaImage));
      });
      shadow.querySelectorAll('[data-omnia-switch]').forEach((el) => {
        el.addEventListener('click', () => this._switchToNote(Number(el.dataset.omniaSwitch)));
      });
      shadow.querySelectorAll('[data-omnia-open]').forEach((el) => {
        el.addEventListener('click', () => this._openInAnki(Number(el.dataset.omniaOpen), el));
      });
      shadow.querySelectorAll('[data-omnia-add]').forEach((el) => {
        el.addEventListener('click', () => this._addFromPanel());
      });
      shadow.querySelectorAll('[data-omnia-generate]').forEach((el) => {
        el.addEventListener('click', () => this._requestGeneration(el.dataset.omniaGenerate));
      });
      shadow.querySelectorAll('[data-omnia-generate-all]').forEach((el) => {
        el.addEventListener('click', () => this._requestGeneration(null));
      });
    }

    /**
     * Show a lookup answer and remember it, so the panel can be re-rendered without asking again.
     * @param {!Object} result The payload from the add-on.
     * @param {string} word The looked-up word.
     * @param {!Object} capture The capture behind the lookup ("Add to Anki" needs it).
     * @private
     */
    _showResult(result, word, capture) {
      this._state = new PanelState(word, result, capture);
      this._show(LookupRenderer.panel(this._state.model(this._offers())), word);
    }

    /**
     * Redraw the open panel from the state in hand. A closed panel is left closed.
     * @param {boolean} keepScroll Whether this is the same note being redrawn.
     * @private
     */
    _rerender(keepScroll) {
      const host = document.getElementById(this.id);
      if (!host || !host.shadowRoot || !this._state) {
        return;
      }
      this._draw(
        host.shadowRoot, LookupRenderer.panel(this._state.model(this._offers())), keepScroll
      );
    }

    /**
     * Show another matched note. No request: the whole answer is already in hand.
     *
     * Nothing but the index moves. What the note being left is generating, and what Omnia said
     * about it, stay filed under that note (see RegenerationState) so looking away cannot cancel
     * a run or spill its messages onto the note now on screen.
     *
     * @param {number} index Which of the matched notes to show.
     * @private
     */
    _switchToNote(index) {
      if (!this._state || !this._state.showNote(index)) {
        return;
      }
      this._rerender(false);  // a different note: the top is where you want to be
    }

    /**
     * Regenerate one field, or the whole note.
     *
     * The request goes through the service worker: a page-context fetch to 127.0.0.1 carries an
     * Origin header, which the add-on refuses by design.
     *
     * @param {?string} fieldName The field to regenerate, or null for every field.
     * @private
     */
    _requestGeneration(fieldName) {
      if (!this._state || !this._state.result) {
        return;
      }
      const model = this._state.model(this._offers());
      if (!model.found || !model.showRegenerate) {
        return;
      }
      const noteId = model.noteId;
      const fields = fieldName ? [fieldName] : null;
      const regen = this._state.regeneration;
      if (!regen.canStart(noteId, fields)) {
        // Already running FOR THIS NOTE. A second request would spend the user's credits on a
        // generation that is already paid for, and race its own answer into the panel.
        return;
      }
      // Inert controls still click, and this is what they do: say why, instead of nothing.
      if (!model.canRegenerate) {
        regen.setError(noteId, model.generateAll.title);
        this._rerender(true);
        return;
      }
      if (fieldName) {
        const field = model.fields.filter((f) => f.name === fieldName)[0];
        if (!field) {
          return;
        }
        if (!field.canGenerate) {
          regen.setMessage(noteId, fieldName, field.title);
          this._rerender(true);
          return;
        }
      }
      regen.start(noteId, fields);
      this._rerender(true);

      const state = this._state;
      const finish = (error, results) => {
        // The panel may have been closed, or a NEW LOOKUP may have replaced it, while this was
        // in flight; either way this state object is no longer the one on screen. A note switch
        // is not one of those cases and must not be treated as one -- the answer belongs to the
        // note it named, which is what the state is keyed by.
        if (this._state !== state) {
          return;
        }
        if (error) {
          state.regeneration.fail(noteId, fields, error);
        } else {
          state.applyAnswer(noteId, fields, results);
        }
        this._rerender(true);
      };

      try {
        chrome.runtime.sendMessage(
          {type: 'omnia-generate', noteId: noteId, fields: fields},
          (response) => {
            if (chrome.runtime.lastError) {
              // The answer was lost, not refused: Chrome may terminate the service worker
              // mid-fetch, and Omnia carries on generating regardless. So the panel's copy of
              // the note is stale rather than wrong -- say that, then go and find out what it
              // holds.
              finish(LOST_ANSWER_MSG, null);
              this._refreshLookup(state);
              return;
            }
            if (!response || !response.ok) {
              finish((response && response.error) || 'Omnia did not answer.', null);
              return;
            }
            finish('', (response.result || {}).results);
          }
        );
      } catch (_e) {
        // sendMessage itself threw: this content script's extension context is dead, so there
        // is nothing left to ask and reloading the page really is the remedy.
        finish(ExtensionContext.RELOAD_MESSAGE, null);
      }
    }

    /**
     * Look the panel's word up again and redraw from the fresher answer.
     *
     * Called when a /generate answer is lost. Best-effort by design: it is a repair, so a failure
     * leaves the panel exactly as the lost answer left it -- with the message saying so -- rather
     * than stacking a second complaint on top of the first.
     *
     * @param {!PanelState} state The PanelState the lost request belonged to.
     * @private
     */
    _refreshLookup(state) {
      try {
        chrome.runtime.sendMessage({type: 'omnia-lookup', word: state.word}, (response) => {
          if (chrome.runtime.lastError || !response || !response.ok) {
            return;
          }
          if (this._state !== state || !this.isOpen()) {
            return;
          }
          state.adoptResult(response.result);
          this._rerender(true);
        });
      } catch (_e) {
        // The context died with the worker; the panel already says the request lost its answer.
      }
    }

    /**
     * Reveal the shown note in Anki's card browser.
     * @param {number} noteId The note to open.
     * @param {!HTMLElement} button The button that was pressed (it reports the outcome).
     * @private
     */
    _openInAnki(noteId, button) {
      const original = button.textContent;
      button.disabled = true;
      button.textContent = 'Opening…';
      const failed = (reason) => {
        button.disabled = false;
        button.textContent = 'Anki did not open';
        button.title = reason || '';
      };
      try {
        chrome.runtime.sendMessage({type: 'omnia-gui-browse', noteId: noteId}, (response) => {
          if (chrome.runtime.lastError) {
            failed(chrome.runtime.lastError.message);
            return;
          }
          if (!response || !response.ok) {
            failed((response && response.error) || 'Anki did not answer.');
            return;
          }
          button.disabled = false;
          button.textContent = original;
        });
      } catch (_e) {
        failed(ExtensionContext.RELOAD_MESSAGE);
      }
    }

    /**
     * Add the looked-up word from the panel's not-found state, then close the panel.
     * @private
     */
    _addFromPanel() {
      const capture = this._state && this._state.capture;
      this.close();
      this._hooks.onAdd(capture);
    }
  }

  ns.LookupPanel = LookupPanel;
})(typeof self !== 'undefined' ? self : this);
