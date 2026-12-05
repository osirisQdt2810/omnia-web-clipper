/**
 * @fileoverview Omnia Web Clipper - popup ("Quick options"), and the popup's entry point.
 *
 * A compact panel showing the Enabled pill toggle (writes to storage at once),
 * the currently-selected Deck and Note type as read-only labels, AnkiConnect
 * reachability (a quick `version` call), and an Options button.
 *
 * Loaded LAST by popup.html, after the shared classes.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {SettingsStore, AnkiConnectClient} = ns;

  /** The toolbar popup. */
  class PopupPage {
    /** @param {!SettingsStore} settings Where the settings are read from and written to. */
    constructor(settings) {
      this._settings = settings;
      this._enabledToggle = document.getElementById('enabledToggle');
      this._deckVal = document.getElementById('deckVal');
      this._modelVal = document.getElementById('modelVal');
      this._dot = document.getElementById('dot');
      this._statusText = document.getElementById('statusText');
      this._detail = document.getElementById('detail');
    }

    /** Wire the controls, then populate the popup. */
    start() {
      this._enabledToggle.addEventListener('click', async () => {
        const next = this._enabledToggle.getAttribute('aria-checked') !== 'true';
        this._enabledToggle.setAttribute('aria-checked', String(next));
        await this._settings.save({enabled: next});
      });

      document.getElementById('optionsBtn').addEventListener('click', () => {
        if (chrome.runtime.openOptionsPage) {
          chrome.runtime.openOptionsPage();
        } else {
          window.open(chrome.runtime.getURL('src/options.html'));
        }
      });

      this._init();
    }

    /**
     * Probe AnkiConnect and update the reachability indicator.
     * @param {!Object} settings The resolved settings (for url + apiKey).
     * @private
     */
    async _checkReachable(settings) {
      try {
        const version = await AnkiConnectClient.fromSettings(settings).call('version', {});
        this._dot.className = 'dot ok';
        this._statusText.textContent = 'AnkiConnect — Connected ✓ (v' + version + ')';
        this._detail.textContent = '';
      } catch (err) {
        this._dot.className = 'dot err';
        this._statusText.textContent = 'AnkiConnect — Not Connected ✗';
        this._detail.textContent = err && err.message ? err.message : String(err);
      }
    }

    /**
     * Load settings, render the toggle + labels, then probe AnkiConnect.
     * @private
     */
    async _init() {
      const s = await this._settings.load();
      this._enabledToggle.setAttribute('aria-checked', String(s.enabled !== false));
      this._deckVal.textContent = s.deckName || '—';
      this._modelVal.textContent = s.modelName || '—';
      this._checkReachable(s);
    }
  }

  ns.PopupPage = PopupPage;

  const page = new PopupPage(new SettingsStore());
  document.addEventListener('DOMContentLoaded', () => page.start());
})(typeof self !== 'undefined' ? self : this);
