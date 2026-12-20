const postcss = require("postcss");
const selectorParser = require("postcss-selector-parser");
const valueParser = require("postcss-value-parser");
const { transform } = require("lightningcss");
const { matchesMedia } = require("./media.cjs");
const { comparesLengths, solveDeclaration } = require("./css-math.js");

const MAX_SELECTOR_BRANCHES = 24;
const CHROME_60 = 60 << 16;
const UNSUPPORTED_PSEUDOS = /(?<!\\)::|(?<!\\):(?:hover|focus|focus-visible|focus-within|has|nth-last|nth-of|first-of|last-of|only|empty|open|checked|autofill|read-only|placeholder|lang|dir|target|link|visited|host|popover|fullscreen|modal|user-|invalid|-)/;
const SIDES = ["top", "right", "bottom", "left"];
const TRANSFORM = "translate(var(--tw-translate-x, 0px), var(--tw-translate-y, 0px)) rotate(var(--tw-rotate, 0deg)) scale(var(--tw-scale-x, 1), var(--tw-scale-y, 1))";
/** Lynx's own `block` shrinks a flex child to its content; its `linear` stacks and fills as a web block does. */
const LYNX_DISPLAY = { "inline-flex": "flex", "inline-grid": "grid", "inline-block": "linear", inline: "linear", "flow-root": "linear", block: "linear" };
const OWN_LAYER = "translateZ(0px)";
/** A gradient's interpolation colour space (`to top in oklab`), which Lynx does not read. */
const withoutColorSpace = (value) => value.replace(/\s+in\s+(?:oklab|oklch|srgb|srgb-linear|lab|lch|hsl|hwb|display-p3)(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?\b/g, "");
const DROPPED_PROPERTIES = /^(?:-webkit-(?!line-clamp)|-moz-|-ms-|appearance|cursor|user-select|outline|content$|container|will-change|contain|overscroll|scroll|touch-action|text-rendering|font-feature|font-variation|font-synthesis|font-optical|font-kerning|color-scheme|accent-color|caret|resize|break|page-break|tab-size|hyphens|isolation|backdrop-filter|columns|column-(?!gap)|table|caption|border-collapse|border-spacing|list-style|mix-blend|mask(?!-image$)|interpolate|text-underline|text-wrap-mode|animation-timeline|view-transition|offset|forced|field-sizing|content-visibility|unicode-bidi|writing-mode|quotes|zoom|src)/;

/** `[data-a="b"]`, `:disabled` and the like become classes, which the element layer adds from the same props. */
function stateClass(attribute, value) {
  return value === undefined ? `is-${attribute}` : `is-${attribute}--${value.replace(/[^\w-]/g, "_")}`;
}

function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "(") depth += 1;
    else if (text[index] === ")") depth -= 1;
    else if (text[index] === separator && depth === 0) {
      parts.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  return [...parts, text.slice(start).trim()].filter(Boolean);
}

/** One selector per combination of its `:is()` and `:where()` arguments. */
function expandSelector(selector) {
  let branches = [selector];
  for (;;) {
    const index = branches.findIndex((branch) => /:(?:is|where)\(/.test(branch));
    if (index < 0) return branches;
    if (branches.length > MAX_SELECTOR_BRANCHES) return [];
    const branch = branches[index];
    const match = branch.match(/:(?:is|where)\(/);
    const open = match.index + match[0].length;
    let depth = 1;
    let close = open;
    while (depth > 0) {
      if (branch[close] === "(") depth += 1;
      else if (branch[close] === ")") depth -= 1;
      close += 1;
    }
    const before = branch.slice(0, match.index);
    const after = branch.slice(close);
    const options = splitTopLevel(branch.slice(open, close - 1), ",").map((option) => {
      const compound = before.split(/[\s>+~]/).pop();
      // `.a:is(.b *)`: the argument names an ancestor of the element the rest of the selector is on.
      const ancestor = option.match(/^(.*\S)\s+\*$/);
      if (ancestor) return `${before.slice(0, before.length - compound.length)}${ancestor[1]} ${compound}${after}`;
      if (/\s/.test(option) && compound) return null;
      return `${before}${option}${after}`;
    });
    branches = [...branches.slice(0, index), ...options.filter(Boolean), ...branches.slice(index + 1)];
  }
}

const STEP = /^(-?)n(?:\+(\d+))?$/;
/** `:nth-child(n + 3)` and its kin as classes on the child, which its parent hands out (`positions.ts`). */
function positionClasses(pseudo) {
  if (pseudo.value === ":first-child") return ["is-first"];
  if (pseudo.value === ":last-child") return ["is-last"];
  const formula = pseudo.nodes[0].toString().replace(/\s+/g, "");
  if (formula === "odd" || formula === "2n+1") return ["is-odd"];
  if (formula === "even" || formula === "2n") return ["is-even"];
  if (/^\d+$/.test(formula)) return [`is-from-${formula}`, `is-to-${formula}`];
  const step = formula.match(STEP);
  return step?.[2] ? [`is-${step[1] ? "to" : "from"}-${step[2]}`] : undefined;
}

/** The classes of the element before a child combinator, or of the element itself when no parent is named. */
function positionOwner(pseudo) {
  let node = pseudo;
  while (node.prev() && node.prev().type !== "combinator") node = node.prev();
  const combinator = node.prev();
  const classes = [];
  if (combinator?.value.trim() === ">") {
    for (let parent = combinator.prev(); parent && parent.type !== "combinator"; parent = parent.prev()) if (parent.type === "class") classes.push(parent.value);
    return { parent: true, classes };
  }
  for (let own = node; own && own.type !== "combinator"; own = own.next()) if (own.type === "class") classes.push(own.value);
  return { parent: false, classes };
}

/** `.a ~ *`: Lynx does not undo it once `.a` is gone. */
const EVERY_SIBLING = /[~+]\s*\*/;

/** Takes an ancestor every element has out of a selector, with the space after it. */
function alwaysMatches(node) {
  const next = node.next();
  const alone = (!node.prev() || node.prev().type === "combinator" || node.prev().value === "html") && next?.type === "combinator";
  if (alone) next.remove();
  if (node.prev()?.value === "html") node.prev().remove();
  node.remove();
}

/** A `:before` or `:after` of the element the selector ends on; one on a bare `*` is left out. */
const PSEUDO_BOX = /(?<=[\w\])])::?(before|after)$/;
const COMPOUND_CLASSES = /\.((?:[\w-]|\\.)+)/g;
const LAST_COMPOUND = /(?:^|[\s>+~])([^\s>+~]+)$/;

