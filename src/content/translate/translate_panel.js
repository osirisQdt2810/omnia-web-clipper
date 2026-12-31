/**
 * @fileoverview Omnia Web Clipper - the translation panel: DOM and events.
 *
 * The same shape as a correction -- pill button, pending panel, answer -- for a different
 * question. The markup is built by translate/view/, which is where the testable part is.
 *
 * Loaded as a content script after translate_renderer.js and answer_panel.js. Attaches its class
 * to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {AnswerPanel, PanelStyles, TranslateRenderer} = ns;

  const TRANSLATE_PANEL_ID = 'omnia-clipper-translate-panel';
  const PANEL_WIDTH = 402;

  /** The panel the translate button opens: the selection in another language, and Copy. */
  class TranslatePanel extends AnswerPanel {
    /**
     * @param {!PointerTracker} pointer Where the panel is anchored.
     * @param {!ClipperFlags} flags Where the "Translate into" setting is read.
     */
    constructor(pointer, flags) {
      // The state is what TranslateRenderer.render draws, plus the `text` being translated.
      super(TRANSLATE_PANEL_ID, pointer, PANEL_WIDTH);
      this._flags = flags;
    }

    /**
     * Translate a selection into the language of the clipper's setting.
     * @param {string} text The selected text.
     */
    open(text) {
      this._translate(text, this._flags.translateInto);
    }

    /**
     * Ask the background worker for one translation and draw it.
     * @param {string} text The selected text.
     * @param {string} target The language to translate into, by its English name.
     * @private
     */
    _translate(text, target) {
      const selection = String(text || '').trim();
      if (!selection) {
        return;
      }
      const state = {
        text: selection, target: target, setting: this._flags.translateInto,
        source: '', translation: '', error: '',
      };
      this._state = state;
      this._draw();
      this._ask(
        {type: 'omnia-translate', text: selection, target: target, refresh: false},
        (result) => {
          state.source = result.source;
          state.translation = String(result.translation || '').trim();
          if (!state.translation) {
            state.error = 'Omnia did not return a translation.';
          }
          this._draw();
        },
        (error) => {
          state.error = error;
          this._draw();
        }
      );
    }

    /**
     * Draw the state in hand and wire the controls it declares, by data attribute.
     * @private
     */
    _draw() {
      const shadow = this._host('Omnia translation');
      this._paint(
        shadow,
        PanelStyles.BASE + PanelStyles.TRANSLATION,
        'omnia-panel translate',
        TranslateRenderer.render(this._state),
        false
      );
      shadow.querySelectorAll('[data-into]').forEach((el) => {
        // For this panel only: the setting is changed on the options page.
        el.addEventListener('change', () => this._translate(this._state.text, el.value));
      });
      shadow.querySelectorAll('[data-retry]').forEach((el) => {
        el.addEventListener('click', () => this._translate(this._state.text, this._state.target));
      });
      shadow.querySelectorAll('[data-copy]').forEach((el) => {
        el.addEventListener('click', () =>
          this._copyText(el, this._state.translation, '.omnia-translate-text'));
      });
    }
  }

  ns.TranslatePanel = TranslatePanel;
})(typeof self !== 'undefined' ? self : this);
