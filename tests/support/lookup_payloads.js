/**
 * @fileoverview /lookup payloads the lookup view tests share, and two small readers of a model.
 *
 * Not a test file (CI runs `*.test.js` only).
 */

'use strict';

/** A two-note answer: one filled note and one whose fields cannot be generated. */
function twoNoteResult() {
  return {
    word: 'run',
    found: true,
    can_regenerate: true,
    cards: [
      {
        note_id: 11,
        note_type: 'Vocabulary',
        deck: 'English::Unit 06',
        title: 'run',
        state: 'review',
        interval_days: 12,
        reps: 4,
        lapses: 1,
        fields: [
          {
            name: 'Definition',
            text: 'to move fast on foot',
            audio: [],
            images: [],
            empty: false,
            state: 'ready',
          },
          {name: 'Audio', text: '', audio: [], images: [], empty: true, state: 'blocked'},
          {name: 'Example', text: '', audio: [], images: [], empty: true, state: 'ready'},
        ],
      },
      {
        note_id: 22,
        note_type: 'Phrasal Verb',
        deck: 'English::Phrasals',
        title: '',
        state: 'new',
        fields: [
          {name: 'Meaning', text: '', audio: [], images: [], empty: true, state: 'no_rule'},
        ],
      },
    ],
  };
}

/**
 * Two matches that share a field name.
 *
 * The cruel case for note-keyed state: when both notes have an "Audio", a message that leaks
 * from one to the other does not look like a bug at all — it looks like an answer.
 */
function twinNoteResult() {
  return {
    word: 'run',
    found: true,
    can_regenerate: true,
    cards: [
      {
        note_id: 11,
        note_type: 'Vocabulary',
        deck: 'English::Verbs',
        title: 'run (verb)',
        state: 'review',
        fields: [
          {name: 'Audio', text: '', audio: [], images: [], empty: true, state: 'ready'},
          {name: 'Example', text: '', audio: [], images: [], empty: true, state: 'ready'},
        ],
      },
      {
        note_id: 22,
        note_type: 'Vocabulary',
        deck: 'English::Nouns',
        title: 'run (noun)',
        state: 'new',
        fields: [{name: 'Audio', text: '', audio: [], images: [], empty: true, state: 'ready'}],
      },
    ],
  };
}

/** The field of `model` with that name. */
function field(model, name) {
  return model.fields.filter(function (f) {
    return f.name === name;
  })[0];
}

/** How many times `pattern` occurs in `html`. */
function count(html, pattern) {
  return (html.match(pattern) || []).length;
}

module.exports = {twoNoteResult, twinNoteResult, field, count};
