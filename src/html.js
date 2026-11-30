// A small, tolerant HTML tokenizer and tree builder. No dependencies, no DOM.
// It does not try to be a browser: it keeps what a scanner needs (tags, attributes,
// comments, text, line numbers) and never throws on broken markup.

export const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
]);

// Content of these tags is text, not markup. <template> and <noscript> are parsed as
// markup on purpose, so the scanner can read the text hidden inside them.
export const RAW_TEXT_TAGS = new Set(["script", "style", "textarea", "title"]);

// Opening one of these closes an open one of the same kind (<li>a<li>b, <p>a<p>b).
const SELF_NESTING_CLOSES = new Set(["p", "li", "option", "tr", "td", "th", "dt", "dd"]);

const NAMED_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®",
  hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“",
  rdquo: "”", iexcl: "¡", iquest: "¿", aacute: "á", eacute: "é", iacute: "í",
  oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü", Aacute: "Á", Eacute: "É",
  Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", zwsp: "​", zwnj: "‌",
  zwj: "‍", shy: "­",
};

/**
 * Turn character references into characters: &amp; &#233; &#xE9; and a short list of names.
 * Unknown names are left as written.
 */
export function decodeEntities(text) {
  if (text.indexOf("&") === -1) {
    return text;
  }
  return text.replace(/&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z][a-zA-Z0-9]{1,10});?/g, (whole, body) => {
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X";
      const code = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (Number.isNaN(code) || code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        return "�";
      }
      return String.fromCodePoint(code);
    }
    return Object.hasOwn(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : whole;
  });
}

/**
 * Finds the 1-based line of a character offset.
 */
class LineIndex {
  constructor(source) {
    this.starts = [0];
    for (let i = 0; i < source.length; i += 1) {
      if (source.charCodeAt(i) === 10) {
        this.starts.push(i + 1);
      }
    }
  }

  lineAt(offset) {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.starts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low + 1;
  }
}

