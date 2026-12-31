/**
 * @fileoverview Omnia Web Clipper - the content script's copy of the enable switches.
 *
 * Loaded as a content script. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {OmniaFeatures, TranslateLanguages} = ns;

  // How long Omnia's answer about the buttons is trusted before the pill asks again. Asked
  // afresh, too, whenever the page's window comes back into focus -- the usual way back from
  // switching something in Anki.
  const OMNIA_REFRESH_MS = 30000;

  /**
   * The master toggle, the double-click toggle and the lookup toggle, cached here so the
   * (frequent) selection handler stays synchronous. Seeded from storage on load and kept fresh
   * via chrome.storage.onChanged.
   *
   * Also which buttons Omnia says this clipper shows (its Clippers page): asked once the toggles
   * are read and allow a pill, when the window regains focus, and at most every 30 s as the
   * pill opens -- never while the clipper is switched off. Every button but Translate shows
   * until Omnia answers, and whenever it cannot (not running, or too old to know).
   *
   * And the "Translate into" setting, for the same reason: it is in hand when a panel opens.
   */
  class ClipperFlags {
    /**
     * @param {!ExtensionContext} context This content script's link to the extension.
     * @param {{onContextGone: function(), onPillDisallowed: function(),
     *          onOmniaChanged: (function()|undefined)}} hooks What to do when the context
     *     turns out to be dead, when the "+" pill may no longer show, and when Omnia changed
     *     which buttons to show.
     */
    constructor(context, hooks) {
      this._context = context;
      this._hooks = hooks;
      this.enabled = true;
      this.mouseEnabled = true;
      this.lookupEnabled = true;
      /** Which buttons Omnia says to show (OmniaFeatures). */
      this.omnia = OmniaFeatures.DEFAULTS;
      /** The language a selection is translated into, by its English name. */
      this.translateInto = TranslateLanguages.DEFAULT;
      this._omniaAskedAt = 0;
      // Named (bound once) so the teardown can removeListener it.
      this.onStorageChanged = (changes, area) => this._onStorageChanged(changes, area);
    }

    /** @return {boolean} Whether the "+" pill may show: BOTH the master and the mouse toggle. */
    pillAllowed() {
      return this.enabled && this.mouseEnabled;
    }

    /** @return {boolean} Whether the pill carries "+" (New notes with Smart Notes). */
    addAllowed() {
      return this.omnia.addNote;
    }

    /** @return {boolean} Whether it carries the magnifier (Look words up). */
    lookupAllowed() {
      return this.lookupEnabled && this.omnia.lookup;
    }

    /**
     * @return {boolean} Whether it carries the wand (Fix a phrase). Under the lookup toggle too:
     *     both are the lookup service on the same socket.
     */
    fixAllowed() {
      return this.lookupEnabled && this.omnia.fixPhrase;
    }

    /** @return {boolean} Whether it carries Translate. Under the lookup toggle, as the wand is. */
    translateAllowed() {
      return this.lookupEnabled && this.omnia.translate;
    }

    /** @return {boolean} Whether the lookup panel offers regenerating. */
    regenerateAllowed() {
      return this.omnia.regenerate;
    }

    /**
     * Ask Omnia which buttons to show, unless it was asked within the last 30 s.
     * @param {boolean=} now Ask whatever the time (start, the window regaining focus).
     */
    refreshOmnia(now) {
      const at = Date.now();
      if (!now && at - this._omniaAskedAt < OMNIA_REFRESH_MS) {
        return;
      }
      this._omniaAskedAt = at;
      if (!this._context.alive()) {
        this._hooks.onContextGone();
        return;
      }
      try {
        chrome.runtime.sendMessage({type: 'omnia-features'}, (response) => {
          // Read, so Chrome logs no "Unchecked runtime.lastError"; a lost answer is the defaults.
          const lost = chrome.runtime.lastError;
          const next = OmniaFeatures.fromAnswer(lost ? null : response);
          if (OmniaFeatures.same(next, this.omnia)) {
            return;
          }
          this.omnia = next;
          if (this._hooks.onOmniaChanged) {
            this._hooks.onOmniaChanged();
          }
        });
      } catch (_e) {
        this._hooks.onContextGone();
      }
    }

    /** Load the flags from storage into this cache. */
    refresh() {
      if (!this._context.alive()) {
        this._hooks.onContextGone();
        return;
      }
      try {
        chrome.storage.sync.get(
          {enabled: true, mouseEnabled: true, lookupEnabled: true,
            translateInto: TranslateLanguages.DEFAULT},
          (stored) => {
            if (chrome.runtime.lastError) {
              return;
            }
            this.enabled = stored.enabled !== false;
            this.mouseEnabled = stored.mouseEnabled !== false;
            this.lookupEnabled = stored.lookupEnabled !== false;
            this.translateInto = TranslateLanguages.read(stored.translateInto);
            if (!this.enabled || !this.mouseEnabled) {
              this._hooks.onPillDisallowed();
              return;
            }
            // Only now, with the master and mouse toggles known on: a clipper switched off
            // talks to nobody, Omnia included.
            this.refreshOmnia(true);
          }
        );
      } catch (_e) {
        this._hooks.onContextGone();
      }
    }

    /**
     * storage.onChanged handler.
     * @param {!Object} changes The changed keys.
     * @param {string} area Which storage area changed.
     * @private
     */
    _onStorageChanged(changes, area) {
      if (area !== 'sync') {
        return;
      }
      if (changes.translateInto) {
        this.translateInto = TranslateLanguages.read(changes.translateInto.newValue);
      }
      if (changes.enabled || changes.mouseEnabled) {
        this.refresh();
      }
    }
  }

  ns.ClipperFlags = ClipperFlags;
})(typeof self !== 'undefined' ? self : this);
