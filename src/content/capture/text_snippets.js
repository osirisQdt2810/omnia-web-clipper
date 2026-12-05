/**
 * @fileoverview Omnia Web Clipper - the text arithmetic behind a capture (pure).
 *
 * No DOM, no chrome.*. Loaded as a content script before capture_builder.js. Attaches its class
 * to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /** Whitespace, clipping, and finding the sentence a selection sits in. */
  class TextSnippets {
    /**
     * Collapse runs of whitespace/newlines into single spaces and trim.
     * @param {string} text The raw text.
     * @return {string} The normalised text.
     */
    static collapseWhitespace(text) {
      return (text || '').replace(/\s+/g, ' ').trim();
    }

    /**
     * Truncate to a max length on a word boundary, adding an ellipsis.
     * @param {string} text The text to clip.
     * @param {number} maxChars The maximum length.
     * @return {string} The clipped text.
     */
    static clip(text, maxChars) {
      if (text.length <= maxChars) {
        return text;
      }
      const cut = text.slice(0, maxChars);
      const lastSpace = cut.lastIndexOf(' ');
      return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut) + '…';
    }

    /**
     * Merge the exact sentence and the surrounding context into one snippet, sentence first for
     * emphasis. Falls back to whichever exists; avoids duplicating the sentence when it already
     * equals the context.
     * @param {string} sentence The exact containing sentence.
     * @param {string} context The surrounding paragraph/block.
     * @return {string} The combined snippet.
     */
    static combineContext(sentence, context) {
      if (sentence && context && sentence !== context) {
        return sentence + '\n\n' + context;
      }
      return context || sentence || '';
    }

    /**
     * Find the sentence inside `blockText` that contains `needle`.
     * Splits on sentence boundaries (., !, ?, and common CJK terminators).
     * Falls back to a windowed slice around the needle, then to the needle itself.
     * @param {string} blockText The containing block's text.
     * @param {string} needle The selected text to locate.
     * @return {string} The best-effort containing sentence.
     */
    static extractSentence(blockText, needle) {
      if (!blockText) {
        return '';
      }
      const idx = blockText.indexOf(needle);
      if (idx === -1) {
        // Selection text was normalised differently from the block; window around
        // a best-effort midpoint instead of failing outright.
        return TextSnippets._windowAround(
          blockText, Math.floor(blockText.length / 2), needle.length
        );
      }

      // Sentence terminators followed by whitespace/quote/closing bracket.
      const boundary = /[.!?。！？]+["'”’\)\]]?\s+/g;
      let match;
      let sentenceStart = 0;
      let sentenceEnd = blockText.length;

      // Find the boundary immediately before the needle (sentence start) ...
      while ((match = boundary.exec(blockText)) !== null) {
        const boundaryEnd = match.index + match[0].length;
        if (boundaryEnd <= idx) {
          sentenceStart = boundaryEnd;
        } else {
          // ... and the first boundary at/after the needle (sentence end).
          sentenceEnd = boundaryEnd;
          break;
        }
      }

      return TextSnippets.collapseWhitespace(blockText.slice(sentenceStart, sentenceEnd));
    }

    /**
     * Fallback: a character window centred on `center` widened by the selection.
     * @param {string} text The block text.
     * @param {number} center The midpoint to window around.
     * @param {number} selLen The selection length, used to widen the window.
     * @return {string} The windowed, whitespace-collapsed text.
     * @private
     */
    static _windowAround(text, center, selLen) {
      const half = Math.max(120, selLen + 80);
      const from = Math.max(0, center - half);
      const to = Math.min(text.length, center + half);
      return TextSnippets.collapseWhitespace(text.slice(from, to));
    }
  }

  ns.TextSnippets = TextSnippets;
})(typeof self !== 'undefined' ? self : this);
