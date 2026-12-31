/**
 * @fileoverview Omnia Web Clipper - background service worker (MV3), the entry point.
 *
 * Two capture paths converge here:
 *   1. The double-click "+" pill in the content script sends an "omnia-capture" message with a
 *      full capture payload (MessageRouter).
 *   2. The right-click context menu fires onClicked; we take info.selectionText and ask the
 *      content script for the surrounding sentence/context, then run the SAME addNote flow
 *      (ContextMenu).
 *
 * It also proxies every request the page's panels need made (lookup, regenerate, correct, save,
 * translate, media, "Open in Anki"), and finishes Omnia's reload handshake.
 *
 * A classic service worker: the collaborators are classic scripts, loaded below with
 * importScripts (paths relative to THIS file), each attaching its class to the one global
 * `OmniaClipper` namespace. A file must come after the ones it reads at load.
 */

importScripts(
  '../shared/settings_store.js',
  '../shared/anki_connect_client.js',
  '../shared/reload_handshake.js',
  'keep_alive.js',
  'omnia/omnia_endpoints.js',
  'omnia/omnia_error_messages.js',
  'omnia/omnia_client.js',
  'capture/anki_note_writer.js',
  'capture/context_menu.js',
  'lifecycle/content_script_injector.js',
  'lifecycle/legacy_token_cleanup.js',
  'lifecycle/reload_resume.js',
  'message_router.js'
);

(function (ns) {
  'use strict';

  const settings = new ns.SettingsStore();
  const writer = new ns.AnkiNoteWriter();
  const menu = new ns.ContextMenu(settings, writer);
  const injector = new ns.ContentScriptInjector();

  /** Re-create what an install, update, start or reload leaves torn down. Idempotent. */
  function restore() {
    menu.register();
    injector.reinject();
  }

  chrome.runtime.onInstalled.addListener(() => {
    restore();
    new ns.LegacyTokenCleanup().run();
  });

  // The service worker may restart between events; re-assert the menu on startup.
  if (chrome.runtime.onStartup) {
    chrome.runtime.onStartup.addListener(restore);
  }

  menu.listen();
  new ns.MessageRouter(settings, writer, new ns.KeepAlive()).listen();

  // Neither onInstalled nor onStartup fires for a plain reload, which is why this runs at top
  // level, on every worker start (see ReloadResume).
  new ns.ReloadResume(new ns.ReloadHandshake(), restore).run();
})(self.OmniaClipper);