function isNameStart(code) {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isSpace(code) {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

/**
 * Read the attributes of a start tag.
 *
 * :param source: The whole document.
 * :param from: The offset just after the tag name.
 * :return: {attrs, end, selfClosing}; end is the offset just after ">" (or the end of the document).
 */
function readAttributes(source, from) {
  const attrs = {};
  let i = from;
  let selfClosing = false;
  const length = source.length;
  while (i < length) {
    while (i < length && isSpace(source.charCodeAt(i))) {
      i += 1;
    }
    if (i >= length) {
      break;
    }
    const ch = source[i];
    if (ch === ">") {
      return { attrs, end: i + 1, selfClosing };
    }
    if (ch === "/") {
      selfClosing = source[i + 1] === ">";
      i += 1;
      continue;
    }
    let nameEnd = i;
    while (nameEnd < length && !isSpace(source.charCodeAt(nameEnd)) && !"=>/".includes(source[nameEnd])) {
      nameEnd += 1;
    }
    if (nameEnd === i) {
      // A stray "=" or similar: skip one character so the loop always moves on.
      i += 1;
      continue;
    }
    const name = source.slice(i, nameEnd).toLowerCase();
    i = nameEnd;
    while (i < length && isSpace(source.charCodeAt(i))) {
      i += 1;
    }
    let value = "";
    if (source[i] === "=") {
      i += 1;
      while (i < length && isSpace(source.charCodeAt(i))) {
        i += 1;
      }
      const quote = source[i];
      if (quote === '"' || quote === "'") {
        const close = source.indexOf(quote, i + 1);
        const stop = close === -1 ? length : close;
        value = source.slice(i + 1, stop);
        i = close === -1 ? length : close + 1;
      } else {
        let valueEnd = i;
        while (valueEnd < length && !isSpace(source.charCodeAt(valueEnd)) && source[valueEnd] !== ">") {
          valueEnd += 1;
        }
        value = source.slice(i, valueEnd);
        i = valueEnd;
      }
    }
    // The first copy of a repeated attribute wins, as in browsers.
    if (!Object.hasOwn(attrs, name)) {
      attrs[name] = decodeEntities(value);
    }
  }
  return { attrs, end: length, selfClosing };
}

/**
 * Parse HTML into a tree.
 *
 * Nodes:
 *   {type: "root", children}
 *   {type: "element", tag, attrs, children, line, parent}
 *   {type: "text", text, line, parent}        (entities decoded, except inside script/style)
 *   {type: "comment", text, line, parent}
 *
 * :param source: The HTML text.
 * :return: The root node.
 */
export function parseHtml(source) {
  const text = String(source ?? "");
  const lines = new LineIndex(text);
  const root = { type: "root", children: [], parent: null, line: 1 };
  const stack = [root];
  const length = text.length;
  let i = 0;

  const top = () => stack[stack.length - 1];
  const addText = (raw, offset, decode) => {
    if (raw === "") {
      return;
    }
    const parent = top();
    const last = parent.children[parent.children.length - 1];
    const value = decode ? decodeEntities(raw) : raw;
    if (last && last.type === "text") {
      last.text += value;
    } else {
      parent.children.push({ type: "text", text: value, line: lines.lineAt(offset), parent });
    }
  };

  while (i < length) {
    const open = text.indexOf("<", i);
    if (open === -1) {
      addText(text.slice(i), i, true);
      break;
    }
    if (open > i) {
      addText(text.slice(i, open), i, true);
    }
    i = open;

    if (text.startsWith("<!--", i)) {
      const close = text.indexOf("-->", i + 4);
      const stop = close === -1 ? length : close;
      const parent = top();
      parent.children.push({ type: "comment", text: text.slice(i + 4, stop), line: lines.lineAt(i), parent });
      i = close === -1 ? length : close + 3;
      continue;
    }
    if (text[i + 1] === "!" || text[i + 1] === "?") {
      // Doctype, CDATA or a processing instruction: not content.
      const close = text.indexOf(">", i + 2);
      i = close === -1 ? length : close + 1;
      continue;
    }
    if (text[i + 1] === "/" && isNameStart(text.charCodeAt(i + 2))) {
      const close = text.indexOf(">", i + 2);
      const stop = close === -1 ? length : close;
      const name = text.slice(i + 2, stop).trim().split(/\s/)[0].toLowerCase();
      for (let depth = stack.length - 1; depth > 0; depth -= 1) {
        if (stack[depth].tag === name) {
          stack.length = depth;
          break;
        }
      }
      i = close === -1 ? length : close + 1;
      continue;
    }
    if (!isNameStart(text.charCodeAt(i + 1))) {
      // A lone "<", as in "a < b".
      addText("<", i, false);
      i += 1;
      continue;
    }

    let nameEnd = i + 1;
    while (nameEnd < length && !isSpace(text.charCodeAt(nameEnd)) && text[nameEnd] !== ">" && text[nameEnd] !== "/") {
      nameEnd += 1;
    }
    const tag = text.slice(i + 1, nameEnd).toLowerCase();
    const read = readAttributes(text, nameEnd);
    if (SELF_NESTING_CLOSES.has(tag) && top().tag === tag) {
      stack.pop();
    }
    const parent = top();
    const element = { type: "element", tag, attrs: read.attrs, children: [], line: lines.lineAt(i), parent };
    parent.children.push(element);
    i = read.end;

    if (VOID_TAGS.has(tag) || read.selfClosing) {
      continue;
    }
    if (RAW_TEXT_TAGS.has(tag)) {
      const lower = text.toLowerCase();
      const close = lower.indexOf(`</${tag}`, i);
      const stop = close === -1 ? length : close;
      const raw = text.slice(i, stop);
      if (raw !== "") {
        const decode = tag === "textarea" || tag === "title";
        element.children.push({ type: "text", text: decode ? decodeEntities(raw) : raw, line: lines.lineAt(i), parent: element });
      }
      if (close === -1) {
        i = length;
      } else {
        const end = text.indexOf(">", close);
        i = end === -1 ? length : end + 1;
      }
      continue;
    }
    stack.push(element);
  }
  return root;
}

/**
 * A short readable path to a node, such as "body > div#promo > span.note".
 */
export function pathTo(node) {
  const parts = [];
  let current = node.type === "element" ? node : node.parent;
  while (current && current.type === "element") {
    let part = current.tag;
    if (current.attrs.id) {
      part += `#${current.attrs.id.trim().split(/\s+/)[0]}`;
    }
    const classes = (current.attrs.class || "").trim().split(/\s+/).filter(Boolean);
    if (classes.length) {
      part += `.${classes.slice(0, 2).join(".")}`;
    }
    parts.unshift(part);
    current = current.parent;
  }
  // "html" adds nothing to a path people read.
  if (parts[0] === "html" && parts.length > 1) {
    parts.shift();
  }
  return parts.join(" > ") || "(top of document)";
}
