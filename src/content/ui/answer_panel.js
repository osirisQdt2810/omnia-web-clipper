/**
 * @fileoverview Omnia Web Clipper - what the panels that ask Omnia one question share.
 *
 * The correction and translation panels both send the selection to the background worker, wait,
 * and offer the answer to copy. Loaded as a content script after floating_panel.js and
 * extension_context.js, before the panels that extend it. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {ExtensionContext, FloatingPanel} = ns;

  /** A floating panel showing the answer to one request, where only the latest one counts. */
  class AnswerPanel extends FloatingPanel {
    /**
     * @param {string} id The host element's id.
     * @param {!PointerTracker} pointer Where the panel is anchored.
     * @param {number} width The panel's width, for keeping it on screen.
     */
    constructor(id, pointer, width) {
      super(id, pointer, width);
      // What the open panel is showing, or null when none is open. Each subclass says what is
      // in its own.
      /** @protected {?Object} */
      this._state = null;
      // Which request the panel is waiting for. The text alone cannot say: a panel can re-ask
      // about the SAME text (the other register, another language), so two answers for one text
      // can be in flight at once and the slow one may land twenty seconds after the user moved
      // on -- silently reverting the panel under them. A number that only ever goes up settles
      // it.
      /** @protected {number} */
      this._request = 0;
    }

    /** @override */
    _forget() {
      this._state = null;
    }

    /**
     * Send the panel's question to the background worker and hand back the answer, unless the
     * panel was closed or has asked something else since.
     *
     * Through the service worker, not from here: a page-context fetch to 127.0.0.1 carries an
     * Origin header and the add-on refuses those, because this spends the user's LLM credits.
     *
     * @param {!Object} message The runtime message.
     * @param {function(!Object)} onResult Given the answer.
     * @param {function(string)} onFailure Given the sentence to show.
     * @protected
     */
    _ask(message, onResult, onFailure) {
      const ticket = ++this._request;
      try {
        chrome.runtime.sendMessage(message, (response) => {
          // Read BEFORE the guard: an unread lastError is what Chrome logs on the page's
          // console as "Unchecked runtime.lastError", and bailing out is not a reason to leave
          // one behind.
          const failure = chrome.runtime.lastError;
          // The panel this answer belongs to may be gone -- Escape, or a click outside it,
          // while the request was in flight. Drawing now would BUILD one at wherever the
          // pointer has since moved, resurrecting something the user dismissed.
          if (!this.isOpen() || !this._state || ticket !== this._request) {
            return;
          }
          if (failure || !response || !response.ok) {
            onFailure(
              ExtensionContext.failureText(failure) ||
                (response && response.error) ||
                'Unknown error.'
            );
            return;
          }
          onResult(response.result || {});
        });
      } catch (err) {
        onFailure(String(err));
      }
    }

    /**
     * Put text on the clipboard and say so on the button that asked for it.
     *
     * @param {!HTMLElement} button The Copy button, which reports the outcome itself.
     * @param {string} text What to copy. Nothing happens when it is empty.
     * @param {string} selector Where that text is shown in the panel, to select it instead when
     *     the clipboard is refused.
     * @protected
     */
    _copyText(button, text, selector) {
      if (!text) {
        return;
      }
      const done = (ok) => {
        // Said ON the button rather than in a toast: it is the answer to pressing THAT control,
        // and a toast for it would cover the sentence it just copied.
        button.textContent = ok ? 'Copied' : 'Press ⌘C';
        button.classList.toggle('done', ok);
        if (!ok) {
          this._selectShown(selector);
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
     * Select what one element of the panel shows, so ⌘C works when the clipboard API will not.
     * @param {string} selector The element, inside the panel's shadow root.
     * @private
     */
    _selectShown(selector) {
      const host = document.getElementById(this.id);
      const node = host && host.shadowRoot && host.shadowRoot.querySelector(selector);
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

  ns.AnswerPanel = AnswerPanel;
})(typeof self !== 'undefined' ? self : this);
