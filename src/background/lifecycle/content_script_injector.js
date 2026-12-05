/**
 * @fileoverview Omnia Web Clipper - re-injects the content scripts into already-open tabs.
 *
 * Loaded into the service worker. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /**
   * Puts the content scripts back into tabs that were open before an install, update or reload.
   *
   * Chrome does NOT auto-inject content scripts into existing tabs when the extension is
   * (re)loaded/updated — so without this, clicking "+" in an already-open tab silently fails
   * (its content script's extension context is dead) until the user refreshes that page.
   * executeScript is best-effort: it rejects on restricted pages (chrome://, the Web Store,
   * view-source, PDFs) which we simply ignore.
   */
  class ContentScriptInjector {
    /**
     * The content-script files, in the order the manifest lists them.
     *
     * Read from the manifest rather than copied here: the content script is a chain of classic
     * scripts, each attaching its class to the `OmniaClipper` namespace that the later ones read
     * at load, so the list and its ORDER have to be exactly the manifest's. A second copy is a
     * second list to forget when a file is added. executeScript resolves these from the
     * EXTENSION ROOT (unlike importScripts, which is worker-relative), and so does the manifest.
     *
     * @return {!Array<string>}
     */
    static files() {
      const scripts = chrome.runtime.getManifest().content_scripts || [];
      return scripts.length ? scripts[0].js.slice() : [];
    }

    /** Inject the content scripts into every open tab that will take them. */
    async reinject() {
      if (!chrome.scripting || !chrome.tabs) {
        return;
      }
      try {
        const files = ContentScriptInjector.files();
        const tabs = await chrome.tabs.query({});
        for (const tab of tabs) {
          if (!tab.id) {
            continue;
          }
          chrome.scripting
            .executeScript({target: {tabId: tab.id}, files: files})
            .catch(() => {});
        }
      } catch (_e) {
        // No scripting/tabs access or the query failed — nothing to re-inject.
      }
    }
  }

  ns.ContentScriptInjector = ContentScriptInjector;
})(typeof self !== 'undefined' ? self : this);
