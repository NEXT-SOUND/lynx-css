/** A touch phone: what media features answer, apart from its size. */
const FEATURES = {
  "hover: hover": false, "hover: none": true, "pointer: fine": false, "pointer: coarse": true,
  "prefers-reduced-motion: reduce": false, "prefers-reduced-motion: no-preference": true,
  "display-mode:standalone": false, "display-mode: standalone": false, "prefers-color-scheme: dark": false,
};
const pixels = (text) => (text.endsWith("rem") ? parseFloat(text) * 16 : parseFloat(text));
const COMPARE = { ">=": (a, b) => a >= b, "<=": (a, b) => a <= b, "<": (a, b) => a < b, ">": (a, b) => a > b };

function matchesFeature(feature, viewport) {
  if (feature in FEATURES) return FEATURES[feature];
  const range = feature.match(/^(width|height)\s*(>=|<=|<|>)\s*([\d.]+(?:px|rem))$/);
  if (range) return COMPARE[range[2]](viewport[range[1]], pixels(range[3]));
  const bound = feature.match(/^(min|max)-(width|height):\s*([\d.]+(?:px|rem))$/);
  if (bound) return COMPARE[bound[1] === "min" ? ">=" : "<="](viewport[bound[2]], pixels(bound[3]));
  return false;
}

/** Whether a query made of features joined with `and` or a comma holds on a touch phone of this size. */
function matchesMedia(query, viewport) {
  return query.split(",").some((part) => {
    if (/\bprint\b/.test(part)) return false;
    const features = [...part.matchAll(/\(([^()]+)\)/g)].map((match) => match[1].trim());
    const holds = features.every((feature) => matchesFeature(feature, viewport));
    return /^\s*not\b/.test(part) ? !holds : holds;
  });
}

module.exports = { matchesMedia };
