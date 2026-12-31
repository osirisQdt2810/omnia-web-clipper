/**
 * @fileoverview Omnia Web Clipper - answers the content script's runtime messages.
 *
 * Every request the page needs made happens HERE, not in the page: a page-context fetch to
 * 127.0.0.1 carries an Origin header, and the add-on refuses those by design wherever a request
 * spends the user's LLM credits or writes to their collection. The content script may only ASK.
 *
 * Loaded into the service worker after the clients it uses. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {AnkiConnectClient, OmniaClient, OmniaErrorMessages} = ns;

  // The lookup service's address when the settings carry none.
  const DEFAULT_LOOKUP_URL = OmniaClient.DEFAULT_URL;

  /**
   * One error, as the sentence the panel shows.
   * @param {*} err Whatever was thrown.
   * @return {string}
   */
  function messageOf(err) {
    return err && err.message ? err.message : String(err);
  }

  /** Dispatches each message type to the handler that answers it. */
  class MessageRouter {
    /**
     * @param {!SettingsStore} settings Where the settings are read from.
     * @param {!AnkiNoteWriter} writer What turns a capture into a note.
     * @param {!KeepAlive} keepAlive What keeps the worker up through a slow request.
     */
    constructor(settings, writer, keepAlive) {
      this._settings = settings;
      this._writer = writer;
      this._keepAlive = keepAlive;
      /** @private {!Object<string, function(!Object): !Promise<!Object>>} */
      this._handlers = {
        'omnia-media': (message) => this._media(message),
        'omnia-lookup': (message) => this._lookup(message),
        'omnia-features': () => this._features(),
        'omnia-generate': (message) => this._generate(message),
        'omnia-check': (message) => this._check(message),
        'omnia-save-check': (message) => this._saveCheck(message),
        'omnia-translate': (message) => this._translate(message),
        'omnia-gui-browse': (message) => this._guiBrowse(message),
        'omnia-capture': (message) => this._capture(message),
      };
    }

    /** Start answering runtime messages. */
    listen() {
      chrome.runtime.onMessage.addListener((message, _sender, sendResponse) =>
        this.route(message, sendResponse)
      );
    }

    /**
     * Route one message.
     * @param {*} message The runtime message.
     * @param {function(!Object)} sendResponse Chrome's reply callback.
     * @return {boolean} True to keep the channel open for the async reply.
     */
    route(message, sendResponse) {
      const handler = message && this._handlers[message.type];
      if (!handler) {
        return false;
      }
      handler(message).then(sendResponse);
      // Returning true keeps the message channel open for the async sendResponse.
      return true;
    }

    /**
     * The lookup service's base URL, from settings.
     * @return {!Promise<string>}
     * @private
     */
    async _lookupBase() {
      const settings = await this._settings.load();
      return settings.lookupUrl || DEFAULT_LOOKUP_URL;
    }

    /**
     * A lookup result names its media files but cannot carry them; the panel asks for the bytes
     * only when the user actually opens an image or plays a clip.
     * @private
     */
    async _media(message) {
      try {
        const settings = await this._settings.load();
        const data = await AnkiConnectClient.fromSettings(settings).call('retrieveMediaFile', {
          filename: message.filename,
        });
        // AnkiConnect answers base64, or `false` when the file is missing.
        return typeof data === 'string' && data
          ? {ok: true, base64: data}
          : {ok: false, error: 'Media file not found.'};
      } catch (err) {
        return {ok: false, error: messageOf(err)};
      }
    }

    /** @private */
    async _lookup(message) {
      try {
        const base = await this._lookupBase();
        return {ok: true, result: await new OmniaClient(base).lookup(message.word)};
      } catch (err) {
        // The real reason, not one guess printed for every cause. See
        // OmniaErrorMessages.lookup.
        const base = await this._lookupBase();
        return {ok: false, error: OmniaErrorMessages.lookup(err, base)};
      }
    }

    /**
     * Which of its buttons the clipper shows. A failure is an answer too (`ok: false`): the page
     * then shows every button, as it did before Omnia had the switches.
     * @private
     */
    async _features() {
      try {
        const client = new OmniaClient(await this._lookupBase());
        return {ok: true, features: await client.features()};
      } catch (err) {
        return {ok: false, error: messageOf(err)};
      }
    }

    /**
     * The panel's regenerate buttons. The error is already a sentence the user can act on
     * (OmniaErrorMessages.generate), so it is passed straight through.
     * @private
     */
    async _generate(message) {
      try {
        const client = new OmniaClient(await this._lookupBase());
        const result = await this._keepAlive.during(
          () => client.generate(message.noteId, message.fields)
        );
        return {ok: true, result: result};
      } catch (err) {
        return {ok: false, error: messageOf(err)};
      }
    }

    /**
     * The Correct button. Correcting a phrase spends the user's LLM credits and no web page may
     * spend them. The error is already a sentence the user can act on (OmniaErrorMessages.check).
     * @private
     */
    async _check(message) {
      try {
        const client = new OmniaClient(await this._lookupBase());
        const result = await this._keepAlive.during(
          () => client.check(message.text, message.mode, message.refresh)
        );
        return {ok: true, result: result};
      } catch (err) {
        return {ok: false, error: messageOf(err)};
      }
    }

    /**
     * Keeping a correction as a note: the strongest version of the usual reason, because this
     * one WRITES to the collection.
     * @private
     */
    async _saveCheck(message) {
      try {
        const client = new OmniaClient(await this._lookupBase());
        // No keep-alive: a save gives up after SAVE_TIMEOUT_MS (20 s), inside Chrome's 30 s.
        const result = await client.save(message.text, message.mode);
        return {ok: true, result: result};
      } catch (err) {
        return {ok: false, error: messageOf(err)};
      }
    }

    /**
     * The Translate button. Like the check, it spends the user's LLM credits, and the error is
     * already a sentence the user can act on (OmniaErrorMessages.translate).
     * @private
     */
    async _translate(message) {
      try {
        const client = new OmniaClient(await this._lookupBase());
        const result = await this._keepAlive.during(
          () => client.translate(message.text, message.target, message.refresh)
        );
        return {ok: true, result: result};
      } catch (err) {
        return {ok: false, error: messageOf(err)};
      }
    }

    /**
     * "Open in Anki": reveal the note in Anki's card browser. AnkiConnect's guiBrowse takes a
     * search string, and a note id search ("nid:123") is the only one that cannot match the
     * wrong note — a word search would land on whatever else contains that word.
     * @private
     */
    async _guiBrowse(message) {
      try {
        const settings = await this._settings.load();
        await AnkiConnectClient.fromSettings(settings).call('guiBrowse', {
          query: 'nid:' + Number(message.noteId),
        });
        return {ok: true};
      } catch (err) {
        return {ok: false, error: messageOf(err)};
      }
    }

    /** The "+" pill's capture. @private */
    async _capture(message) {
      try {
        const settings = await this._settings.load();
        if (!settings.enabled) {
          return {ok: false, error: 'Omnia Web Clipper is disabled. Enable it in options.'};
        }
        const noteId = await this._writer.add(message.payload, settings);
        return {ok: true, noteId: noteId};
      } catch (err) {
        return {ok: false, error: messageOf(err)};
      }
    }
  }

  ns.MessageRouter = MessageRouter;
})(typeof self !== 'undefined' ? self : this);
