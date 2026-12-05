/**
 * @fileoverview Omnia Web Clipper - deletes the lookup token an older build left behind.
 *
 * Loaded into the service worker. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  /**
   * Deletes a `lookupToken` left behind by an older build.
   *
   * Nothing reads it any more, which is exactly the problem: it is gone from the defaults and
   * from SettingsStore.LOCAL_KEYS, so loading settings no longer returns it and the migration
   * that used to move it out of sync no longer runs. A profile whose last run was a pre-split
   * build would keep a secret replicated to Google's servers -- and into every Chrome profile
   * signed into that account -- for ever, with no code path left that could remove it.
   *
   * Both stores, because the split moved it between them and either may hold a copy. Failures
   * are swallowed: this is housekeeping, and a profile that cannot be cleaned is no worse off
   * than before.
   */
  class LegacyTokenCleanup {
    /** Remove the token from both storage areas. */
    run() {
      ['sync', 'local'].forEach((area) => {
        try {
          chrome.storage[area].remove('lookupToken', () => void chrome.runtime.lastError);
        } catch (_e) {
          // The storage area is unavailable; there is nothing to clean and nothing to report.
        }
      });
    }
  }

  ns.LegacyTokenCleanup = LegacyTokenCleanup;
})(typeof self !== 'undefined' ? self : this);
