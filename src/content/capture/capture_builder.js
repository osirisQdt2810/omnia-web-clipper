/**
 * @fileoverview Omnia Web Clipper - turns the page's selection into a capture payload.
 *
 * A capture payload is:
 *   - selection: the selected text (a single word OR a multi-word phrase),
 *   - sentence:  the sentence that contains the selection,
 *   - context:   a larger snippet (the containing paragraph/block),
 *   - context_full: sentence + context combined,
 *   - pageTitle, url.
 *
 * Loaded as a content script after text_snippets.js. Attaches its class to the `OmniaClipper`
 * namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {TextSnippets} = ns;

  // Cap the context snippet so we never ship a whole article into a note field.
  const MAX_CONTEXT_CHARS = 600;
  const MAX_SENTENCE_CHARS = 400;

  // The block-level tags a "context" snippet may be taken from.
  const BLOCK_TAGS = new Set([
    'P', 'DIV', 'LI', 'TD', 'TH', 'BLOCKQUOTE', 'SECTION', 'ARTICLE',
    'PRE', 'DD', 'DT', 'FIGCAPTION', 'ASIDE', 'MAIN', 'BODY',
  ]);

  /** Reads the window's selection and the text around it. */
  class CaptureBuilder {
    /**
     * Build the capture payload from the current window selection.
     * @return {?Object} The capture payload, or null when there is no usable
     *     (non-whitespace) selection.
     */
    build() {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        return null;
      }
      const selectedText = TextSnippets.collapseWhitespace(selection.toString());
      if (!selectedText) {
        return null;
      }

      const range = selection.getRangeAt(0);
      const block = CaptureBuilder._nearestBlockElement(range.commonAncestorContainer);
      const blockText = block
        ? TextSnippets.collapseWhitespace(block.innerText || block.textContent || '')
        : '';

      const sentence = TextSnippets.clip(
        TextSnippets.extractSentence(blockText, selectedText) || selectedText,
        MAX_SENTENCE_CHARS,
      );
      const context = TextSnippets.clip(blockText || selectedText, MAX_CONTEXT_CHARS);

      return {
        selection: selectedText,
        // The same text with its line breaks, for Translate: paragraphs stay paragraphs.
        selectionLines: selection.toString().trim(),
        sentence: sentence,
        context: context,
        // Combined disambiguation input: the exact sentence first (precise usage), then the
        // surrounding paragraph — map THIS single key to one note field to give the generator
        // both without needing two fields. Deduped when the block is just the sentence.
        context_full: TextSnippets.combineContext(sentence, context),
        pageTitle: document.title || '',
        url: location.href,
      };
    }

    /**
     * Walk up from a DOM node to the nearest block-level element so the "context"
     * snippet is a meaningful paragraph rather than an inline fragment.
     * @param {?Node} node The starting node.
     * @return {!Element} The nearest block-level ancestor (or document.body).
     * @private
     */
    static _nearestBlockElement(node) {
      let el = node && node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      while (el && el !== document.body) {
        if (BLOCK_TAGS.has(el.tagName)) {
          return el;
        }
        el = el.parentElement;
      }
      return el || document.body;
    }
  }

  ns.CaptureBuilder = CaptureBuilder;
})(typeof self !== 'undefined' ? self : this);