/**
 * Lynx draws no `::before` or `::after`, so the app draws them as a child (`pseudo-before`, `pseudo-after`): the rule
 * selects that child, and the class lists that give an element one are listed for the app.
 */
function asPseudoBox(text, pseudos) {
  const match = text.match(PSEUDO_BOX);
  if (!match) return text;
  const head = text.slice(0, -match[0].length);
  const own = [...(head.match(LAST_COMPOUND)?.[1] ?? "").matchAll(COMPOUND_CLASSES)].map(([name]) => className(name));
  pseudos[match[1]].add(JSON.stringify(own));
  return `${head} > .pseudo-${match[1]}`;
}

function toLynxSelector(given, states, positions, tags, pseudos, alwaysMatching) {
  const pseudo = given.match(PSEUDO_BOX);
  if (/::?(?:before|after)$/.test(given) && !pseudo) return null;
  const selector = pseudo ? given.slice(0, -pseudo[0].length) : given;
  if (UNSUPPORTED_PSEUDOS.test(selector) || EVERY_SIBLING.test(selector)) return null;
  let supported = true;
  const text = selectorParser((root) => {
    root.walkAttributes((node) => {
      // An attribute the app always has on its root (`alwaysMatching`) holds, so the condition goes and its rules stay.
      if (alwaysMatching.has(node.attribute)) return alwaysMatches(node);
      if (node.operator && node.operator !== "=") supported = false;
      else {
        states.add(node.attribute);
        node.replaceWith(selectorParser.className({ value: stateClass(node.attribute, node.operator ? node.value : undefined) }));
      }
    });
    root.walkPseudos((node) => {
      if (/^:(?:first|last|nth)-child$/.test(node.value)) {
        const classes = positionClasses(node);
        if (!classes) return void (supported = false);
        const negated = node.parent.parent?.value === ":not";
        const owner = positionOwner(negated ? node.parent.parent : node);
        if (negated && classes.length > 1) return void (supported = false);
        owner.classes.forEach((name) => (owner.parent ? positions.parents : positions.children).add(name));
        classes.filter((name) => /\d/.test(name)).forEach((name) => positions.steps.add(name));
        node.replaceWith(...classes.map((value) => selectorParser.className({ value })));
        return;
      }
      if (node.value === ":disabled" || node.value === ":enabled") {
        states.add("disabled");
        if (node.value === ":disabled") node.replaceWith(selectorParser.className({ value: stateClass("disabled") }));
        else supported = false;
      } else if (node.value === ":not" && node.nodes.some((inner) => inner.nodes.length !== 1)) supported = false;
    });
    root.walkTags((node) => {
      if (["html", "body"].includes(node.value)) return;
      tags.add(node.value);
      node.replaceWith(selectorParser.className({ value: `tag-${node.value}` }));
    });
  }).processSync(selector);
  return supported ? asPseudoBox(pseudo ? `${text}:${pseudo[1]}` : text, pseudos) : null;
}

