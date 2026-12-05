/**
 * @fileoverview /check payloads the correction view tests share, and a reader of rendered text.
 *
 * Not a test file (CI runs `*.test.js` only).
 */

'use strict';

/** A correction with two fixes, one of them a deletion. */
function correction(extra) {
  return Object.assign(
    {
      original: 'I have went to the store yesterday for buy milk.',
      rewritten: 'I went to the store yesterday to buy milk.',
      mode: 'written',
      already_good: false,
      changed: true,
      fixes: [
        {
          before: 'have went',
          after: 'went',
          why: 'The simple past is what a finished action at a stated time takes.',
          kind: 'grammar',
          is_deletion: false,
        },
        {
          before: 'for buy',
          after: 'to buy',
          why: '“For” does not introduce a purpose before a verb; “to” does.',
          kind: 'word choice',
          is_deletion: false,
        },
      ],
      highlight: [
        ['I ', false],
        ['went', true],
        [' to the store yesterday ', false],
        ['to buy', true],
        [' milk.', false],
      ],
    },
    extra || {}
  );
}

/** Strip tags, so a test can assert on what a READER sees rather than on markup. */
function text(html) {
  return html.replace(/<[^>]*>/g, '');
}

module.exports = {correction, text};
