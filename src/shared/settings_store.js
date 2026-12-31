/**
 * @fileoverview Omnia Web Clipper - the extension's settings, in chrome.storage.
 *
 * Loaded by both the service worker (via importScripts) and the options/popup pages (via
 * <script>). It must NOT touch the DOM. Like every file of the clipper it attaches its class to
 * the one global `OmniaClipper` namespace, so the two load styles work the same way.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  // Default settings. The field mapping maps a CAPTURE KEY to an Anki note FIELD
  // NAME. The defaults assume an Omnia-friendly note type with these fields; the
  // user can remap any of them on the options page. A blank target means "do not
  // send this capture key".
  const DEFAULTS = {
    ankiConnectUrl: 'http://127.0.0.1:8765',
    // Where the Omnia add-on's "Word Lookup" service listens. Its own loopback port, separate
    // from AnkiConnect, and reached from the background worker (see OmniaClient.lookup).
    lookupUrl: 'http://127.0.0.1:8766',
    lookupEnabled: true, // Show the magnifier next to the "+".
    translateInto: 'Vietnamese', // The language Translate gives, by its English name.
    apiKey: '', // AnkiConnect "apiKey" option; empty when AnkiConnect apiKey is null.
    enabled: true, // Master on/off. When false, no "+" and no context-menu action.
    mouseEnabled: true, // Double-click "+" tooltip on/off (the right-click menu is unaffected).
    autogen: true, // Caller guard: tag clipped notes "omnia-autogen" so Omnia can auto-generate.
    deckName: 'Omnia Capture',
    modelName: 'Basic',
    allowDuplicate: true,
    tags: ['omnia-web-clipper'],
    // capture key -> Anki note field name
    fieldMap: {
      selection: 'Front', // the base field (the word OR phrase Omnia generates from)
      sentence: '', // e.g. "Sentence" or "Context"
      context: '', // e.g. "Context"
      context_full: '', // sentence + context combined — map to ONE "Context" field (recommended)
      url: '', // e.g. "Source"
      pageTitle: '', // e.g. "Title"
    },
  };

  // The settings that live in chrome.storage.LOCAL rather than chrome.storage.sync.
  //
  // EMPTY, and correctly so: every setting the clipper has is a preference the user would want
  // on their other machines, and sync is exactly right for all of them. The list existed for the
  // lookup token — a machine-local credential that syncing would have replicated to profiles
  // where it could not work — and that is gone.
  //
  // Kept rather than deleted because the RULE is what matters, and it is not obvious: anything
  // issued by this machine's copy of Omnia, or true only of this machine, belongs here and not
  // in sync. Adding a key here routes it to local in both directions and is the whole of it --
  // there is no migration helper standing by, because a key that has never been synced does not
  // need moving. One that HAS been (the token was) needs a one-time removal instead, of the
  // shape LegacyTokenCleanup uses.
  const LOCAL_KEYS = [];

  /**
   * Reads and writes the clipper's settings, each key in the storage area it belongs to.
   *
   * chrome.storage is reached at call time, never at construction, so a page or worker can
   * build one before anything is known about the storage areas it will use.
   */
  class SettingsStore {
    /** @return {!Object} The default settings. */
    static get DEFAULTS() {
      return DEFAULTS;
    }

    /** @return {!Array<string>} The keys kept in chrome.storage.local. */
    static get LOCAL_KEYS() {
      return LOCAL_KEYS;
    }

    /**
     * Whether a settings key belongs in chrome.storage.local.
     * @param {string} key The settings key.
     * @return {boolean} True when it is machine-local.
     */
    static isLocalKey(key) {
      return LOCAL_KEYS.indexOf(key) !== -1;
    }

    /**
     * Read settings from both stores, merged over DEFAULTS.
     * @return {!Promise<!Object>} The merged settings object.
     */
    load() {
      return new Promise((resolve) => {
        chrome.storage.sync.get(DEFAULTS, (stored) => {
          chrome.storage.local.get(SettingsStore._localDefaults(), (local) => {
            // Deep-merge fieldMap so a partial stored map keeps default keys.
            const merged = Object.assign({}, DEFAULTS, stored);
            merged.fieldMap = Object.assign({}, DEFAULTS.fieldMap, stored.fieldMap || {});
            LOCAL_KEYS.forEach((key) => {
              merged[key] = local[key] === undefined ? DEFAULTS[key] : local[key];
            });
            resolve(merged);
          });
        });
      });
    }

    /**
     * Persist a (possibly partial) settings object, each key to the store it belongs in.
     * @param {!Object} settings The settings to store.
     * @return {!Promise<void>} Resolves once both writes complete.
     */
    save(settings) {
      const synced = {};
      const local = {};
      Object.keys(settings).forEach((key) => {
        if (SettingsStore.isLocalKey(key)) {
          local[key] = settings[key];
        } else {
          synced[key] = settings[key];
        }
      });
      return Promise.all([
        SettingsStore._writeArea(chrome.storage.sync, synced),
        SettingsStore._writeArea(chrome.storage.local, local),
      ]).then(() => undefined);
    }

    /**
     * The DEFAULTS for the locally-stored keys only.
     * @return {!Object}
     * @private
     */
    static _localDefaults() {
      const defaults = {};
      LOCAL_KEYS.forEach((key) => {
        defaults[key] = DEFAULTS[key];
      });
      return defaults;
    }

    /**
     * Write a patch to one storage area, skipping the call when there is nothing to write.
     * @param {!Object} area The chrome.storage area.
     * @param {!Object} values The keys to write.
     * @return {!Promise<void>} Resolves once the write completes.
     * @private
     */
    static _writeArea(area, values) {
      return new Promise((resolve) => {
        if (!Object.keys(values).length) {
          resolve();
          return;
        }
        area.set(values, () => resolve());
      });
    }
  }

  ns.SettingsStore = SettingsStore;
})(typeof self !== 'undefined' ? self : this);
