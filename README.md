# lynx-css

Run a web app's CSS and SVG in a [Lynx](https://lynxjs.org) app. It was written to bring a Tailwind-styled Next.js
site to Lynx with the site's own components unchanged, and is used by the fromband app.

It has three parts:

- **A build-time CSS converter** (`toLynxCss`) that turns the stylesheet a browser reads into one Lynx draws, answered
  for one phone.
- **SVG helpers** that write JSX drawings as markup and make icon files drawable by Lynx's `<svg>`.
- **iOS and Android native elements** for what Lynx does not draw: backdrop blur, CSS blend modes, the pixels of
  pictures for a canvas, and text fields that take `autocapitalize`.

Requires Node 22.12 or later, which loads ES modules through `require`.

## The CSS converter

```js
const { toLynxCss } = require("@fromband/lynx-css");

const { css, computed, variables, tokens, dropped } = toLynxCss(webCss, {
  viewport: { width: 402, height: 874 },
  contentWidth: 370,
});
```

`webCss` is the compiled stylesheet (Tailwind's output, CSS modules, anything else). The converter answers every media
query, container query and screen unit for `viewport` at build time, so the app evaluates none, and returns:

- `css`: the stylesheet for Lynx. Token values are written into the rules that use them, `rem` becomes pixels,
  `[data-x="y"]` and `:disabled` become classes, equal-column grids become wrapping flex rows, and `block` and `inline`
  become Lynx's `linear`.
- `computed`: declarations that depend on the screen or safe area at run time, by class, for the element layer to
  resolve (`height: 50vh` becomes `calc(var(--screen-height) * 0.5)`).
- `variables`, `tokens`, `cascade`, `darkCascade`, `textColors`: tables the element layer reads to resolve custom
  properties set on elements, light and dark tokens, and inherited values.
- `states`, `tags`, `positions`, `pseudos`: the attributes, tags and pseudo-elements the stylesheet selects on, which the
  element layer turns into classes and boxes.
- `dropped`: how many rules were dropped and why (`:hover`, `:has`, `::` and the like).

### Options

| Option | What it is |
| --- | --- |
| `viewport` | The phone's size in points. Required. |
| `contentWidth` | The width a page's content takes, which `repeat(auto-fill, minmax(…))` columns divide. Required. |
| `usedClasses` | `(selector) => boolean`: keep only the selectors your app uses. |
| `alwaysMatching` | Attributes the app always has on its root (`["data-theme-glass"]`): their conditions are dropped and their rules kept. |
| `darkVariant` | The selector your `dark:` variant writes, such as `:where(.dark, .dark *)`. Rules under it are answered by a `.dark` ancestor. |
| `runtimeTokens` | Custom properties code sets on elements (`style={{ "--tint": … }}`), which classes must read as they draw. |

`matchesMedia(query, viewport)` (from `@fromband/lynx-css/media`) answers one media query for a touch phone of that
size: no hover, a coarse pointer, light mode, no reduced motion.

## SVG helpers

From `@fromband/lynx-css/svg-markup`:

- `svgMarkup(tag, props)` writes a JSX drawing as SVG text, since Lynx draws an `<svg>` from markup rather than an element
  per shape. Components mark the tag they draw with a static `svgTag`.
- `strictMarkup(markup)` makes trusted markup read as XML: one namespace, and the first of an attribute given twice.
- `drawableMarkup(markup)` copies the stops of a linked gradient (`xlink:href="#id"`) into the gradient that links to it
  and drops `filter` references, neither of which Lynx's renderer draws.

## Native elements

### iOS

Add the files in `ios/` to your app target and register them with your `LynxConfig`:

```swift
config.register(LCImagePixels.self)
for (name, element) in [("x-backdrop-blur", "LCBackdropBlur"), ("x-blend", "LCBlend"), ("input", "LCInput"), ("textarea", "LCTextArea")] {
  if let type = NSClassFromString(element) { config.registerUI(type, withName: name) }
}
```

| Element or module | What it does | Props |
| --- | --- | --- |
| `<x-backdrop-blur>` | `backdrop-filter: blur()`: blurs what lies behind it by a radius in points, with an optional fade. | `radius`, `fade-direction` (`down`, `up`, `left`, `right`), `fade-stops` |
| `<x-clip>` | Android only: a view that draws within its `clip-path`, which Lynx on Android applies only to scroll views, images and a few other elements. On iOS every view takes `clip-path`. | — |
| `<x-blend>` | `mix-blend-mode`: composites the element and what it holds with what lies behind it. | `mode` (a CSS blend mode, such as `hard-light`) |
| `<input>`, `<textarea>` | Lynx's text fields with `autocapitalize`. | `autocapitalize` (`none`, `sentences`, `words`, `characters`) |
| `ImagePixels` module | Pixels for a canvas: `load(url, callback)` decodes a picture once, `read(width, height, draws, region)` returns RGBA bytes. | — |

`LCImagePixels.h` needs to be visible to Swift through your bridging header.

### Android

Add `android/` to your app module's Kotlin sources, with Lynx's `xelement`, `xelement-input` and `xelement-blur-view`
as dependencies, and register them with your `LynxViewBuilder`. The text fields keep
Lynx's own measuring of their text:

```kotlin
builder.registerModule("ImagePixels", LCImagePixels::class.java)
builder.addBehavior(object : Behavior("x-backdrop-blur") { override fun createUI(context: LynxContext) = LCBackdropBlur(context) })
builder.addBehavior(object : Behavior("x-blend") { override fun createUI(context: LynxContext) = LCBlend(context) })
builder.addBehavior(object : Behavior("x-clip") { override fun createUI(context: LynxContext) = LCClip(context) })
val lynx = XElementBehaviors().create()
for ((name, create) in listOf("input" to ::LCInput, "textarea" to ::LCTextArea)) {
  val original = lynx.first { it.name == name }
  builder.addBehavior(object : Behavior(name, original.supportUIFlatten(), original.supportCreateAsync(), original.needProcessDirection(), original.supportFragmentLayerRenderer()) {
    override fun createUI(context: LynxContext) = create(context)
    override fun createShadowNode() = original.createShadowNode()
  })
}
```

The table above holds for both systems; Android blends from API 29 and draws `<x-blend>` unblended before it.

## Tests

```sh
npm test
```

## Licence

MIT, © fromband LLC.
