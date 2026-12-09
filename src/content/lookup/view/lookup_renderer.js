/**
 * @fileoverview Omnia Web Clipper - the lookup panel's markup (pure).
 *
 * A string of markup with NO handlers on it. The lookup panel binds every control afterwards by
 * its data attribute, which is also why each one carries a distinct attribute rather than a
 * class: a class is styling, and styling changes. So nothing here can smuggle in an inline
 * `on*` a page's CSP would refuse -- and every branch of it is checkable without a browser.
 *
 * Loaded as a content script after html.js. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {Html} = ns;

  // Card-state pill colours, matching the desktop clipper's panel.
  const STATE_COLORS = {
    new: '#3b82f6',
    learning: '#f59e0b',
    relearning: '#ef4444',
    review: '#22a06b',
  };

  /** Draws the lookup panel's states from a LookupPanelModel. */
  class LookupRenderer {
    /** @return {!Object<string, string>} The card-state pill colours. */
    static get STATE_COLORS() {
      return STATE_COLORS;
    }

    /**
     * The panel's "looking it up" state.
     * @param {string} word The word being looked up.
     * @return {string} The panel's inner HTML.
     */
    static loading(word) {
      return (
        '<div class="hdr"><div class="word">' +
        Html.escape(word) +
        '</div></div>\n      <div class="muted">Searching your collection…</div>'
      );
    }

    /**
     * A titled message (error / unavailable).
     * @param {string} title The heading.
     * @param {string} detail The explanation.
     * @return {string} The panel's inner HTML.
     */
    static message(title, detail) {
      return (
        '<div class="hdr"><div class="word">' +
        Html.escape(title) +
        '</div></div>\n      <div class="muted">' +
        Html.escape(detail) +
        '</div>'
      );
    }

    /**
     * One field: its name, its generate button, its value, and anything Omnia said about it.
     * @param {!Object} field One entry of the model's `fields`.
     * @return {string} The field card's HTML.
     */
    static field(field) {
      // The button is on EVERY field, generatable or not. One that cannot generate keeps its
      // tooltip and its click -- both of which say why -- because "why is this still empty?" is
      // exactly the question an inert control is there to answer.
      // Omnia's Regenerate switch for this clipper is off: no button at all.
      const button = field.showGenerate === false
        ? ''
        : field.busy
        ? '<span class="gen" title="Generating…"><span class="spin"></span></span>'
        : '<button class="gen' +
          (field.canGenerate ? '' : ' inert') +
          '" data-omnia-generate="' +
          Html.escape(field.name) +
          '" title="' +
          Html.escape(field.title) +
          '" aria-label="Generate ' +
          Html.escape(field.name) +
          '">⟳</button>';
      const head =
        '<div class="fhead"><div class="fname">' +
        Html.escape(field.name) +
        '</div>' +
        button +
        '</div>';

      const parts = [];
      if (field.text) {
        parts.push(
          '<div class="fval">' + Html.escape(field.text).replace(/\n/g, '<br>') + '</div>'
        );
      }
      // Media-only fields (Image, Word (audio)) carry no text. Dropping them left the web panel
      // showing strictly less than the desktop one for the SAME note, which is confusing rather
      // than tidy -- they become buttons instead.
      const media = field.audio
        .map(function (name) {
          return (
            '<button class="media" data-omnia-audio="' + Html.escape(name) + '">▶ Play</button>'
          );
        })
        .concat(
          field.images.map(function (name) {
            return (
              '<button class="media" data-omnia-image="' +
              Html.escape(name) +
              '">🖼 Show image</button>'
            );
          })
        )
        .join('');
      if (media) {
        parts.push('<div class="fval media-row">' + media + '</div>');
      }
      if (!parts.length) {
        parts.push('<div class="fval placeholder">— empty —</div>');
      }
      const note = field.note ? '<div class="fnote">' + Html.escape(field.note) + '</div>' : '';
      return (
        '<div class="field' +
        (field.empty ? ' empty' : '') +
        '">' +
        head +
        parts.join('') +
        note +
        '</div>'
      );
    }

    /**
     * The whole panel: the shown note, or a clear "not in your collection" state.
     * @param {!Object} model The model from {@link LookupPanelModel.build}.
     * @return {string} The panel's inner HTML.
     */
    static panel(model) {
      const error = model.error
        ? '<div class="fnote panel-note">' + Html.escape(model.error) + '</div>'
        : '';

      if (!model.found) {
        // The obvious next action for a word Anki does not have is to add it -- the same offer
        // the desktop clipper's not-found state makes.
        const add = model.canAdd
          ? '<div class="actions"><button class="action" data-omnia-add="1">' +
            'Add to Anki</button></div>'
          : '';
        return (
          '<div class="hdr"><div class="word">' +
          Html.escape(model.word) +
          '</div></div>\n      <div class="muted">No card for this word in your collection yet.' +
          '</div>' +
          error +
          add
        );
      }

      // One button per matched note. It replaces the old "+N more note(s)" line, which named a
      // number and then gave you no way to see any of them.
      const switcher = model.switcher.length
        ? '<div class="switcher">' +
          model.switcher
            .map(function (seg) {
              return (
                '<button class="seg' +
                (seg.active ? ' active' : '') +
                '" data-omnia-switch="' +
                seg.index +
                '" title="' +
                Html.escape(seg.title) +
                '">' +
                Html.escape(seg.label) +
                '</button>'
              );
            })
            .join('') +
          '</div>'
        : '';
      const generateAll = model.showRegenerate === false ? '' :
        '<button class="genall' +
        (model.generateAll.enabled ? '' : ' inert') +
        '" data-omnia-generate-all="1" title="' +
        Html.escape(model.generateAll.title) +
        '">' +
        (model.generateAll.busy ? '<span class="spin"></span> Generating…' : '✨ Generate all') +
        '</button>';
      // A "Generate all" answer can name a field this panel does not show (a lookup caps its
      // field list), so those messages get a line of their own rather than being dropped.
      const extras = model.extraNotes
        .map(function (entry) {
          return (
            '<div class="fnote panel-note">' +
            Html.escape(entry.field) +
            ': ' +
            Html.escape(entry.note) +
            '</div>'
          );
        })
        .join('');

      // Only for a note that HAS an id. "Open in Anki" reveals it by `nid:<id>`, so without one
      // the button can only ask Anki for `nid:NaN` -- a control that is guaranteed to fail is
      // worse than an absent one, because failing is all it teaches.
      const open = model.noteId
        ? '<div class="actions"><button class="action" data-omnia-open="' +
          Html.escape(model.noteId) +
          '">Open in Anki</button></div>'
        : '';

      return (
        '<div class="hdr">\n        <div class="word">' +
        Html.escape(model.title) +
        '</div>\n        <div class="pill" style="background:' +
        (STATE_COLORS[model.state] || STATE_COLORS.review) +
        '">' +
        Html.escape(model.state) +
        '</div>\n      </div>\n      <div class="muted">' +
        Html.escape(model.meta) +
        '</div>' +
        switcher +
        (generateAll ? '<div class="toolbar">' + generateAll + '</div>' : '') +
        '<div class="fields">' +
        model.fields.map(LookupRenderer.field).join('') +
        '</div>' +
        extras +
        error +
        open
      );
    }
  }

  ns.LookupRenderer = LookupRenderer;
})(typeof self !== 'undefined' ? self : this);
