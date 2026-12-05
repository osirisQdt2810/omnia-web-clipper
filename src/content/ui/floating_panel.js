/**
 * @fileoverview Omnia Web Clipper - what the lookup and correction panels have in common.
 *
 * Loaded as a content script after pointer_tracker.js, before the panels that extend it.
 * Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {PointerTracker} = ns;

  /**
   * A popover anchored beside the pointer, drawn in a shadow root.
   *
   * Rendered in a shadow root so the host page's CSS cannot restyle it — a content script's UI is
   * otherwise at the mercy of whatever the page's stylesheet does to divs. The anchoring is the
   * part with the edge cases -- flipping left at the right edge, lifting at the bottom -- and it
   * lives here, once: a second copy would be a second set of them, drifting apart the first time
   * one is fixed. Subclasses own what the panel shows and drop it in {@link _forget}.
   */
  class FloatingPanel {
    /**
     * @param {string} id The host element's id.
     * @param {!PointerTracker} pointer Where the panel is anchored.
     * @param {number} width The panel's width, for keeping it on screen.
     */
    constructor(id, pointer, width) {
      this.id = id;
      this._pointer = pointer;
      this._width = width;
    }

    /** @return {boolean} Whether the panel is on screen right now. */
    isOpen() {
      return !!document.getElementById(this.id);
    }

    /**
     * Whether ``node`` belongs to the panel.
     *
     * A click inside a panel is retargeted to its shadow HOST, so comparing against the host
     * covers the whole panel without piercing the shadow root.
     *
     * @param {?Node} node The event target.
     * @return {boolean}
     */
    owns(node) {
      const panel = document.getElementById(this.id);
      return !!panel && (panel === node || panel.contains(node));
    }

    /** Remove the panel, if it is open, and forget what it was showing. */
    close() {
      const existing = document.getElementById(this.id);
      if (existing) {
        existing.remove();
      }
      this._forget();
    }

    /**
     * Close the panel when a press lands outside it. The panel is a popover: clicking anywhere
     * outside it must close it. The target is the shadow HOST for a click inside the panel, so a
     * plain identity check is enough.
     * @param {?Node} target The press's target.
     */
    dismissOutside(target) {
      const panel = document.getElementById(this.id);
      if (panel && target !== panel && !panel.contains(target)) {
        panel.remove();
        this._forget();
      }
    }

    /**
     * Drop whatever the panel was showing. Subclasses override.
     * @protected
     */
    _forget() {}

    /**
     * The panel's shadow root, its host created and anchored if there is not one yet.
     *
     * Reused rather than rebuilt so that loading -> result, and every redraw after it, happen IN
     * PLACE: a rebuilt host would re-anchor to wherever the pointer now is and throw away the
     * scroll position mid-read.
     *
     * @param {string} label The aria label.
     * @return {!ShadowRoot} The host's shadow root.
     * @protected
     */
    _host(label) {
      const open = document.getElementById(this.id);
      if (open && open.shadowRoot) {
        return open.shadowRoot;
      }
      const host = document.createElement('div');
      host.id = this.id;
      host.setAttribute('aria-label', label);
      // Anchor beside the pointer, then keep the whole panel on screen: flip to the left of the
      // pointer when it would run off the right edge, and lift it when it would run off the
      // bottom.
      const offset = PointerTracker.CURSOR_OFFSET;
      const panelWidth = this._width;
      const height = Math.min(460, Math.round(window.innerHeight * 0.8));
      let left = this._pointer.x + offset;
      let top = this._pointer.y + offset;
      if (left + panelWidth > window.innerWidth - 8) {
        left = Math.max(8, this._pointer.x - panelWidth - offset);
      }
      if (top + height > window.innerHeight - 8) {
        top = Math.max(8, window.innerHeight - height - 8);
      }
      Object.assign(host.style, {
        position: 'fixed',
        top: top + 'px',
        left: left + 'px',
        zIndex: '2147483647',
      });
      const shadow = host.attachShadow({mode: 'open'});
      document.body.appendChild(host);
      return shadow;
    }

    /**
     * Replace the panel's content, keeping the scroll position when asked to.
     *
     * The markup is a string and the subclass attaches handlers afterwards by data attribute, so
     * no part of the panel is ever built with an inline ``on*`` the page's CSP could refuse.
     *
     * @param {!ShadowRoot} shadow The panel's shadow root.
     * @param {string} css The stylesheet.
     * @param {string} className The panel element's class attribute.
     * @param {string} inner The panel's inner HTML.
     * @param {boolean} keepScroll Whether to restore the scroll position: true when the SAME
     *     content is being redrawn (a spinner appearing must not throw you back to the top of a
     *     long note); false when the content changes underneath.
     * @protected
     */
    _paint(shadow, css, className, inner, keepScroll) {
      const previous = shadow.querySelector('.omnia-panel');
      const scrollTop = keepScroll && previous ? previous.scrollTop : 0;
      shadow.innerHTML = `<style>${css}</style><div class="${className}">${inner}</div>`;
      if (scrollTop) {
        const panel = shadow.querySelector('.omnia-panel');
        if (panel) {
          panel.scrollTop = scrollTop;
        }
      }
    }
  }

  ns.FloatingPanel = FloatingPanel;
})(typeof self !== 'undefined' ? self : this);
