/**
 * @fileoverview What the page says when the extension's own messaging fails, and when it dies.
 *
 * Chrome's "The message port closed before a response was received." means the worker ended
 * before it answered. A reader cannot act on that sentence, and for a request that WRITES the
 * usual advice is wrong: the note may already be saved. Plain Node with `assert`, no framework;
 * the classic script is evaluated as SOURCE (tests/support/classic_scripts.js).
 */

'use strict';

const assert = require('assert');
const {loadScripts, readSource} = require('../support/classic_scripts');

const {ExtensionContext} = loadScripts(['src/content/extension_context.js']);
const PORT_CLOSED = {message: 'The message port closed before a response was received.'};

const tests = {
  "the page never shows Chrome's raw port-closed text": () => {
    const text = ExtensionContext.failureText(PORT_CLOSED);
    assert.ok(!/message port/i.test(text), text);
    assert.ok(/try again/i.test(text), text);
    assert.strictEqual(ExtensionContext.failureText({message: 'Something else.'}),
      'Something else.');
    assert.strictEqual(ExtensionContext.failureText(null), '');
  },

  'a save that lost its answer is never told to try again': () => {
    // A closed port means the extension stopped listening, not that Omnia stopped: the note may
    // already be written, and pressing Save again would make one phrase two notes.
    const text = ExtensionContext.failureText(PORT_CLOSED, true);
    assert.ok(!/try again/i.test(text), text);
    assert.ok(/check the deck/i.test(text), text);
    assert.ok(
      /failureText\(failure, true\)/.test(readSource('src/content/correct/correct_panel.js')),
      'the save path must use the write variant'
    );
  },

  'a dead context is noticed once, and stays dead': () => {
    // chrome.* is read at call time, from the global the content script world provides.
    global.chrome = {runtime: {id: 'omnia-test-extension'}};
    try {
      const context = new ExtensionContext();
      assert.strictEqual(context.alive(), true);
      assert.strictEqual(context.markGone(), true, 'the first notice runs the teardown');
      assert.strictEqual(context.markGone(), false, 'a second notice must not run it again');
      assert.strictEqual(context.alive(), false, 'a context marked gone came back');
    } finally {
      delete global.chrome;
    }
  },
};

let failed = 0;
const names = Object.keys(tests);

(async function () {
  for (const name of names) {
    try {
      await tests[name]();
      console.log('  ok   ' + name);
    } catch (err) {
      failed += 1;
      console.error('  FAIL ' + name + '\n       ' + err.message);
    }
  }
  console.log(failed ? '\n' + failed + ' failing' : '\n' + names.length + ' passing');
  process.exit(failed ? 1 : 0);
})();
