/**
 * @fileoverview The translation panel's markup, state by state.
 *
 * Plain Node with `assert`, like the rest of tests/.
 */

'use strict';

const assert = require('assert');
const {loadScripts} = require('../../../support/classic_scripts');
const {run} = require('../../../support/fake_page');

const {TranslateRenderer} = loadScripts([
  'src/shared/translate_languages.js',
  'src/content/ui/html.js',
  'src/content/translate/view/translate_renderer.js',
]);

const HOSTILE = '<img src=x onerror="alert(1)">\'';

/** The panel in one state. */
function render(extra) {
  return TranslateRenderer.render(
    Object.assign({target: 'Vietnamese', setting: 'Vietnamese'}, extra)
  );
}

run({
  'waiting shows a spinner, and nothing to copy or retry': () => {
    const html = render();
    assert.ok(/Translating…/.test(html) && /class="spin"/.test(html));
    assert.ok(!/data-copy|data-retry/.test(html));
  },

  'an answer shows the text with its line breaks, its language and Copy': () => {
    const html = render({translation: 'một\nhai', source: 'English'});
    assert.ok(html.includes('>một\nhai</div>'), html);
    assert.ok(html.includes('from English'));
    assert.ok(/data-copy="1"/.test(html) && !/data-retry|Translating/.test(html));
  },

  'an unknown source language is left out': () => {
    assert.ok(!/omnia-translate-source/.test(render({translation: 'x', source: ''})));
    assert.ok(!/omnia-translate-source/.test(render({translation: 'x'})));
  },

  'a failure shows the sentence and Try again': () => {
    const html = render({error: 'Translate is off.'});
    assert.ok(html.includes('Translate is off.') && /data-retry="1"[^>]*>Try again</.test(html));
    assert.ok(!/data-copy|Translating/.test(html));
  },

  'the picker is on the language shown, and offers the 13': () => {
    const html = render({target: 'French'});
    assert.strictEqual(html.match(/<option /g).length, 13);
    assert.deepStrictEqual(html.match(/value="\w+" selected/g), ['value="French" selected']);
  },

  'a setting outside the list stays on offer after another is picked': () => {
    assert.ok(/value="Dutch" selected/.test(render({target: 'Dutch', setting: 'Dutch'})));
    assert.ok(/value="Dutch">/.test(render({target: 'French', setting: 'Dutch'})));
  },

  'everything from outside is text, never markup': () => {
    const html = render({translation: HOSTILE, source: HOSTILE, target: HOSTILE}) +
      render({error: HOSTILE, setting: HOSTILE});
    assert.ok(!html.includes('<img') && !html.includes('onerror="'), html);
    assert.ok(html.includes('&lt;img src=x onerror=&quot;'));
  },
});
