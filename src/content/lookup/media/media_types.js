/**
 * @fileoverview Omnia Web Clipper - what a media file IS, by its extension (pure).
 *
 * Loaded as a content script. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /** What a media file IS, by extension, so a Blob handed to the page is typed. */
  const TYPES = {
    mp3: 'audio/mpeg',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/ogg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    mp4: 'audio/mp4',
    flac: 'audio/flac',
    webm: 'audio/webm',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    svg: 'image/svg+xml',
  };

  /** Maps a collection media file name to its MIME type. */
  class MediaTypes {
    /**
     * The MIME type for a media file name ("" when the extension is unknown).
     * @param {string} filename The media file name.
     * @return {string}
     */
    static of(filename) {
      const ext = String(filename || '')
        .split('.')
        .pop()
        .toLowerCase();
      return TYPES[ext] || '';
    }
  }

  ns.MediaTypes = MediaTypes;
})(typeof self !== 'undefined' ? self : this);
