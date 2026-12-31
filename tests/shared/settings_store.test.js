/**
 * @fileoverview The settings: what a read returns, and where a write goes.
 *
 * Plain Node with `assert`. SettingsStore is evaluated as SOURCE (a classic script) against a
 * `chrome.storage` stand-in that records every write.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', '..', 'src', 'shared', 'settings_store.js');

/**
 * Load SettingsStore against fake storage areas.
 * @param {!Object=} synced What chrome.storage.sync already holds.
 * @return {{SettingsStore: !Function, writes: !Array<!Object>}}
 */
function loadStore(synced) {
  const writes = [];
  const area = (name, backing) => ({
    get: (defaults, cb) => cb(Object.assign({}, defaults, backing)),
    set: (values, cb) => {
      writes.push({area: name, values: values});
      cb();
    },
  });
  const sandbox = {
    self: {},
    chrome: {storage: {sync: area('sync', synced || {}), local: area('local', {})}},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(FILE, 'utf8'), sandbox);
  return {SettingsStore: sandbox.self.OmniaClipper.SettingsStore, writes: writes};
}

const tests = {
  'an empty profile reads as the defaults': async () => {
    const {SettingsStore} = loadStore();
    const settings = await new SettingsStore().load();
    assert.strictEqual(settings.ankiConnectUrl, 'http://127.0.0.1:8765');
    assert.strictEqual(settings.lookupUrl, 'http://127.0.0.1:8766');
    assert.strictEqual(settings.enabled, true);
    assert.strictEqual(settings.translateInto, 'Vietnamese');
    assert.strictEqual(settings.fieldMap.selection, 'Front');
  },

  'a partial stored field map keeps the default keys': async () => {
    const {SettingsStore} = loadStore({fieldMap: {sentence: 'Sentence'}});
    const settings = await new SettingsStore().load();
    assert.strictEqual(settings.fieldMap.sentence, 'Sentence');
    assert.strictEqual(settings.fieldMap.selection, 'Front', 'a stored map replaced the default');
  },

  'every setting is synced, and an empty area is never written': async () => {
    // No setting is machine-local today (LOCAL_KEYS is empty, on purpose -- see the file), so
    // a write goes to sync alone; writing an empty patch to local is a pointless storage event.
    const {SettingsStore, writes} = loadStore();
    await new SettingsStore().save({enabled: false, deckName: 'D'});
    assert.strictEqual(writes.length, 1);
    assert.strictEqual(writes[0].area, 'sync');
    assert.deepStrictEqual(Object.keys(writes[0].values), ['enabled', 'deckName']);
    assert.strictEqual(SettingsStore.LOCAL_KEYS.length, 0);
    assert.strictEqual(SettingsStore.isLocalKey('enabled'), false);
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
