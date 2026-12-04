// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

/**
 * Colours and fonts of the interface: palettes, shades, day and night.
 *
 * ## Tokens
 *
 * Components never use a colour: they use **tokens**, CSS custom properties named after their role. The tokens are
 * computed from three parameters, set by the palette of the block the component is in:
 *
 * | Parameter | Role |
 * | --- | --- |
 * | `--rc-hue` | hue of the palette, from 0 to 360 (oklch) |
 * | `--rc-chroma` | intensity of the palette: 0 for grey, about 0.08 for a vivid tint |
 * | `--rc-depth` | 0, 1 or 2: the surface is darker at each step |
 *
 * | Token | Use |
 * | --- | --- |
 * | `--rc-surface` | background of the block |
 * | `--rc-surface-raised` | background of what stands on the block: an input, a card, a menu |
 * | `--rc-text` | text |
 * | `--rc-text-strong` | titles |
 * | `--rc-text-muted` | labels, help texts |
 * | `--rc-text-faint` | dimmed texts, placeholders |
 * | `--rc-border` | borders, separators |
 * | `--rc-link` | links |
 * | `--rc-accent` | hover |
 * | `--rc-accent-active` | pressed |
 * | `--rc-selected` | selection |
 * | `--rc-focus` | focus ring |
 * | `--rc-disabled` / `--rc-disabled-surface` | disabled text and background |
 * | `--rc-danger`, `--rc-warning`, `--rc-success`, `--rc-info` | states: text, border, icon |
 * | `--rc-danger-surface`, `--rc-warning-surface`, `--rc-success-surface`, `--rc-info-surface` | states: background, mixed with the surface of the block |
 * | `--rc-shadow` | text shadow (`--rc-shadow-color`: its colour) |
 * | `--rc-elevation-1`, `-2`, `-3` | box shadows, from close to the surface to high above it |
 * | `--rc-elevation-inset` | box shadow inside the block: the block is sunk into the surface |
 * | `--rc-font-sans`, `--rc-font-serif`, `--rc-font-mono` | the families of fonts, for the palettes and the blocks |
 *
 * Errors, warnings, successes and information are **states** of a component (`state="error"`…), not palettes: their
 * colours are mixed with the surface of the block, so they fit any palette, by day and by night.
 *
 * ## Palettes
 *
 * A palette is named after the part of the interface it is meant for, not after its colours. It is set on a block
 * with the `palette` attribute, and applies to everything inside, at any depth; a palette inside another one wins for
 * its subtree. The page has the default palette.
 *
 * A palette also gives the **default font** of its block: its definition always includes a `font-family` (with the
 * families above, `var(--rc-font-sans)` for instance), next to its parameters. The page has its own, on `:root`.
 *
 * | Palette | For |
 * | --- | --- |
 * | (none) | the page |
 * | `header` | the header bar |
 * | `view` | the main view |
 * | `module` | the side modules |
 *
 * The `shade` attribute makes the surface darker: `light` (default), `medium`, `deep`. An application adds its own
 * palettes, outside any cascade layer, by setting the parameters and the font:
 *
 * ```css
 * [palette="game"] { --rc-hue: 140; --rc-chroma: .07; font-family: var(--rc-font-sans); }
 * ```
 *
 * A palette may also set any token directly, or define its own tokens (a gradient, for instance).
 *
 * ## Shadows
 *
 * | Class | Effect |
 * | --- | --- |
 * | `rc-shadow-1`, `rc-shadow-2`, `rc-shadow-3` | box shadow (`--rc-elevation-1`…) |
 * | `rc-shadow-inset` | shadow inside the block (`--rc-elevation-inset`): sunk |
 * | `rc-shadow-none` | no box shadow |
 * | `rc-text-shadow` | text shadow (`--rc-shadow`) |
 *
 * ## Panels
 *
 * The class `rc-panel` makes a block of an element: rounded corners and a padding. With a palette, a shade and the
 * shadow classes, it isolates a group of elements:
 *
 * ```html
 * <section class="rc-panel rc-shadow-2 rc-text-shadow" palette="module" shade="medium">…</section>
 * <div class="rc-panel rc-shadow-inset" shade="deep">…</div>
 * ```
 *
 * ## Day and night
 *
 * Every token has a day value and a night value (`light-dark()`). The configuration item `ricochet-theme` chooses:
 * `system` (default, follows the setting of the computer), `day` or `night`. `setTheme()` changes it; the
 * `themeChanged` event tells which scheme is shown, for the views that draw colours themselves (a canvas). A block may
 * force a scheme for its subtree with the `scheme` attribute: `day` or `night`.
 *
 * Importing the module adds the CSS of the tokens to the page, in the `ricochet` cascade layer: any rule of the
 * application wins over it.
 *
 * @module theme
 * @category ui
 * @fires {{theme: string, scheme: string}} themeChanged - The theme or the scheme of the system changed: `theme` is
 *   `system`, `day` or `night`; `scheme` is the one shown, `day` or `night`.
 */

