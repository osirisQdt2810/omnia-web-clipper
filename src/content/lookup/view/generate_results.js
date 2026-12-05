/**
 * @fileoverview Omnia Web Clipper - folds a /generate answer into the lookup payload (pure).
 *
 * No DOM, no chrome.*, no network. Loaded as a content script after lookup_messages.js.
 * Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {LookupMessages} = ns;

  const GENERATED = 'generated';

  /** Reads a /generate answer: what changed, and what Omnia said about the rest. */
  class GenerateResults {
    /**
     * The message to show for one per-field /generate status.
     *
     * The server's own message always wins: it is the only half that knows WHY ("needs
     * Definition"), and surfacing it is the point of the whole status contract.
     *
     * @param {string} status One of
     *     generated|skipped|blocked|error|no_rule|rule_off|not_generatable.
     * @param {string=} message The server's message for that field.
     * @return {string} What to show ('' for a successful generation with nothing to say).
     */
    static statusMessage(status, message) {
      const detail = String(message == null ? '' : message).trim();
      if (detail) {
        return detail;
      }
      const key = String(status || '');
      if (key === GENERATED) {
        return '';
      }
      return LookupMessages.STATUS[key] ||
        'Omnia answered “' + (key || 'unknown') + '” for this field.';
    }

    /**
     * Fold a /generate answer into the lookup payload the panel is already showing.
     *
     * Only the fields the answer NAMES are touched, and only when it names the note on screen:
     * an answer that arrives after the user switched notes must not rewrite the note they are
     * now looking at. Everything else is returned as-is, so the panel re-renders from the same
     * payload rather than re-fetching.
     *
     * @param {?Object} result The /lookup payload currently shown.
     * @param {number} noteId The note the answer is about.
     * @param {?Array<!Object>} results The answer's per-field results.
     * @return {{result: !Object, notes: !Object<string,string>, generated: !Array<string>}}
     *     The updated payload, the per-field messages, and which fields actually changed.
     */
    static apply(result, noteId, results) {
      const list = Array.isArray(results) ? results.filter(Boolean) : [];
      const notes = {};
      const generated = [];
      const updates = {};
      for (let i = 0; i < list.length; i += 1) {
        const entry = list[i];
        if (!entry.field) {
          continue;
        }
        const status = String(entry.status || '');
        if (status === GENERATED) {
          updates[entry.field] = entry;
          generated.push(entry.field);
        } else {
          notes[entry.field] = GenerateResults.statusMessage(status, entry.message);
        }
      }

      const cards = (result && Array.isArray(result.cards) ? result.cards : []).slice();
      let position = -1;
      for (let i = 0; i < cards.length; i += 1) {
        if (cards[i] && Number(cards[i].note_id) === Number(noteId)) {
          position = i;
          break;
        }
      }
      if (position === -1 || !generated.length) {
        return {result: result, notes: notes, generated: generated};
      }

      const card = cards[position];
      const nextFields = (card.fields || []).map(function (field) {
        const entry = field && updates[field.name];
        if (!entry) {
          return field;
        }
        const text = typeof entry.text === 'string' ? entry.text : field.text || '';
        const audio = Array.isArray(entry.audio) ? entry.audio.slice() : [];
        const images = Array.isArray(entry.images) ? entry.images.slice() : [];
        return Object.assign({}, field, {
          text: text,
          audio: audio,
          images: images,
          empty: !(text || audio.length || images.length),
          state: 'ready',
        });
      });
      cards[position] = Object.assign({}, card, {fields: nextFields});
      return {
        result: Object.assign({}, result, {cards: cards}),
        notes: notes,
        generated: generated,
      };
    }
  }

  ns.GenerateResults = GenerateResults;
})(typeof self !== 'undefined' ? self : this);
