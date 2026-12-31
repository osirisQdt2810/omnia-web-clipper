/**
 * @fileoverview Omnia Web Clipper - options page logic, and the page's entry point.
 *
 * Replaces the old free-text deck/model/field inputs with real <select>
 * dropdowns populated from AnkiConnect:
 *   - "Test connection" calls `version` (showing Connected ✓ / Not connected ✗),
 *     `deckNames` (the Deck dropdown), and `modelNames` (the Note type dropdown).
 *   - Changing the Note type calls `modelFieldNames(modelName)` and rebuilds the
 *     field-mapping dropdowns so the user maps each capture key to a real field.
 *   - The Enabled and Double-click "+" pill toggles write to chrome.storage.sync
 *     immediately. Save persists the rest of the form.
 *
 * Loaded LAST by options.html, after the shared classes and reload_request.js.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {SettingsStore, TranslateLanguages, AnkiConnectClient, ReloadHandshake, ReloadRequest} = ns;

  const CAPTURE_KEYS = [
    'selection',
    'sentence',
    'context',
    'context_full',
    'url',
    'pageTitle',
  ];
  const SKIP_LABEL = '(skip)';

  const el = (id) => document.getElementById(id);

  /** The options form: restore, test the connection, save. */
  class OptionsPage {
    /**
     * @param {!SettingsStore} settings Where the settings are read from and written to.
     * @param {!ReloadRequest} reload The reload Omnia may have opened this page to ask for.
     */
    constructor(settings, reload) {
      this._settings = settings;
      this._reload = reload;
      this._statusEl = el('status');
      this._testOutput = el('testOutput');
      // In-memory mirror of the field map so re-populating the note-type dropdowns
      // (which clears the field selects) can restore the user's prior choices.
      this._fieldMapState = {};
    }

    /**
     * Populate a <select> with string options, selecting `selected` if present.
     * If `selected` is non-empty but missing from `values`, it is kept as an extra
     * option so a previously-saved (currently-offline) value is not silently lost.
     * @param {!HTMLSelectElement} selectEl The target <select>.
     * @param {!Array<string>} values The option values.
     * @param {string} selected The value to pre-select.
     * @param {{includeSkip: boolean}=} opts When includeSkip, prepend a "(skip)"
     *     option whose value is the empty string.
     */
    static fillSelect(selectEl, values, selected, opts) {
      const includeSkip = !!(opts && opts.includeSkip);
      selectEl.textContent = '';

      if (includeSkip) {
        const skip = document.createElement('option');
        skip.value = '';
        skip.textContent = SKIP_LABEL;
        selectEl.appendChild(skip);
      }

      const all = values.slice();
      if (selected && !all.includes(selected)) {
        all.push(selected);
      }
      for (const value of all) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        selectEl.appendChild(option);
      }
      selectEl.value = includeSkip ? selected || '' : selected || (all.length ? all[0] : '');
    }

    /**
     * Run the page. Omnia asks for a reload by opening this page with a flag in the query
     * string, so that is dealt with FIRST: chrome.runtime.reload() destroys this page, and
     * anything the form had started would be lost half-done.
     */
    start() {
      if (this._reload.handle()) return;
      this._init();
    }

    /**
     * Update the small inline save/test status line.
     * @param {string} text The status text.
     * @param {string=} kind "ok" | "err" | "" for styling.
     * @private
     */
    _setStatus(text, kind) {
      this._statusEl.textContent = text;
      this._statusEl.className = kind || '';
    }

    /**
     * Update the AnkiConnect connection indicator (dot + label).
     * @param {string} text The label text.
     * @param {string} kind "ok" | "err" | "" (neutral).
     * @private
     */
    _setConnStatus(text, kind) {
      el('connDot').className = 'dot' + (kind ? ' ' + kind : '');
      el('connText').textContent = text;
    }

    /**
     * Show the raw test output panel.
     * @param {string} text The multi-line output text.
     * @private
     */
    _writeTestOutput(text) {
      this._testOutput.style.display = 'block';
      this._testOutput.textContent = text;
    }

    /**
     * Build a pill toggle handler that writes its new state to storage at once.
     * @param {string} key The settings key the pill controls.
     * @param {!HTMLElement} pill The pill button element.
     * @private
     */
    _wirePill(key, pill) {
      pill.addEventListener('click', async () => {
        const next = pill.getAttribute('aria-checked') !== 'true';
        pill.setAttribute('aria-checked', String(next));
        const patch = {};
        patch[key] = next;
        await this._settings.save(patch);
      });
    }

    /**
     * Render the field-mapping dropdowns from a list of real field names.
     * @param {!Array<string>} fieldNames The note type's field names.
     * @private
     */
    _renderFieldSelects(fieldNames) {
      for (const key of CAPTURE_KEYS) {
        OptionsPage.fillSelect(el('f_' + key), fieldNames, this._fieldMapState[key] || '', {
          includeSkip: true,
        });
      }
    }

    /**
     * Populate the form from stored settings (without hitting the network).
     * @private
     */
    async _restore() {
      const s = await this._settings.load();
      el('ankiConnectUrl').value = s.ankiConnectUrl;
      el('apiKey').value = s.apiKey;
      el('allowDuplicate').checked = !!s.allowDuplicate;
      el('tags').value = (s.tags || []).join(', ');

      el('enabledToggle').setAttribute('aria-checked', String(s.enabled !== false));
      el('mouseToggle').setAttribute('aria-checked', String(s.mouseEnabled !== false));
      el('lookupToggle').setAttribute('aria-checked', String(s.lookupEnabled !== false));
      el('lookupUrl').value = s.lookupUrl || 'http://127.0.0.1:8766';
      el('autogen').checked = s.autogen !== false;
      OptionsPage.fillSelect(el('translateInto'), TranslateLanguages.ALL,
        TranslateLanguages.read(s.translateInto), {includeSkip: false});

      // Seed the dropdowns with the stored values so the page is usable even
      // before a successful connection; Test connection replaces these lists.
      OptionsPage.fillSelect(el('deckName'), [], s.deckName, {includeSkip: false});
      OptionsPage.fillSelect(el('modelName'), [], s.modelName, {includeSkip: false});

      this._fieldMapState = Object.assign({}, s.fieldMap);
      this._renderFieldSelects([]);
    }

    /**
     * Read the form into a full settings object (toggles are read from the pills).
     * @return {!Object} The settings to persist.
     * @private
     */
    _collect() {
      const tags = el('tags')
        .value.split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0);

      const fieldMap = {};
      for (const key of CAPTURE_KEYS) {
        fieldMap[key] = el('f_' + key).value.trim();
      }

      return {
        ankiConnectUrl: el('ankiConnectUrl').value.trim() || 'http://127.0.0.1:8765',
        apiKey: el('apiKey').value,
        enabled: el('enabledToggle').getAttribute('aria-checked') === 'true',
        mouseEnabled: el('mouseToggle').getAttribute('aria-checked') === 'true',
        lookupEnabled: el('lookupToggle').getAttribute('aria-checked') === 'true',
        lookupUrl: el('lookupUrl').value.trim() || 'http://127.0.0.1:8766',
        autogen: el('autogen').checked,
        translateInto: TranslateLanguages.read(el('translateInto').value),
        deckName: el('deckName').value.trim() || 'Omnia Capture',
        modelName: el('modelName').value.trim() || 'Basic',
        allowDuplicate: el('allowDuplicate').checked,
        tags: tags,
        fieldMap: fieldMap,
      };
    }

    /**
     * Save the whole form to storage.
     * @private
     */
    async _onSave() {
      const s = this._collect();
      this._fieldMapState = s.fieldMap;
      await this._settings.save(s);
      this._setStatus('Saved.', 'ok');
      setTimeout(() => this._setStatus('', ''), 2000);
    }

    /**
     * Load the field names for the currently-selected note type and rebuild the
     * field-mapping dropdowns. Best-effort: failures leave a "(skip)"-only list.
     * @private
     */
    async _loadFieldsForCurrentModel() {
      const url = el('ankiConnectUrl').value.trim();
      const apiKey = el('apiKey').value;
      const modelName = el('modelName').value;
      if (!modelName) {
        this._renderFieldSelects([]);
        return;
      }
      try {
        const fieldNames = await new AnkiConnectClient(url, apiKey).call('modelFieldNames', {
          modelName: modelName,
        });
        this._renderFieldSelects(Array.isArray(fieldNames) ? fieldNames : []);
      } catch (err) {
        this._renderFieldSelects([]);
      }
    }

    /**
     * Test connection: version + deckNames + modelNames + modelFieldNames. Updates
     * the connection indicator, fills every dropdown, and prints raw output.
     * @private
     */
    async _onTest() {
      this._setConnStatus('Ankiconnect — testing…', '');
      this._testOutput.style.display = 'none';

      // Persist the connection fields first so the test reflects what capture uses.
      await this._settings.save({
        ankiConnectUrl: el('ankiConnectUrl').value.trim() || 'http://127.0.0.1:8765',
        apiKey: el('apiKey').value,
      });

      const url = el('ankiConnectUrl').value.trim() || 'http://127.0.0.1:8765';
      const anki = new AnkiConnectClient(url, el('apiKey').value);

      try {
        const version = await anki.call('version', {});
        this._setConnStatus('Ankiconnect — Connected ✓ (v' + version + ')', 'ok');

        const decks = await anki.call('deckNames', {});
        const models = await anki.call('modelNames', {});

        OptionsPage.fillSelect(el('deckName'), Array.isArray(decks) ? decks : [],
          el('deckName').value, {includeSkip: false});
        OptionsPage.fillSelect(el('modelName'), Array.isArray(models) ? models : [],
          el('modelName').value, {includeSkip: false});

        await this._loadFieldsForCurrentModel();

        const lines = [];
        lines.push('AnkiConnect reachable. API version: ' + version);
        lines.push('Decks: ' + (decks || []).length + ' loaded.');
        lines.push('Note types: ' + (models || []).join(', '));
        this._writeTestOutput(lines.join('\n'));
      } catch (err) {
        this._setConnStatus('Ankiconnect — Not Connected ✗', 'err');
        this._writeTestOutput('Test failed:\n' + (err && err.message ? err.message : String(err)));
      }
    }

    /**
     * Wire the page up and populate it. Everything after the URL has been dealt with.
     * @private
     */
    _init() {
      el('saveBtn').addEventListener('click', () => this._onSave());
      el('testBtn').addEventListener('click', () => this._onTest());
      el('modelName').addEventListener('change', () => this._loadFieldsForCurrentModel());

      this._wirePill('enabled', el('enabledToggle'));
      this._wirePill('mouseEnabled', el('mouseToggle'));
      this._wirePill('lookupEnabled', el('lookupToggle'));

      // Restore the form, then auto-test so the dropdowns are populated on open.
      this._restore().then(() => this._onTest());
    }
  }

  ns.OptionsPage = OptionsPage;

  const page = new OptionsPage(new SettingsStore(), new ReloadRequest(new ReloadHandshake()));
  document.addEventListener('DOMContentLoaded', () => page.start());
})(typeof self !== 'undefined' ? self : this);
