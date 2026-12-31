/**
 * @fileoverview The options page's "Translate into" setting: what it shows, what it saves.
 *
 * The real page scripts run, in options.html's order, against the smallest document that holds
 * the form. Plain Node with `assert`, like the rest of tests/.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {run} = require('../../support/fake_page');

const SRC = path.join(__dirname, '..', '..', '..', 'src');

/** One form control: a value, options, attributes and listeners. */
function makeControl() {
  const listeners = {};
  const attributes = {};
  return {
    value: '', checked: false, style: {}, className: '', options: [],
    set textContent(_text) { this.options = []; },
    appendChild(option) { this.options.push(option.value); },
    setAttribute(name, value) { attributes[name] = String(value); },
    getAttribute(name) { return attributes[name]; },
    addEventListener(type, handler) { listeners[type] = handler; },
    fire(type) { return listeners[type](); },
  };
}

/** Load the options page over what the settings hold. */
async function openOptions(stored) {
  const controls = {};
  const saved = {};
  let ready = null;
  const html = fs.readFileSync(path.join(SRC, 'options.html'), 'utf8');
  const sandbox = {
    self: {},
    location: {search: ''},
    window: {location: {search: ''}},
    URLSearchParams,
    setTimeout: () => 0,
    fetch: async () => { throw new TypeError('Failed to fetch'); },
    document: {
      getElementById(id) {
        assert.ok(html.includes('id="' + id + '"'), 'options.html has no #' + id);
        return (controls[id] = controls[id] || makeControl());
      },
      createElement: () => ({value: '', textContent: ''}),
      addEventListener(_type, handler) { ready = handler; },
    },
    chrome: {
      runtime: {},
      storage: {
        sync: {
          get: (defaults, cb) => cb(Object.assign({}, defaults, stored)),
          set: (values, cb) => { Object.assign(saved, values); cb(); },
        },
        local: {get: (defaults, cb) => cb(defaults), set: (_values, cb) => cb()},
      },
    },
  };
  vm.createContext(sandbox);
  for (const [, src] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    vm.runInContext(fs.readFileSync(path.join(SRC, src), 'utf8'), sandbox);
  }
  ready();
  await new Promise((resolve) => setTimeout(resolve, 10));
  return {
    into: controls.translateInto,
    saved: saved,
    save: () => controls.saveBtn.fire('click'),
  };
}

run({
  'it starts on Vietnamese, with the 13 languages': async () => {
    const page = await openOptions({});
    assert.strictEqual(page.into.value, 'Vietnamese');
    assert.strictEqual(page.into.options.length, 13);
  },

  'a stored language outside the list is shown, and saving keeps it': async () => {
    const page = await openOptions({translateInto: 'Dutch'});
    assert.strictEqual(page.into.value, 'Dutch');
    assert.ok(page.into.options.includes('Dutch'));
    await page.save();
    assert.strictEqual(page.saved.translateInto, 'Dutch');
  },

  'the language picked is the one saved': async () => {
    const page = await openOptions({});
    page.into.value = 'Japanese';
    await page.save();
    assert.strictEqual(page.saved.translateInto, 'Japanese');
  },
});
