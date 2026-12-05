/**
 * @fileoverview Reading a /check answer, with no browser.
 *
 * That the rewrite shown is always exactly the rewrite that arrived, and that a malformed or
 * skewed payload degrades instead of reaching the reader's clipboard. Plain Node with `assert`,
 * no framework; the classic scripts are evaluated as SOURCE (tests/support/classic_scripts.js).
 */

'use strict';

const assert = require('assert');
const {loadScripts, contentScripts} = require('../../../support/classic_scripts');
const {correction} = require('../../../support/correction_payloads');

// The view modules, in the manifest's order (each reads the ones before it at load).
const {Correction} = loadScripts(
  contentScripts((file) => file.indexOf('/correct/view/') !== -1 || /ui\/html\.js$/.test(file))
);

const tests = {
  'a mode nobody recognises falls back rather than lighting nothing': () => {
    assert.strictEqual(Correction.modeOf({mode: 'shouted'}), 'written');
    assert.strictEqual(Correction.modeOf({}), 'written');
    assert.strictEqual(Correction.modeOf(null), 'written');
    assert.strictEqual(Correction.modeOf({mode: 'spoken'}), 'spoken');
  },

  'the copy button hands over the sentence, not the marked-up one': () => {
    assert.strictEqual(
      Correction.copyText(correction()),
      'I went to the store yesterday to buy milk.'
    );
    assert.strictEqual(Correction.copyText({}), '');
    assert.strictEqual(Correction.copyText(null), '');
  },

  'runs that do not spell the rewrite are refused': () => {
    // The panel renders the RUNS and Copy hands over `rewritten`, so runs that disagree put
    // something on the clipboard other than the sentence on screen — to a user who by
    // definition did not proofread it. Better unmarked and honest than marked and wrong.
    //
    // The add-on computes the runs and guarantees they join back, which is why this is cheap:
    // it costs one comparison and closes a version skew. `check.py::_as_runs` in the desktop
    // clipper makes the same call, and the two must not diverge.
    const runs = Correction.runsOf({
      rewritten: 'I went to the shop.',
      highlight: [['something else entirely', true]],
    });

    assert.deepStrictEqual(runs, [['I went to the shop.', false]]);
  },

  'runs that do spell it are kept whole': () => {
    const runs = Correction.runsOf({
      rewritten: 'I went.',
      highlight: [['I ', false], ['went.', true]],
    });

    assert.deepStrictEqual(runs, [['I ', false], ['went.', true]]);
  },

  'a payload with no limit shows everything': () => {
    // An older add-on, or one that did not say. Showing all of them beats showing none.
    const payload = correction();
    delete payload.shown;

    assert.strictEqual(Correction.fixesOf(payload).length, 2);
    assert.strictEqual(Correction.hiddenCount(payload), 0);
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
