/** A JSX element as preact and React both make it. */
type Element = { type: unknown; props: Record<string, unknown> };

const CAMEL_CASE_ATTRIBUTES = new Set(['viewBox', 'gradientUnits', 'gradientTransform', 'clipPathUnits', 'preserveAspectRatio', 'spreadMethod']);
const SKIPPED = /^(?:children|className|ref|key|style|dangerouslySetInnerHTML|on[A-Z]|aria-|data-|focusable|role)/;

const attributeName = (name: string) => (CAMEL_CASE_ATTRIBUTES.has(name) ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`));

function childrenMarkup(children: unknown): string {
  if (Array.isArray(children)) return children.map(childrenMarkup).join('');
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (typeof children !== 'object') return String(children);
  const { type, props } = children as Element;
  if (typeof type !== 'function') return childrenMarkup(props?.children);
  const { svgTag } = type as { svgTag?: string };
  if (svgTag === 'filter') return '';
  if (svgTag === 'svg' && props.viewBox) return nestedMarkup(props);
  return svgTag ? svgMarkup(svgTag, props) : childrenMarkup((type as (props: unknown) => unknown)(props));
}

/** A drawing placed inside another, which Lynx leaves out, as a group moved and scaled to its place. */
function nestedMarkup({ x = 0, y = 0, width, height, viewBox, children }: Record<string, unknown>) {
  const [left, top, across, down] = String(viewBox).split(' ').map(Number);
  const scale = Math.min(Number(width) / across, Number(height) / down);
  return `<g transform="translate(${Number(x) - left * scale} ${Number(y) - top * scale}) scale(${scale})">${childrenMarkup(children)}</g>`;
}

/** The markup of an SVG drawing: Lynx draws one from text, not from an element per shape. */
export function svgMarkup(tag: string, props: Record<string, unknown>): string {
  const attributes = Object.entries(props)
    .filter(([name, value]) => name !== 'filter' && !SKIPPED.test(name) && value !== undefined && value !== null && value !== false)
    .map(([name, value]) => ` ${attributeName(name)}="${String(value)}"`)
    .join('');
  const inner = (props.dangerouslySetInnerHTML as { __html: string } | undefined)?.__html ?? childrenMarkup(props.children);
  return `<${tag}${attributes}>${inner}</${tag}>`;
}

const NAMESPACE = 'http://www.w3.org/2000/svg';
const ATTRIBUTE = /\s([\w:-]+)="[^"]*"/g;
/** Trusted markup as an XML reader takes it: one namespace, and of an attribute given twice the first, as a browser keeps. */
export function strictMarkup(markup: string) {
  const start = markup.indexOf('<svg');
  const end = markup.indexOf('>', start);
  const seen = new Set<string>();
  const root = markup.slice(start, end).replace(ATTRIBUTE, (attribute, name: string) => {
    if (seen.has(name)) return '';
    seen.add(name);
    return attribute;
  });
  return `${seen.has('xmlns') ? root : root.replace('<svg', `<svg xmlns="${NAMESPACE}"`)}${markup.slice(end)}`;
}

const FULL_GRADIENT = /<(linearGradient|radialGradient)\b([^>]*[^/>])>([\s\S]*?)<\/\1>/g;
const LINKING_GRADIENT = /<(linearGradient|radialGradient)\b([^>]*?)\/>/g;
const LINKED = /\s(?:xlink:)?href="#([^"]+)"/;
const ID = /\sid="([^"]+)"/;
/**
 * A drawing as Lynx's renderer reads it: a gradient that takes its stops from another (`xlink:href`) gets them written
 * into it, since the renderer does not follow the link, and blur filters go, since it draws none.
 */
export function drawableMarkup(markup: string) {
  const stops = new Map<string, string>();
  for (const [, , attributes, inner] of markup.matchAll(FULL_GRADIENT)) {
    const id = attributes.match(ID)?.[1];
    if (id) stops.set(id, inner);
  }
  return markup
    .replace(LINKING_GRADIENT, (whole, tag: string, attributes: string) => {
      const borrowed = stops.get(attributes.match(LINKED)?.[1] ?? '');
      return borrowed ? `<${tag}${attributes.replace(LINKED, '')}>${borrowed}</${tag}>` : whole;
    })
    .replaceAll(/\sfilter="url\(#[^)]+\)"/g, '');
}
