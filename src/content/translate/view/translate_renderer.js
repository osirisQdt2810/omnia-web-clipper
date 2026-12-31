/**
 * @fileoverview Omnia Web Clipper - the translation panel's markup (pure).
 *
 * No DOM, no chrome.*, no network. Built as a STRING with no handlers attached; the translation
 * panel binds those by data attribute. Everything that came from Omnia, the page or the settings
 * is escaped here, so it is shown as text and never read as HTML.
 *
 * Loaded as a content script after html.js and translate_languages.js. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {Html, TranslateLanguages} = ns;

  /** Draws the translation panel's three states: waiting, translated, failed. */
  class TranslateRenderer {
    /**
     * The whole panel.
     *
     * @param {{target: string, setting: string, source: (string|undefined),
     *          translation: (string|undefined), error: (string|undefined)}} state
     *     The language asked for, the one in the clipper's settings, and how the request ended:
     *     `error` when it failed, `translation` when it was answered, neither while waiting.
     * @return {string} Markup for the panel body.
     */
    static render(state) {
      return TranslateRenderer._head(state) + TranslateRenderer._body(state);
    }

    /**
     * The title, the language it was written in when that is known, and the language picker.
     * @param {!Object} state
     * @return {string}
     * @private
     */
    static _head(state) {
      const source = String(state.source || '').trim();
      const options = TranslateLanguages.choices(state.setting, state.target)
        .map((name) =>
          '<option value="' + Html.escape(name) + '"' +
            (name === state.target ? ' selected' : '') + '>' + Html.escape(name) + '</option>'
        )
        .join('');
      return (
        '<div class="omnia-translate-head">' +
          '<span class="omnia-translate-title">Translation</span>' +
          (source
            ? '<span class="omnia-translate-source">from ' + Html.escape(source) + '</span>'
            : '') +
          '<select class="omnia-translate-into" aria-label="Translate into" data-into="' +
            Html.escape(state.target) + '">' + options + '</select>' +
        '</div>'
      );
    }

    /**
     * @param {!Object} state
     * @return {string}
     * @private
     */
    static _body(state) {
      if (state.error) {
        // Omnia's own sentence, as it is: it names what only the user can fix.
        return (
          '<p class="omnia-translate-error">' + Html.escape(state.error) + '</p>' +
          '<div class="actions">' +
            '<button type="button" class="action" data-retry="1">Try again</button>' +
          '</div>'
        );
      }
      if (!state.translation) {
        return (
          '<p class="omnia-translate-pending">Translating…' +
            '<span class="spin" aria-hidden="true"></span></p>'
        );
      }
      // dir="auto": the browser reads the direction from the text itself.
      return (
        '<div class="omnia-translate-text" dir="auto">' +
          Html.escape(state.translation) + '</div>' +
        '<div class="actions">' +
          '<button type="button" class="action" data-copy="1">Copy</button>' +
        '</div>'
      );
    }
  }

  ns.TranslateRenderer = TranslateRenderer;
})(typeof self !== 'undefined' ? self : this);
