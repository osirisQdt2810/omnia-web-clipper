/**
 * @fileoverview Loads the extension's classic scripts into a test, the way a page would.
 *
 * Not a test file (CI runs `*.test.js` only). Every source file attaches its class to one
 * `OmniaClipper` namespace on `self`; this evaluates a list of them, in order, against one
 * `self` and hands back the namespace.
 *
 * Compiled into THIS realm (rather than a vm context) on purpose: a context gets its own
 * Array/Object prototypes, and `assert.deepStrictEqual` compares prototypes -- so every array a
 * module built would fail against a plain literal here for a reason that has nothing to do with
 * the code under test.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

/**
 * Evaluate the given files, in order, against one `self`.
 * @param {!Array<string>} files Paths relative to the repo root.
 * @return {!Object} The `OmniaClipper` namespace they attached to.
 */
function loadScripts(files) {
  const scope = {};
  files.forEach((file) => {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    vm.compileFunction(source, ['self'], {filename: file})(scope);
  });
  return scope.OmniaClipper;
}

/**
 * The manifest's content scripts that pass `keep`, in the manifest's order.
 * @param {function(string): boolean=} keep Which to keep (all when absent).
 * @return {!Array<string>} Paths relative to the repo root.
 */
function contentScripts(keep) {
  return MANIFEST.content_scripts[0].js.filter(keep || (() => true));
}

/**
 * Read a source file.
 * @param {string} file A path relative to the repo root.
 * @return {string}
 */
function readSource(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

module.exports = {loadScripts, contentScripts, readSource};
