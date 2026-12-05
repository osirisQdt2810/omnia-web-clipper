/**
 * @fileoverview Omnia Web Clipper - plays a clip's bytes inside the page.
 *
 * Loaded as a content script. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /**
   * Plays audio bytes, through Web Audio first and an `<audio>` element as the fallback.
   *
   * One AudioContext for every clip this content script plays. It outlives an individual panel
   * and is closed with the INSTANCE, at teardown: a page may only hold a handful, and one per
   * click runs out after a few plays.
   */
  class AudioPlayer {
    constructor() {
      /** @private {?AudioContext} */
      this._context = null;
    }

    /**
     * Play bytes through Web Audio.
     *
     * THE point of this path: nothing is loaded from a URL, so the page's
     * Content-Security-Policy has nothing to refuse. An `<audio>` element pointed at a `blob:`
     * URL is a resource load, and a site with `default-src 'self'` (most dictionaries, most news
     * sites) blocks it — the clip then fails with NotSupportedError and the panel said
     * "unavailable" for every sound on the page, which is exactly what was reported.
     * `decodeAudioData` takes the bytes we already hold.
     *
     * @param {!Uint8Array} bytes The clip.
     * @return {!Promise<void>} Resolves once playback has STARTED.
     */
    async playThroughWebAudio(bytes) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) {
        throw new Error('no Web Audio here');
      }
      if (!this._context) {
        this._context = new Ctx();
      }
      if (this._context.state === 'suspended') {
        // The click that got here is the activation; resume is what spends it.
        await this._context.resume();
      }
      const buffer = await this._context.decodeAudioData(bytes.buffer.slice(0));
      const source = this._context.createBufferSource();
      source.buffer = buffer;
      source.connect(this._context.destination);
      source.start();
    }

    /**
     * Play bytes through an `<audio>` element — the fallback, for what Web Audio cannot decode.
     * @param {!Uint8Array} bytes The clip.
     * @param {string} type Its MIME type, so the element is not left sniffing.
     * @return {!Promise<boolean>} Whether it started.
     */
    async playThroughElement(bytes, type) {
      let url = '';
      try {
        url = URL.createObjectURL(new Blob([bytes], type ? {type: type} : undefined));
        const audio = new window.Audio(url);
        // Free the object URL once the clip finishes; a panel left open all day must not leak.
        audio.addEventListener('ended', () => URL.revokeObjectURL(url));
        await audio.play();
        return true;
      } catch (_e) {
        // Including the case this whole path exists for: a page whose CSP refuses the blob. The
        // URL outlives the rejection, so one failed click would otherwise leak a clip.
        if (url) {
          URL.revokeObjectURL(url);
        }
        return false;
      }
    }

    /** Close the AudioContext, if one was opened. Called with the instance's teardown. */
    close() {
      if (this._context) {
        // A context that is already closed REJECTS rather than throwing, so this needs the
        // promise's own catch; a try/catch around it would not see it, and an unhandled
        // rejection in a teardown is a console error the user cannot act on.
        Promise.resolve(this._context.close()).catch(() => {});
        this._context = null;
      }
    }
  }

  ns.AudioPlayer = AudioPlayer;
})(typeof self !== 'undefined' ? self : this);
