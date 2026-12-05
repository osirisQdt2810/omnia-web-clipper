/**
 * @fileoverview Omnia Web Clipper - the lookup panel's ▶ Play and 🖼 Show image buttons.
 *
 * Loaded as a content script after the other media modules. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {MediaTypes} = ns;

  /** What pressing a media button does, and what the button says about it. */
  class MediaButtons {
    /**
     * @param {!MediaFetcher} fetcher Where the bytes come from.
     * @param {!AudioPlayer} player What plays a clip.
     */
    constructor(fetcher, player) {
      this._fetcher = fetcher;
      this._player = player;
    }

    /**
     * Play a note's audio clip in place.
     * @param {!Element} button The ▶ Play button.
     * @param {string} filename The clip's name in the collection.
     */
    async play(button, filename) {
      MediaButtons._rememberLabel(button);
      button.disabled = true;
      button.textContent = '…';
      const media = await this._fetcher.get(filename);
      if (!media.bytes) {
        MediaButtons._failed(button, media.error);
        return;
      }
      try {
        await this._player.playThroughWebAudio(media.bytes);
      } catch (err) {
        if (!(await this._player.playThroughElement(media.bytes, MediaTypes.of(filename)))) {
          MediaButtons._failed(button, 'This page would not play the clip (' + err + ').');
          return;
        }
      }
      MediaButtons._ready(button);
    }

    /**
     * Replace the button with the fetched image.
     * @param {!Element} button The 🖼 Show image button.
     * @param {string} filename The image's name in the collection.
     */
    async showImage(button, filename) {
      MediaButtons._rememberLabel(button);
      button.disabled = true;
      button.textContent = 'Loading…';
      const media = await this._fetcher.get(filename);
      if (!media.bytes) {
        MediaButtons._failed(button, media.error);
        return;
      }
      const img = document.createElement('img');
      img.className = 'media-img';
      // Swapped in only once it has LOADED. Replacing the button first left a broken-image box
      // with nothing to click and no reason given when the page's policy refused the blob.
      img.addEventListener('load', () => {
        URL.revokeObjectURL(img.src);
        button.replaceWith(img);
      });
      img.addEventListener('error', () => {
        URL.revokeObjectURL(img.src);
        MediaButtons._failed(button, "This page's security policy blocked the image.");
      });
      const type = MediaTypes.of(filename);
      img.src = URL.createObjectURL(new Blob([media.bytes], type ? {type: type} : undefined));
    }

    /**
     * Mark a media button as failed, saying why in its tooltip and in the console.
     *
     * The button stays LIVE: the usual cause is Anki being closed, and the fix is to open it and
     * press again. That is also why the label it started with is stashed first — restoring
     * whatever the button said at the top of the retry would restore "unavailable", so a control
     * that now works would go on claiming to be broken for the life of the panel.
     *
     * @param {!Element} button The button.
     * @param {string} reason One sentence.
     * @private
     */
    static _failed(button, reason) {
      MediaButtons._rememberLabel(button);
      button.textContent = 'unavailable';
      button.title = reason;
      button.disabled = false;
      console.warn('Omnia clipper: ' + reason);
    }

    /**
     * Stash a media button's own label, once, before anything overwrites it.
     * @param {!Element} button The button.
     * @private
     */
    static _rememberLabel(button) {
      if (button.dataset.omniaLabel === undefined) {
        button.dataset.omniaLabel = button.textContent;
      }
    }

    /**
     * Put a media button back the way it was rendered, failure tooltip and all.
     * @param {!Element} button The button.
     * @private
     */
    static _ready(button) {
      button.textContent = button.dataset.omniaLabel;
      button.title = '';
      button.disabled = false;
    }
  }

  ns.MediaButtons = MediaButtons;
})(typeof self !== 'undefined' ? self : this);
