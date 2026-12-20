const CAMEL_CASE_ATTRIBUTES = new Set(['viewBox', 'gradientUnits', 'gradientTransform', 'clipPathUnits', 'preserveAspectRatio', 'spreadMethod']);
const SKIPPED = /^(?:children|className|ref|key|style|dangerouslySetInnerHTML|on[A-Z]|aria-|data-|focusable|role)/;
const attributeName = (name) => (CAMEL_CASE_ATTRIBUTES.has(name) ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`));
function childrenMarkup(children) {
  if (Array.isArray(children))
    return children.map(childrenMarkup).join('');
  if (children === null || children === undefined || typeof children === 'boolean')
    return '';
  if (typeof children !== 'object')
    return String(children);
  const { type, props } = children;
  if (typeof type !== 'function')
    return childrenMarkup(props?.children);
  const { svgTag } = type;
  if (svgTag === 'filter')
    return '';
  if (svgTag === 'svg' && props.viewBox)
    return nestedMarkup(props);
  return svgTag ? svgMarkup(svgTag, props) : childrenMarkup(type(props));
}
/** A drawing placed inside another, which Lynx leaves out, as a group moved and scaled to its place. */
function nestedMarkup({ x = 0, y = 0, width, height, viewBox, children }) {
  const [left, top, across, down] = String(viewBox).split(' ').map(Number);
  const scale = Math.min(Number(width) / across, Number(height) / down);
  return `<g transform="translate(${Number(x) - left * scale} ${Number(y) - top * scale}) scale(${scale})">${childrenMarkup(children)}</g>`;
}
/** The markup of an SVG drawing: Lynx draws one from text, not from an element per shape. */
export function svgMarkup(tag, props) {
  const attributes = Object.entries(props)
    .filter(([name, value]) => name !== 'filter' && !SKIPPED.test(name) && value !== undefined && value !== null && value !== false)
    .map(([name, value]) => ` ${attributeName(name)}="${String(value)}"`)
    .join('');
  const inner = props.dangerouslySetInnerHTML?.__html ?? childrenMarkup(props.children);
  return `<${tag}${attributes}>${inner}</${tag}>`;
}
const NAMESPACE = 'http://www.w3.org/2000/svg';
const ATTRIBUTE = /\s([\w:-]+)="[^"]*"/g;
/** Trusted markup as an XML reader takes it: one namespace, and of an attribute given twice the first, as a browser keeps. */
export function strictMarkup(markup) {
  const start = markup.indexOf('<svg');
  const end = markup.indexOf('>', start);
  const seen = new Set();
  const root = markup.slice(start, end).replace(ATTRIBUTE, (attribute, name) => {
    if (seen.has(name))
      return '';
    seen.add(name);
    return attribute;
  });
  return `${seen.has('xmlns') ? root : root.replace('<svg', `<svg xmlns="${NAMESPACE}"`)}${markup.slice(end)}`;
}
const FULL_GRADIENT = /<(linearGradient|radialGradient)\b([^>]*[^/>])>([\s\S]*?)<\/\1>/g;
const LINKING_GRADIENT = /<(linearGradient|radialGradient)\b([^>]*?)\/>/g;
const LINKED = /\s(?:xlink:)?href="#([^"]+)"/;
const ID = /\sid="([^"]+)"/;
const USE = /<use\b([^>]*?)\/>/g;
/** The element whose `id` is `id`, whole: its opening tag to its matching closing one. */
function elementWithId(markup, id) {
  const at = markup.indexOf(` id="${id}"`);
  if (at < 0)
    return undefined;
  const start = markup.lastIndexOf('<', at);
  const tag = markup.slice(start + 1).match(/^[\w:-]+/)[0];
  const open = markup.indexOf('>', at);
  if (markup[open - 1] === '/')
    return markup.slice(start, open + 1);
  let depth = 1;
  let index = open + 1;
  const opening = new RegExp(`<${tag}\\b[^>]*?(/?)>|</${tag}>`, 'g');
  opening.lastIndex = index;
  for (let found = opening.exec(markup); found; found = opening.exec(markup)) {
    if (found[0].startsWith('</'))
      depth -= 1;
    else if (!found[1])
      depth += 1;
    if (!depth)
      return markup.slice(start, found.index + found[0].length);
  }
  return undefined;
}
/**
* Each `<use>` as a group holding a copy of the shape it names, with the use's own attributes: Lynx's renderer recurses
* without end on a use inside a mask. Copies of copies are written out the same way, a few levels deep at most.
*/
function withoutUses(markup) {
  let drawn = markup;
  for (let level = 0; level < 4 && drawn.includes('<use'); level += 1) {
    const source = drawn;
    drawn = source.replace(USE, (whole, attributes) => {
      const id = attributes.match(LINKED)?.[1];
      const shape = id && elementWithId(source, id);
      if (!shape)
        return whole;
      const own = attributes.replace(LINKED, '').replace(/\s(x|y)="([^"]*)"/g, '');
      const x = attributes.match(/\sx="([^"]*)"/)?.[1] ?? '0';
      const y = attributes.match(/\sy="([^"]*)"/)?.[1] ?? '0';
      const moved = x !== '0' || y !== '0' ? ` transform="translate(${x} ${y})"` : '';
      return `<g${own}${moved}>${shape.replace(ID, '')}</g>`;
    });
  }
  return drawn;
}
/**
* A drawing as Lynx's renderer reads it: a gradient that takes its stops from another (`xlink:href`) gets them written
* into it, since the renderer does not follow the link, each `<use>` is written out as the shape it names, and blur
* filters go, since it draws none.
*/
export function drawableMarkup(markup) {
  const stops = new Map();
  for (const [, , attributes, inner] of markup.matchAll(FULL_GRADIENT)) {
    const id = attributes.match(ID)?.[1];
    if (id)
      stops.set(id, inner);
  }
  return withoutUses(markup)
    .replace(LINKING_GRADIENT, (whole, tag, attributes) => {
    const borrowed = stops.get(attributes.match(LINKED)?.[1] ?? '');
    return borrowed ? `<${tag}${attributes.replace(LINKED, '')}>${borrowed}</${tag}>` : whole;
  })
    .replaceAll(/\sfilter="url\(#[^)]+\)"/g, '');
}
