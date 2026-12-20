/** The markup of an SVG drawing: Lynx draws one from text, not from an element per shape. */
export declare function svgMarkup(tag: string, props: Record<string, unknown>): string;
/** Trusted markup as an XML reader takes it: one namespace, and of an attribute given twice the first, as a browser keeps. */
export declare function strictMarkup(markup: string): string;
/**
* A drawing as Lynx's renderer reads it: a gradient that takes its stops from another (`xlink:href`) gets them written
* into it, since the renderer does not follow the link, each `<use>` is written out as the shape it names, and blur
* filters go, since it draws none.
*/
export declare function drawableMarkup(markup: string): string;
