/**
 * @fileoverview Omnia Web Clipper - the panels' stylesheets.
 *
 * Injected into each panel's shadow root, so the host page's CSS cannot reach them. Loaded as a
 * content script before the panels. Attaches its class to the `OmniaClipper` namespace.
 */

(function (root) {
  'use strict';

  const ns = (root.OmniaClipper = root.OmniaClipper || {});

  // Panel styling lives in the shadow root, so the host page's CSS cannot reach it. Mirrors the
  // desktop clipper's panel: a soft header band, one quiet meta line, then translucent field
  // cards with an accent spine.
  const PANEL_CSS = `
    .omnia-panel {
      width: 360px; max-height: 460px; overflow-y: auto;
      background: #ffffff; color: #16191d;
      border: 1px solid #dfe3e8; border-radius: 12px;
      box-shadow: 0 8px 28px rgba(0,0,0,0.18);
      padding: 14px 16px 16px;
      font: 13px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    }
    .hdr {
      display: flex; align-items: flex-start; gap: 8px;
      background: linear-gradient(135deg, rgba(47,129,247,0.10), rgba(0,0,0,0));
      border: 1px solid rgba(47,129,247,0.22); border-radius: 10px;
      padding: 10px 12px; margin-bottom: 6px;
    }
    .word { flex: 1; font-size: 19px; font-weight: 600; word-break: break-word; }
    .pill {
      color: #fff; font-size: 11px; font-weight: 600;
      padding: 2px 9px; border-radius: 9px; text-transform: capitalize; white-space: nowrap;
    }
    .muted { color: #6b727c; font-size: 11px; margin: 2px 2px 8px; }
    .fields { display: flex; flex-direction: column; gap: 8px; }
    .field {
      background: rgba(246,247,249,0.75);
      border: 1px solid #dfe3e8; border-left: 3px solid rgba(47,129,247,0.22);
      border-radius: 8px; padding: 8px 10px 9px;
    }
    .fname {
      font-size: 11px; font-weight: 600; text-transform: uppercase;
      letter-spacing: 0.4px; color: #6b727c; margin-bottom: 7px;
    }
    .fhead { display: flex; align-items: center; gap: 6px; margin-bottom: 7px; }
    .fhead .fname { flex: 1; margin-bottom: 0; }
    .fval { font-size: 13px; color: #16191d; }
    /* A field with nothing in it is the one you most want to regenerate, so it is SHOWN --
       just visibly hollow, so it can never be mistaken for content. */
    .field.empty { border-left-style: dashed; border-left-color: rgba(107,114,124,0.45); }
    .placeholder { color: #9aa1ac; font-style: italic; }
    .fnote { margin-top: 6px; font-size: 11px; line-height: 1.45; color: #a35b00; }
    .panel-note { margin: 6px 2px 0; }
    .media-row { display: flex; flex-wrap: wrap; gap: 6px; }
    .media {
      font: inherit; font-size: 12px; cursor: pointer;
      background: transparent; color: inherit;
      border: 1px solid #dfe3e8; border-radius: 7px; padding: 4px 10px;
    }
    .media:hover { border-color: #2f81f7; color: #2f81f7; }
    .media[disabled] { opacity: 0.6; cursor: default; }
    .media-img { max-width: 100%; max-height: 220px; border-radius: 6px; display: block; }
    /* The note switcher: a segmented control, not chips, so it cannot be mistaken for the
       header's information line (the desktop panel makes the same call). */
    .switcher { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0 8px; }
    .seg {
      font: inherit; font-size: 11px; cursor: pointer; max-width: 100%;
      background: transparent; color: #6b727c;
      border: 1px solid #dfe3e8; border-radius: 7px; padding: 3px 9px;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .seg:hover { border-color: #2f81f7; color: #2f81f7; }
    .seg.active {
      background: #2f81f7; border-color: #2f81f7; color: #ffffff;
      font-weight: 600; cursor: default;
    }
    .toolbar { display: flex; justify-content: flex-end; margin: 0 0 8px; }
    .actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 10px; }
    .action, .genall {
      font: inherit; font-size: 12px; cursor: pointer;
      background: transparent; color: inherit;
      border: 1px solid #dfe3e8; border-radius: 7px; padding: 4px 10px;
      display: inline-flex; align-items: center; gap: 6px;
    }
    .action:hover, .genall:hover { border-color: #2f81f7; color: #2f81f7; }
    .action[disabled], .genall[disabled] { opacity: 0.6; cursor: default; }
    .gen {
      font: inherit; font-size: 12px; line-height: 1; cursor: pointer;
      width: 22px; height: 22px; padding: 0; flex: none;
      display: inline-flex; align-items: center; justify-content: center;
      background: transparent; color: #6b727c;
      border: 1px solid #dfe3e8; border-radius: 6px;
    }
    .gen:hover { border-color: #2f81f7; color: #2f81f7; }
    /* Inert, not absent. A control that cannot act still has to say WHY, so it keeps its
       tooltip (and its click, which prints the reason) and only LOOKS unavailable. */
    .gen.inert, .genall.inert { filter: blur(0.7px); opacity: 0.45; }
    .gen.inert:hover, .genall.inert:hover { border-color: #dfe3e8; color: inherit; }
    .spin {
      display: inline-block; width: 11px; height: 11px; box-sizing: border-box;
      border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%;
      animation: omnia-spin 0.7s linear infinite;
    }
    @keyframes omnia-spin { to { transform: rotate(360deg); } }
    @media (prefers-color-scheme: dark) {
      .omnia-panel { background: #1e2127; color: #e8eaed; border-color: #363b44; }
      .muted, .fname, .seg, .gen { color: #9aa1ac; }
      .field { background: rgba(38,42,49,0.75); border-color: #363b44; }
      .media, .seg, .gen, .action, .genall { border-color: #363b44; }
      .seg.active { color: #ffffff; border-color: #2f81f7; }
      .fval { color: #e8eaed; }
      .fnote { color: #e0a458; }
    }
  `;

  // The correction panel's own styles, layered ON TOP of PANEL_CSS so the shell, the dark-mode
  // block and the spinner are shared rather than copied. Green throughout, against the lookup
  // panel's blue: the two open from the same pill over the same selection, and a glance has to
  // be enough to tell which one is on screen.
  const CORRECT_CSS = `
    .omnia-panel.correct { width: 400px; }
    .omnia-correct-head {
      display: flex; align-items: center; gap: 8px;
      background: linear-gradient(135deg, rgba(31,157,99,0.12), rgba(0,0,0,0));
      border: 1px solid rgba(31,157,99,0.24); border-radius: 10px;
      padding: 9px 11px; margin-bottom: 10px;
    }
    .omnia-correct-title { flex: 1; font-size: 15px; font-weight: 600; }
    .omnia-correct-modes { display: flex; gap: 3px; }
    .omnia-correct-mode {
      font: inherit; font-size: 11px; cursor: pointer;
      background: transparent; color: #6b727c;
      border: 1px solid #dfe3e8; border-radius: 7px; padding: 3px 9px;
      transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
    }
    .omnia-correct-mode:hover { border-color: #1f9d63; color: #1f9d63; }
    .omnia-correct-mode-on {
      background: #1f9d63; border-color: #1f9d63; color: #ffffff;
      font-weight: 600; cursor: default;
    }
    .omnia-correct-fixes { list-style: none; margin: 0; padding: 0;
      display: flex; flex-direction: column; gap: 8px; }
    .omnia-correct-fix {
      background: rgba(246,247,249,0.75);
      border: 1px solid #dfe3e8; border-left: 3px solid rgba(31,157,99,0.45);
      border-radius: 8px; padding: 9px 11px 10px;
      /* Staggered, so the eye is walked down the list in the order it should be read rather
         than meeting six cards at once. Capped below: past a handful this stops being a
         flourish and becomes a wait. */
      animation: omnia-rise 0.26s ease both;
    }
    .omnia-correct-fix:nth-child(2) { animation-delay: 0.05s; }
    .omnia-correct-fix:nth-child(3) { animation-delay: 0.10s; }
    .omnia-correct-fix:nth-child(4) { animation-delay: 0.15s; }
    .omnia-correct-fix:nth-child(n+5) { animation-delay: 0.20s; }
    @keyframes omnia-rise {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: none; }
    }
    .omnia-correct-change {
      display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px; font-size: 13px;
    }
    .omnia-correct-before {
      color: #b4342b; text-decoration: line-through;
      text-decoration-color: rgba(180,52,43,0.5);
    }
    .omnia-correct-arrow { color: #9aa1ac; font-size: 11px; }
    .omnia-correct-after { color: #147a4b; font-weight: 600; }
    .omnia-correct-gone { color: #9aa1ac; font-style: italic; }
    .omnia-correct-meta {
      display: flex; align-items: center; gap: 8px; margin-top: 7px;
    }
    .omnia-correct-kind {
      flex: 1; font-size: 10px; font-weight: 600; text-transform: uppercase;
      letter-spacing: 0.4px; color: #6b727c;
    }
    .omnia-correct-why-btn {
      font: inherit; font-size: 11px; cursor: pointer;
      background: transparent; color: #6b727c;
      border: 1px solid #dfe3e8; border-radius: 7px; padding: 2px 9px;
      transition: color 0.15s ease, border-color 0.15s ease;
    }
    .omnia-correct-why-btn:hover { border-color: #1f9d63; color: #1f9d63; }
    .omnia-correct-why {
      margin: 8px 0 0; font-size: 12px; line-height: 1.5; color: #4a515b;
      border-top: 1px dashed #dfe3e8; padding-top: 7px;
      animation: omnia-unfold 0.2s ease both;
    }
    @keyframes omnia-unfold {
      from { opacity: 0; transform: translateY(-3px); }
      to { opacity: 1; transform: none; }
    }
    .omnia-correct-good {
      margin: 0 0 10px; font-size: 13px; color: #147a4b;
      background: rgba(31,157,99,0.08); border-radius: 8px; padding: 9px 11px;
    }
    .omnia-correct-final {
      margin-top: 12px; border-top: 1px solid #dfe3e8; padding-top: 10px;
    }
    .omnia-correct-final-head {
      display: flex; align-items: center; gap: 8px; margin-bottom: 6px;
    }
    .omnia-correct-final-label {
      flex: 1; font-size: 11px; font-weight: 600; text-transform: uppercase;
      letter-spacing: 0.4px; color: #6b727c;
    }
    .omnia-correct-copy {
      font: inherit; font-size: 11px; cursor: pointer;
      background: transparent; color: #6b727c;
      border: 1px solid #dfe3e8; border-radius: 7px; padding: 2px 9px;
      transition: color 0.15s ease, border-color 0.15s ease;
    }
    .omnia-correct-copy:hover { border-color: #1f9d63; color: #1f9d63; }
    .omnia-correct-copy.done { border-color: #1f9d63; color: #1f9d63; font-weight: 600; }
    .omnia-correct-text { margin: 0; font-size: 14px; line-height: 1.6; }
    /* The changed words. A background rather than only bold: bold alone is invisible in a
       sentence that already has some, and this has to survive being skim-read. */
    .omnia-correct-new {
      background: rgba(31,157,99,0.16); color: inherit;
      font-weight: 700; border-radius: 3px; padding: 0 2px;
    }
    /* Where a save says where the note went. Hidden until there is something to say. */
    .omnia-correct-said {
      margin: 8px 0 0; font-size: 12px; line-height: 1.5; color: #147a4b;
    }
    .omnia-correct-said:empty { display: none; }
    /* A save that FAILED reports in the same slot, in the same amber the panel already uses
       for a failed check — the correction stays on screen and the Save button stays live, so
       this has to read as "that one press did not work", not as "the answer is wrong". */
    .omnia-correct-said.omnia-correct-said-bad { color: #a35b00; }
    /* Its own box, like every other control in these two sheets — there is no generic
       bare-element button rule anywhere in them. A shadow root blocks the PAGE's styles, not
       the UA's, and a button's UA font/background/border/appearance are non-inherited
       declarations that beat the panel's inherited font. Without this the headline control of
       the panel paints as a native grey button in Arial with an outset border, flush against
       the flat outlined Copy button beside it. */
    .omnia-correct-save {
      font: inherit; font-size: 11px; cursor: pointer;
      background: transparent; color: #6b727c;
      border: 1px solid #dfe3e8; border-radius: 7px; padding: 2px 9px;
      margin-right: 6px;
      transition: color 0.15s ease, border-color 0.15s ease;
    }
    .omnia-correct-save:hover:not([disabled]) { border-color: #1f9d63; color: #1f9d63; }
    .omnia-correct-save.omnia-correct-saved {
      border-color: #1f9d63; color: #1f9d63; font-weight: 600;
    }
    .omnia-correct-save[disabled] { opacity: .7; cursor: default; }
    /* "N more fixes — all of them are kept if you save this." */
    .omnia-correct-more {
      margin: 0 0 10px; font-size: 12px; color: #6b727c;
    }
    .omnia-correct-pending, .omnia-correct-error { margin: 0; font-size: 13px; }
    .omnia-correct-pending { color: #6b727c; }
    .omnia-correct-pending::after {
      content: ''; display: inline-block; width: 9px; height: 9px; margin-left: 7px;
      box-sizing: border-box; vertical-align: baseline;
      border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%;
      animation: omnia-spin 0.7s linear infinite;
    }
    .omnia-correct-error { color: #a35b00; line-height: 1.5; }
    @media (prefers-color-scheme: dark) {
      .omnia-correct-fix { background: rgba(38,42,49,0.75); border-color: #363b44; }
      .omnia-correct-mode, .omnia-correct-why-btn, .omnia-correct-copy,
      .omnia-correct-save { border-color: #363b44; }
      .omnia-correct-mode-on { color: #ffffff; border-color: #1f9d63; }
      .omnia-correct-why { color: #b9bfc8; border-top-color: #363b44; }
      .omnia-correct-final { border-top-color: #363b44; }
      .omnia-correct-before { color: #e0736a; }
      .omnia-correct-after, .omnia-correct-good, .omnia-correct-said { color: #5fd39b; }
      .omnia-correct-said.omnia-correct-said-bad { color: #e0a24a; }
      .omnia-correct-new { background: rgba(31,157,99,0.28); }
    }
    /* A redraw of an answer already on screen. The entry animation is an introduction; played
       again every time an explanation opens, it is a flash over the thing being read. */
    .omnia-panel.settled .omnia-correct-fix { animation: none; }
    /* Someone who asked the OS for less motion is not asking for a tasteful exception. */
    @media (prefers-reduced-motion: reduce) {
      .omnia-correct-fix, .omnia-correct-why { animation: none; }
    }
  `;

  // The translation panel's own styles, layered on PANEL_CSS the same way; its buttons are the
  // shell's `.action`. Indigo, against the lookup's blue and the correction's green.
  const TRANSLATE_CSS = `
    .omnia-panel.translate { width: 400px; box-sizing: border-box; }
    .omnia-translate-head {
      display: flex; align-items: center; gap: 8px;
      background: linear-gradient(135deg, rgba(91,91,214,0.12), rgba(0,0,0,0));
      border: 1px solid rgba(91,91,214,0.26); border-radius: 10px;
      padding: 9px 11px; margin-bottom: 10px;
    }
    .omnia-translate-title { font-size: 15px; font-weight: 600; }
    .omnia-translate-source {
      min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-size: 11px; color: #6b727c;
    }
    .omnia-translate-into {
      font: inherit; font-size: 12px; cursor: pointer;
      margin-left: auto; max-width: 150px; flex: none;
      background: #ffffff; color: inherit;
      border: 1px solid #dfe3e8; border-radius: 7px; padding: 3px 4px;
    }
    .omnia-translate-into:hover { border-color: #5b5bd6; }
    /* The text scrolls, not the panel, so the picker and Copy stay in reach. */
    .omnia-translate-text {
      max-height: 300px; overflow-y: auto;
      padding: 0 2px; font-size: 14px; line-height: 1.6;
      white-space: pre-wrap; overflow-wrap: anywhere; user-select: text;
    }
    .omnia-translate-pending, .omnia-translate-error { margin: 0 2px; font-size: 13px; }
    .omnia-translate-pending { display: flex; align-items: center; gap: 7px; color: #6b727c; }
    .omnia-translate-error { color: #a35b00; line-height: 1.5; overflow-wrap: anywhere; }
    .translate .action:hover, .translate .action.done { border-color: #5b5bd6; color: #5b5bd6; }
    .translate .action.done { font-weight: 600; }
    @media (prefers-color-scheme: dark) {
      .omnia-translate-source, .omnia-translate-pending { color: #9aa1ac; }
      .omnia-translate-into { background: #262a31; border-color: #363b44; }
      .omnia-translate-error { color: #e0a24a; }
      .omnia-translate-into:hover { border-color: #a3a3f5; }
      .translate .action:hover, .translate .action.done { border-color: #a3a3f5; color: #a3a3f5; }
    }
  `;

  /** The sheets: the shared panel shell, and each panel's layer on top of it. */
  class PanelStyles {
    /** @return {string} The panel shell, dark mode and spinner; the lookup panel's whole sheet. */
    static get BASE() {
      return PANEL_CSS;
    }

    /** @return {string} The correction panel's own rules, layered over {@link BASE}. */
    static get CORRECTION() {
      return CORRECT_CSS;
    }

    /** @return {string} The translation panel's own rules, layered over {@link BASE}. */
    static get TRANSLATION() {
      return TRANSLATE_CSS;
    }
  }

  ns.PanelStyles = PanelStyles;
})(typeof self !== 'undefined' ? self : this);
