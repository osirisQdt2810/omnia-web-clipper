/**
 * @fileoverview Omnia Web Clipper - what each matched note is generating (pure).
 *
 * No DOM, no chrome.*, no network. Loaded as a content script. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /**
   * The key a note is filed under. Object keys are strings, so a note id has to be one too --
   * otherwise 11 and '11' would be two different notes.
   * @param {(number|string)} noteId The note id.
   * @return {string} Its key.
   */
  function noteKey(noteId) {
    return String(noteId);
  }

  /**
   * What is generating for each note, and what Omnia last said about each one.
   *
   * Keyed by NOTE ID, exactly like the desktop clipper's ``RegenerationState``
   * (omnia_desktop_clipper/lookup/regeneration.py). A lookup can match several notes, the user
   * can step between them with the switcher while one is generating, and an answer that arrives
   * then belongs to the note it NAMED -- not to whatever happens to be on screen.
   *
   * One `busy` marker and one `notes` map for "the panel" got both halves of that wrong.
   * Switching notes cleared the in-flight marker, so a second request could go out while the
   * first was still running and the same generation was paid for twice; and the first note's
   * per-field reasons ("needs Definition") were printed under the second note's fields.
   */
  class RegenerationState {
    constructor() {
      /** @private {!Object<string, {all: boolean, fields: !Object<string, boolean>}>} */
      this._running = {};
      /** @private {!Object<string, !Object<string, string>>} */
      this._messages = {};
      /** @private {!Object<string, string>} */
      this._errors = {};
    }

    /**
     * Whether a regenerate request may start for this note.
     *
     * Per NOTE, not per panel: two different notes may generate at the same time (separate
     * requests against separate notes, and the panel can only be made to send them by switching
     * between the two). What may not happen is a second run of the same field of the same note
     * -- that pays for one generation twice. A whole-note run waits for everything that note
     * already has out, which is what a spinning "Generate all" means.
     *
     * @param {(number|string)} noteId The note the request is about.
     * @param {?Array<string>} fields The fields it asks for, or null for the whole note.
     * @return {boolean} Whether it may be sent.
     */
    canStart(noteId, fields) {
      const run = this._running[noteKey(noteId)];
      if (!run) {
        return true;
      }
      if (run.all) {
        return false;
      }
      const names = fields || [];
      if (!names.length) {
        return !Object.keys(run.fields).length;
      }
      return names.every(function (name) {
        return !run.fields[name];
      });
    }

    /**
     * Mark a request as running.
     *
     * Whatever Omnia said about those fields goes with it: the question is being asked again,
     * and leaving "needs Definition" under a spinner claims an answer that no longer applies.
     *
     * @param {(number|string)} noteId The note the request is about.
     * @param {?Array<string>} fields The fields it asks for, or null for the whole note.
     */
    start(noteId, fields) {
      const id = noteKey(noteId);
      const run = this._running[id] || (this._running[id] = {all: false, fields: {}});
      const names = fields || [];
      if (!names.length) {
        run.all = true;
        this._messages[id] = {};
      } else {
        const messages = this._messagesFor(noteId);
        names.forEach(function (name) {
          run.fields[name] = true;
          delete messages[name];
        });
      }
      delete this._errors[id];
    }

    /**
     * Record an answer and stop the spinners it settles.
     *
     * @param {(number|string)} noteId The note the answer is about.
     * @param {?Array<string>} fields The fields that were asked for (null = the whole note).
     * @param {?Object<string, string>} notes The per-field messages the answer carried.
     */
    settle(noteId, fields, notes) {
      const messages = this._messagesFor(noteId);
      const carried = notes || {};
      Object.keys(carried).forEach(function (name) {
        messages[name] = carried[name];
      });
      this._stop(noteId, fields);
    }

    /**
     * Record that a request never ran, where the user is looking for the reason.
     *
     * On the fields it asked for, or on the panel when it asked for the whole note -- the same
     * split the panel makes when it draws them.
     *
     * @param {(number|string)} noteId The note the request was about.
     * @param {?Array<string>} fields The fields it asked for (null = the whole note).
     * @param {string} message What went wrong.
     */
    fail(noteId, fields, message) {
      const names = fields || [];
      if (names.length) {
        const messages = this._messagesFor(noteId);
        names.forEach(function (name) {
          messages[name] = message;
        });
      } else {
        this._errors[noteKey(noteId)] = message;
      }
      this._stop(noteId, fields);
    }

    /**
     * Say something about one field of one note -- an inert button explaining itself.
     * @param {(number|string)} noteId The note.
     * @param {string} name The field.
     * @param {string} message What to show under it.
     */
    setMessage(noteId, name, message) {
      this._messagesFor(noteId)[name] = message;
    }

    /**
     * Say something about a note as a whole -- an inert "Generate all" explaining itself.
     * @param {(number|string)} noteId The note.
     * @param {string} message What to show on the panel.
     */
    setError(noteId, message) {
      this._errors[noteKey(noteId)] = message;
    }

    /**
     * What {@link LookupPanelModel.build}'s `busy` option should be for this note.
     * @param {(number|string)} noteId The note.
     * @return {(string|!Array<string>)} 'all' for a whole-note run, else the running fields.
     */
    busy(noteId) {
      const run = this._running[noteKey(noteId)];
      if (!run) {
        return [];
      }
      return run.all ? 'all' : Object.keys(run.fields);
    }

    /**
     * The per-field messages for this note.
     * @param {(number|string)} noteId The note.
     * @return {!Object<string, string>} A copy -- the model is a reader, not an owner.
     */
    messages(noteId) {
      return Object.assign({}, this._messages[noteKey(noteId)]);
    }

    /**
     * The panel-wide message for this note.
     * @param {(number|string)} noteId The note.
     * @return {string} The message, or '' when it has none.
     */
    error(noteId) {
      return this._errors[noteKey(noteId)] || '';
    }

    /**
     * The message map for a note, created on demand.
     * @param {(number|string)} noteId The note.
     * @return {!Object<string, string>} The live map.
     * @private
     */
    _messagesFor(noteId) {
      const id = noteKey(noteId);
      if (!this._messages[id]) {
        this._messages[id] = {};
      }
      return this._messages[id];
    }

    /**
     * Drop the running marks a settled request held.
     *
     * A whole-note request asked for everything, so it settles everything that note has out --
     * that is what stops the third field of a "Generate all" spinning when the answer named
     * only two. A single-field request settles only itself, so one answer can never stop a
     * spinner over a field a different request is still generating.
     *
     * @param {(number|string)} noteId The note.
     * @param {?Array<string>} fields The fields the request asked for (null = the whole note).
     * @private
     */
    _stop(noteId, fields) {
      const id = noteKey(noteId);
      const run = this._running[id];
      if (!run) {
        return;
      }
      const names = fields || [];
      if (!names.length) {
        delete this._running[id];
        return;
      }
      names.forEach(function (name) {
        delete run.fields[name];
      });
      if (!run.all && !Object.keys(run.fields).length) {
        delete this._running[id];
      }
    }
  }

  ns.RegenerationState = RegenerationState;
})(typeof self !== 'undefined' ? self : this);
