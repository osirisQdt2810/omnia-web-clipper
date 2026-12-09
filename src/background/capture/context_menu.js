/**
 * @fileoverview Omnia Web Clipper - the right-click "Send to Anki (Omnia)" capture path.
 *
 * The menu item (contexts: ["selection"]) fires onClicked; we take info.selectionText and ask
 * the content script for the surrounding sentence/context, then run the SAME addNote flow the
 * "+" pill uses. The Enabled toggle gates it. Loaded into the service worker. Attaches its class
 * to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  const MENU_ID = 'omnia-clipper-send-selection';

  /** Owns the context-menu item and what a click on it does. */
  class ContextMenu {
    /**
     * @param {!SettingsStore} settings Where the settings are read from.
     * @param {!AnkiNoteWriter} writer What turns a capture into a note.
     */
    constructor(settings, writer) {
      this._settings = settings;
      this._writer = writer;
    }

    /**
     * Register (or re-register) the right-click context menu item. Called on install/update and
     * after a reload; removeAll first so reloads do not throw "duplicate id".
     */
    register() {
      if (!chrome.contextMenus) {
        return;
      }
      chrome.contextMenus.removeAll(() => {
        chrome.contextMenus.create({
          id: MENU_ID,
          title: 'Send to Anki (Omnia)',
          contexts: ['selection'],
        });
      });
    }

    /** Start answering clicks on the item. */
    listen() {
      if (!chrome.contextMenus) {
        return;
      }
      chrome.contextMenus.onClicked.addListener((info, tab) => {
        if (info.menuItemId !== MENU_ID || !tab || tab.id === undefined) {
          return;
        }
        this._send(info, tab);
      });
    }

    /**
     * Capture the clicked selection and add it to Anki, reporting in the page.
     * @param {!Object} info The onClicked info.
     * @param {!Object} tab The tab the menu was clicked in.
     * @return {!Promise<void>}
     * @private
     */
    async _send(info, tab) {
      const settings = await this._settings.load();
      if (!settings.enabled) {
        // Master toggle off: do nothing (mirrors the "+" path being hidden).
        return;
      }
      // The same switch that hides the "+": New notes off in Omnia's Clippers page means this
      // clipper adds no notes, whichever way it is asked. Fails open (an older Omnia: on).
      const omnia = new ns.OmniaClient(settings.lookupUrl || ns.OmniaClient.DEFAULT_URL);
      if (!(await omnia.allows('add_note'))) {
        ContextMenu._notifyTab(
          tab.id,
          'New notes are switched off for this clipper in Omnia (AI → Features → Clippers).',
          'error'
        );
        return;
      }
      ContextMenu._notifyTab(tab.id, 'Sending to Anki…', 'pending');
      try {
        const capture = await ContextMenu._requestContext(tab.id, info.selectionText);
        if (!capture.selection) {
          ContextMenu._notifyTab(tab.id, 'Nothing selected to send.', 'error');
          return;
        }
        await this._writer.add(capture, settings);
        const shown =
          capture.selection.length > 40
            ? capture.selection.slice(0, 39) + '…'
            : capture.selection;
        ContextMenu._notifyTab(tab.id, 'Added to Anki: “' + shown + '”', 'success');
      } catch (err) {
        ContextMenu._notifyTab(tab.id, err && err.message ? err.message : String(err), 'error');
      }
    }

    /**
     * Ask the content script in a given tab for the sentence/context surrounding
     * the current selection. Falls back to a minimal payload (selection only) when
     * the content script cannot answer (e.g. it is not injected on that page).
     * @param {number} tabId The id of the tab the menu was clicked in.
     * @param {string} selectionText The raw info.selectionText from the menu event.
     * @return {!Promise<!Object>} A capture payload for AnkiNoteWriter.add.
     * @private
     */
    static _requestContext(tabId, selectionText) {
      const fallback = {
        selection: (selectionText || '').replace(/\s+/g, ' ').trim(),
        sentence: '',
        context: '',
        context_full: '',
        pageTitle: '',
        url: '',
      };
      return new Promise((resolve) => {
        chrome.tabs.sendMessage(tabId, {type: 'omnia-get-context'}, (response) => {
          if (chrome.runtime.lastError || !response || !response.ok) {
            resolve(fallback);
            return;
          }
          const ctx = response.context || {};
          // Prefer the selection the menu reported (it is exactly what the user
          // highlighted), but take the surrounding text from the content script.
          resolve({
            selection: fallback.selection || ctx.selection || '',
            sentence: ctx.sentence || '',
            context: ctx.context || '',
            // The combined sentence+context field — the options page recommends mapping THIS to
            // a single note field, so it must survive the right-click path too (the "+" path
            // already posts the full payload). Omitting it left a mapped Context field empty on
            // every clip.
            context_full: ctx.context_full || '',
            pageTitle: ctx.pageTitle || '',
            url: ctx.url || '',
          });
        });
      });
    }

    /**
     * Show a transient toast inside the page via the content script, so the
     * right-click path gives the same visible feedback as the "+" path.
     * @param {number} tabId The tab to show the toast in.
     * @param {string} message The toast text.
     * @param {string} kind One of "success" | "error" | "pending".
     * @private
     */
    static _notifyTab(tabId, message, kind) {
      chrome.tabs.sendMessage(
        tabId,
        {type: 'omnia-toast', message: message, kind: kind},
        () => void chrome.runtime.lastError,
      );
    }
  }

  ns.ContextMenu = ContextMenu;
})(typeof self !== 'undefined' ? self : this);
