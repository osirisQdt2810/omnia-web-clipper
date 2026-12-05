/**
 * @fileoverview Omnia Web Clipper - what the lookup panel says about regenerating.
 *
 * Pure (no DOM, no chrome.*). Loaded as a content script before the lookup view modules that
 * quote it. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  // Said in ONE place so the button's tooltip, the inert state's explanation and the tests all
  // quote the same sentence. Every one of these names the switch the user has to flip and
  // where it lives -- a reason with no remedy is just a dead end.
  const REGENERATE_OFF =
    'Regenerating is switched off. Turn on “Regenerate from clippers” in Anki: ' +
    'Tools → Omnia → Smart Notes → Configure → Options → General.';
  // The OTHER way regeneration can be unavailable, and the reason the payload carries a
  // `regenerate_reason` at all: with Smart Notes disabled that checkbox does not exist, so
  // sending the user to look for it is a dead end dressed as a remedy.
  const REGENERATE_UNAVAILABLE =
    'Regenerating needs Smart Notes. Switch it on in Anki: Tools → Omnia.';
  const READY = 'Generate this field with Omnia.';
  const GENERATE_ALL = 'Generate every field of this note with Omnia.';

  // Why a field cannot be generated, keyed by the state /lookup reports for it. These are
  // shown on a button that is deliberately still THERE: hiding it would answer "why can't I
  // regenerate this?" with silence, which is the question the state is for.
  const FIELD_STATE = {
    no_rule:
      'Smart Notes has no rule that fills this field. Add one in Anki: ' +
      'Tools → Omnia → Smart Notes → Configure.',
    rule_off:
      'The Smart Notes rule for this field is switched off. Switch it on in Anki: ' +
      'Tools → Omnia → Smart Notes → Configure.',
    not_generatable:
      'Smart Notes does not generate this field — it holds what the clipper captured.',
    blocked: 'Another field has to be generated before this one.',
    unavailable: 'Smart Notes cannot generate this field right now.',
  };

  // Fallbacks for a per-field /generate status that arrives with an empty message. The
  // server's own message always wins (that IS the feature); these only stop a blank note.
  const STATUS = {
    skipped: 'Omnia skipped this field.',
    blocked: FIELD_STATE.blocked,
    error: 'Omnia could not generate this field.',
    no_rule: FIELD_STATE.no_rule,
    rule_off: FIELD_STATE.rule_off,
    not_generatable: FIELD_STATE.not_generatable,
  };

  /** The lookup panel's sentences about regeneration, each naming a remedy. */
  class LookupMessages {
    /** @return {string} "Regenerate from clippers" is off. */
    static get REGENERATE_OFF() {
      return REGENERATE_OFF;
    }

    /** @return {string} Smart Notes is off, so there is no checkbox to point at. */
    static get REGENERATE_UNAVAILABLE() {
      return REGENERATE_UNAVAILABLE;
    }

    /** @return {string} A field's generate button, when it can act. */
    static get READY() {
      return READY;
    }

    /** @return {string} "Generate all", when it can act. */
    static get GENERATE_ALL() {
      return GENERATE_ALL;
    }

    /** @return {!Object<string, string>} Why a field cannot be generated, by its state. */
    static get FIELD_STATE() {
      return FIELD_STATE;
    }

    /** @return {string} A field state this build does not know. */
    static get UNKNOWN_STATE() {
      return FIELD_STATE.unavailable;
    }

    /** @return {!Object<string, string>} Fallbacks for a /generate status with no message. */
    static get STATUS() {
      return STATUS;
    }

    /**
     * Why regeneration is refused, as a sentence naming something the user can actually do.
     * @param {?Object} result The /lookup payload.
     * @return {string}
     */
    static regenerateRefusal(result) {
      const reason = (result && result.regenerate_reason) || '';
      // An older Omnia sends no reason. "Off" is the safer guess there: it names a real control,
      // and a user who does not find it has still been told the feature is a switch.
      return reason === 'unavailable' ? REGENERATE_UNAVAILABLE : REGENERATE_OFF;
    }
  }

  ns.LookupMessages = LookupMessages;
})(typeof self !== 'undefined' ? self : this);
