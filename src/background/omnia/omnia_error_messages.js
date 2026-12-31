/**
 * @fileoverview Omnia Web Clipper - what each failure of the Omnia service tells the user.
 *
 * Every sentence names a remedy: a status code on its own is not actionable. Pure (no fetch, no
 * chrome.*). Loaded into the service worker after omnia_endpoints.js. Attaches its class to the
 * `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});
  const {OmniaEndpoints} = ns;

  const LOOKUP_UNREACHABLE =
    "Can't reach Anki's lookup service. Make sure Anki is running with Omnia's " +
    '“Word Lookup” feature switched on.';

  const GENERATE_TIMED_OUT =
    'Omnia did not finish this request within 5 minutes. It may still be generating — look ' +
    'the word up again to see what the note holds.';

  const CHECK_TIMED_OUT =
    'Omnia did not finish checking that phrase within 3 minutes. The model may be unreachable, ' +
    'or a self-hosted one may still be starting up — try again in a minute.';

  const TRANSLATE_TIMED_OUT =
    'Omnia did not finish this translation within 3 minutes. The model may be unreachable, ' +
    'or a self-hosted one may still be starting up — try again in a minute.';

  const SAVE_TIMED_OUT =
    'Anki did not answer within 20 seconds. The correction may not have been saved — ' +
    'check the deck before saving it again.';

  /** The user-facing sentences for every way a request to Omnia can fail. */
  class OmniaErrorMessages {
    /** @return {string} Nothing answered at the lookup service's address. */
    static get LOOKUP_UNREACHABLE() {
      return LOOKUP_UNREACHABLE;
    }

    /** @return {string} A /generate outlived its budget (OmniaClient.GENERATE_TIMEOUT_MS). */
    static get GENERATE_TIMED_OUT() {
      return GENERATE_TIMED_OUT;
    }

    /** @return {string} A /check outlived its budget (OmniaClient.CHECK_TIMEOUT_MS). */
    static get CHECK_TIMED_OUT() {
      return CHECK_TIMED_OUT;
    }

    /** @return {string} A /translate outlived its budget (OmniaClient.TRANSLATE_TIMEOUT_MS). */
    static get TRANSLATE_TIMED_OUT() {
      return TRANSLATE_TIMED_OUT;
    }

    /** @return {string} A /check/save outlived its budget (OmniaClient.SAVE_TIMEOUT_MS). */
    static get SAVE_TIMED_OUT() {
      return SAVE_TIMED_OUT;
    }

    /**
     * What actually went wrong looking a word up.
     *
     * Every failure used to come back as LOOKUP_UNREACHABLE, which is a sentence about ONE cause
     * and was printed for all of them. A service address typed into the wrong box on the options
     * page, a stale port, an answer that is not JSON — each told the user to go and check that
     * Word Lookup was switched on, and it already was. "Could not reach it" is only true when
     * nothing answered, and `fetch` says so by rejecting with a TypeError; anything else got an
     * answer and has something more useful to report.
     *
     * @param {*} err Whatever the lookup threw.
     * @param {string} baseUrl The address it tried, so the message can name it.
     * @return {string} A sentence naming what to do about it.
     */
    static lookup(err, baseUrl) {
      const url = OmniaEndpoints.normalise(baseUrl);
      if (!/^https?:\/\//i.test(url)) {
        return (
          'The lookup service address is not a URL: “' + url + '”. Open this extension\'s ' +
          'options and check the Lookup service box — it should read http://127.0.0.1:8766.'
        );
      }
      if (err && err.name === 'AbortError') {
        return 'The lookup took too long. Anki may be busy — try again in a moment.';
      }
      // By NAME rather than `instanceof`: this module is loaded into its own realm by the tests
      // (and a service worker is a realm of its own too), where `TypeError` is a different
      // constructor and `instanceof` is quietly false for a genuine TypeError.
      if (err && err.name === 'TypeError') {
        // fetch rejects with a TypeError when nothing answered at all: wrong port, Anki closed,
        // the feature switched off. This is the one case the original sentence was written for.
        return LOOKUP_UNREACHABLE + ' It is being asked at ' + url + '.';
      }
      return (err && err.message ? err.message : String(err)) +
        ' (asked at ' + url + ')';
    }

    /**
     * Turn a /generate HTTP failure into a sentence naming the remedy.
     *
     * A status code on its own is not actionable, and these two in particular have a specific
     * fix that lives somewhere the user would never think to look: 409 means one checkbox in
     * Anki, 503 means the Smart Notes plugin is off.
     *
     * The 403 is the odd one out: the add-on allows EVERY ``chrome-extension://`` origin, by
     * scheme and deliberately (an id differs between an unpacked load and a Web Store install).
     * So a 403 arriving here does not mean "this extension is not on a list" — it means the
     * request was not the one the service worker makes, which is not something a setting fixes.
     *
     * @param {number} status The HTTP status.
     * @param {?Object=} payload The parsed error body ({error: "..."}), when there was one.
     * @return {string} What went wrong and what to do about it.
     */
    static generate(status, payload) {
      const detail = payload && payload.error ? String(payload.error).trim() : '';
      const messages = {
        400:
          'Omnia could not read the request (400). This is a bug in the clipper — ' +
          'please report it.',
        401:
          'Omnia asked this request to authenticate (401), which this clipper no longer does and ' +
          'current versions no longer ask for. The Omnia running in Anki is older than this ' +
          'extension — update the add-on (Tools → Add-ons → Check for Updates).',
        403:
          'Omnia refused the request (403) because it did not come from this extension’s ' +
          'background worker — the add-on accepts /generate only from an extension, never from ' +
          'a web page. Reload the extension (or the page) and try again; if it keeps happening, ' +
          'regenerate from Anki itself and report it.',
        409:
          'Regenerating is switched off. Turn on “Regenerate from clippers” in Anki ' +
          '(Tools → Omnia → Smart Notes → Configure → Options → General) and try again.',
        503:
          'Smart Notes is not available right now. Enable the Smart Notes plugin in Anki ' +
          '(Tools → Omnia) and make sure Anki is not busy, then try again.',
      };
      const base = messages[status] || 'Omnia answered ' + status + '.';
      return detail && detail !== base ? base + ' (' + detail + ')' : base;
    }

    /**
     * Turn a /check HTTP failure into a sentence naming the remedy.
     *
     * The two that matter are told apart on purpose. 503 means Phrase Check is switched OFF —
     * answered by a toggle in Anki. 502 means it ran and failed, and the add-on puts the
     * provider's own words in the body, which is the difference between "check your key" and
     * "you are out of credit". Flattening those into one sentence sends the user hunting through
     * settings for a problem that was never there.
     *
     * @param {number} status The HTTP status.
     * @param {?Object=} payload The parsed error body ({error: "..."}), when there was one.
     * @return {string} What went wrong and what to do about it.
     */
    static check(status, payload) {
      // What went wrong, when the add-on did not say. Omnia's own sentence is preferred whenever
      // there is one: it is the accurate half, and for 502 it carries the provider's words.
      const fallbacks = {
        400: 'Omnia could not read the correction request (400).',
        403:
          'Omnia refused the request (403) because it did not come from this extension’s ' +
          'background worker.',
        // An Omnia that predates Phrase Check has no such endpoint, and sends no body to explain
        // it. Not a setting — an update.
        404: 'The Omnia running in Anki does not have Phrase Check.',
        502: 'Omnia could not check that phrase.',
        503: 'Phrase Check is switched off.',
      };
      // Where to go, which is what this side knows and the add-on does not. APPENDED rather than
      // substituted: Omnia's 503 already says "turn it on", so a message that also said it would
      // be the same instruction twice in different words, which reads as a bug.
      const remedies = {
        400: 'This is a bug in the clipper — please report it.',
        403: 'Reload the extension (or the page) and try again.',
        404: 'Update the add-on (Tools → Add-ons → Check for Updates), then try again.',
        503: 'You will find it in Anki under Tools → Omnia.',
      };
      return OmniaErrorMessages._withRemedy(status, payload, fallbacks, remedies);
    }

    /**
     * Turn a /check/save HTTP failure into a sentence naming the remedy.
     *
     * 503 is the interesting one and it means two different things: Phrase Check is off, or Anki
     * was too busy to write. Omnia sends its own sentence for both, which is why the body wins
     * here — the difference matters and only Omnia knows which happened.
     *
     * @param {number} status The HTTP status.
     * @param {?Object=} payload The parsed error body, when there was one.
     * @return {string} What went wrong and what to do about it.
     */
    static save(status, payload) {
      const fallbacks = {
        400: 'Omnia could not read the save request (400).',
        403:
          'Omnia refused the request (403) because it did not come from this extension’s ' +
          'background worker.',
        // An Omnia that has Phrase Check but predates saving. Not a setting — an update.
        404: 'The Omnia add-on in Anki cannot save corrections yet.',
        500: 'Omnia could not save that correction.',
        502: 'Omnia could not save that correction.',
        503: 'Phrase Check is switched off, or Anki is busy.',
      };
      const remedies = {
        400: 'This is a bug in the clipper — please report it.',
        403: 'Reload the extension (or the page) and try again.',
        404: 'Update it (Tools → Add-ons → Check for Updates), then try again.',
      };
      return OmniaErrorMessages._withRemedy(status, payload, fallbacks, remedies);
    }

    /**
     * Turn a /translate HTTP failure into a sentence naming the remedy.
     *
     * Omnia's own sentence is shown as it is: nothing selected or too long (400), what the model
     * said (502), Translate switched off (503).
     *
     * @param {number} status The HTTP status.
     * @param {?Object=} payload The parsed error body ({error: "..."}), when there was one.
     * @return {string} What went wrong and what to do about it.
     */
    static translate(status, payload) {
      if (status === 404) {
        // An Omnia older than Translate has no such route. Its body, when it sends one, only
        // says "unknown endpoint".
        return 'Update Omnia to translate (Tools → Add-ons → Check for Updates).';
      }
      const fallbacks = {
        400: 'Omnia could not read the translation request (400).',
        403:
          'Omnia refused the request (403) because it did not come from this extension’s ' +
          'background worker.',
        502: 'Omnia could not translate that selection.',
        503: 'Translate is switched off in Omnia.',
      };
      const remedies = {403: 'Reload the extension (or the page) and try again.'};
      return OmniaErrorMessages._withRemedy(status, payload, fallbacks, remedies);
    }

    /**
     * Omnia's own sentence (or this side's fallback), with this side's remedy appended.
     * @param {number} status The HTTP status.
     * @param {?Object=} payload The parsed error body, when there was one.
     * @param {!Object<number, string>} fallbacks What went wrong, when Omnia did not say.
     * @param {!Object<number, string>} remedies Where to go about it.
     * @return {string}
     * @private
     */
    static _withRemedy(status, payload, fallbacks, remedies) {
      const detail = payload && payload.error ? String(payload.error).trim() : '';
      const said = detail || fallbacks[status] || 'Omnia answered ' + status + '.';
      const remedy = remedies[status] || '';
      if (!remedy || said.indexOf(remedy) !== -1) {
        return said;
      }
      // Omnia's sentences do not always end in one, and two run together without a full stop read
      // as a single mangled thought.
      return (/[.!?…]$/.test(said) ? said : said + '.') + ' ' + remedy;
    }
  }

  ns.OmniaErrorMessages = OmniaErrorMessages;
})(typeof self !== 'undefined' ? self : this);