const HUGE_RADIUS = /3\.40282e38px/g;
const ASSET_ORIGIN = "https://from.band";
/** A colour stop over a stretch (`#000 18% 78%`) as the two stops it stands for. */
const doubledStops = (value) => value.replace(/(#[\da-f]+|rgba?\([^()]*\))\s+([\d.]+(?:%|px))\s+([\d.]+(?:%|px))/gi, "$1 $2, $1 $3");
const remoteAssets = (value) => value.replace(/url\((["']?)\/assets\//g, `url($1${ASSET_ORIGIN}/assets/`);
const safeArea = (value) => value.replace(/env\(safe-area-inset-(top|bottom)(?:,[^)]*)?\)/g, "var(--safe-area-$1)").replace(/env\([^)]*\)/g, "0px").replace(/(-?)([\d.]+)[dsl]?vh\b/g, (_, sign, share) => `calc(var(--screen-height) * ${sign}${Number(share) / 100})`);

/** An SVG filter in a data address, and the placeholder address a documentation comment holds. */
const UNDRAWABLE_IMAGE = /url\(["']?(?:data:image\/svg|\/assets\/\.\.\.)/;

const ROOT_FONT_SIZE = 16;
/** Where no element can measure its container, a container is taken as the phone's width: those that set a size by one span it. */
const CONTAINER_UNIT = /(?<![\w.#-])(-?\d*\.?\d+)cq(i|w|h|b)\b/g;
const containerAsScreen = (value) => value.replace(CONTAINER_UNIT, (_, count, axis) => `${count}${axis === "i" || axis === "w" ? "vw" : "vh"}`);
/** A phone stands upright, so its larger side is its height: Lynx has no `vmax` or `vmin`, and takes its own `vh` here. */
const uprightUnits = (value) => value.replace(/(\d)vmax\b/g, "$1vh").replace(/(\d)vmin\b/g, "$1vw");
const remInPixels = (value) => value.replace(/(?<![\w.#-])(-?\d*\.?\d+)rem\b/g, (_, count) => `${Number((parseFloat(count) * ROOT_FONT_SIZE).toFixed(4))}px`);
const inPixels = (value) => remInPixels(containerAsScreen(value));

const reduced = new Map();
/** Colour functions and arithmetic worked out, for a value that holds no variable. */
function reduceValue(property, value) {
  if (!/color-mix|oklch|oklab|calc\(|lab\(|lch\(|light-dark/.test(value) || value.includes("var(")) return value;
  const key = `${property}:${value}`;
  if (!reduced.has(key)) {
    const probe = property.startsWith("--") ? (/color-mix|oklch|oklab|lab\(|lch\(/.test(value) ? "color" : "width") : property;
    let result = value;
    try {
      const css = transform({ filename: "value.css", code: Buffer.from(`a{${probe}:${value}}`), targets: { chrome: CHROME_60 }, errorRecovery: true }).code.toString();
      const declaration = postcss.parse(css).first?.first;
      if (declaration) result = declaration.value;
    } catch {
      result = value;
    }
    reduced.set(key, result);
  }
  return reduced.get(key);
}

function substitute(value, lookup, seen = new Set()) {
  if (!value.includes("var(")) return value;
  const tree = valueParser(value);
  tree.walk((node) => {
    if (node.type !== "function" || node.value !== "var") return;
    const name = node.nodes[0].value;
    const fallback = node.nodes.length > 2 ? valueParser.stringify(node.nodes.slice(2)).trim() : undefined;
    const known = seen.has(name) ? undefined : lookup(name);
    if (known === undefined) {
      if (fallback === undefined) return false;
      const inner = substitute(fallback, lookup, seen);
      Object.assign(node, { type: "word", value: `var(${name}, ${inner})` });
      return false;
    }
    Object.assign(node, { type: "word", value: substitute(known, lookup, new Set([...seen, name])) });
    return false;
  });
  return tree.toString();
}

/** A selector under the web's `dark:` variant (`darkVariant`) as one under a `.dark` ancestor, which is how the app answers it. */
const inDark = (selector, darkVariant) => (selector.includes(darkVariant) ? `.dark ${selector.replaceAll(darkVariant, "")}` : selector);

const IMPORTANT = 1e6;
const CASCADED = ["display", "overflow", "overflow-x", "overflow-y", "object-fit", "object-position", "width", "height", "-x-line-clamp", "text-overflow", "background-color", "position", "font-size", "text-transform", "aspect-ratio", "min-height", "max-height", "visibility",
  "padding-left", "padding-right", "padding-top", "padding-bottom", "margin-left", "margin-right", "row-gap", "column-gap", "scroll-padding-left", "mask-image", "text-wrap", "text-align", "flex-direction", "align-items", "align-self", "zoom"];
const className = (selector) => selector.slice(1).replace(/\\/g, "");
const SINGLE_CLASS = /^\.(?:[\w-]|\\.)+$/;
const DARK_CLASS = /^\.dark ?(\.(?:[\w-]|\\.)+)$/;
/** The class a rule is about when it is about one class alone, and whether it holds only in a dark part of the page. */
/** A class that holds only while its element lacks a state attribute (`.stage:not([data-scrolled])`). */
const UNLESS_STATE = /^(\.(?:[\w-]|\\.)+):not\(\.is-([\w-]+)\)$/;
/** A class inside another (`.lpa .lpa-h1`), and how many rules make the outer one a scope. */
const SCOPED = /^\.((?:[\w-]|\\.)+) \.((?:[\w-]|\\.)+)$/;
const LEAST_SCOPE_RULES = 10;
function subjectOf(selector) {
  if (SINGLE_CLASS.test(selector)) return { name: className(selector), dark: false };
  const unless = selector.match(UNLESS_STATE);
  if (unless) return { name: className(unless[1]), dark: false, unless: unless[2] };
  const match = selector.match(DARK_CLASS);
  return match ? { name: className(match[1]), dark: true } : undefined;
}
const DEFAULT_GRID_GAP = 12;

/** How many equal columns a template makes across `contentWidth`, or undefined where its columns differ. */
function equalColumns(template, contentWidth) {
  const fill = template.match(/^repeat\((?:auto-fill|auto-fit),\s*minmax\((?:min\()?([\d.]+)(px|rem)/);
  if (fill) {
    const least = parseFloat(fill[1]) * (fill[2] === "rem" ? 16 : 1);
    return Math.max(1, Math.floor((contentWidth + DEFAULT_GRID_GAP) / (least + DEFAULT_GRID_GAP)));
  }
  const repeated = template.match(/^repeat\((\d+),\s*(?:minmax\(0(?:px)?,\s*1fr\)|1fr)\)$/);
  if (repeated) return Number(repeated[1]);
  const tracks = splitTopLevel(template, " ");
  return tracks.every((track) => /^(?:1fr|minmax\(0(?:px)?,\s*1fr\))$/.test(track)) ? tracks.length : undefined;
}

/** A move written as its own value (`rotate: 45deg`), in the variables `TRANSFORM` reads. */
function ownMove(property, value) {
  if (property === "rotate") return [["--tw-rotate", value === "none" ? "0deg" : value]];
  const [x, y = property === "scale" ? x : "0px"] = value === "none" ? [property === "scale" ? "1" : "0px"] : splitTopLevel(value, " ");
  return [[`--tw-${property}-x`, x], [`--tw-${property}-y`, y]];
}
/** On the web these belong to one element; in Lynx a child would take its parent's, so each class that moves starts from rest. */
const AT_REST = "--tw-translate-x:0px;--tw-translate-y:0px;--tw-rotate:0deg;--tw-scale-x:1;--tw-scale-y:1";

/** Less than a physical pixel: cells rounded up to whole ones would no longer fit their row. */
const HAIR = "0.34px";
/**
 * Equal columns as a wrapping row: a Lynx grid leaves a height that follows from a width (a square cover) out of its
 * rows, while a flex line counts it. The gap reaches the cells through `--grid-gap`.
 */
const gridAsRow = (selectors, columns) => [
  `${selectors.join(",")}{display:flex;flex-direction:row;flex-wrap:wrap;--grid-columns:${columns}}`,
  `${selectors.map((selector) => `${selector}>*`).join(",")}{width:calc((100% - var(--grid-gap, 0px) * ${columns - 1}) / ${columns} - ${HAIR});min-width:0px}`,
];

/** Tells a grid's cells its gap. Only a grid sets it: a cell that lays out its own children has a gap of its own. */
const gridGaps = (gaps, gridClasses) =>
  gaps.map(([selectors, gap]) => `${selectors.flatMap((selector) => gridClasses.map((grid) => `${selector}${grid}`)).join(",")}{--grid-gap:${gap}}`);

/** A cell over several of those columns, or the whole row (`1 / -1`). */
function spanInRow(selectors, value) {
  if (value === "1 / -1") return [`${selectors.join(",")}{width:100%}`];
  const count = Number(value.match(/^span (\d+)/)?.[1]);
  if (!count) return [];
  const gap = "var(--grid-gap, 0px)";
  return [`${selectors.join(",")}{width:calc((100% - ${gap} * (var(--grid-columns) - 1)) / var(--grid-columns) * ${count} + ${gap} * ${count - 1} - ${HAIR})}`];
}

/**
 * A positioned element paints over the plain ones beside it and holds the order of what is inside it. Left to itself
 * Lynx lifts an inner `z-index` out of it and, between equal ones, draws the later mounted on top.
 */
const POSITIONED = ".absolute{z-index:0}\n.top-full,.bottom-full{height:max-content}";
/** A drawn `::before` or `::after` stands out of the flow unless its rule says otherwise, so it takes no gap. */
const FITS_CONTAINER = /^tan\(atan2\(100cqw,\s*([\d.]+)px\)\)$/;
const PSEUDO_SUBJECT = /\.pseudo-(?:before|after)$/;
const PSEUDO_BOXES = ".pseudo-before,.pseudo-after{position:absolute}";
/** A table as rows of equal cells. */
const TABLES = ".table-tr{display:flex;flex-direction:row}\n.table-td,.table-th{display:flex;flex-direction:column;justify-content:center;flex:1 1 0px;min-width:0px}";
const INHERITED = /^(?:color|font-size|font-weight|font-family|line-height|letter-spacing|text-align)$/;

const ROOT_SCOPE = /^(?::root|:host|html|body)(?::not\([^)]*\))?$/;
const DARK_SCOPE = /^(?:\.dark|:root\.dark|html\.dark)$/;

/**
 * The web's compiled stylesheet as Lynx reads it: queries answered for the phone, nesting and layers gone, tokens
 * flattened, colours worked out, and state selectors turned into classes.
 */
/**
 * Web CSS as Lynx draws it, answered for one phone at build time.
 * - `viewport`: the phone's size, which media and container queries and screen units are answered for.
 * - `contentWidth`: the width a page's content takes on it, which auto-filled grid columns divide.
 * - `usedClasses`: whether a selector is worth keeping; every selector is kept without it.
 * - `alwaysMatching`: attributes the app always has on its root, whose conditions are dropped and rules kept.
 * - `darkVariant`: the selector the web's `dark:` variant writes, answered in the app by a `.dark` ancestor.
 * - `runtimeTokens`: custom properties code sets on elements, which classes must read as they draw.
 */
function toLynxCss(source, { viewport, contentWidth, usedClasses, alwaysMatching = [], darkVariant, runtimeTokens: setOnElements = [] }) {
  const alwaysOn = new Set(alwaysMatching);
  const runtime = new Set(setOnElements);
  const answered = postcss.parse(source);
  answered.walkRules((rule) => {
    if (darkVariant && rule.selector.includes(darkVariant)) rule.selector = rule.selectors.map((selector) => inDark(selector, darkVariant)).join(",");
  });
  const flat = postcss.parse(transform({ filename: "web.css", code: Buffer.from(answered.toString()), targets: { safari: 15 << 16 }, errorRecovery: true }).code.toString());
  const initial = new Map();
  const uninherited = new Set();
  const dropped = new Map();
  const drop = (reason) => dropped.set(reason, (dropped.get(reason) ?? 0) + 1);

  flat.walkAtRules("property", (rule) => {
    rule.walkDecls("initial-value", (declaration) => initial.set(rule.params.trim(), declaration.value));
    rule.walkDecls("inherits", (declaration) => declaration.value.trim() === "false" && uninherited.add(rule.params.trim()));
    rule.remove();
  });
  flat.walkAtRules("layer", (rule) => {
    if (!rule.nodes || rule.params === "properties") return rule.remove();
    // Lynx elements carry no browser defaults to reset, so the base layer only brings its tokens.
    if (rule.params === "base") rule.walkDecls(/^[^-]/, (declaration) => declaration.remove());
    rule.replaceWith(rule.nodes);
  });
  for (let pending = true; pending; ) {
    pending = false;
    flat.walkAtRules(/^(?:media|container|supports|starting-style|layer)$/, (rule) => {
      pending = true;
      const keep = rule.name === "supports" ? !/^not\b|-webkit-hyphens|-moz-/.test(rule.params) : rule.name !== "starting-style" && rule.nodes && matchesMedia(rule.params, viewport);
      if (keep) rule.replaceWith(rule.nodes);
      else rule.remove();
    });
  }

  const light = new Map();
  const dark = new Map();
  flat.walkRules((rule) => {
    if (rule.parent.type === "atrule") return;
    const scopes = rule.selectors;
    const target = scopes.some((scope) => ROOT_SCOPE.test(scope)) ? light : scopes.some((scope) => DARK_SCOPE.test(scope)) ? dark : undefined;
    if (!target) return;
    rule.walkDecls(/^--/, (declaration) => {
      target.set(declaration.prop, declaration.value);
      declaration.remove();
    });
    if (!rule.nodes.length) rule.remove();
  });
  const scoped = new Set();
  /** The values each variable set below the root is given, for a mix Lynx cannot work out with one in it. Only a fixed value
   * stands in for it: one made of other variables (`--tint: var(--brand)`) may be set again inline as
   * the page runs, which a stylesheet cannot see. */
  const scopedValues = new Map();
  flat.walkDecls(/^--/, (declaration) => {
    if (declaration.parent.parent.type !== "atrule") scoped.add(declaration.prop);
    scopedValues.set(declaration.prop, (scopedValues.get(declaration.prop) ?? new Set()).add(declaration.value));
  });
  const onlyValue = (name) => {
    const values = scopedValues.get(name);
    const value = values?.size === 1 ? [...values][0] : undefined;
    return value?.includes("var(") ? undefined : value;
  };
  const lightToken = (name) => light.get(name);
  const darkToken = (name) => dark.get(name) ?? light.get(name);
  const states = new Set();
  const tags = new Set();
  const positions = { parents: new Set(), children: new Set(), steps: new Set() };
  const pseudos = { before: new Set(), after: new Set() };
  /** What each class sets of the properties the element layer must know, with its place in the cascade. */
  const cascade = {};
  const darkCascade = {};
  const moving = new Set();
  let place = 0;
  const runtimeTokens = new Set();
  const normal = [];
  const grids = [];
  const spans = [];
  const gaps = [];
  const gridClasses = [];
  /** The classes that make an element a container, whose box the container lengths inside it follow. */
  const containers = new Set();
  const important = [];

  const declare = (property, value, output) => {
    if (property === "inset") {
      const parts = splitTopLevel(value.replace(/\s+/g, " "), " ");
      SIDES.forEach((side, index) => output.push([side, parts[index] ?? parts[index - 2] ?? parts[0]]));
    } else if (/^(padding|margin)-(inline|block)$/.test(property)) {
      const [, box, axis] = property.match(/^(padding|margin)-(inline|block)$/);
      const [start, end = start] = splitTopLevel(value, " ");
      const [first, second] = axis === "inline" ? ["left", "right"] : ["top", "bottom"];
      output.push([`${box}-${first}`, start], [`${box}-${second}`, end]);
    } else if (/^inset-(inline|block)$/.test(property)) {
      const [first, second] = property.endsWith("inline") ? ["left", "right"] : ["top", "bottom"];
      output.push([first, value], [second, value]);
    } else if (property === "translate" || property === "scale" || property === "rotate") {
      if (!value.includes("var(--tw-")) output.push(...ownMove(property, value));
      output.push(["transform", TRANSFORM]);
    }
    else if (property === "-webkit-line-clamp") output.push(["-x-line-clamp", value]);
    // Lynx reads the line of a text decoration only through the shorthand.
    else if (property === "text-decoration-line") output.push(["text-decoration", value]);
    else if (property === "position" && value === "-webkit-sticky") return;
    else if (property === "display") output.push([property, LYNX_DISPLAY[value] ?? value]);
    // `zoom: tan(atan2(100cqw, 406px))` draws a box laid out 406px wide at its container's width, which the app does itself.
    else if (property === "zoom") {
      const fitted = value.match(FITS_CONTAINER);
      if (fitted) output.push([property, `${fitted[1]}px`]);
    }
    else output.push([property, value]);
  };

  /** Lynx draws one filter function at a time, and a drop shadow only under words. */
  /** A rule's own transform already makes it a layer, so the one `isolation` stands for gives way to it. */
  const oneTransform = (pairs) => (pairs.filter(([property]) => property === "transform").length > 1 ? pairs.filter(([property, value]) => property !== "transform" || value !== OWN_LAYER) : pairs);
  const oneFilter = (pairs) => pairs.flatMap(([property, value]) => {
    if (property !== "filter") return [[property, value]];
    const own = value.startsWith("var(--tw-") ? pairs.flatMap(([name, part]) => (/^--tw-(?:blur|brightness|grayscale|drop-shadow)$/.test(name) ? [part] : [])).join(" ") : value;
    const shadow = own.match(/drop-shadow\(((?:[^()]|\([^()]*\))*)\)/);
    const shape = own.match(/(?:blur|brightness|grayscale)\((?:[^()]|\([^()]*\))*\)/g);
    // A picture's shadow is its own shape in black, which an image draws with a tint.
    const tint = shape?.includes("brightness(0)") ? [["--picture-tint", "#000"]] : [];
    if (shape) return [...tint, ["filter", shape.find((part) => part.startsWith("blur")) ?? shape[0]]];
    return shadow ? [["text-shadow", shadow[1]]] : [];
  });
  /** With `keepsContainer` a container length stays as written, for a rule the element layer works out for the element's container. */
  const convert = (declaration, token, keepsContainer = false) => {
    const output = [];
    declare(declaration.prop, declaration.value, output);
    return output.flatMap(([property, raw]) => {
      // Lynx starts a stacking context of its own for a transform, which is what `isolation: isolate` asks for.
      if (property === "isolation") return raw === "isolate" ? [["transform", OWN_LAYER]] : [];
      if ((property !== "zoom" && DROPPED_PROPERTIES.test(property)) || UNDRAWABLE_IMAGE.test(raw)) return [];
      const withInitial = raw.replace(/var\((--tw-[\w-]+)\)/g, (match, name) => (initial.has(name) ? `var(${name}, ${initial.get(name)})` : match));
      const mixes = /color-mix|light-dark/.test(withInitial);
      if (/^(?:inherit|unset|revert|revert-layer)$/.test(raw) && !INHERITED.test(property)) return [];
      const value = reduceValue(property, (keepsContainer ? remInPixels : inPixels)(substitute(withInitial, (name) => {
        if (!light.has(name) && !dark.has(name)) return mixes ? onlyValue(name) : undefined;
        const known = token(name);
        // A variable stays one only where its value can change as the app runs: Lynx resolves one level of them.
        const changes = scoped.has(name) || runtime.has(name) || dark.get(name) !== undefined;
        if (!changes || mixes || property.startsWith("--") || substitute(known ?? "", token).includes("env(")) return known;
        runtimeTokens.add(name);
        return undefined;
      })));
      return [[property, withoutColorSpace(remoteAssets(doubledStops(uprightUnits(safeArea(value.replace(HUGE_RADIUS, "9999px"))))))]];
    });
  };
  /** Declarations only the running app can work out: container lengths, comparisons of lengths, sums over a custom property, and colours that follow the text's. */
  const computed = {};
  const sumsVariable = (value) => value.includes("calc(") && /var\(--(?!tw-|grid-)/.test(value);
  const masksInPixels = (property, value) => property === "mask-image" && /\dpx/.test(value);
  /** Reads a property only an element's own `style` sets (`--slot-edge`), which a rule on that element does not see. */
  const readsOwnVariable = (value) => [...value.matchAll(/var\((--(?!tw-|grid-)[\w-]+)/g)].some(([, name]) => !light.has(name) && !dark.has(name) && !runtime.has(name));
  /** A length of the container (`44cqw`), which only the element layer, knowing the box an element is in, can work out. */
  const followsContainer = (property, value) => property !== "zoom" && /\dcq[wh]\b/.test(value);
  const isComputed = ([property, value]) => (!property.startsWith("--") && value.includes("var(--tw-gradient-")) || followsContainer(property, value) || readsOwnVariable(value) || masksInPixels(property, value) || comparesLengths(value) || sumsVariable(value) || (value === "currentColor" && property !== "color");
  const textColors = {};
  /**
   * The custom properties each class sets, in light and in dark. The element layer works them out and writes them on the
   * element, since a Lynx rule cannot give one variable the value of another.
   */
  const variables = {};
  /** The state attribute whose presence turns a class's custom properties off. */
  const variablesUnless = {};
  // A gradient utility sets one part of the gradient in a variable of its own, which Lynx cannot chain into the image.
  const isGradientPart = (property) => property.startsWith("--tw-gradient-");
  const isLayerVariable = (property) => property.startsWith("--") && ((!property.startsWith("--tw-") && !property.startsWith("--grid-")) || isGradientPart(property));
  /** A colour and then its `@supports` version: only the later one ever shows. */
  const push = (list, selector, given) => {
    // Lynx has no balanced wrapping; the element layer reads it from the cascade and balances the lines itself.
    const pairs = given.filter(([property]) => property !== "text-wrap");
    if (!pairs.length) return;
    const key = `${selector}|${pairs.map(([property]) => property).join()}`;
    if (list.lastKey === key) list.pop();
    list.lastKey = key;
    list.push(`${selector}{${write(pairs)}}`);
  };
  const write = (pairs) => pairs.map(([property, value]) => `${property}:${value}`).join(";");

  // A class that scopes a whole page's style sheet (`.lpa .lpa-h1`) stands around everything its rules reach, so what
  // they set counts for the inner class wherever it is.
  const scopeCounts = new Map();
  flat.walkRules((rule) => rule.selectors.forEach((selector) => {
    const scope = selector.match(SCOPED)?.[1];
    if (scope) scopeCounts.set(scope, (scopeCounts.get(scope) ?? 0) + 1);
  }));
  const scopes = new Set([...scopeCounts].filter(([, count]) => count >= LEAST_SCOPE_RULES).map(([scope]) => scope));
  const scopedSubjectOf = (selector) => {
    const match = selector.match(SCOPED);
    return match && scopes.has(match[1]) ? { name: className(`.${match[2]}`), dark: false } : undefined;
  };
  flat.walkRules((rule) => {
    if (rule.parent.type === "atrule") return;
    const selectors = [...new Set(rule.selectors.flatMap(expandSelector).map((selector) => toLynxSelector(selector, states, positions, tags, pseudos, alwaysOn)).filter(Boolean))];
    if (!selectors.length) return drop(rule.selector.match(/:has|::|:hover|:focus|\[|:nth|:first|:last/)?.[0] ?? "other");
    const kept = usedClasses ? selectors.filter((selector) => usedClasses(selector)) : selectors;
    if (!kept.length) return;
    // A drawn `::before` comes first among its element's children, which already puts it under them, while a
    // negative z-index would take it under the element's own background in Lynx.
    if (kept.every((selector) => PSEUDO_SUBJECT.test(selector))) rule.walkDecls("z-index", (declaration) => parseFloat(declaration.value) < 0 && declaration.remove());
    for (const [list, flag] of [[normal, false], [important, true]]) {
      const declarations = rule.nodes.filter((node) => node.type === "decl" && Boolean(node.important) === flag);
      if (!declarations.length) continue;
      const template = declarations.find((declaration) => declaration.prop === "grid-template-columns");
      const columns = template && equalColumns(template.value, contentWidth);
      if (columns) {
        grids.push(...gridAsRow(kept, columns));
        template.remove();
        if (!rule.nodes.length) continue;
      }
      const span = declarations.find((declaration) => declaration.prop === "grid-column");
      if (span) spans.push(...spanInRow(kept, span.value));
      const subjects = kept.map(subjectOf);
      const single = subjects.every(Boolean);
      const lightPairs = oneTransform(oneFilter(declarations.filter((declaration) => declaration.parent).flatMap((declaration) => convert(declaration, lightToken, single))));
      const gap = lightPairs.find(([property]) => property === "column-gap" || property === "gap");
      if (gap) gaps.push([kept, substitute(gap[1], lightToken)]);
      if (kept.every((selector) => SINGLE_CLASS.test(selector)) && declarations.some((declaration) => declaration.prop === "display" && declaration.value.endsWith("grid"))) gridClasses.push(...kept);
      const darkPairs = oneTransform(oneFilter(declarations.filter((declaration) => declaration.parent).flatMap((declaration) => convert(declaration, darkToken, single))));
      if (single && declarations.some((declaration) => declaration.prop === "container-type" && declaration.value !== "normal")) subjects.forEach(({ name }) => containers.add(name));
      const layered = lightPairs.filter(([property]) => isLayerVariable(property));
      if (layered.length) {
        subjects.forEach((subject) => {
          if (!subject) return;
          const [inLight, inDarkToo] = (variables[subject.name] ??= [{}, {}]);
          if (!subject.dark) Object.assign(inLight, Object.fromEntries(layered));
          if (subject.unless) variablesUnless[subject.name] = subject.unless;
          Object.assign(inDarkToo, Object.fromEntries(darkPairs.filter(([property]) => isLayerVariable(property))));
        });
      }
      if (single) for (const { name } of subjects) (computed[name] ??= []).push(...lightPairs.filter(isComputed));
      const drawn = (single
        ? lightPairs.filter((pair) => !isLayerVariable(pair[0]) && !isComputed(pair))
        : lightPairs.flatMap(([property, value]) => solveDeclaration(property, value, viewport))).filter(([property]) => property !== "zoom");
      if (drawn.length) push(list, kept.join(","), drawn);
      lightPairs.forEach(([property, value], index) => {
        if (property.startsWith("--")) return;
        if (value === TRANSFORM) subjects.forEach((subject) => subject && !subject.dark && moving.add(kept[subjects.indexOf(subject)]));
        for (const subject of subjects.map((found, index) => found ?? scopedSubjectOf(kept[index]))) {
          if (!subject) continue;
          const rank = (place += 1) + (flag ? IMPORTANT : 0);
          const inDark = darkPairs[index]?.[1] ?? value;
          if (!subject.dark) (cascade[property] ??= {})[subject.name] = [rank, value];
          if (subject.dark || inDark !== value) (darkCascade[property] ??= {})[subject.name] = [rank, inDark];
        }
      });
      const color = lightPairs.findLast(([property]) => property === "color");
      if (color) subjects.forEach((subject) => subject && !subject.dark && (textColors[subject.name] = color[1]));
      const changed = darkPairs.filter(([property, value], index) => value !== lightPairs[index]?.[1] && !(single && (isLayerVariable(property) || isComputed([property, value]))));
      if (changed.length) push(list, `${kept.map((selector) => (selector.includes(".dark") ? selector : `.dark ${selector}`)).join(",")}`, changed);
    }
  });

  const readBack = new Set([...CASCADED, ...Object.values(computed).flatMap((pairs) => pairs.map(([property]) => property))]);
  const pick = (table) => Object.fromEntries([...readBack].map((property) => [property, table[property] ?? {}]));
  const tokens = (names, lookup) => [...names].flatMap((name) => {
    const value = lookup(name);
    return value === undefined ? [] : [[name, reduceValue(name, inPixels(substitute(value, lookup)))]];
  });
  const lightTokens = tokens(runtimeTokens, lightToken);
  const darkTokens = tokens(runtimeTokens, darkToken).filter(([name, value]) => value !== lightTokens.find((pair) => pair[0] === name)?.[1]);
  const names = [...new Set([...light.keys(), ...dark.keys()])].filter((name) => !name.startsWith("--tw-"));
  const allTokens = (lookup) => Object.fromEntries(tokens(names, lookup));
  const keyframes = [];
  flat.walkAtRules("keyframes", (rule) => {
    rule.walkDecls((declaration) => {
      const pairs = convert(declaration, lightToken);
      if (pairs.length) declaration.replaceWith(pairs.map(([prop, value]) => postcss.decl({ prop, value })));
      else declaration.remove();
    });
    keyframes.push(rule.toString());
  });
  return {
    css: [`:root{${write(lightTokens)}}`, `.dark{${write(darkTokens)}}`, POSITIONED, PSEUDO_BOXES, TABLES, `${[...moving].join(",")}{${AT_REST}}`, ...keyframes, ...normal, ...grids, ...gridGaps(gaps, gridClasses), ...spans, ...important].join("\n"),
    states: [...states].sort(),
    tags: [...tags].sort(),
    positions: { parents: [...positions.parents], children: [...positions.children], steps: [...positions.steps] },
    pseudos: { before: [...pseudos.before].map((list) => JSON.parse(list)), after: [...pseudos.after].map((list) => JSON.parse(list)) },
    cascade: pick(cascade),
    darkCascade: pick(darkCascade),
    variables,
    variablesUnless,
    computed: Object.fromEntries(Object.entries(computed).filter(([, pairs]) => pairs.length)),
    tokens: [allTokens(lightToken), allTokens(darkToken)],
    textColors,
    containers: [...containers].sort(),
    uninherited: [...uninherited].filter(isGradientPart).sort(),
    dropped: Object.fromEntries(dropped),
  };
}

module.exports = { toLynxCss };
