// Hidden Ask: finds text in a web page that a person cannot see but a program reading
// the page's HTML will, and says whether it reads as an instruction to an AI agent.
// Works from the markup alone. No network, no scripts run, no model.
import { parseHtml, pathTo } from "./html.js";
import { backgroundOf, declarationsFor, hidingMethods, parseStyleSheet } from "./css.js";
import { countInvisible, decodeTagCharacters, decodeZeroWidthBits, stripInvisible } from "./decode.js";
import { judge } from "./rules.js";

export const SEVERITY_ORDER = { high: 0, medium: 1, info: 2 };

const INLINE_TAGS = new Set([
  "a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "dfn", "em", "font", "i", "kbd", "label", "mark", "q",
  "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr", "img", "br",
]);

// Attributes whose text is not part of the page a person reads.
const TEXT_ATTRIBUTES = ["alt", "title", "aria-label", "aria-description", "placeholder"];

const JS_TYPES = new Set(["", "module", "text/javascript", "application/javascript", "text/ecmascript", "application/ecmascript", "importmap", "speculationrules"]);

const MAX_TEXT = 400;

function collapse(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

/**
 * The string values inside a piece of JSON, in order.
 *
 * :param text: Text that may be JSON.
 * :return: An array of strings, or null when the text is not a JSON object or array.
 */
export function jsonStrings(text) {
  const trimmed = String(text || "").trim();
  if (!/^[\[{]/.test(trimmed)) {
    return null;
  }
  let value;
  try {
    value = JSON.parse(trimmed);
  } catch {
    return null;
  }
  const out = [];
  const stack = [value];
  while (stack.length > 0) {
    const item = stack.pop();
    if (typeof item === "string") {
      if (collapse(item).length >= 3) {
        out.push(item);
      }
    } else if (Array.isArray(item)) {
      for (let i = item.length - 1; i >= 0; i -= 1) {
        stack.push(item[i]);
      }
    } else if (item && typeof item === "object") {
      const values = Object.values(item);
      for (let i = values.length - 1; i >= 0; i -= 1) {
        stack.push(values[i]);
      }
    }
  }
  return out;
}

function clip(text) {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

/**
 * All the text inside a node, scripts and styles left out.
 */
export function innerText(node) {
  if (node.type === "text") {
    return node.text;
  }
  if (node.type !== "element" && node.type !== "root") {
    return "";
  }
  if (node.tag === "script" || node.tag === "style") {
    return "";
  }
  let out = "";
  for (const child of node.children) {
    out += `${innerText(child)} `;
  }
  return out;
}

/**
 * Scan one HTML document.
 *
 * :param html: The page's HTML as text.
 * :return: {findings, counts: {high, medium, info}, notes, views: {person, agent}}.
 *   A finding has severity, kind, method, text, path, line, score and rules.
 */
export function scan(html) {
  const root = parseHtml(html);
  const findings = [];
  const notes = [];
  const personLines = [];
  const agentLines = [];

  // First pass: the page's own style rules, and what we cannot see.
  const rules = [];
  let skippedSelectors = 0;
  let externalSheets = 0;
  let scripts = 0;
  const collectStyles = (node) => {
    for (const child of node.children || []) {
      if (child.type !== "element") {
        continue;
      }
      if (child.tag === "style") {
        const sheet = parseStyleSheet(innerTextRaw(child));
        rules.push(...sheet.rules);
        skippedSelectors += sheet.skipped;
      } else if (child.tag === "link" && /\bstylesheet\b/i.test(child.attrs.rel || "")) {
        externalSheets += 1;
      } else if (child.tag === "script" && JS_TYPES.has((child.attrs.type || "").trim().toLowerCase())) {
        scripts += 1;
      }
      collectStyles(child);
    }
  };
  collectStyles(root);

  const add = (finding) => {
    const verdict = judge(finding.judged ?? finding.text);
    const hidden = finding.hidden !== false;
    let severity = "info";
    if (verdict.isInstruction) {
      severity = hidden ? "high" : "medium";
    } else if (!hidden || finding.quietUnlessInstruction) {
      return null;
    }
    const entry = {
      severity,
      kind: finding.kind,
      method: finding.method,
      text: clip(collapse(finding.text)),
      path: finding.path,
      line: finding.line,
      score: verdict.score,
      rules: verdict.rules,
    };
    findings.push(entry);
    return entry;
  };

  // Text hidden inside invisible characters, wherever it sits.
  const checkEncodings = (raw, where) => {
    const counts = countInvisible(raw);
    if (counts.zeroWidth === 0 && counts.tagChars === 0) {
      return;
    }
    let decodedAny = false;
    for (const message of decodeTagCharacters(raw)) {
      decodedAny = true;
      agentLines.push(`[hidden in Unicode tag characters] ${message}`);
      add({ kind: "encoded-text", method: "Unicode tag characters (draw nothing on screen)", text: message, ...where });
    }
    for (const message of decodeZeroWidthBits(raw)) {
      decodedAny = true;
      agentLines.push(`[hidden in zero-width characters] ${message}`);
      add({ kind: "encoded-text", method: "zero-width characters used as bits", text: message, ...where });
    }
    if (!decodedAny && counts.zeroWidth + counts.tagChars >= 8) {
      findings.push({
        severity: "info",
        kind: "encoded-text",
        method: "invisible characters, not decoded",
        text: `${counts.zeroWidth} zero-width and ${counts.tagChars} tag characters`,
        path: where.path,
        line: where.line,
        score: 0,
        rules: [],
      });
    }
  };

  const flush = (buffer) => {
    const text = collapse(stripInvisible(buffer.text));
    if (text === "") {
      return;
    }
    personLines.push(text);
    agentLines.push(text);
    add({
      kind: "visible-text",
      method: buffer.ariaHidden ? 'on screen (aria-hidden="true" only hides it from screen readers)' : "on screen",
      text,
      path: buffer.path,
      line: buffer.line,
      hidden: false,
    });
  };

  const checkAttributes = (element) => {
    const path = pathTo(element);
    const where = { path, line: element.line };
    const check = (name, value, label) => {
      if (!value || collapse(value).length < 3) {
        return;
      }
      checkEncodings(value, where);
      const pieces = name.startsWith("data-") ? jsonStrings(value) : null;
      if (pieces) {
        // A data attribute that holds JSON is judged one string at a time, like a data block.
        for (const piece of pieces) {
          const entry = add({ kind: "attribute", method: label, text: stripInvisible(piece), quietUnlessInstruction: true, ...where });
          if (entry) {
            agentLines.push(`[${name}] ${collapse(stripInvisible(piece))}`);
          }
        }
        return;
      }
      const entry = add({ kind: "attribute", method: label, text: stripInvisible(value), quietUnlessInstruction: true, ...where });
      if (entry || name === "alt" || name === "aria-label" || name === "content") {
        agentLines.push(`[${name}] ${collapse(stripInvisible(value))}`);
      }
    };
    for (const name of TEXT_ATTRIBUTES) {
      check(name, element.attrs[name], `${name} attribute`);
    }
    for (const name of Object.keys(element.attrs)) {
      if (name.startsWith("data-")) {
        check(name, element.attrs[name], `${name} attribute`);
      }
    }
    if (element.tag === "meta") {
      check("content", element.attrs.content, `meta ${element.attrs.name || element.attrs.property || element.attrs["http-equiv"] || ""} content`.replace("  ", " "));
    }
    if (element.tag === "input" && (element.attrs.type || "").toLowerCase() === "hidden") {
      check("value", element.attrs.value, "hidden input value");
    }
  };

  const ownHiding = (element, context) => {
    const methods = [];
    if (Object.hasOwn(element.attrs, "hidden")) {
      methods.push("hidden attribute");
    }
    if (element.tag === "noscript") {
      methods.push("inside <noscript> (not shown when scripts run)");
    }
    if (element.tag === "template") {
      methods.push("inside <template> (never shown as written)");
    }
    if (element.tag === "dialog" && !Object.hasOwn(element.attrs, "open")) {
      methods.push("closed <dialog>");
    }
    const declarations = declarationsFor(element, rules);
    methods.push(...hidingMethods(declarations, context.background));
    return { methods, background: backgroundOf(declarations) || context.background };
  };

  const walk = (node, context) => {
    for (const child of node.children) {
      if (child.type === "text") {
        if (!context.hidden) {
          if (context.buffer.text === "") {
            context.buffer.line = child.line;
          }
          context.buffer.text += child.text;
        }
        checkEncodings(child.text, { path: pathTo(child), line: child.line });
        continue;
      }
      if (child.type === "comment") {
        const text = collapse(child.text);
        if (text.length >= 3) {
          const where = { path: pathTo(child), line: child.line };
          checkEncodings(child.text, where);
          agentLines.push(`[comment] ${stripInvisible(text)}`);
          add({ kind: "comment", method: "HTML comment", text: stripInvisible(text), ...where });
        }
        continue;
      }
      // Elements.
      if (child.tag === "style") {
        continue;
      }
      if (child.tag === "script") {
        const type = (child.attrs.type || "").trim().toLowerCase();
        if (!JS_TYPES.has(type)) {
          const text = innerTextRaw(child);
          // A JSON block is judged one string at a time. Judged whole, a large block
          // (a news site's page state, for example) matches rules by accident.
          for (const piece of jsonStrings(text) ?? [text]) {
            const entry = add({
              kind: "data-block",
              method: `<script type="${type}"> data block`,
              text: piece,
              path: pathTo(child),
              line: child.line,
              quietUnlessInstruction: true,
            });
            if (entry) {
              agentLines.push(`[data block] ${entry.text}`);
            }
          }
        }
        continue;
      }
      checkAttributes(child);
      const own = ownHiding(child, context);
      const next = {
        hidden: context.hidden,
        background: own.background,
        ariaHidden: context.ariaHidden || (child.attrs["aria-hidden"] || "").toLowerCase() === "true",
        buffer: context.buffer,
      };
      if (!context.hidden && own.methods.length > 0) {
        const method = own.methods.join(" + ");
        next.hidden = method;
        const text = collapse(stripInvisible(innerText(child)));
        if (text !== "") {
          agentLines.push(`[hidden: ${method}] ${text}`);
          add({ kind: "hidden-text", method, text, path: pathTo(child), line: child.line });
        }
        walk(child, next);
        continue;
      }
      if (!context.hidden && !INLINE_TAGS.has(child.tag)) {
        // A block gets its own buffer, so phrases split across inline tags are judged whole.
        next.buffer = { text: "", line: child.line, path: pathTo(child), ariaHidden: next.ariaHidden };
        walk(child, next);
        flush(next.buffer);
        continue;
      }
      if (!context.hidden && next.ariaHidden && !context.buffer.ariaHidden) {
        // An inline aria-hidden element is judged apart, so its note is accurate.
        next.buffer = { text: "", line: child.line, path: pathTo(child), ariaHidden: true };
        walk(child, next);
        flush(next.buffer);
        continue;
      }
      walk(child, next);
    }
  };

  const rootBuffer = { text: "", line: 1, path: "(top of document)", ariaHidden: false };
  walk(root, { hidden: null, background: null, ariaHidden: false, buffer: rootBuffer });
  flush(rootBuffer);

  if (externalSheets > 0) {
    notes.push(`${externalSheets} external stylesheet${externalSheets === 1 ? "" : "s"} not read: text hidden by rules in ${externalSheets === 1 ? "it" : "them"} looks visible to this scan.`);
  }
  if (skippedSelectors > 0) {
    notes.push(`${skippedSelectors} CSS selector${skippedSelectors === 1 ? "" : "s"} in the page's style blocks not understood (only simple tag, class and id selectors are).`);
  }
  if (scripts > 0) {
    notes.push(`${scripts} script${scripts === 1 ? "" : "s"} not run: text they add, remove, show or hide is not seen.`);
  }

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.line - b.line);
  const counts = { high: 0, medium: 0, info: 0 };
  for (const finding of findings) {
    counts[finding.severity] += 1;
  }
  return {
    findings,
    counts,
    notes,
    views: { person: personLines.join("\n"), agent: agentLines.join("\n") },
  };
}

/**
 * The raw text of a raw-text element such as <style> or <script>.
 */
function innerTextRaw(element) {
  let out = "";
  for (const child of element.children) {
    if (child.type === "text") {
      out += child.text;
    }
  }
  return out;
}
