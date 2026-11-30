// Reads just enough CSS to tell whether an element's text is hidden from a person:
// inline style attributes, and simple rules in the page's own <style> blocks.
// It knows nothing about external stylesheets, specificity, or scripts.

const NAMED_COLORS = {
  white: "#ffffff", black: "#000000", red: "#ff0000", blue: "#0000ff", green: "#008000", gray: "#808080",
  grey: "#808080", silver: "#c0c0c0", yellow: "#ffff00", snow: "#fffafa", ivory: "#fffff0", whitesmoke: "#f5f5f5",
};

/**
 * Parse "a: b; c: d" into a Map of lowercased property -> lowercased value.
 */
export function parseDeclarations(styleText) {
  const map = new Map();
  for (const piece of String(styleText || "").split(";")) {
    const colon = piece.indexOf(":");
    if (colon === -1) {
      continue;
    }
    const property = piece.slice(0, colon).trim().toLowerCase();
    const value = piece.slice(colon + 1).replace(/!important/i, "").trim().toLowerCase();
    if (property && value) {
      map.set(property, value);
    }
  }
  return map;
}

/**
 * Normalize a CSS color to "#rrggbb", "transparent", or null when it is not understood.
 */
export function normalizeColor(value) {
  if (!value) {
    return null;
  }
  const v = value.trim().toLowerCase();
  if (v === "transparent") {
    return "transparent";
  }
  if (Object.hasOwn(NAMED_COLORS, v)) {
    return NAMED_COLORS[v];
  }
  let match = /^#([0-9a-f]{3})$/.exec(v);
  if (match) {
    const [r, g, b] = match[1];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  match = /^#([0-9a-f]{6})$/.exec(v);
  if (match) {
    return `#${match[1]}`;
  }
  match = /^#([0-9a-f]{6})([0-9a-f]{2})$/.exec(v);
  if (match) {
    return match[2] === "00" ? "transparent" : `#${match[1]}`;
  }
  match = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*([0-9.]+%?)\s*)?\)$/.exec(v);
  if (match) {
    if (match[4] !== undefined && parseFloat(match[4]) === 0) {
      return "transparent";
    }
    const hex = (n) => Math.min(255, Number(n)).toString(16).padStart(2, "0");
    return `#${hex(match[1])}${hex(match[2])}${hex(match[3])}`;
  }
  return null;
}

/**
 * The background color a declaration sets, if any.
 */
export function backgroundOf(declarations) {
  const direct = normalizeColor(declarations.get("background-color"));
  if (direct) {
    return direct;
  }
  const shorthand = declarations.get("background");
  if (!shorthand) {
    return null;
  }
  for (const token of shorthand.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}|[a-z]+/g) || []) {
    const color = normalizeColor(token);
    if (color) {
      return color;
    }
  }
  return null;
}

function lengthPx(value) {
  // Only px and unitless numbers are compared; "0" in any unit is zero.
  const match = /^(-?[0-9.]+)\s*(px|em|rem|%|pt|vw|vh)?$/.exec((value || "").trim());
  if (!match) {
    return null;
  }
  const number = parseFloat(match[1]);
  if (number === 0) {
    return 0;
  }
  if (!match[2] || match[2] === "px") {
    return number;
  }
  // em and rem are roughly 16px each; enough to tell "tiny" and "far away".
  if (match[2] === "em" || match[2] === "rem") {
    return number * 16;
  }
  return null;
}

/**
 * Name every way a set of declarations hides an element's text from a person.
 *
 * :param declarations: Map from parseDeclarations (style-block rules merged with the inline style).
 * :param inheritedBackground: The nearest background color set on an ancestor, or null.
 * :return: A list of method names; empty when nothing hides the text.
 */
