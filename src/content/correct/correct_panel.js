/**
 * @fileoverview Omnia Web Clipper - the correction panel: DOM, events and messaging.
 *
 * The same shape as a lookup -- pill button, pending panel, answer -- but a separate panel and a
 * separate endpoint, because it answers a different question and the two must be tellable apart
 * at a glance. What arrives is a LIST of fixes, each with its own reason behind a button, and the
 * phrase rewritten with the changes marked. The markup is built by correct/view/, which is where
 * the testable part is.
 *
 * Loaded as a content script after the correction view modules and floating_panel.js. Attaches
 * its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {Correction, CorrectRenderer, ExtensionContext, FloatingPanel, PanelStyles} = ns;

  const CORRECT_PANEL_ID = 'omnia-clipper-correct-panel';
  const PANEL_WIDTH = 402;

  /** The panel the wand opens: a phrase's fixes, its rewrite, Copy and Save. */
  class CorrectPanel extends FloatingPanel {
    /** @param {!PointerTracker} pointer Where the panel is anchored. */
    constructor(pointer) {
      super(CORRECT_PANEL_ID, pointer, PANEL_WIDTH);
      // What the open panel is showing, or null when none is open:
      //   {text, mode, correction, open: [fix index, ...], error, saved, saving, saveError}
      // Small enough to be a plain object rather than a view-model class -- unlike the lookup
      // panel it has no per-note bookkeeping to keep straight, just which explanations are
      // showing and where a save has got to.
      /** @private {?Object} */
      this._state = null;
      // Which /check request the panel is waiting for. The phrase alone cannot say: the register
      // toggle re-asks with the SAME text, so two answers for one phrase can be in flight at
      // once and the slow one may land twenty seconds after the user moved on -- silently
      // reverting the panel and flipping the toggle back under them. A number that only ever
      // goes up settles it.
      /** @private {number} */
      this._request = 0;
    }

    /** @override */
    _forget() {
      this._state = null;
    }

    /**
     * Ask the background worker to correct a phrase and render the answer in the panel.
     *
     * Through the service worker, not from here: a page-context fetch to 127.0.0.1 carries an
     * Origin header and the add-on refuses those, because this spends the user's LLM credits.
     *
     * @param {string} text The selected phrase.
     * @param {string} mode 'written', 'spoken', or '' for whatever Omnia is set to.
     * @param {boolean} refresh True to ignore the remembered answer and ask again.
     */
    open(text, mode, refresh) {
      const phrase = String(text || '').trim();
      if (!phrase) {
        return;
      }
      // The register shown while waiting is the one ASKED for. An empty mode means the add-on
      // decides, and until it answers there is nothing truthful to light up, so the toggle shows
      // its default and is corrected by the answer.
      const asked = Correction.MODES.indexOf(mode) === -1 ? '' : mode;
      const ticket = ++this._request;
      this._state = {
        text: phrase, mode: asked || 'written', correction: null, open: [], error: '', saved: '',
      };
      this._show(CorrectRenderer.pending(this._state.mode), false);
      try {
        chrome.runtime.sendMessage(
          {type: 'omnia-check', text: phrase, mode: asked, refresh: !!refresh},
          (response) => {
            // Read BEFORE the guard: an unread lastError is what Chrome logs on the page's
            // console as "Unchecked runtime.lastError", and bailing out is not a reason to leave
            // one behind.
            const failure = chrome.runtime.lastError;
            // The panel this answer belongs to may be gone -- Escape, or a click outside it,
            // while the check was in flight. Drawing now would BUILD one at wherever the pointer
            // has since moved, resurrecting something the user dismissed.
            //
            // The ticket covers what the phrase cannot: a second request for the SAME phrase in
            // the other register. Not the mode either, since the answer's own mode is adopted
            // below -- only "is this still the request the panel is waiting for" is the question.
            if (!this.isOpen() || !this._state || ticket !== this._request) {
              return;
            }
            if (failure || !response || !response.ok) {
              this._state.error =
                ExtensionContext.failureText(failure) ||
                (response && response.error) ||
                'Unknown error.';
              this._rerender();
              return;
            }
            this._state.correction = response.result || {};
            this._state.mode = Correction.modeOf(this._state.correction);
            this._state.open = [];
            this._rerender();
          }
        );
      } catch (err) {
        this._state.error = String(err);
        this._rerender();
      }
    }

    /**
     * Draw the panel and wire every control it declares.
     *
     * Like the lookup panel, the markup is a string and the handlers go on afterwards by data
     * attribute -- nothing is built with an inline ``on*`` a page's CSP could refuse.
     *
     * @param {string} inner The panel's inner HTML, from CorrectRenderer.
     * @param {boolean} settled Whether this redraws content already on screen.
     * @private
     */
    _show(inner, settled) {
      const shadow = this._host('Omnia correction');
      // The panel scrolls (it inherits .omnia-panel's max-height), and every redraw rebuilds the
      // subtree. Without keeping the scroll, pressing Why? on the fifth of six fixes throws you
      // back to the top of a list that just re-animated, with the explanation you asked for now
      // off screen. `settled` marks a redraw of content already on screen: keep the scroll, and
      // suppress the entry animation, which is an introduction and not something to repeat.
      this._paint(
        shadow,
        PanelStyles.BASE + PanelStyles.CORRECTION,
        'omnia-panel correct' + (settled ? ' settled' : ''),
        inner,
        settled
      );
      shadow.querySelectorAll('[data-why]').forEach((el) => {
        el.addEventListener('click', () => this._toggleWhy(Number(el.dataset.why)));
      });
      shadow.querySelectorAll('[data-mode]').forEach((el) => {
        el.addEventListener('click', () => this._switchMode(el.dataset.mode));
      });
      shadow.querySelectorAll('[data-copy]').forEach((el) => {
        el.addEventListener('click', () => this._copy(el));
      });
      shadow.querySelectorAll('[data-save]').forEach((el) => {
        el.addEventListener('click', () => this._save(el));
      });
    }

    /**
     * Redraw the panel from the state in hand. A closed panel is left closed.
     *
     * @param {boolean=} settled Whether this is the SAME answer being redrawn (an explanation
     *     opening or closing), where the scroll position and the settled animations are part of
     *     what the user is looking at. False when the content changes underneath.
     * @private
     */
    _rerender(settled) {
      const state = this._state;
      if (!this.isOpen() || !state) {
        return;
      }
      if (state.error) {
        this._show(CorrectRenderer.failed(state.error, state.mode), false);
        return;
      }
      if (!state.correction) {
        this._show(CorrectRenderer.pending(state.mode), false);
        return;
      }
      this._show(
        CorrectRenderer.render(state.correction, {
          open: state.open,
          saved: state.saved || '',
          // The in-flight leg, for the same reason `saved` is here: this subtree is rebuilt on
          // every explanation toggle, so anything written onto the button instead of into state
          // is silently undone by the next redraw.
          saving: !!state.saving,
          saveError: state.saveError || '',
        }),
        !!settled
      );
    }

    /**
     * Show, or hide, one fix's explanation.
     *
     * The reason is already in the markup and merely hidden, so this is a redraw and not a
     * request -- see CorrectRenderer.
     *
     * @param {number} index Which fix.
     * @private
     */
    _toggleWhy(index) {
      if (!this._state || !Number.isFinite(index)) {
        return;
      }
      const at = this._state.open.indexOf(index);
      if (at === -1) {
        this._state.open.push(index);
      } else {
        this._state.open.splice(at, 1);
      }
      this._rerender(true);  // the same answer, one paragraph wider
    }

    /**
     * Check the same phrase as the other register.
     *
     * A fresh request, not a re-render: spoken and written are different answers to a different
     * question, and the add-on remembers them separately (the register is part of its cache
     * key), so switching back and forth costs nothing after the first of each.
     *
     * @param {string} mode 'written' or 'spoken'.
     * @private
     */
    _switchMode(mode) {
      if (!this._state || mode === this._state.mode || Correction.MODES.indexOf(mode) === -1) {
        return;
      }
      this.open(this._state.text, mode, false);
    }

    /**
     * Put the corrected phrase on the clipboard.
     *
     * The plain sentence, not the marked-up one: what the user wants is something to paste, and
     * markers pasted into an email are worse than no button at all.
     *
     * @param {!HTMLElement} button The Copy button, which reports the outcome itself.
     * @private
     */
    _copy(button) {
      if (!this._state || !this._state.correction) {
        return;
      }
      const text = Correction.copyText(this._state.correction);
      if (!text) {
        return;
      }
      const done = (ok) => {
        // Said ON the button rather than in a toast: it is the answer to pressing THAT control,
        // and a toast for it would cover the sentence it just copied.
        button.textContent = ok ? 'Copied' : 'Press ⌘C';
        button.classList.toggle('done', ok);
        if (!ok) {
          this._selectCorrectedText();
        }
      };
      try {
        // A page can deny clipboard-write by permissions policy, and a document that is not
        // focused rejects outright -- so the failure path SELECTS the sentence instead, leaving
        // the user one keystroke away rather than with a button that silently did nothing.
        navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
      } catch (_e) {
        done(false);
      }
    }

    /**
     * Keep this correction as a card in Anki.
     *
     * The phrase is sent, not the correction: Omnia looks it up again (a cache hit) and builds
     * the note itself. Letting a page post note content into somebody's collection would be a
     * different feature with a different risk, and this one does not need it.
     *
     * @param {!HTMLElement} button The Save button, which reports the outcome itself.
     * @private
     */
    _save(button) {
      // The STATE decides, not the button: the button is a fresh node after every redraw, so
      // `button.disabled` alone was only ever true between a press and the next re-render.
      if (
        !this._state ||
        !this._state.correction ||
        this._state.saving ||
        this._state.saved ||
        button.disabled
      ) {
        return;
      }
      const state = this._state;
      const phrase = state.text;
      const mode = state.mode;
      // Into STATE, then redraw — not onto the button. A label poked into this subtree is wiped
      // by the next redraw (any explanation toggle), which brought back an enabled Save button
      // mid-flight and let one phrase become two notes.
      state.saving = true;
      state.saveError = '';
      this._rerender(true);

      // The ticket, captured at press time, exactly as `open` does — and for the reason `open`
      // states: the phrase alone cannot tell two requests apart, and switching register re-asks
      // about the SAME phrase. Comparing text let this answer stamp "Saved" onto the spoken
      // state that replaced it, over a correction nobody saved.
      const ticket = this._request;

      /**
       * Whether this answer still belongs to what is on screen.
       *
       * The panel may have been dismissed, or moved on to another question, while Anki was
       * writing. The note is saved either way — this only decides whether anyone is told, and
       * drawing into a dismissed panel would resurrect something the user closed.
       */
      // Two checks that are each sufficient today, deliberately: `open` assigns a whole new
      // state object, so identity already catches a replaced question, and the ticket catches
      // it too. Identity is what makes the writes below safe (they go to the state this press
      // belongs to, never to whatever is current); the ticket is the idiom the rest of this
      // class uses, and survives a refactor that mutates the state in place.
      const stillOurs = () =>
        this.isOpen() && this._state === state && ticket === this._request;

      try {
        chrome.runtime.sendMessage(
          {type: 'omnia-save-check', text: phrase, mode: mode},
          (response) => {
            const failure = chrome.runtime.lastError;
            if (!stillOurs()) {
              return;
            }
            state.saving = false;
            if (failure || !response || !response.ok) {
              // `saveError`, NOT `error`. `error` is the fatal channel — `_rerender`
              // short-circuits on it and renders the failure ALONE, which for a failed save
              // would throw away the correction, every explanation the reader had opened, and
              // the Save button they would retry with, to show one sentence about Anki being
              // busy. The correction is still correct; only the save failed, so only the save
              // says so, beside it.
              state.saveError =
                ExtensionContext.failureText(failure, true) || (response && response.error) ||
                'Unknown error.';
              this._rerender(true);
              return;
            }
            // Omnia's own sentence: it names the deck, and says when the note type had to be
            // renamed, which is the one thing about a save nobody can see for themselves.
            state.saved = (response.result && response.result.summary) || 'Saved to Anki.';
            this._rerender(true);
          }
        );
      } catch (err) {
        // Same reasoning as the failure branch: a save that could not even be dispatched must
        // not take the correction down with it.
        state.saving = false;
        state.saveError = String(err);
        this._rerender(true);
      }
    }

    /**
     * Select the corrected sentence in the panel, so ⌘C works when the clipboard API will not.
     * @private
     */
    _selectCorrectedText() {
      const host = document.getElementById(this.id);
      const node = host && host.shadowRoot && host.shadowRoot.querySelector('.omnia-correct-text');
      if (!node) {
        return;
      }
      try {
        const range = document.createRange();
        range.selectNodeContents(node);
        const selection = (host.shadowRoot.getSelection && host.shadowRoot.getSelection()) ||
          window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      } catch (_e) {
        // Not every engine lets a shadow root be selected; the sentence is still readable.
      }
    }
  }

  ns.CorrectPanel = CorrectPanel;
})(typeof self !== 'undefined' ? self : this);
