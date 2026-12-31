/**
 * @fileoverview Omnia Web Clipper - the client of the Omnia add-on's loopback service.
 *
 * Every call happens in the SERVICE WORKER. The write ones have to: the add-on refuses any
 * /generate, /check, /check/save or /translate request a web page could have initiated, because
 * those spend the user's LLM credits or write to their collection. See README.
 *
 * Loaded into the service worker after omnia_endpoints.js and omnia_error_messages.js. Attaches
 * its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {OmniaEndpoints, OmniaErrorMessages} = ns;

  // How long one /generate may take. The same budget the desktop clipper gives it
  // (omnia_desktop_clipper/lookup/generate.py::_TIMEOUT_SECONDS) and generous on purpose: an
  // LLM field plus a TTS clip regularly takes half a minute, and a whole note asks for several
  // in one request. Being too patient costs a spinner; being too eager fails every request
  // while Omnia happily finishes the work. What is NOT acceptable is no limit at all — a fetch
  // nobody ever settles holds the service worker awake and the panel spinning for ever.
  const GENERATE_TIMEOUT_MS = 300000;

  // How long one /check may take. Shorter than /generate's five minutes, and deliberately: this
  // is ONE model call on a phrase the user is watching a spinner for. But not ninety seconds any
  // more — a self-hosted model that sleeps when idle takes 85-100 s just to wake, so the first
  // check after a pause was cut off a few seconds before its answer arrived. Three minutes covers
  // a wake-up plus the answer.
  const CHECK_TIMEOUT_MS = 180000;

  // How long one /translate may take: one model call on a selection, so the check's budget.
  const TRANSLATE_TIMEOUT_MS = CHECK_TIMEOUT_MS;

  // How long one save may take. Short, and nothing like the check's budget: this asks Anki to
  // write a note, which is fast, and the only slow part is waiting for a busy main thread —
  // which Omnia itself gives up on and answers, so waiting longer here buys nothing.
  const SAVE_TIMEOUT_MS = 20000;

  // How long asking for the feature switches may take. A loopback read of a few settings: a
  // service that does not answer this fast is treated as absent, and every button is shown.
  const FEATURES_TIMEOUT_MS = 3000;

  /** Talks to the add-on's lookup service at one base URL. */
  class OmniaClient {
    /** @param {string} baseUrl Where the add-on's lookup service listens. */
    constructor(baseUrl) {
      this.endpoints = new OmniaEndpoints(baseUrl);
    }

    /** @return {string} Where Omnia's lookup service listens when the settings name nowhere. */
    static get DEFAULT_URL() {
      return 'http://127.0.0.1:8766';
    }

    /** @return {number} The /generate budget, in milliseconds. */
    static get GENERATE_TIMEOUT_MS() {
      return GENERATE_TIMEOUT_MS;
    }

    /** @return {number} The /check budget, in milliseconds. */
    static get CHECK_TIMEOUT_MS() {
      return CHECK_TIMEOUT_MS;
    }

    /** @return {number} The /translate budget, in milliseconds. */
    static get TRANSLATE_TIMEOUT_MS() {
      return TRANSLATE_TIMEOUT_MS;
    }

    /** @return {number} The /check/save budget, in milliseconds. */
    static get SAVE_TIMEOUT_MS() {
      return SAVE_TIMEOUT_MS;
    }

    /**
     * Ask the Omnia add-on whether a word is already in the collection.
     *
     * The fetch happens in the service worker, not in the content script: the extension holds
     * host permission for the loopback port, so this request is not subject to page CORS, and
     * the add-on deliberately sends no `Access-Control-Allow-Origin` header — that is what stops
     * any random website from probing the user's collection.
     *
     * @param {string} word The word to look up.
     * @return {!Promise<!Object>} The lookup payload ({word, found, cards, ...}).
     */
    async lookup(word) {
      const response = await fetch(this.endpoints.lookup(word), {method: 'GET'});
      if (!response.ok) {
        throw new Error(`Lookup service answered ${response.status}.`);
      }
      return response.json();
    }

    /**
     * Ask Omnia which of its buttons this clipper shows (`{lookup, add_note, regenerate,
     * fix_phrase, translate}`).
     *
     * Throws on anything but a 200: the caller shows every button then, which is what an older
     * Omnia without the route, or one that is not running, means.
     *
     * @return {!Promise<!Object>} The switches, as Omnia serves them.
     */
    async features() {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FEATURES_TIMEOUT_MS);
      try {
        const response = await fetch(this.endpoints.features(), {
          method: 'GET',
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Features answered ${response.status}.`);
        }
        return await response.json();
      } finally {
        clearTimeout(timer);
      }
    }

    /**
     * Whether Omnia's switch ``feature`` (`add_note`, …) is on for this clipper.
     *
     * Fails open, as the pill does: no answer, an error or an older Omnia without the route
     * means on, which is what every path did before the switches existed.
     *
     * @param {string} feature A key of the `/features` answer.
     * @return {!Promise<boolean>}
     */
    async allows(feature) {
      try {
        const features = await this.features();
        return !features || features[feature] !== false;
      } catch (_e) {
        return true;
      }
    }

    /**
     * Ask Omnia to regenerate fields of a note. Returns the parsed answer or throws an
     * already-actionable Error.
     *
     * @param {number} noteId The note to regenerate.
     * @param {?Array<string>=} fields Which fields, or null/undefined for every field.
     * @return {!Promise<!Object>} `{note_id, results: [{field, status, message, ...}]}`.
     */
    generate(noteId, fields) {
      const body = {
        client: OmniaEndpoints.CLIENT,
        note_id: Number(noteId),
        fields: Array.isArray(fields) && fields.length ? fields : null,
      };
      return this._post(this.endpoints.generate(), body, {
        timeoutMs: GENERATE_TIMEOUT_MS,
        // An abort is OUR timer firing, not an unreachable service: telling someone to make sure
        // Anki is running, about a request Anki has been working on for five minutes, sends them
        // to fix a machine that is working perfectly.
        timedOut: OmniaErrorMessages.GENERATE_TIMED_OUT,
        describe: OmniaErrorMessages.generate,
        what: 'the regenerate request',
      });
    }

    /**
     * Ask Omnia to correct a phrase. Returns the parsed correction or throws an
     * already-actionable Error.
     *
     * Made from the SERVICE WORKER, like /generate and for the same reason: the add-on refuses
     * anything a web page could have initiated, because this side effect spends the user's LLM
     * credits and a page must never be able to spend them.
     *
     * @param {string} text The selected phrase.
     * @param {string=} mode 'written' or 'spoken'. Empty means "whatever Omnia is set to" — the
     *     configured default lives in the add-on, and guessing here would override a setting.
     * @param {boolean=} refresh True to ignore the remembered answer and ask again.
     * @return {!Promise<!Object>} `{original, rewritten, mode, fixes, highlight, …}`.
     */
    check(text, mode, refresh) {
      const body = {
        text: String(text || ''),
        mode: String(mode || ''),
        refresh: Boolean(refresh),
      };
      return this._post(this.endpoints.check(), body, {
        timeoutMs: CHECK_TIMEOUT_MS,
        timedOut: OmniaErrorMessages.CHECK_TIMED_OUT,
        describe: OmniaErrorMessages.check,
        what: 'the correction request',
      });
    }

    /**
     * Ask Omnia to keep a correction as a note.
     *
     * From the SERVICE WORKER, like the check and for a stronger reason: this one writes to the
     * user's collection, and the add-on refuses anything a web page could have started.
     *
     * @param {string} text The phrase, as it was checked.
     * @param {string=} mode The register it was checked in, so the card records the right one.
     * @return {!Promise<!Object>} `{note_id, deck, note_type, renamed, summary}`.
     */
    save(text, mode) {
      // The client decides where the note goes: each clipper has its own deck and note type in
      // Omnia. An older Omnia ignores the key and saves where Phrase Check says.
      const body = {
        text: String(text || ''),
        mode: String(mode || ''),
        client: OmniaEndpoints.CLIENT,
      };
      return this._post(this.endpoints.save(), body, {
        timeoutMs: SAVE_TIMEOUT_MS,
        timedOut: OmniaErrorMessages.SAVE_TIMED_OUT,
        describe: OmniaErrorMessages.save,
        what: 'the save request',
      });
    }

    /**
     * Ask Omnia to translate a selection. Returns the parsed answer or throws an
     * already-actionable Error.
     *
     * From the SERVICE WORKER, like the check and for the same reason: it spends the user's LLM
     * credits.
     *
     * @param {string} text The selected text.
     * @param {string} target The language to translate into, by its English name.
     * @param {boolean=} refresh True to ignore the remembered answer and ask again.
     * @return {!Promise<!Object>} `{text, translation, target, source}`.
     */
    translate(text, target, refresh) {
      const body = {
        text: String(text || ''),
        target: String(target || ''),
        client: OmniaEndpoints.CLIENT,
        refresh: Boolean(refresh),
      };
      return this._post(this.endpoints.translate(), body, {
        timeoutMs: TRANSLATE_TIMEOUT_MS,
        timedOut: OmniaErrorMessages.TRANSLATE_TIMED_OUT,
        describe: OmniaErrorMessages.translate,
        what: 'the translation request',
      });
    }

    /**
     * POST one JSON request under a deadline and read its answer.
     *
     * The timer covers the body read as well as the fetch, and is torn down in exactly one
     * place whichever way this exits, so nothing leaves a timer armed behind a request that
     * already finished.
     *
     * @param {string} url The endpoint URL.
     * @param {!Object} body The request body (serialised here).
     * @param {{timeoutMs: number, timedOut: string,
     *          describe: function(number, ?Object): string, what: string}} how
     *     The deadline, the sentence for a missed one, the HTTP-failure wording, and what to
     *     call the request when its answer is not JSON.
     * @return {!Promise<!Object>} The parsed answer.
     * @private
     */
    async _post(url, body, how) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), how.timeoutMs);
      try {
        let response;
        try {
          response = await fetch(url, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body),
            signal: controller.signal,
          });
        } catch (err) {
          throw new Error(
            err && err.name === 'AbortError' ? how.timedOut : OmniaErrorMessages.LOOKUP_UNREACHABLE
          );
        }

        if (!response.ok) {
          let payload = null;
          try {
            payload = await response.json();
          } catch (_e) {
            payload = null; // an error body is a courtesy, not a guarantee
          }
          throw new Error(how.describe(response.status, payload));
        }

        try {
          return await response.json();
        } catch (err) {
          if (err && err.name === 'AbortError') {
            throw new Error(how.timedOut);
          }
          throw new Error('Omnia returned a non-JSON answer to ' + how.what + '.');
        }
      } finally {
        clearTimeout(timer);
      }
    }
  }

  ns.OmniaClient = OmniaClient;
})(typeof self !== 'undefined' ? self : this);
