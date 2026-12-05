/**
 * @fileoverview Omnia Web Clipper - the transient success / error / pending toast.
 *
 * Loaded as a content script. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  const TOAST_ID = 'omnia-clipper-toast';

  const PALETTE = {
    success: {bg: '#1f8a4c', fg: '#ffffff'},
    error: {bg: '#c0392b', fg: '#ffffff'},
    pending: {bg: '#444b54', fg: '#ffffff'},
  };

  /** One toast at a time, in the bottom-right corner. */
  class Toast {
    /**
     * Show a transient toast, replacing any already on screen.
     * @param {string} message The message text.
     * @param {string} kind One of "success" | "error" | "pending".
     */
    show(message, kind) {
      const existing = document.getElementById(TOAST_ID);
      if (existing) {
        existing.remove();
      }
      const toast = document.createElement('div');
      toast.id = TOAST_ID;
      toast.textContent = message;
      const colors = PALETTE[kind] || PALETTE.pending;
      Object.assign(toast.style, {
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        zIndex: '2147483647',
        maxWidth: '320px',
        padding: '10px 14px',
        background: colors.bg,
        color: colors.fg,
        fontSize: '13px',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        borderRadius: '6px',
        boxShadow: '0 3px 10px rgba(0,0,0,0.35)',
        lineHeight: '1.4',
      });
      document.body.appendChild(toast);

      // Errors linger longer so the user can read them.
      const ttl = kind === 'error' ? 6000 : kind === 'pending' ? 8000 : 3500;
      setTimeout(() => {
        if (toast.isConnected) {
          toast.remove();
        }
      }, ttl);
    }
  }

  ns.Toast = Toast;
})(typeof self !== 'undefined' ? self : this);
