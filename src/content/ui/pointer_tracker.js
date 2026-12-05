/**
 * @fileoverview Omnia Web Clipper - where the pointer last pressed or released.
 *
 * Loaded as a content script. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  // The desktop clipper puts its pill down-right of the POINTER, which reads better than
  // hanging it off the selection's top-right corner; the two clippers now match. The panels
  // anchor the same distance away.
  const CURSOR_OFFSET = 12;

  /** The last pointer position, which the pill and the panels anchor beside. */
  class PointerTracker {
    constructor() {
      this.x = 0;
      this.y = 0;
    }

    /** @return {number} How far from the pointer the clipper's UI is placed, in pixels. */
    static get CURSOR_OFFSET() {
      return CURSOR_OFFSET;
    }

    /**
     * Start following the pointer. Capture-phase, so the position is current before any
     * selection handler runs; never detached (it holds no UI, so an orphan does no harm).
     */
    attach() {
      const record = (event) => {
        this.x = event.clientX;
        this.y = event.clientY;
      };
      document.addEventListener('mousedown', record, true);
      document.addEventListener('mouseup', record, true);
    }
  }

  ns.PointerTracker = PointerTracker;
})(typeof self !== 'undefined' ? self : this);
