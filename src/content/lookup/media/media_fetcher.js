/**
 * @fileoverview Omnia Web Clipper - fetches a media file's bytes through the worker.
 *
 * Loaded as a content script after extension_context.js. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {ExtensionContext} = ns;

  /**
   * Asks the worker for a file the lookup payload named. A lookup result names its media files
   * but cannot carry them; the panel asks for the bytes only when the user opens one.
   */
  class MediaFetcher {
    /**
     * A media file's bytes, through the background worker. (Not named `fetch`: the content
     * script makes no network request of its own, and a test holds it to that by name.)
     * @param {string} filename The media file name as stored in the collection.
     * @return {!Promise<{bytes: ?Uint8Array, error: string}>} The bytes, or why there are none.
     */
    get(filename) {
      return new Promise((resolve) => {
        const failed = (error) => resolve({bytes: null, error: error});
        try {
          chrome.runtime.sendMessage({type: 'omnia-media', filename: filename}, (response) => {
            if (chrome.runtime.lastError) {
              // NOT the reload sentence. A lastError in the CALLBACK means Chrome terminated the
              // idle worker while the request was in flight; the page is fine and pressing the
              // button again wakes it. Reloading would destroy the panel to fix nothing. The
              // synchronous catch below is the case where the context really is gone.
              failed('Omnia never answered — press it again.');
              return;
            }
            if (!response || !response.ok) {
              // The worker's own sentence — "Media file not found.", an AnkiConnect error —
              // rather than a silent null. A button that says only "unavailable" sends the user
              // looking for a problem it already knows the name of.
              failed((response && response.error) || 'Anki did not answer.');
              return;
            }
            try {
              const binary = atob(response.base64);
              const bytes = new Uint8Array(binary.length);
              for (let i = 0; i < binary.length; i += 1) {
                bytes[i] = binary.charCodeAt(i);
              }
              resolve({bytes: bytes, error: ''});
            } catch (_e) {
              failed('The file came back unreadable.');
            }
          });
        } catch (_e) {
          failed(ExtensionContext.RELOAD_MESSAGE);
        }
      });
    }
  }

  ns.MediaFetcher = MediaFetcher;
})(typeof self !== 'undefined' ? self : this);
