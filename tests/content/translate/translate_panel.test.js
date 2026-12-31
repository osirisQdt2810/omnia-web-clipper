/**
 * @fileoverview Translate, from the pill to the panel, against a fake DOM and a fake `chrome`.
 *
 * The real content script runs, every file the manifest lists (tests/support/fake_page.js).
 * Plain Node with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {
  TOOLTIP_ID,
  pending,
  answer,
  loseAnswer,
  loadContentScript,
  settle,
  run,
} = require('../../support/fake_page');

const HOST_ID = 'omnia-clipper-translate-panel';
const ON = {lookup: true, add_note: true, regenerate: true, fix_phrase: true, translate: true};

/** The panel's shadow root, or null. */
function panel(page) {
  const host = page.document.getElementById(HOST_ID);
  return host ? host.shadowRoot : null;
}

/** The panel's markup without its stylesheet. */
function body(page) {
  return panel(page).innerHTML.replace(/<style>[\s\S]*<\/style>/, '');
}

/** The one control of the panel carrying `attribute`. */
function control(page, attribute) {
  const found = panel(page).bound.filter((element) => element.attribute === attribute)[0];
  assert.ok(found, 'the panel has no ' + attribute);
  return found;
}

/** Pick another language in the panel. */
function pick(page, language) {
  const picker = control(page, 'data-into');
  picker.value = language;
  picker.fire('change');
}

/** The pill's translate button, or undefined. */
function button(page) {
  const pill = page.document.getElementById(TOOLTIP_ID);
  return pill ? pill.children.filter((each) => /^Translate/.test(each.title))[0] : undefined;
}

/** A page with a selection, its pill up, and Omnia's switches answered. */
async function select(features, stored) {
  const page = loadContentScript(undefined, stored);
  answer(page.chrome, pending(page.chrome, 'omnia-features'), {ok: true, features: features});
  page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
  await settle();
  return page;
}

/** The same, with the translate button pressed. */
async function open(stored) {
  const page = await select(ON, stored);
  button(page).fire('mousedown');
  return page;
}

/** Answer the unanswered request for `target` with `translation`. */
function translated(page, target, translation) {
  const entry = page.chrome.sent.filter((each) => !each.answered &&
    each.message.type === 'omnia-translate' && each.message.target === target)[0];
  answer(page.chrome, entry, {
    ok: true, result: {text: 'run', translation: translation, target: target, source: 'English'},
  });
}

/** Run `work` with a clipboard that records, or refuses. */
async function withClipboard(writeText, work) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: {clipboard: {writeText: writeText}}, configurable: true,
  });
  try {
    await work();
  } finally {
    if (before) {
      Object.defineProperty(globalThis, 'navigator', before);
    } else {
      delete globalThis.navigator;
    }
  }
}

