/**
 * @fileoverview The shape of src/: small folders by responsibility, and every file wired in.
 *
 * There is no bundler. The extension is classic scripts, listed by hand in three places: the
 * manifest's content_scripts, the worker's importScripts, and each page's <script> tags. A file
 * that is moved but not re-listed is not a syntax error and not a failing unit test -- it is a
 * feature that silently stops loading. These checks are what catches that, along with the
 * folder-size rule the README's "Code layout" section states.
 *
 * Plain Node with `assert`, like the rest of tests/.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const TESTS = __dirname;
const MAX_FILES_PER_FOLDER = 7;
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

/** Every folder under (and including) `dir`. */
function folders(dir) {
  return [dir].concat(
    fs.readdirSync(dir, {withFileTypes: true})
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => folders(path.join(dir, entry.name)))
  );
}

/** The files directly inside `dir`, OS cruft aside. */
function filesIn(dir) {
  return fs.readdirSync(dir, {withFileTypes: true})
    .filter((entry) => entry.isFile() && entry.name !== '.DS_Store')
    .map((entry) => entry.name);
}

/** Every file under `dir` with the given suffix, relative to `base`, POSIX separators. */
function filesUnder(dir, suffix, base) {
  return folders(dir).flatMap((folder) =>
    filesIn(folder)
      .filter((name) => name.endsWith(suffix))
      .map((name) => path.relative(base, path.join(folder, name)).split(path.sep).join('/'))
  );
}

/** The script paths a page loads, relative to src/ (the page sits in src/). */
function pageScripts(page) {
  const html = fs.readFileSync(path.join(SRC, page), 'utf8');
  return Array.from(html.matchAll(/<script src="([^"]+)"><\/script>/g), (m) => m[1]);
}

/** The worker's importScripts list, relative to src/ (they are relative to the worker). */
function workerImports() {
  const worker = MANIFEST.background.service_worker;
  const source = fs.readFileSync(path.join(ROOT, worker), 'utf8');
  const call = /importScripts\(([\s\S]*?)\);/.exec(source);
  assert.ok(call, worker + ' has no importScripts call');
  const dir = path.posix.dirname(worker);
  return Array.from(call[1].matchAll(/'([^']+)'/g), (m) =>
    path.posix.relative('src', path.posix.normalize(path.posix.join(dir, m[1])))
  );
}

const tests = {
  'no folder under src/ holds more than seven files': () => {
    const crowded = folders(SRC)
      .map((dir) => ({dir: path.relative(ROOT, dir) || '.', count: filesIn(dir).length}))
      .filter((entry) => entry.count > MAX_FILES_PER_FOLDER);
    assert.deepStrictEqual(
      crowded,
      [],
      'split these by responsibility before adding to them (README, "Code layout"): ' +
        crowded.map((entry) => entry.dir + ' has ' + entry.count).join(', ')
    );
  },

  'every file the manifest, the pages and the worker name exists': () => {
    const named = []
      .concat([MANIFEST.background.service_worker, MANIFEST.options_page,
        MANIFEST.action.default_popup])
      .concat((MANIFEST.content_scripts || []).flatMap((entry) => entry.js))
      .concat(pageScripts('options.html').map((src) => 'src/' + src))
      .concat(pageScripts('popup.html').map((src) => 'src/' + src))
      .concat(workerImports().map((src) => 'src/' + src));
    const missing = named.filter((file) => !fs.existsSync(path.join(ROOT, file)));
    assert.deepStrictEqual(missing, [], 'listed but not there: ' + missing.join(', '));
  },

  'the options page is where Omnia opens it': () => {
    // Omnia's installer opens chrome-extension://<id>/src/options.html?omnia-reload=1 by that
    // exact path; moving the page breaks its Reload button for every user.
    assert.strictEqual(MANIFEST.options_page, 'src/options.html');
  },

  'every background script is loaded by the worker': () => {
    const imported = workerImports();
    const worker = path.posix.relative('src', MANIFEST.background.service_worker);
    const orphans = filesUnder(path.join(SRC, 'background'), '.js', SRC)
      .filter((file) => file !== worker && imported.indexOf(file) === -1);
    assert.deepStrictEqual(orphans, [], 'never imported by the worker: ' + orphans.join(', '));
  },

  'every page script is loaded by its page': () => {
    const loaded = pageScripts('options.html').concat(pageScripts('popup.html'));
    const orphans = filesUnder(path.join(SRC, 'pages'), '.js', SRC)
      .filter((file) => loaded.indexOf(file) === -1);
    assert.deepStrictEqual(orphans, [], 'never loaded by a page: ' + orphans.join(', '));
  },

  'every content script is in the manifest, the entry point last': () => {
    const listed = MANIFEST.content_scripts[0].js.map((file) => path.posix.relative('src', file));
    const orphans = filesUnder(path.join(SRC, 'content'), '.js', SRC)
      .filter((file) => listed.indexOf(file) === -1);
    assert.deepStrictEqual(orphans, [], 'never injected into a page: ' + orphans.join(', '));
    assert.strictEqual(
      listed[listed.length - 1],
      'content/content_script.js',
      'the entry point builds the instance from every other file, so it must run last'
    );
  },

  'every shared script is loaded somewhere': () => {
    const loaded = workerImports()
      .concat(pageScripts('options.html'))
      .concat(pageScripts('popup.html'));
    const orphans = filesUnder(path.join(SRC, 'shared'), '.js', SRC)
      .filter((file) => loaded.indexOf(file) === -1);
    assert.deepStrictEqual(orphans, [], 'loaded by nothing: ' + orphans.join(', '));
  },

  'the test tree holds only test files, plus the fixtures in support/': () => {
    const strays = filesUnder(TESTS, '', TESTS)
      .filter((file) => !file.endsWith('.test.js') && !/^support\/[^/]+\.js$/.test(file));
    assert.deepStrictEqual(strays, [], 'not a test file: ' + strays.join(', '));
  },

  'tests mirror the source tree': () => {
    // tests/<path>/<name>.test.js tests src/<path>/<name>.js. A test of the whole layout is the
    // one exception.
    const unmatched = filesUnder(TESTS, '.test.js', TESTS)
      .filter((file) => file !== 'layout.test.js')
      .filter((file) => !fs.existsSync(path.join(SRC, file.replace(/\.test\.js$/, '.js'))));
    assert.deepStrictEqual(
      unmatched, [], 'no source file of the same path: ' + unmatched.join(', ')
    );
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