export function hidingMethods(declarations, inheritedBackground = null) {
  const methods = [];
  const get = (name) => declarations.get(name);
  if (get("display") === "none") {
    methods.push("display:none");
  }
  if (get("visibility") === "hidden" || get("visibility") === "collapse") {
    methods.push("visibility:hidden");
  }
  if (get("opacity") !== undefined && parseFloat(get("opacity")) === 0) {
    methods.push("opacity:0");
  }
  const fontSize = lengthPx(get("font-size"));
  if (fontSize !== null && fontSize <= 1) {
    methods.push("font-size of 1px or less");
  }
  const position = get("position");
  if (position === "absolute" || position === "fixed") {
    for (const side of ["left", "top", "right", "bottom"]) {
      const offset = lengthPx(get(side));
      if (offset !== null && offset <= -500) {
        methods.push("positioned off screen");
        break;
      }
    }
  }
  const indent = lengthPx(get("text-indent"));
  if (indent !== null && indent <= -500) {
    methods.push("large negative text-indent");
  }
  const clip = (get("clip") || "").replace(/\s+/g, "");
  const clipPath = (get("clip-path") || "").replace(/\s+/g, "");
  if (/^rect\((0(px)?,?){4}\)$/.test(clip) || /^rect\((1px,?){4}\)$/.test(clip)
    || /^inset\((50|100)%\)$/.test(clipPath) || /^circle\(0(px|%)?\)$/.test(clipPath)) {
    methods.push("clipped to nothing");
  }
  const width = lengthPx(get("width"));
  const height = lengthPx(get("height"));
  if (width !== null && height !== null && width <= 1 && height <= 1 && get("overflow") === "hidden") {
    methods.push("zero size with overflow hidden");
  }
  const color = normalizeColor(get("color"));
  if (color === "transparent") {
    methods.push("transparent text");
  } else if (color) {
    const background = backgroundOf(declarations) || inheritedBackground;
    if (background && background === color) {
      methods.push("text color equals background color");
    } else if (!background && color === "#ffffff") {
      methods.push("white text with no background set in the page (assumes a white page)");
    }
  }
  return methods;
}

/**
 * Parse one simple selector such as "div", ".a.b", "p#x.note". Combinators, pseudo-classes
 * and attribute selectors are not supported: returns null for those.
 */
export function parseSimpleSelector(selector) {
  const s = selector.trim();
  if (!/^[a-zA-Z0-9_#.\-*]+$/.test(s) || s === "") {
    return null;
  }
  const result = { tag: null, id: null, classes: [] };
  const parts = s.match(/(^[a-zA-Z*][a-zA-Z0-9-]*)|([#.][a-zA-Z0-9_-]+)/g);
  if (!parts || parts.join("") !== s) {
    return null;
  }
  for (const part of parts) {
    if (part[0] === "#") {
      result.id = part.slice(1);
    } else if (part[0] === ".") {
      result.classes.push(part.slice(1));
    } else if (part !== "*") {
      result.tag = part.toLowerCase();
    }
  }
  return result;
}

/**
 * Read the rules of a <style> block.
 *
 * :param cssText: The style block's text.
 * :return: {rules: [{selector, declarations}], skipped: number of selectors not understood}.
 */
export function parseStyleSheet(cssText) {
  const rules = [];
  let skipped = 0;
  const text = String(cssText || "").replace(/\/\*[\s\S]*?\*\//g, "");

  const readBlock = (from, to) => {
    let i = from;
    while (i < to) {
      const brace = text.indexOf("{", i);
      if (brace === -1 || brace >= to) {
        break;
      }
      const prelude = text.slice(i, brace).trim();
      // Find the matching close brace.
      let depth = 1;
      let j = brace + 1;
      while (j < to && depth > 0) {
        if (text[j] === "{") {
          depth += 1;
        } else if (text[j] === "}") {
          depth -= 1;
        }
        j += 1;
      }
      const bodyEnd = depth === 0 ? j - 1 : to;
      if (prelude.startsWith("@")) {
        // Rules inside @media and @supports may apply; everything else (keyframes, font-face) is skipped.
        if (/^@(media|supports|layer)\b/i.test(prelude)) {
          readBlock(brace + 1, bodyEnd);
        }
      } else {
        const declarations = parseDeclarations(text.slice(brace + 1, bodyEnd));
        for (const one of prelude.split(",")) {
          const selector = parseSimpleSelector(one);
          if (selector) {
            rules.push({ selector, declarations });
          } else if (one.trim()) {
            skipped += 1;
          }
        }
      }
      i = j;
    }
  };
  readBlock(0, text.length);
  return { rules, skipped };
}

/**
 * Tell whether a simple selector matches an element node.
 */
export function selectorMatches(selector, element) {
  if (selector.tag && selector.tag !== element.tag) {
    return false;
  }
  if (selector.id && selector.id !== (element.attrs.id || "").trim()) {
    return false;
  }
  if (selector.classes.length) {
    const classes = new Set((element.attrs.class || "").trim().split(/\s+/));
    for (const name of selector.classes) {
      if (!classes.has(name)) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Merge the page's matching style-block rules (in source order, no specificity) with the
 * element's inline style, which wins.
 */
export function declarationsFor(element, rules) {
  const merged = new Map();
  for (const rule of rules) {
    if (selectorMatches(rule.selector, element)) {
      for (const [property, value] of rule.declarations) {
        merged.set(property, value);
      }
    }
  }
  if (element.attrs.style) {
    for (const [property, value] of parseDeclarations(element.attrs.style)) {
      merged.set(property, value);
    }
  }
  return merged;
}
