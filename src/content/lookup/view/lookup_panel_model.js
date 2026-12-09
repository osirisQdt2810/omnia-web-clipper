/**
 * @fileoverview Omnia Web Clipper - the lookup panel's view model (pure).
 *
 * No DOM, no chrome.*, no network. Turns a /lookup payload, plus what the panel is showing, into
 * a plain-data model the renderer draws. The split exists so the parts that are easy to get
 * wrong -- which note the switcher points at, why a field cannot be regenerated, which controls
 * exist at all -- are testable with plain Node.
 *
 * Loaded as a content script after lookup_messages.js. Attaches its class to the `OmniaClipper`
 * namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {LookupMessages} = ns;

  // Desktop parity: the switcher's buttons are labelled exactly as
  // omnia_desktop_clipper/ui/lookup_panel.py::_switcher labels them.
  const MAX_SWITCHER_LABEL = 22;

  /** Builds the lookup panel's model; every method is pure. */
  class LookupPanelModel {
    /** @return {number} The longest switcher label kept whole. */
    static get MAX_SWITCHER_LABEL() {
      return MAX_SWITCHER_LABEL;
    }

    /**
     * Turn a /lookup payload plus the panel's state into everything the renderer needs.
     *
     * @param {?Object} result The /lookup payload.
     * @param {number} index Which matched note to show (out of range falls back to the first).
     * @param {{word: (string|undefined), notes: (!Object<string,string>|undefined),
     *          busy: (string|boolean|Array<string>|null|undefined), error: (string|undefined),
     *          canAdd: (boolean|undefined), showRegenerate: (boolean|undefined)}=} options
     *     word: what was looked up (for the not-found state); notes: per-field messages from the
     *     last /generate answer; busy: which fields are generating right now; error: a
     *     panel-wide failure to show; canAdd: whether the not-found state can offer "Add to Anki"
     *     (it needs the capture behind the lookup, which the panel may no longer hold);
     *     showRegenerate: false when Omnia's Regenerate switch for this clipper is off, which
     *     hides every regenerate control (absent: shown).
     * @return {!Object} The view model.
     */
    static build(result, index, options) {
      const opts = options || {};
      const cards = (result && Array.isArray(result.cards) ? result.cards : []).filter(Boolean);
      const word = opts.word || (result && result.word) || '';
      const canRegenerate = !!(result && result.can_regenerate);
      const refusal = LookupMessages.regenerateRefusal(result);
      const notes = opts.notes || {};
      const busy = opts.busy;
      const error = opts.error || '';
      const canAdd = !!opts.canAdd;
      const showRegenerate = opts.showRegenerate !== false;

      if (!cards.length) {
        return {
          word: word,
          found: false,
          canRegenerate: canRegenerate,
          showRegenerate: showRegenerate,
          canAdd: canAdd,
          error: error,
          index: 0,
          noteId: 0,
          title: word,
          state: '',
          meta: '',
          switcher: [],
          fields: [],
          extraNotes: [],
          generateAll: {enabled: false, title: '', busy: false},
        };
      }

      const position = LookupPanelModel.cardPosition(cards, index);
      const card = cards[position];
      const known = {};
      const fields = (card.fields || []).filter(Boolean).map(function (field) {
        const action = LookupPanelModel.fieldAction(field, canRegenerate, refusal);
        known[field.name] = true;
        return {
          name: field.name,
          text: field.text || '',
          audio: LookupPanelModel._audioOf(field),
          images: LookupPanelModel._imagesOf(field),
          empty: LookupPanelModel.fieldIsEmpty(field),
          state: LookupPanelModel.fieldState(field),
          canGenerate: action.canGenerate,
          title: action.title,
          note: notes[field.name] || '',
          busy: LookupPanelModel._isBusy(busy, field.name),
          showGenerate: showRegenerate,
        };
      });

      // A note can hold more fields than /lookup shows (it caps the list), so "Generate all" can
      // report on a field that is not on screen. Those messages are surfaced anyway rather than
      // dropped -- the user asked for the whole note and is owed the whole answer.
      const extraNotes = Object.keys(notes)
        .filter(function (name) {
          return !known[name] && notes[name];
        })
        .map(function (name) {
          return {field: name, note: notes[name]};
        });

      return {
        word: word,
        found: true,
        canRegenerate: canRegenerate,
        showRegenerate: showRegenerate,
        canAdd: canAdd,
        error: error,
        index: position,
        // Normalised to 0 rather than passed through: a payload without one would otherwise ship
        // an "Open in Anki" carrying `undefined`, which reaches Anki as a search for `nid:NaN`.
        noteId: card.note_id || 0,
        title: card.title || word,
        state: String(card.state || 'new'),
        meta: LookupPanelModel._metaLine(card),
        // One button per match, never for a single one: a switcher with nothing to switch to is
        // just a second title. The desktop panel makes the same call.
        switcher:
          cards.length > 1
            ? cards.map(function (other, position2) {
                return {
                  index: position2,
                  label: LookupPanelModel.switcherLabel(other),
                  title: LookupPanelModel.switcherTitle(other),
                  active: position2 === position,
                };
              })
            : [],
        fields: fields,
        extraNotes: extraNotes,
        generateAll: {
          enabled: canRegenerate,
          title: canRegenerate ? LookupMessages.GENERATE_ALL : refusal,
          busy: busy === 'all' || busy === true,
        },
      };
    }

    /**
     * Which of a payload's cards an index points at.
     *
     * Said in ONE place because two halves ask it: the model (what to draw) and the panel state
     * (which note an answer is about). Two copies of the out-of-range rule would eventually
     * disagree, and then a request would be sent for a note other than the one on screen.
     *
     * @param {!Array<!Object>} cards The matched notes.
     * @param {number} index The requested position.
     * @return {number} The position to use (out of range falls back to the first).
     */
    static cardPosition(cards, index) {
      return index >= 0 && index < cards.length ? index : 0;
    }

    /**
     * Truncate a switcher label the way the desktop panel does.
     * @param {string} text The full label.
     * @param {number=} max Maximum kept length (defaults to the desktop's 22).
     * @return {string} The label, ellipsised when too long.
     */
    static truncateLabel(text, max) {
      const limit = max || MAX_SWITCHER_LABEL;
      const value = String(text == null ? '' : text);
      return value.length <= limit ? value : value.slice(0, limit - 1) + '…';
    }

    /**
     * The button label for one matched note: its title, else its note type, else its id.
     * @param {!Object} card A card from the /lookup payload.
     * @return {string} The (truncated) label.
     */
    static switcherLabel(card) {
      const raw =
        (card && card.title) || (card && card.note_type) ||
        'note ' + ((card && card.note_id) || '');
      return LookupPanelModel.truncateLabel(raw);
    }

    /**
     * The hover text for one switcher button: which note type, in which deck.
     * @param {!Object} card A card from the /lookup payload.
     * @return {string} The tooltip.
     */
    static switcherTitle(card) {
      const type = (card && card.note_type) || 'note';
      const deck = (card && card.deck) || 'no deck';
      return type + ' — ' + deck;
    }

    /**
     * Whether a field holds nothing at all.
     *
     * The add-on says so explicitly (``empty``); the derivation is for a payload from an older
     * add-on, which simply left contentless fields out.
     *
     * @param {?Object} field A field from the /lookup payload.
     * @return {boolean} Whether it has neither text nor media.
     */
    static fieldIsEmpty(field) {
      if (field && typeof field.empty === 'boolean') {
        return field.empty;
      }
      return !(
        (field && field.text) ||
        LookupPanelModel._audioOf(field).length ||
        LookupPanelModel._imagesOf(field).length
      );
    }

    /**
     * A field's regeneration state, defaulting to "ready" for a payload that carries none.
     * @param {?Object} field A field from the /lookup payload.
     * @return {string} One of ready|no_rule|rule_off|not_generatable|blocked|unavailable.
     */
    static fieldState(field) {
      return field && field.state ? String(field.state) : 'ready';
    }

    /**
     * Whether a field's generate button acts, and what its tooltip says either way.
     *
     * The button is never hidden: a field that cannot be regenerated is exactly the one whose
     * reason the user wants, so the reason rides on the control that would have done it.
     *
     * @param {?Object} field A field from the /lookup payload.
     * @param {boolean} canRegenerate The payload's top-level can_regenerate.
     * @param {string} refusal The sentence to show when it is false (see
     *     LookupMessages.regenerateRefusal).
     * @return {{canGenerate: boolean, title: string}} The button's behaviour and tooltip.
     */
    static fieldAction(field, canRegenerate, refusal) {
      if (!canRegenerate) {
        return {canGenerate: false, title: refusal || LookupMessages.REGENERATE_OFF};
      }
      const state = LookupPanelModel.fieldState(field);
      if (state === 'ready') {
        return {canGenerate: true, title: LookupMessages.READY};
      }
      return {
        canGenerate: false,
        title: LookupMessages.FIELD_STATE[state] || LookupMessages.UNKNOWN_STATE,
      };
    }

    /**
     * The audio file names a field references.
     * @param {?Object} field A field from the /lookup payload.
     * @return {!Array<string>} The names (never null).
     * @private
     */
    static _audioOf(field) {
      return (field && Array.isArray(field.audio) ? field.audio : []).slice();
    }

    /**
     * The image file names a field references.
     * @param {?Object} field A field from the /lookup payload.
     * @return {!Array<string>} The names (never null).
     * @private
     */
    static _imagesOf(field) {
      return (field && Array.isArray(field.images) ? field.images : []).slice();
    }

    /**
     * Whether a spinner belongs on ``name``.
     * @param {(string|boolean|Array<string>|null|undefined)} busy 'all' / true, or field names.
     * @param {string} name The field name.
     * @return {boolean} Whether that field is mid-generation.
     * @private
     */
    static _isBusy(busy, name) {
      if (busy === 'all' || busy === true) {
        return true;
      }
      return Array.isArray(busy) && busy.indexOf(name) !== -1;
    }

    /**
     * The scheduling line under the word: interval, reps, lapses, deck leaf.
     * @param {!Object} card A card from the /lookup payload.
     * @return {string} The joined line ('' when the card carries no scheduling at all).
     * @private
     */
    static _metaLine(card) {
      const bits = [];
      if (card.interval_days) bits.push(card.interval_days + 'd interval');
      if (card.reps) bits.push(card.reps + ' reviews');
      if (card.lapses) bits.push(card.lapses + ' lapses');
      if (card.deck) bits.push(String(card.deck).split('::').pop());
      return bits.join('  ·  ');
    }
  }

  ns.LookupPanelModel = LookupPanelModel;
})(typeof self !== 'undefined' ? self : this);