import {WController} from '../core/w-controller.mjs'
import {css} from '../core/css.mjs'
import {itemStore} from '../core/items.mjs'
import '../core/config.mjs'

/** Name of the configuration item that holds the theme: `system`, `day` or `night`. */
export const THEME_ITEM = 'ricochet-theme'

const THEMES = new Set(['system', 'day', 'night'])
const COLOR_SCHEME = {system: 'light dark', day: 'light', night: 'dark'}

// the formulas are declared on every element that sets a parameter: a custom property computed from another one is
// resolved where it is declared, and inherited as a value
const TOKENS = `
:root, [palette], [shade], [scheme] {
  --rc-surface: light-dark(
    oklch(calc(98% - var(--rc-depth) * 4%) calc(var(--rc-chroma) * .5) var(--rc-hue)),
    oklch(calc(24% - var(--rc-depth) * 4%) calc(var(--rc-chroma) * .6) var(--rc-hue)));
  --rc-surface-raised: light-dark(
    oklch(calc(100% - var(--rc-depth) * 2%) calc(var(--rc-chroma) * .3) var(--rc-hue)),
    oklch(calc(30% - var(--rc-depth) * 3%) calc(var(--rc-chroma) * .6) var(--rc-hue)));
  --rc-text: light-dark(oklch(27% calc(var(--rc-chroma) * 1.2) var(--rc-hue)), oklch(91% calc(var(--rc-chroma) * .5) var(--rc-hue)));
  --rc-text-strong: light-dark(oklch(20% calc(var(--rc-chroma) * 1.4) var(--rc-hue)), oklch(97% calc(var(--rc-chroma) * .4) var(--rc-hue)));
  --rc-text-muted: color-mix(in oklch, var(--rc-text) 70%, var(--rc-surface));
  --rc-text-faint: color-mix(in oklch, var(--rc-text) 45%, var(--rc-surface));
  --rc-border: color-mix(in oklch, var(--rc-text) 30%, var(--rc-surface));
  --rc-link: light-dark(oklch(45% .15 var(--rc-hue)), oklch(80% .11 var(--rc-hue)));
  --rc-accent: light-dark(oklch(75% .15 70), oklch(80% .13 75));
  --rc-accent-active: light-dark(oklch(85% .12 80), oklch(70% .14 65));
  --rc-selected: light-dark(oklch(75% .15 145), oklch(65% .13 145));
  --rc-focus: light-dark(oklch(60% .18 255), oklch(75% .14 255));
  --rc-disabled: color-mix(in oklch, var(--rc-text) 35%, var(--rc-surface));
  --rc-disabled-surface: color-mix(in oklch, var(--rc-text) 8%, var(--rc-surface));
  --rc-danger: light-dark(oklch(52% .2 27), oklch(72% .17 27));
  --rc-warning: light-dark(oklch(58% .15 65), oklch(80% .14 75));
  --rc-success: light-dark(oklch(50% .14 150), oklch(76% .14 150));
  --rc-info: light-dark(oklch(52% .14 240), oklch(76% .11 240));
  --rc-danger-surface: color-mix(in oklch, var(--rc-danger) 14%, var(--rc-surface));
  --rc-warning-surface: color-mix(in oklch, var(--rc-warning) 16%, var(--rc-surface));
  --rc-success-surface: color-mix(in oklch, var(--rc-success) 14%, var(--rc-surface));
  --rc-info-surface: color-mix(in oklch, var(--rc-info) 14%, var(--rc-surface));
  --rc-shadow-color: light-dark(oklch(0% 0 0 / 25%), oklch(0% 0 0 / 70%)); /* light-dark() takes colours only */
  --rc-shadow: 1px 1px 2px var(--rc-shadow-color);
  --rc-elevation-1: 0 1px 2px var(--rc-shadow-color);
  --rc-elevation-2: 0 2px 4px var(--rc-shadow-color), 0 1px 2px var(--rc-shadow-color);
  --rc-elevation-3: 0 6px 12px var(--rc-shadow-color), 0 2px 4px var(--rc-shadow-color);
  --rc-elevation-inset: inset 0 2px 4px var(--rc-shadow-color), inset 0 1px 1px var(--rc-shadow-color);
}
.rc-shadow-1 { box-shadow: var(--rc-elevation-1); }
.rc-shadow-2 { box-shadow: var(--rc-elevation-2); }
.rc-shadow-3 { box-shadow: var(--rc-elevation-3); }
.rc-shadow-inset { box-shadow: var(--rc-elevation-inset); }
.rc-shadow-none { box-shadow: none; }
.rc-text-shadow { text-shadow: var(--rc-shadow); }
.rc-panel:not([hidden]) { display: block; }
.rc-panel { border-radius: .5rem; padding: .375rem .5rem; }
:root {
  --rc-font-sans: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial,
    "Noto Sans", sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji";
  --rc-font-serif: ui-serif, Cambria, Georgia, "Times New Roman", Times, serif;
  --rc-font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
  --rc-hue: 250;
  --rc-chroma: .015;
  font-family: var(--rc-font-sans);
  --rc-depth: 0;
  color-scheme: light dark;
  background-color: var(--rc-surface);
  color: var(--rc-text);
}
[palette], [shade], [scheme] {
  background-color: var(--rc-surface);
  color: var(--rc-text);
}
[palette="header"] { --rc-hue: 230; --rc-chroma: .03; font-family: var(--rc-font-sans); font-weight: normal; }
[palette="view"] { --rc-hue: 210; --rc-chroma: .10; font-family: var(--rc-font-sans); font-weight: normal; }
[palette="module"] { --rc-hue: 75; --rc-chroma: .035; font-family: var(--rc-font-sans); font-weight: normal; }
[shade="light"] { --rc-depth: 0; }
[shade="medium"] { --rc-depth: 1; }
[shade="deep"] { --rc-depth: 2; }
[scheme="day"] { color-scheme: light; }
[scheme="night"] { color-scheme: dark; }
`

