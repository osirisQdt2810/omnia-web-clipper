/**
 * @fileoverview Omnia Web Clipper - turns a capture into an Anki note, via AnkiConnect.
 *
 * Both capture paths (the "+" pill and the right-click menu) end here. The captured selection
 * becomes the Omnia "base field" (a word OR phrase); the sentence/context/url go into their
 * mapped fields. Loaded into the service worker after anki_connect_client.js. Attaches its class
 * to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {AnkiConnectClient} = ns;

  /** Adds captures to Anki, remembering each note type's field names. */
  class AnkiNoteWriter {
    constructor() {
      // Per-model field-name cache (name -> string[]), so we don't re-query AnkiConnect on every
      // add. The MV3 service worker may be torn down between events, which just clears this —
      // harmless.
      /** @private {!Object<string, !Array<string>>} */
      this._modelFields = {};
    }

    /**
     * Build the AnkiConnect note fields object from a capture + the field mapping.
     * Only non-empty target field names are included.
     * @param {!Object} capture The capture payload (selection/sentence/context/...).
     * @param {!Object<string, string>} fieldMap Capture key -> note field name.
     * @return {!Object<string, string>} The note fields object for addNote.
     */
    static buildFields(capture, fieldMap) {
      const fields = {};
      for (const captureKey of Object.keys(fieldMap)) {
        const target = (fieldMap[captureKey] || '').trim();
        const value = capture[captureKey];
        if (target && value) {
          fields[target] = value;
        }
      }
      return fields;
    }

    /**
     * Ensure the deck exists, then add the note. Returns the new note id.
     * @param {!Object} capture The capture payload.
     * @param {!Object} settings The resolved extension settings.
     * @return {!Promise<number>} The new note id from AnkiConnect.
     */
    async add(capture, settings) {
      const anki = AnkiConnectClient.fromSettings(settings);

      const fields = AnkiNoteWriter.buildFields(capture, settings.fieldMap);
      if (Object.keys(fields).length === 0) {
        throw new Error(
          'No note fields are mapped. Open the extension options and map at least ' +
            'the selection to a note field.',
        );
      }

      // Anki rejects a note whose FIRST field is empty ("cannot create note because it is
      // empty"). Some note types put an id/meta field first (e.g. AnkiVocabulary's "Note ID")
      // that the mapping never fills. Guarantee the first field is non-empty using the selected
      // word (the base capture), so a clip always succeeds regardless of the note type's field
      // order.
      const firstField = await this._firstFieldName(anki, settings.modelName);
      if (firstField && !(fields[firstField] || '').trim()) {
        const base =
          (capture.selection || '').trim() ||
          Object.keys(fields)
            .map((k) => (fields[k] || '').trim())
            .find(Boolean) ||
          '';
        if (!base) {
          throw new Error(
            'Nothing was captured to fill the note. Select some text and try again.',
          );
        }
        fields[firstField] = base;
      }

      // createDeck is idempotent: it returns the deck id whether or not it existed.
      await anki.call('createDeck', {deck: settings.deckName});

      // Caller guard for Omnia auto-generation: when enabled, tag the note "omnia-autogen" so the
      // add-on's gateway recognises it (the source tag "omnia-web-clipper" comes from
      // settings.tags). A Set dedups so a source tag can't repeat. Both capture paths reach this
      // one addNote flow.
      const tagSet = new Set(settings.tags || []);
      if (settings.autogen !== false) {
        tagSet.add('omnia-autogen');
      }

      const note = {
        deckName: settings.deckName,
        modelName: settings.modelName,
        fields: fields,
        tags: Array.from(tagSet),
        options: {
          allowDuplicate: !!settings.allowDuplicate,
        },
      };

      return anki.call('addNote', {note: note});
    }

    /**
     * The note type's FIRST field name (Anki's sort/empty-check field). Best-effort: returns ''
     * on any error so the caller can fall through to addNote and surface the real AnkiConnect
     * error.
     * @param {!AnkiConnectClient} anki The client the settings point at.
     * @param {string} modelName The note type name.
     * @return {!Promise<string>} The first field name, or '' if unknown.
     * @private
     */
    async _firstFieldName(anki, modelName) {
      try {
        if (!this._modelFields[modelName]) {
          this._modelFields[modelName] = await anki.call('modelFieldNames', {
            modelName: modelName,
          });
        }
        const names = this._modelFields[modelName];
        return Array.isArray(names) && names.length ? names[0] : '';
      } catch (e) {
        return '';
      }
    }
  }

  ns.AnkiNoteWriter = AnkiNoteWriter;
})(typeof self !== 'undefined' ? self : this);
