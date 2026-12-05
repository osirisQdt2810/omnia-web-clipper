/**
 * @fileoverview Omnia Web Clipper - the AnkiConnect client.
 *
 * Loaded by the service worker and by the options/popup pages. No DOM. Attaches its class to
 * the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /** One AnkiConnect endpoint, and the API key it expects (if any). */
  class AnkiConnectClient {
    /**
     * @param {string} url The AnkiConnect endpoint URL.
     * @param {string=} apiKey Optional AnkiConnect API key.
     */
    constructor(url, apiKey) {
      this.url = url;
      this.apiKey = apiKey;
    }

    /**
     * The client the settings point at.
     * @param {!Object} settings Resolved settings (ankiConnectUrl + apiKey).
     * @return {!AnkiConnectClient}
     */
    static fromSettings(settings) {
      return new AnkiConnectClient(settings.ankiConnectUrl, settings.apiKey);
    }

    /**
     * Low-level AnkiConnect call. Returns the `result` field or throws an Error
     * carrying AnkiConnect's `error` string or a transport/CORS explanation.
     * @param {string} action The AnkiConnect action name.
     * @param {?Object=} params The action params (defaults to {}).
     * @return {!Promise<*>} The AnkiConnect `result` value.
     */
    async call(action, params) {
      const url = this.url;
      const body = {action: action, version: 6, params: params || {}};
      if (this.apiKey) {
        body.key = this.apiKey;
      }

      let response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(body),
        });
      } catch (err) {
        // A failed fetch here is almost always one of: Anki not running, the
        // AnkiConnect add-on not installed, or a CORS rejection (the extension's
        // origin is not in webCorsOriginList).
        throw new Error(
          'Could not reach AnkiConnect at ' +
            url +
            '. Make sure Anki is running with the AnkiConnect add-on, and that this ' +
            "extension's origin is allowed in AnkiConnect's webCorsOriginList " +
            '(see the README). Underlying error: ' +
            (err && err.message ? err.message : String(err)),
        );
      }

      if (!response.ok) {
        throw new Error('AnkiConnect HTTP ' + response.status + ' ' + response.statusText);
      }

      let data;
      try {
        data = await response.json();
      } catch (err) {
        throw new Error('AnkiConnect returned a non-JSON response.');
      }

      // AnkiConnect v6 always returns {result, error}; error is non-null on failure.
      if (data && data.error) {
        throw new Error(data.error);
      }
      return data ? data.result : undefined;
    }
  }

  ns.AnkiConnectClient = AnkiConnectClient;
})(typeof self !== 'undefined' ? self : this);
