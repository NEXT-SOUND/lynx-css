export type Viewport = { width: number; height: number };
type Unit = '' | 'px' | '%';
type Quantity = { value: number; unit: Unit };

const TOKEN = /\s*(min|max|clamp|calc|-?\d*\.?\d+(?:px|rem|vw|vh|%)?|[()+*/,-])/y;
const COMPARISON = /\b(?:min|max|clamp)\(/;
const ROOT_FONT_SIZE = 16;

/** Reads one CSS length expression. A sum of pixels and a share of the parent (`%`) has no value here. */
class Reader {
  private position = 0;
  private readonly text: string;
  private readonly viewport: Viewport;

  constructor(text: string, viewport: Viewport) {
    this.text = text;
    this.viewport = viewport;
  }

  private peek() {
    TOKEN.lastIndex = this.position;
    return TOKEN.exec(this.text)?.[1];
  }
  private take() {
    const token = this.peek();
    this.position = token === undefined ? this.text.length : TOKEN.lastIndex;
    return token;
  }

  sum(): Quantity | undefined {
    let total = this.product();
    for (let sign = this.peek(); sign === '+' || sign === '-'; sign = this.peek()) {
      this.take();
      const next = this.product();
      total = total && next && (total.unit === next.unit || next.value === 0 || total.value === 0)
        ? { value: total.value + (sign === '+' ? next.value : -next.value), unit: total.unit || next.unit }
        : undefined;
    }
    return total;
  }

  private product(): Quantity | undefined {
    let total = this.part();
    for (let sign = this.peek(); sign === '*' || sign === '/'; sign = this.peek()) {
      this.take();
      const next = this.part();
      total = total && next && { value: sign === '*' ? total.value * next.value : total.value / next.value, unit: total.unit || next.unit };
    }
    return total;
  }

  private list() {
    const parts = [this.sum()];
    while (this.peek() === ',') {
      this.take();
      parts.push(this.sum());
    }
    this.take();
    return parts;
  }

  private part(): Quantity | undefined {
    const token = this.take();
    if (token === undefined) return undefined;
    if (token === '(') return this.list()[0];
    if (token === 'calc' || token === 'min' || token === 'max' || token === 'clamp') {
      this.take();
      const parts = this.list();
      if (token === 'calc') return parts[0];
      const known = parts.filter((part) => part !== undefined && part.unit !== '%') as Quantity[];
      if (!known.length) return undefined;
      const values = known.map((part) => part.value);
      const value = token === 'clamp' ? Math.max(values[0], Math.min(values[1], values[2])) : Math[token](...values);
      return { value, unit: known[0].unit };
    }
    const count = parseFloat(token);
    if (Number.isNaN(count)) return undefined;
    if (token.endsWith('%')) return { value: count, unit: '%' };
    if (token.endsWith('vw')) return { value: (count * this.viewport.width) / 100, unit: 'px' };
    if (token.endsWith('vh')) return { value: (count * this.viewport.height) / 100, unit: 'px' };
    return { value: token.endsWith('rem') ? count * ROOT_FONT_SIZE : count, unit: /[a-z]$/.test(token) ? 'px' : '' };
  }
}

const write = ({ value, unit }: Quantity) => `${Number(value.toFixed(3))}${unit}`;

function endOfCall(text: string, open: number) {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    else if (text[index] === ')' && (depth -= 1) === 0) return index + 1;
  }
  return text.length;
}

/** Whether a value compares lengths, which Lynx's own CSS cannot. */
export const comparesLengths = (value: string) => COMPARISON.test(value);

/** A value with its `min()`, `max()` and `clamp()` worked out for a screen; what follows the parent's size is left out of them. */
export function solveComparisons(value: string, viewport: Viewport): string {
  let result = value;
  for (let match = COMPARISON.exec(result); match; match = COMPARISON.exec(result)) {
    const end = endOfCall(result, match.index);
    const solved = new Reader(result.slice(match.index, end), viewport).sum();
    const text = solved ? write(solved) : '100%';
    result = result.slice(0, match.index) + text + result.slice(end);
  }
  return result;
}

/** A value with each `calc()` in it worked out, but for one that mixes pixels with a share of the parent. */
export function solveSums(value: string, viewport: Viewport): string {
  let result = value;
  for (let start = result.indexOf('calc('); start >= 0; start = result.indexOf('calc(', start + 1)) {
    const end = endOfCall(result, start);
    const sum = new Reader(result.slice(start, end), viewport).sum();
    if (sum) result = result.slice(0, start) + write(sum) + result.slice(end);
  }
  return result;
}

const PARENT_BOUND = /^(min|max)\((100%),\s*(.+)\)$/;

/**
 * `width: min(100%, 300px)` keeps following the parent as a width with a bound; any other comparison is worked out.
 * Lynx shapes a box (`aspect-ratio`) by its width before the bound, so the side likely to hold is the width.
 */
export function solveDeclaration(property: string, value: string, viewport: Viewport): [property: string, value: string][] {
  if (!comparesLengths(value)) return [[property, solveSums(value, viewport)]];
  const bound = PARENT_BOUND.exec(value);
  if (!bound || (property !== 'width' && property !== 'height')) return [[property, solveSums(solveComparisons(value, viewport), viewport)]];
  const [, kind, parent, rest] = bound;
  const length = solveComparisons(rest, viewport);
  const size = new Reader(length, viewport).sum();
  const followsParent = size?.unit === 'px' && (size.value > viewport[property]) === (kind === 'min');
  const limit = `${kind === 'min' ? 'max' : 'min'}-${property}`;
  return followsParent ? [[property, parent], [limit, length]] : [[property, length], [limit, parent]];
}

const VIEWPORT_LENGTH = /(-?\d*\.?\d+)(vw|vh|cqw|cqi|cqh|cqb)\b/g;
const ACROSS = new Set(['vw', 'cqw', 'cqi']);
/** Lengths relative to the screen, or to a container that is taken to be as wide, in pixels: Lynx loses them inside a sum. */
export const solveViewportLengths = (value: string, { width, height }: Viewport) =>
  value.replace(VIEWPORT_LENGTH, (_, count: string, unit: string) => `${Number(((parseFloat(count) * (ACROSS.has(unit) ? width : height)) / 100).toFixed(3))}px`);

const PIXEL_STOP = /calc\(100% - ([\d.]+)px\)|([\d.]+)px/g;
/** A gradient's stops as shares of a side: Lynx leaves a mask with stops in pixels out. */
export const stopsInShares = (gradient: string, length: number) =>
  gradient.replace(PIXEL_STOP, (_, fromEnd: string | undefined, fromStart: string | undefined) => {
    const share = (parseFloat((fromEnd ?? fromStart)!) / length) * 100;
    return `${Number((fromEnd === undefined ? share : 100 - share).toFixed(2))}%`;
  });
