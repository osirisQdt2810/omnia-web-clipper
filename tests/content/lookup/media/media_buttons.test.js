/**
 * @fileoverview The lookup panel's ▶ Play and 🖼 Show image buttons, in the real content
 * script.
 *
 * Driven end to end against a fake DOM and a fake `chrome` (tests/support/fake_page.js): what a
 * press fetches, how a clip is played, and what the button says when it cannot be. Plain Node
 * with `assert`, no framework.
 */

'use strict';

const assert = require('assert');
const {
  pending,
  answer,
  loseAnswer,
  makeWebAudio,
  makeAudioElement,
  settle,
  panel,
  press,
  pressPlay,
  playButton,
  run,
} = require('../../../support/fake_page');

const tests = {
  'a clip is decoded and played, never loaded from a URL': async function () {
    // The bug this exists for: an <audio> element pointed at a blob: URL is a RESOURCE LOAD,
    // and a page with `default-src 'self'` refuses it — so every sound on such a site failed
    // with NotSupportedError and the panel said "unavailable". Web Audio decodes bytes we
    // already hold, and a CSP has nothing to refuse.
    const audio = makeWebAudio({decode: true});
    const element = makeAudioElement({play: false});
    const page = await pressPlay({audio: audio, element: element});

    answer(page.chrome, pending(page.chrome, 'omnia-media'), {ok: true, base64: 'AAEC'});
    await settle();

    assert.strictEqual(audio.plays.length, 1, 'the clip was not played through Web Audio');
    assert.deepStrictEqual(element.played, [], 'it must not fall back while decoding worked');
    // The label is restored to whatever it was (the fake button starts blank) and the control
    // is live again — what matters is that it is not the failure state.
    assert.notStrictEqual(playButton(page).textContent, 'unavailable');
    assert.strictEqual(playButton(page).disabled, false, 'the button was left disabled');
  },

  'a container Web Audio cannot decode still plays through the element': async function () {
    const audio = makeWebAudio({decode: false});
    const element = makeAudioElement({play: true});
    const page = await pressPlay({audio: audio, element: element});

    answer(page.chrome, pending(page.chrome, 'omnia-media'), {ok: true, base64: 'AAEC'});
    await settle();

    assert.strictEqual(element.played.length, 1, 'the fallback never ran');
    assert.notStrictEqual(playButton(page).textContent, 'unavailable');
    assert.strictEqual(playButton(page).disabled, false);
  },

  'a clip nothing can play says so, once, on the button': async function () {
    const audio = makeWebAudio({decode: false});
    const element = makeAudioElement({play: false});
    const page = await pressPlay({audio: audio, element: element});

    answer(page.chrome, pending(page.chrome, 'omnia-media'), {ok: true, base64: 'AAEC'});
    await settle();

    const button = playButton(page);
    assert.strictEqual(button.textContent, 'unavailable');
    assert.ok(button.title.indexOf('would not play') !== -1, 'no reason on the button: ' + button.title);
  },

  "a missing file names ANKI's reason, not a bare \"unavailable\"": async function () {
    // "unavailable" alone sent the user looking for a problem the worker had already named.
    const page = await pressPlay({audio: makeWebAudio({decode: true}), element: makeAudioElement({play: true})});

    answer(page.chrome, pending(page.chrome, 'omnia-media'), {
      ok: false,
      error: 'Media file not found.',
    });
    await settle();

    assert.strictEqual(playButton(page).title, 'Media file not found.');
  },

  'a button that failed and then worked stops saying it is broken': async function () {
    // Anki closed, then opened. The retry plays — and the button used to be restored to the
    // label it carried at the top of THAT click, which was "unavailable", with the stale
    // tooltip still on it. It then claimed to be broken for the life of the panel while
    // playing sound on every press.
    const audio = makeWebAudio({decode: true});
    const page = await pressPlay({audio: audio, element: makeAudioElement({play: true})});
    answer(page.chrome, pending(page.chrome, 'omnia-media'), {
      ok: false,
      error: 'Anki did not answer.',
    });
    await settle();
    assert.strictEqual(playButton(page).textContent, 'unavailable', 'the first failure');

    press(page, 'data-omnia-audio', 'run.mp3');
    answer(page.chrome, pending(page.chrome, 'omnia-media'), {ok: true, base64: 'AAEC'});
    await settle();

    const button = playButton(page);
    assert.strictEqual(audio.plays.length, 1, 'the retry never played');
    assert.strictEqual(button.textContent, '▶ Play', 'the retry restored the failure label');
    assert.strictEqual(button.title, '', 'the stale reason is still on the button');
  },

  'a worker Chrome killed mid-request does not send the user to reload the page':
    async function () {
      // lastError in the CALLBACK means the MV3 worker was terminated while the fetch was in
      // flight. The page is fine; pressing again wakes it. "Omnia was updated — reload this
      // page" would destroy the panel and the selection to fix nothing.
      const page = await pressPlay({
        audio: makeWebAudio({decode: true}),
        element: makeAudioElement({play: true}),
      });

      loseAnswer(page.chrome, pending(page.chrome, 'omnia-media'));
      await settle();

      const title = playButton(page).title;
      assert.ok(title.indexOf('press it again') !== -1, 'unhelpful reason: ' + title);
      assert.ok(title.indexOf('reload') === -1, 'it told the user to reload: ' + title);
    },

  'the panel keeps ONE audio context, and closes it when the extension goes':
    async function () {
      // A browser allows a page only a handful; one per click runs out after a few plays.
      const audio = makeWebAudio({decode: true});
      const page = await pressPlay({audio: audio, element: makeAudioElement({play: true})});
      answer(page.chrome, pending(page.chrome, 'omnia-media'), {ok: true, base64: 'AAEC'});
      await settle();
      press(page, 'data-omnia-audio', 'run.mp3');
      answer(page.chrome, pending(page.chrome, 'omnia-media'), {ok: true, base64: 'AAEC'});
      await settle();

      assert.strictEqual(audio.contexts.length, 1, 'a context per click');
      page.window.__omniaClipperTeardown();
      assert.strictEqual(audio.contexts[0].closed, true, 'the context outlived the panel');
    },
};

run(tests);
