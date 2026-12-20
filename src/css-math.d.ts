export type Viewport = {
  width: number;
  height: number;
};
/** Whether a value compares lengths, which Lynx's own CSS cannot. */
export declare const comparesLengths: (value: string) => boolean;
/** A value with its `min()`, `max()` and `clamp()` worked out for a screen; what follows the parent's size is left out of them. */
export declare function solveComparisons(value: string, viewport: Viewport): string;
/** A value with each `calc()` in it worked out, but for one that mixes pixels with a share of the parent. */
export declare function solveSums(value: string, viewport: Viewport): string;
/**
* `width: min(100%, 300px)` keeps following the parent as a width with a bound; any other comparison is worked out.
* Lynx shapes a box (`aspect-ratio`) by its width before the bound, so the side likely to hold is the width.
*/
export declare function solveDeclaration(property: string, value: string, viewport: Viewport): [property: string, value: string][];
/** Lengths relative to the screen, or to a container that is taken to be as wide, in pixels: Lynx loses them inside a sum. */
export declare const solveViewportLengths: (value: string, { width, height }: Viewport) => string;
/** A gradient's stops as shares of a side: Lynx leaves a mask with stops in pixels out. */
export declare const stopsInShares: (gradient: string, length: number) => string;
