/**
 * @fileoverview Omnia Web Clipper - content script, the entry point.
 *
 * Runs on every page (<all_urls>). Two capture paths live here:
 *
 *   1. Double-click "+" (single words / quick selections). When the user selects
 *      text or double-clicks a word AND the extension is enabled with the mouse
 *      toggle on, a small floating "+" pill appears near the selection.
 *      Clicking it sends the capture to the background worker.
 *
 *   2. Right-click "Send to Anki (Omnia)" (phrases). The background worker owns
 *      the menu; it messages this script with "omnia-get-context" to read the
 *      sentence/context surrounding the current selection, then runs the same
 *      addNote flow. This script also renders the toast for that path.
 *
 * Pure vanilla JS, no libraries, no build step. The content script is a chain of classic
 * scripts listed in order in manifest.json, each attaching its class to the one `OmniaClipper`
 * namespace; this file is LAST, and builds and starts the instance from them.
 */

(function (root) {
  'use strict';

  const ns = root.OmniaClipper;

  /**
   * One instance of the clipper in this page: it wires the collaborators together, owns the
   * page-level listeners, and tears all of it down when the extension context dies.
   */
  class ContentScript {
    constructor() {
      this._context = new ns.ExtensionContext();
      this._toast = new ns.Toast();
      this._captures = new ns.CaptureBuilder();
      this._pointer = new ns.PointerTracker();
      this._flags = new ns.ClipperFlags(this._context, {
        onContextGone: () => this.teardown(),
        onPillDisallowed: () => this._pill.remove(),
        // Omnia changed which buttons this clipper shows: what is on screen follows at once.
        onOmniaChanged: () => {
          this._pill.redraw();
          this._lookup.redraw();
        },
      });
      this._sender = new ns.CaptureSender(this._context, this._toast, {
        beforeSend: () => this._pill.remove(),
        onContextGone: () => this.teardown(),
      });
      this._audio = new ns.AudioPlayer();
      this._lookup = new ns.LookupPanel(
        this._pointer,
        new ns.MediaButtons(new ns.MediaFetcher(), this._audio),
        {onAdd: (capture) => this._sender.send(capture)},
        this._flags
      );
      this._correct = new ns.CorrectPanel(this._pointer);
      this._translate = new ns.TranslatePanel(this._pointer, this._flags);
      this._panels = [this._lookup, this._correct, this._translate];
      this._pill = new ns.SelectionPill(this._pointer, this._flags, {
        dismissPanels: () => this._closePanels(),
        onAdd: (capture) => this._sender.send(capture),
        onLookup: (capture) => this._lookup.open(capture),
        onCorrect: (text) => this._correct.open(text, '', false),
        onTranslate: (text) => this._translate.open(text),
      });

      // Debounce so dragging a selection does not spawn a pill on every mousemove.
      this._debounceTimer = null;

      // Named (bound once) so the teardown can remove exactly these.
      this._onSelectionEvent = (event) => this._handleSelectionEvent(event);
      this._onOutsideMousedown = (event) => this._handleOutsideMousedown(event);
      this._onEscapeKeydown = (event) => this._handleEscapeKeydown(event);
      this._onScroll = () => this._pill.remove();
      // Back from another window (Anki, most likely): ask Omnia again which buttons to show --
      // unless the clipper is switched off, when it asks nobody anything.
      this._onFocus = () => {
        if (this._flags.pillAllowed()) {
          this._flags.refreshOmnia(true);
        }
      };
      this._onRuntimeMessage = (message, sender, sendResponse) =>
        this._handleRuntimeMessage(message, sender, sendResponse);
    }

    /** Attach every listener, publish the teardown, and seed the enable flags. */
    start() {
      if (chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener(this._flags.onStorageChanged);
      }
      chrome.runtime.onMessage.addListener(this._onRuntimeMessage);

      this._pointer.attach();
      document.addEventListener('mouseup', this._onSelectionEvent, true);
      document.addEventListener('dblclick', this._onSelectionEvent, true);
      // Dismiss the pill and the panels on an outside click or Escape.
      document.addEventListener('mousedown', this._onOutsideMousedown, true);
      document.addEventListener('keydown', this._onEscapeKeydown);
      document.addEventListener('scroll', this._onScroll, true);

      // Expose this instance's teardown so a later re-injection (extension reload) can detach
      // us first.
      window.__omniaClipperTeardown = () => this.teardown();

      if (typeof window.addEventListener === 'function') {
        window.addEventListener('focus', this._onFocus);
      }

      // Seed the enable flags as soon as the script loads; once they allow a pill, that also
      // asks Omnia which buttons to show.
      this._flags.refresh();
    }

    /** Detach on a dead context: remove our UI and stop the selection handlers firing. */
    teardown() {
      if (!this._context.markGone()) {
        return;
      }
      this._audio.close();
      this._pill.remove();
      // The panels go too. They are not merely stale UI: a panel ADOPTS an existing host by id,
      // so one left behind by this dead instance would be inherited whole -- handlers, shadow
      // root and all -- by the instance a re-injection starts, which then draws a live answer
      // into a node wired to a context that can no longer talk to Anki.
      this._closePanels();
      document.removeEventListener('mouseup', this._onSelectionEvent, true);
      document.removeEventListener('dblclick', this._onSelectionEvent, true);
      document.removeEventListener('scroll', this._onScroll, true);
      // Also detach the remaining listeners so a re-injection (extension reload) leaves no
      // orphans.
      document.removeEventListener('mousedown', this._onOutsideMousedown, true);
      document.removeEventListener('keydown', this._onEscapeKeydown);
      if (typeof window.removeEventListener === 'function') {
        window.removeEventListener('focus', this._onFocus);
      }
      try {
        chrome.runtime.onMessage.removeListener(this._onRuntimeMessage);
      } catch (_e) {
        // The context may already be torn down (chrome.* unusable) — nothing left to detach.
      }
      try {
        chrome.storage.onChanged.removeListener(this._flags.onStorageChanged);
      } catch (_e) {
        // The context may already be torn down (chrome.* unusable) — nothing left to detach.
      }
    }

    /**
     * Close whichever panel is open.
     *
     * They are alternatives over the same selection, never two at once, so everything that
     * means "dismiss the popover" -- Escape, an outside click, a fresh selection -- says this
     * rather than naming one of them and leaving another on screen.
     *
     * @private
     */
    _closePanels() {
      this._panels.forEach((panel) => panel.close());
    }

    /**
     * Whether ``node`` belongs to the clipper's own UI (the pill or a panel).
     * @param {?Node} node The event target.
     * @return {boolean}
     * @private
     */
    _isOwnUi(node) {
      return this._pill.owns(node) || this._panels.some((panel) => panel.owns(node));
    }

    /**
     * Selection-change handler: (re)build the capture and show/hide the pill.
     * @param {?Event} event The mouseup / dblclick.
     * @private
     */
    _handleSelectionEvent(event) {
      // A click on our OWN pill or panel is not a new selection. Without this the mouseup that
      // follows pressing the magnifier re-ran this handler, which rebuilt the pill and — because
      // a new selection invalidates any open answer — tore down the panel that the very same
      // click had just opened.
      if (event && event.target && this._isOwnUi(event.target)) {
        return;
      }
      // The pill is gated by BOTH the master toggle and the mouse toggle.
      if (!this._flags.pillAllowed()) {
        this._pill.remove();
        return;
      }
      if (this._debounceTimer) {
        clearTimeout(this._debounceTimer);
      }
      // Cheap and throttled: what Omnia says applies to the pill as soon as it answers.
      this._flags.refreshOmnia(false);
      this._debounceTimer = setTimeout(() => {
        const capture = this._captures.build();
        if (capture) {
          this._pill.show(capture);
        } else {
          this._pill.remove();
        }
      }, 10);
    }

    /**
     * Dismiss the pill, and any panel, on a press outside them.
     * @param {!Event} event The mousedown.
     * @private
     */
    _handleOutsideMousedown(event) {
      this._pill.dismissOutside(event.target);
      this._panels.forEach((panel) => panel.dismissOutside(event.target));
    }

    /**
     * Dismiss everything on Escape.
     * @param {!KeyboardEvent} event The keydown.
     * @private
     */
    _handleEscapeKeydown(event) {
      if (event.key === 'Escape') {
        this._pill.remove();
        this._closePanels();
      }
    }

    /**
     * Messages from the background worker (the context-menu path).
     * @param {*} message The runtime message.
     * @param {!Object} _sender Who sent it.
     * @param {function(!Object)} sendResponse Chrome's reply callback.
     * @return {boolean} False: every reply here is synchronous.
     * @private
     */
    _handleRuntimeMessage(message, _sender, sendResponse) {
      if (!message) {
        return false;
      }
      if (message.type === 'omnia-get-context') {
        // The right-click path: report the surrounding text for the current
        // selection so the background worker can build the same capture payload.
        const capture = this._captures.build();
        if (!capture) {
          sendResponse({ok: false});
        } else {
          sendResponse({ok: true, context: capture});
        }
        return false;
      }
      if (message.type === 'omnia-toast') {
        // The background worker renders its feedback through our toast UI.
        this._toast.show(message.message, message.kind);
        sendResponse({ok: true});
        return false;
      }
      return false;
    }
  }

  ns.ContentScript = ContentScript;

  // Double-injection guard. On extension reload the background re-injects the content scripts
  // into open tabs (chrome.scripting) — which, for a reload (same extension id), runs in the
  // SAME isolated world as the previous instance. Tear that stale instance's listeners down
  // before we re-init so we don't end up with two "+" handlers fighting over one page.
  if (window.__omniaClipperTeardown) {
    try {
      window.__omniaClipperTeardown();
    } catch (_e) {
      // ignore — the previous instance may already be dead
    }
  }

  new ContentScript().start();
})(typeof self !== 'undefined' ? self : this);
