// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

/**
 * The base of the page: a reset of the styles of the browser, and the classes of printing. Imported by `ui/all.mjs`.
 *
 * ## Reset
 *
 * The browsers do not give the same defaults to every element. The reset makes them equal, then removes the spacing
 * that every application redefines anyway:
 *
 * - **Normalize**: `box-sizing: border-box` everywhere, no margin on `<body>`, the same font sizes for `<pre>`,
 *   `<code>`, `<small>`, `<sub>`, `<sup>`, the font of the page in the fields and the buttons, `<summary>` shown as
 *   a list item…
 * - **Zero spacing**: no margin on the titles, paragraphs, quotes, `<hr>`, `<figure>`, `<pre>`; the titles have the
 *   size and the weight of their block. An application gives them its own sizes and margins.
 * - **Media**: images, videos, canvases and frames are blocks, aligned on the middle when they are made inline.
 * - **Borders**: `border-style: solid` with a width of 0 on every element, so that `border-width: 1px` alone draws a
 *   line.
 *
 * The lists keep their bullets and their indent. The rules are in the cascade layer `reset`, declared before the
 * layer `ricochet` (`@layer reset, ricochet`): the rules of the components win over the reset, and the rules of the
 * application, outside any layer, win over both.
 *
 * ## Printing
 *
 * | Class | On the screen | When printed |
 * | --- | --- | --- |
 * | `not-printable` | shown | hidden: buttons, tools, menus, navigation |
 * | `print-only-block` | hidden | `display: block` |
 * | `print-only-grid` | hidden | `display: grid` |
 * | `print-only-inline-block` | hidden | `display: inline-block` |
 * | `print-only-inline` | hidden | `display: inline`: the address of a link written out, for instance |
 *
 * ```html
 * <span class="print-only-inline">https://example.org</span><a class="not-printable" href="https://example.org">site</a>
 * ```
 *
 * The classes use `!important`: they win over the `display` of any component.
 *
 * @module page-style
 */

import {css} from '../core/css.mjs'

// the order of the layers is set by the first style sheet of the page that names them
if (typeof document !== 'undefined') {
  const order = document.createElement('style')
  order.dataset.css = 'ricochet layers'
  order.textContent = '@layer reset, ricochet;'
  document.head.prepend(order)
}

css(`
*, *::before, *::after { box-sizing: border-box; }
html { line-height: 1.15; }
body { margin: 0; padding: 0; }
pre, code, kbd, samp { font-family: var(--rc-font-mono, monospace); font-size: 1em; }
abbr[title] { border-bottom: none; text-decoration: underline dotted; }
b, strong { font-weight: bolder; }
small { font-size: 80%; }
sub, sup { position: relative; font-size: 75%; line-height: 0; vertical-align: baseline; }
sub { bottom: -.25em; }
sup { top: -.5em; }
button, input, optgroup, select, textarea { font-family: inherit; font-size: 100%; line-height: 1.15; }
legend { padding: 0; }
progress { vertical-align: baseline; }
[type="number"]::-webkit-inner-spin-button, [type="number"]::-webkit-outer-spin-button { height: auto; }
[type="search"] { appearance: textfield; }
summary { display: list-item; }
blockquote, dl, dd, h1, h2, h3, h4, h5, h6, hr, figure, p, pre { margin: 0; }
h1, h2, h3, h4, h5, h6 { font-size: inherit; font-weight: inherit; }
img, video, canvas, audio, iframe, embed, object { display: block; }
img, svg, video, canvas, audio, iframe, embed, object { vertical-align: middle; }
*, *::before, *::after { border-width: 0; border-style: solid; border-color: currentColor; }
`, {name: 'ricochet reset', layer: 'reset'})

css(`
.print-only-block, .print-only-grid, .print-only-inline-block, .print-only-inline { display: none !important; }
@media print {
  .print-only-block { display: block !important; }
  .print-only-grid { display: grid !important; }
  .print-only-inline-block { display: inline-block !important; }
  .print-only-inline { display: inline !important; }
  .not-printable { display: none !important; }
}
`, {name: 'ricochet printing'})
