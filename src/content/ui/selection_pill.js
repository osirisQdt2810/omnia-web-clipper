/**
 * @fileoverview Omnia Web Clipper - the floating pill of buttons beside a selection.
 *
 * Loaded as a content script after pointer_tracker.js. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {PointerTracker} = ns;

  const TOOLTIP_ID = 'omnia-clipper-tooltip';
  // The pill's geometry, in one place: each button is drawn at this size and the pill's flex
  // gap matches, so the right-edge clamp can be computed rather than guessed.
  const PILL_BUTTON_PX = 22;
  const PILL_GAP_PX = 4;
  const PILL_MARGIN_PX = 8;

  // The magnifier glyph, drawn inline so the button needs no packaged asset.
  const LOOKUP_SVG =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" ' +
    'stroke="#ffffff" stroke-width="2.4" stroke-linecap="round">' +
    '<circle cx="10.5" cy="10.5" r="6.5"></circle>' +
    '<line x1="15.5" y1="15.5" x2="21" y2="21"></line></svg>';
  // A wand with sparkles: "make this better", which is what the button does. A tick would read
  // as "this is correct", the opposite of why anyone presses it.
  const CORRECT_SVG =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" ' +
    'stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 21 L13.5 10.5"></path><path d="M15.5 4V2"></path><path d="M15.5 14v-2"></path>' +
    '<path d="M19.5 8h2"></path><path d="M9.5 8h2"></path>' +
    '<path d="M18.3 11.3l1 1"></path><path d="M18.3 4.7l1-1"></path></svg>';
  // A Latin letter beside a CJK-like character: one script turned into another.
  const TRANSLATE_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" ' +
    'stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M2 5.5h11"></path><path d="M7.5 2.5v3"></path>' +
    '<path d="M10.5 5.5C9.6 9.4 6.8 12.6 3 14.2"></path>' +
    '<path d="M4.8 5.5C5.6 8.4 7.4 10.7 10 12.2"></path>' +
    '<path d="M12 21.5L17 10l5 11.5"></path><path d="M13.8 17.6h6.4"></path></svg>';

  /**
   * The "+" pill: Add to Anki, and -- with lookup on -- the magnifier, the wand and Translate;
   * each only while Omnia's switch for it is on.
   *
   * It holds the capture behind it, frozen at the moment the selection was made: clicking the
   * pill can clear the browser selection before anything reads it.
   */
  class SelectionPill {
    /**
     * @param {!PointerTracker} pointer Where the pill is anchored.
     * @param {!ClipperFlags} flags Which of the buttons may show.
     * @param {{dismissPanels: function(), onAdd: function(?Object),
     *          onLookup: function(!Object), onCorrect: function(string),
     *          onTranslate: function(string)}} hooks
     *     What a new pill closes, and what each button does.
     */
    constructor(pointer, flags, hooks) {
      this._pointer = pointer;
      this._flags = flags;
      this._hooks = hooks;
      /** @private {?Object} The capture behind the pill. */
      this._pending = null;
    }

    /** Remove the pill and clear the pending capture. */
    remove() {
      const existing = document.getElementById(TOOLTIP_ID);
      if (existing) {
        existing.remove();
      }
      this._pending = null;
    }

    /**
     * Whether ``node`` is the pill or inside it.
     * @param {?Node} node The event target.
     * @return {boolean}
     */
    owns(node) {
      const tooltip = document.getElementById(TOOLTIP_ID);
      return !!tooltip && (tooltip === node || tooltip.contains(node));
    }

    /**
     * Remove the pill when a press lands outside it.
     * @param {?Node} target The press's target.
     */
    dismissOutside(target) {
      const tooltip = document.getElementById(TOOLTIP_ID);
      if (tooltip && !tooltip.contains(target)) {
        this.remove();
      }
    }

    /**
     * Show the pill beside the pointer for this capture.
     * @param {!Object} capture The capture payload to attach to the buttons.
     */
    show(capture) {
      this.remove();
      this._hooks.dismissPanels();  // a new selection makes any open answer stale
      this._pending = capture;
      this._build(capture);
    }

    /**
     * Draw the pill again with the buttons the flags allow now (Omnia changed which to show).
     *
     * Also when the pill is not on screen because every button was off, as long as the
     * selection it was made for is still the page's: a switch turned on brings it back. A
     * selection since gone or changed: nothing to do.
     */
    redraw() {
      if (!this._pending) {
        return;
      }
      if (document.getElementById(TOOLTIP_ID) || SelectionPill._isCurrent(this._pending)) {
        this._build(this._pending);
      }
    }

    /**
     * Whether the page's selection is still the one ``capture`` was made from.
     * @param {!Object} capture The capture behind the pill.
     * @return {boolean}
     * @private
     */
    static _isCurrent(capture) {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        return false;
      }
      return ns.TextSnippets.collapseWhitespace(selection.toString()) === capture.selection;
    }

    /**
     * Build the pill for ``capture``: "+", the magnifier, the wand and Translate, each when its
     * switch is on.
     * @param {!Object} capture The capture payload behind the buttons.
     * @private
     */
    _build(capture) {
      const existing = document.getElementById(TOOLTIP_ID);
      if (existing) {
        existing.remove();
      }
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) {
        return;
      }

      const pill = document.createElement('div');
      pill.id = TOOLTIP_ID;
      Object.assign(pill.style, {
        position: 'fixed',
        // Down-right of the pointer, clamped to the viewport — the desktop clipper's placement.
        // `left` is set once the buttons are on, since the clamp depends on how many there are.
        top: Math.min(window.innerHeight - 30,
          this._pointer.y + PointerTracker.CURSOR_OFFSET) + 'px',
        zIndex: '2147483647',
        display: 'flex',
        gap: PILL_GAP_PX + 'px',
        padding: '0',
        background: 'transparent',
        userSelect: 'none',
      });

      // Use mousedown (not click) so the selection is still alive when we read it, and
      // preventDefault so pressing the button does not clear it.
      const arm = (el, handler) => {
        el.addEventListener('mousedown', (event) => {
          event.preventDefault();
          event.stopPropagation();
          handler();
        });
      };

      let lookupButton = null;
      // Each button is one of the clipper's switches on Omnia's Clippers page.
      if (this._flags.addAllowed()) {
        const add = SelectionPill._circleButton('+', '#2d6cdf', 'Add to Anki (Omnia)');
        add.setAttribute('aria-label', 'Add to Anki with Omnia');
        arm(add, () => this._hooks.onAdd(this._pending));
        pill.appendChild(add);
      }

      if (this._flags.lookupAllowed()) {
        const look = SelectionPill._circleButton(
          '', '#5b6472', 'Look this word up in your Anki collection'
        );
        look.setAttribute('aria-label', 'Look up in Anki with Omnia');
        look.innerHTML = LOOKUP_SVG;
        look.style.position = 'relative';
        arm(look, () => this._hooks.onLookup(capture));
        pill.appendChild(look);
        lookupButton = look;
      }

      // Gated on the lookup toggle too: both are the lookup service on the same socket, so if
      // that is off there is nothing for either to talk to. Whether Phrase Check itself is on
      // is the ADD-ON's to answer -- it says so in a sentence naming the toggle, which is more
      // use than a button that quietly is not there.
      if (this._flags.fixAllowed()) {
        const fix = SelectionPill._circleButton(
          '', '#1f9d63', 'Check this phrase for mistakes (Omnia)'
        );
        fix.setAttribute('aria-label', 'Check this phrase with Omnia');
        fix.innerHTML = CORRECT_SVG;
        arm(fix, () => this._hooks.onCorrect(capture.selection || ''));
        pill.appendChild(fix);
      }

      if (this._flags.translateAllowed()) {
        const translate = SelectionPill._circleButton(
          '', '#5b5bd6', 'Translate this selection (Omnia)'
        );
        translate.setAttribute('aria-label', 'Translate this selection with Omnia');
        translate.innerHTML = TRANSLATE_SVG;
        arm(translate, () => this._hooks.onTranslate(capture.selectionLines || ''));
        pill.appendChild(translate);
      }

      if (!pill.children.length) {
        return;  // every button switched off in Omnia: nothing to offer
      }
      pill.style.left = this._clampLeft(pill.children.length) + 'px';
      document.body.appendChild(pill);
      if (lookupButton) {
        // Only now that the pill is IN the document: the probe's guard checks isConnected, and
        // a fast reply would otherwise arrive while the button is still detached and be dropped.
        SelectionPill._probeLookup(capture.selection || '', lookupButton);
      }
    }

    /**
     * Where the pill may start, so all of it stays on screen.
     *
     * Derived from the buttons actually on it rather than hard-coded. The old constant was tuned
     * for two; a third pushed 14 of the last button's 22px past the right edge, where it is
     * clipped rather than scrollable-to -- and a right-hand column is a common place to be
     * selecting text. A fourth button would have done it again.
     *
     * @param {number} count How many buttons the pill carries.
     * @return {number} The clamped left offset, in pixels.
     * @private
     */
    _clampLeft(count) {
      const width = PILL_BUTTON_PX * count + PILL_GAP_PX * Math.max(0, count - 1);
      return Math.max(0, Math.min(window.innerWidth - width - PILL_MARGIN_PX,
        this._pointer.x + PointerTracker.CURSOR_OFFSET));
    }

    /**
     * Build one round icon button of the floating pill.
     * @param {string} label Text glyph (empty when an SVG icon is set by the caller).
     * @param {string} background CSS background colour.
     * @param {string} title Tooltip text.
     * @return {!HTMLElement}
     * @private
     */
    static _circleButton(label, background, title) {
      const el = document.createElement('div');
      el.setAttribute('role', 'button');
      el.title = title;
      el.textContent = label;
      Object.assign(el.style, {
        width: PILL_BUTTON_PX + 'px',
        height: PILL_BUTTON_PX + 'px',
        lineHeight: '20px',
        textAlign: 'center',
        fontSize: '14px',
        fontWeight: '700',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        color: '#ffffff',
        background: background,
        border: 'none',
        borderRadius: '50%',
        boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0',
      });
      return el;
    }

    /**
     * Ask in the background how many cards match, and mark the magnifier accordingly.
     *
     * A count badge means "you already have this"; a muted glyph means "not in your collection
     * yet" — both answer the common question without opening anything. A failed probe leaves
     * the button in its neutral state rather than showing an error nobody asked for.
     *
     * @param {string} word The captured word.
     * @param {!HTMLElement} button The magnifier button to annotate.
     * @private
     */
    static _probeLookup(word, button) {
      if (!word.trim()) {
        return;
      }
      try {
        chrome.runtime.sendMessage({type: 'omnia-lookup', word: word}, (response) => {
          if (chrome.runtime.lastError || !response || !response.ok) {
            return;  // unknown -> stay neutral
          }
          // The pill may have been replaced by a newer selection while this was in flight.
          if (!button.isConnected) {
            return;
          }
          const count = ((response.result || {}).cards || []).length;
          const quoted = `“${word}”`;
          if (count > 0) {
            button.title = `${count} card(s) match ${quoted} — click to see them`;
            button.appendChild(SelectionPill._countBadge(count));
          } else {
            button.style.background = '#8b93a1';
            button.title = `No card for ${quoted} yet — click to confirm`;
          }
        });
      } catch (_e) {
        // Extension context gone; the neutral button is still perfectly usable.
      }
    }

    /**
     * Build the small green count badge that rides on the magnifier.
     * @param {number} count Matching notes.
     * @return {!HTMLElement}
     * @private
     */
    static _countBadge(count) {
      const badge = document.createElement('div');
      badge.textContent = count > 9 ? '9+' : String(count);
      Object.assign(badge.style, {
        position: 'absolute',
        top: '-4px',
        right: '-4px',
        minWidth: '13px',
        height: '13px',
        lineHeight: '13px',
        padding: '0 3px',
        boxSizing: 'border-box',
        borderRadius: '7px',
        background: '#22a06b',
        color: '#ffffff',
        fontSize: '9px',
        fontWeight: '700',
        textAlign: 'center',
        pointerEvents: 'none',
      });
      return badge;
    }
  }

  ns.SelectionPill = SelectionPill;
})(typeof self !== 'undefined' ? self : this);
