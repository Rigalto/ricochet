# w-component

Module `w-component` · group `core` · source [`src/core/w-component.mjs`](../../src/core/w-component.mjs)

`WComponent`: a controller bound to a DOM element. `WComponent.define('like-button', LikeButton)` registers the
class of the **custom element** `<like-button>`, a native Custom Element in light DOM (no Shadow DOM): the browser
mounts it as soon as it is in the page and its class is defined, even if the element was inserted before its module
was loaded. `this.element` is the element.

- **Mounting**: the kernel creates the component, then calls `attach()`. Custom elements are mounted by the browser,
  but not before the first `WComponent.render()` (called by `start()`): those of the initial page wait until the
  configuration items and the route are ready. `innerHTML(html)` replaces the content of the component; the custom
  elements it holds are mounted by the browser.
- **Detaching**: when the element leaves the page, the kernel releases every subscription, timer, animation, task,
  DOM listener and keyboard declaration of the component, then calls `detach()` if it exists. An element moved
  elsewhere in the page keeps its component.
- **Attributes**: a class that declares `static observedAttributes = ['icon', 'no-label']` gets
  `iconChanged(newValue, oldValue)` and `noLabelChanged(…)` called after `attach()` with the current values, then at
  each change, through `attributeChangedCallback`. `observeAttributes()` does the same from `attach()`, for
  attributes known only when the component runs.
- **Display**: a custom element is `inline` for the browser, like a `<span>`. The kernel gives each defined element
  `display: block`, like a `<div>`, in the `ricochet` cascade layer: the CSS of the application or of the component
  wins over it. A class may choose another value with `static display = 'inline'` (or `'flex'`, `'contents'`…).
- **Actions declared in HTML**: `data-item`/`data-value`, `data-event`/`data-param`, `data-path`, `data-url` and
  `data-paste` on the clicked element and its parents run without any handler (see the `actions` module).
- **Styles**: `WComponent.css(…)` adds CSS rules written next to the component (see the `css` module).

## Exports

| Name | Kind | Description |
| --- | --- | --- |
| `WComponent` | class | Base class of components bound to a DOM element. |