run({
  'the button is on the pill, last, only when Omnia says it can translate': async () => {
    const page = await select(ON);
    const pill = page.document.getElementById(TOOLTIP_ID);
    assert.strictEqual(pill.children.length, 4);
    assert.strictEqual(pill.children[3], button(page));
    assert.strictEqual(button(page).title, 'Translate this selection (Omnia)');

    assert.ok(!button(await select(Object.assign({}, ON, {translate: false}))));
    const older = Object.assign({}, ON);
    delete older.translate;
    assert.ok(!button(await select(older)), 'an older Omnia got a button it cannot answer');
    assert.ok(!button(await select(ON, {lookupEnabled: false})));
  },

  'pressing it asks the worker, in Vietnamese by default': async () => {
    const page = await open();
    assert.deepStrictEqual(pending(page.chrome, 'omnia-translate').message,
      {type: 'omnia-translate', text: 'run', target: 'Vietnamese', refresh: false});
    assert.ok(/Translating…/.test(body(page)));
  },

  'a stored language is used, even one that is not in the list': async () => {
    const page = await open({translateInto: 'Dutch'});
    assert.strictEqual(pending(page.chrome, 'omnia-translate').message.target, 'Dutch');
    assert.ok(/value="Dutch" selected/.test(body(page)));
  },

  'the selection is sent with its line breaks': async () => {
    const page = await select(ON);
    page.window.getSelection = () => ({
      rangeCount: 1, isCollapsed: false, toString: () => ' one\n\ntwo ',
      getRangeAt: () => ({commonAncestorContainer: page.document.body}),
    });
    page.document.fire('mouseup', {clientX: 40, clientY: 60, target: page.document.body});
    await settle();
    button(page).fire('mousedown');
    assert.strictEqual(pending(page.chrome, 'omnia-translate').message.text, 'one\n\ntwo');
  },

  'the answer replaces the spinner, as text': async () => {
    const page = await open();
    translated(page, 'Vietnamese', '<b>chạy</b>\nhai');
    assert.ok(body(page).includes('&lt;b&gt;chạy&lt;/b&gt;\nhai'));
    assert.ok(body(page).includes('from English'));
    assert.ok(!/Translating/.test(body(page)));
  },

  'another language translates the same text again; the setting is not touched': async () => {
    const page = await open();
    translated(page, 'Vietnamese', 'chạy');
    pick(page, 'French');
    const asked = pending(page.chrome, 'omnia-translate').message;
    assert.strictEqual(asked.target, 'French');
    assert.strictEqual(asked.text, 'run');
    assert.ok(/Translating…/.test(body(page)) && /value="French" selected/.test(body(page)));

    // The next panel is back on the setting.
    button(page).fire('mousedown');
    assert.ok(/value="Vietnamese" selected/.test(body(page)));
  },

  'a late answer loses to the language picked since': async () => {
    const page = await open();
    pick(page, 'French');
    translated(page, 'French', 'courir');
    translated(page, 'Vietnamese', 'chạy');
    assert.ok(body(page).includes('courir') && !body(page).includes('chạy'));
  },

  'an answer after the panel is closed does not bring it back': async () => {
    const page = await open();
    page.document.fire('keydown', {key: 'Escape'});
    translated(page, 'Vietnamese', 'chạy');
    assert.strictEqual(panel(page), null);
  },

  'an outside press closes it, a press inside does not': async () => {
    const page = await open();
    page.document.fire('mousedown', {target: page.document.getElementById(HOST_ID)});
    assert.ok(panel(page));
    page.document.fire('mousedown', {target: page.document.body});
    assert.strictEqual(panel(page), null);
  },

  'a failure shows the worker s sentence, and Try again asks the same thing': async () => {
    const page = await open();
    pick(page, 'Thai');
    const entry = page.chrome.sent[page.chrome.sent.length - 1];
    answer(page.chrome, entry, {ok: false, error: 'Translate is <off>.'});
    assert.ok(body(page).includes('Translate is &lt;off&gt;.'));

    control(page, 'data-retry').fire('click');
    const again = page.chrome.sent[page.chrome.sent.length - 1];
    assert.notStrictEqual(again, entry);
    assert.deepStrictEqual(again.message, entry.message);
    assert.ok(/Translating…/.test(body(page)));
  },

  'a lost worker is a sentence, not Chrome s text': async () => {
    const page = await open();
    loseAnswer(page.chrome, pending(page.chrome, 'omnia-translate'));
    assert.ok(/stopped waiting/.test(body(page)) && !/message port/.test(body(page)));
  },

  'an answer without a translation says so': async () => {
    const page = await open();
    translated(page, 'Vietnamese', '');
    assert.ok(/did not return a translation/.test(body(page)));
  },

  'Copy puts the plain translation on the clipboard and says so': async () => {
    const page = await open();
    translated(page, 'Vietnamese', 'a < b\nhai');
    const copied = [];
    await withClipboard(async (text) => { copied.push(text); }, async () => {
      control(page, 'data-copy').fire('click');
      await settle();
    });
    assert.deepStrictEqual(copied, ['a < b\nhai']);
    assert.strictEqual(control(page, 'data-copy').textContent, 'Copied');
  },

  'a refused clipboard does not claim it copied': async () => {
    const page = await open();
    translated(page, 'Vietnamese', 'chạy');
    await withClipboard(() => Promise.reject(new Error('denied')), async () => {
      control(page, 'data-copy').fire('click');
      await settle();
    });
    assert.ok(/^Press/.test(control(page, 'data-copy').textContent));
  },

  'a dead extension context takes the panel down': async () => {
    const page = await open();
    page.window.__omniaClipperTeardown();
    assert.strictEqual(panel(page), null);
  },
});