css(TOKENS, {name: 'ricochet theme', layer: 'ricochet'})

const systemScheme = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day'

/**
 * The theme: applies the configuration item `ricochet-theme` to the page. One instance, created when the module is
 * imported.
 */
class ThemeController extends WController {
  constructor () {
    super()
    /** The theme: `system`, `day` or `night`. */
    this.theme = 'system'
    this.observeItems([THEME_ITEM])
    if (typeof matchMedia === 'function') {
      // a change of the setting of the computer matters when the theme follows it
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (this.theme === 'system') { this.#emit() }
      })
    }
  }

  itemsChanged (items) {
    const value = items[THEME_ITEM]
    const theme = THEMES.has(value) ? value : 'system'
    if (value !== undefined && !THEMES.has(value)) { console.warn(`theme: unknown value '${value}' of ${THEME_ITEM}, 'system' used`) }
    const changed = theme !== this.theme
    this.theme = theme
    if (typeof document !== 'undefined') { document.documentElement.style.colorScheme = COLOR_SCHEME[theme] }
    if (changed) { this.#emit() }
  }

  /** The scheme shown: `day` or `night`. */
  get scheme () { return this.theme === 'system' ? systemScheme() : this.theme }

  #emit () { this.emit('themeChanged', {theme: this.theme, scheme: this.scheme}) }
}

/** The theme of the page. */
export const theme = new ThemeController()

/**
 * Changes the theme, saved in the configuration item `ricochet-theme`.
 * @param {string} value - `system`, `day` or `night`.
 */
export const setTheme = value => {
  console.assert(THEMES.has(value), `setTheme: 'system', 'day' or 'night' expected, not '${value}'`)
  itemStore().setItem(THEME_ITEM, value)
}

// a selector that names palettes only: '[palette="game"]', '[palette=game], [palette="board"]'
const PALETTE_SELECTOR = /^\s*\[palette=(["']?)([\w-]+)\1\]\s*$/

/**
 * The palettes defined in the page: the default palette of the page, then every palette that a CSS rule defines with
 * a selector `[palette="name"]` (the three of Ricochet, those of the application), in the order of the style sheets.
 * The list is read again at each call: it grows with the modules loaded since the start (their CSS).
 *
 * A rule counts when its selector names palettes only and it sets `--rc-hue` or `--rc-chroma`; a value it does not set
 * is the one of the page. Rules inside `@layer`, `@media` or `@supports` are read; a style sheet of another origin
 * cannot be read and is skipped.
 *
 * ```js
 * definedPalettes() // [{name: '', hue: 250, chroma: 0.015}, {name: 'header', hue: 230, chroma: 0.03}, …]
 * ```
 * @returns {Array<{name: string, hue: number, chroma: number}>} The palettes; the page is `name: ''`.
 */
export const definedPalettes = () => {
  const root = getComputedStyle(document.documentElement)
  const page = {name: '', hue: Number(root.getPropertyValue('--rc-hue')), chroma: Number(root.getPropertyValue('--rc-chroma'))}
  const found = new Map() // name → {hue, chroma}, the last rule wins as in CSS
  const visit = rules => {
    for (const rule of rules) {
      if (rule.selectorText !== undefined) {
        const names = rule.selectorText.split(',').map(part => PALETTE_SELECTOR.exec(part)?.[2])
        const hue = rule.style.getPropertyValue('--rc-hue').trim()
        const chroma = rule.style.getPropertyValue('--rc-chroma').trim()
        if (!names.includes(undefined) && (hue !== '' || chroma !== '')) {
          for (const name of names) {
            const palette = found.get(name) ?? {}
            if (hue !== '') { palette.hue = Number(hue) }
            if (chroma !== '') { palette.chroma = Number(chroma) }
            found.set(name, palette)
          }
        }
      }
      if (rule.cssRules !== undefined) { visit(rule.cssRules) }
    }
  }
  for (const sheet of document.styleSheets) {
    let rules
    try { rules = sheet.cssRules } catch { continue } // another origin
    visit(rules)
  }
  return [page, ...[...found].map(([name, {hue, chroma}]) => ({name, hue: hue ?? page.hue, chroma: chroma ?? page.chroma}))]
}
