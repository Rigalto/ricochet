# page-style

Module `page-style` · group `ui` · source [`src/ui/page-style.mjs`](../../src/ui/page-style.mjs)

The base of the page: a reset of the styles of the browser, and the classes of printing. Imported by `ui/all.mjs`.

## Reset

The browsers do not give the same defaults to every element. The reset makes them equal, then removes the spacing
that every application redefines anyway:

- **Normalize**: `box-sizing: border-box` everywhere, no margin on `<body>`, the same font sizes for `<pre>`,
  `<code>`, `<small>`, `<sub>`, `<sup>`, the font of the page in the fields and the buttons, `<summary>` shown as
  a list item…
- **Zero spacing**: no margin on the titles, paragraphs, quotes, `<hr>`, `<figure>`, `<pre>`; the titles have the
  size and the weight of their block. An application gives them its own sizes and margins.
- **Media**: images, videos, canvases and frames are blocks, aligned on the middle when they are made inline.
- **Borders**: `border-style: solid` with a width of 0 on every element, so that `border-width: 1px` alone draws a
  line.

The lists keep their bullets and their indent. The rules are in the cascade layer `reset`, declared before the
layer `ricochet` (`@layer reset, ricochet`): the rules of the components win over the reset, and the rules of the
application, outside any layer, win over both.

## Printing

| Class | On the screen | When printed |
| --- | --- | --- |
| `not-printable` | shown | hidden: buttons, tools, menus, navigation |
| `print-only-block` | hidden | `display: block` |
| `print-only-grid` | hidden | `display: grid` |
| `print-only-inline-block` | hidden | `display: inline-block` |
| `print-only-inline` | hidden | `display: inline`: the address of a link written out, for instance |

```html
<span class="print-only-inline">https://example.org</span><a class="not-printable" href="https://example.org">site</a>
```

The classes use `!important`: they win over the `display` of any component.
