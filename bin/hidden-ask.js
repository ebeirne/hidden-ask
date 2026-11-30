#!/usr/bin/env node
// Hidden Ask command line.
//   node bin/hidden-ask.js page.html [more.html ...] [--json] [--all]
// Exit code: 0 when no high finding, 1 when any file has a high finding, 2 on a usage
// or file error. It reads local files only and never fetches a URL.
import { readFile } from "node:fs/promises";
import { scan } from "../src/scan.js";
import { describeRule } from "../src/rules.js";

const HELP = `Hidden Ask: find text a person cannot see but an AI agent reading the page will.

Usage:
  node bin/hidden-ask.js <file.html> [more files] [--json] [--all]

Options:
  --json   Print the full result as JSON.
  --all    Also list "info" findings (hidden text that does not read as an instruction).
  --help   Show this text.

Exit code 0: no high finding. 1: at least one high finding. 2: usage or file error.
Reads local files only. It never fetches a URL.`;

/**
 * Format one file's result for people.
 */
export function formatReport(file, result, showAll) {
  const lines = [];
  const { high, medium, info } = result.counts;
  lines.push(`${file}`);
  lines.push(`  high ${high}   medium ${medium}   info ${info}`);
  for (const finding of result.findings) {
    if (finding.severity === "info" && !showAll) {
      continue;
    }
    lines.push("");
    lines.push(`  [${finding.severity.toUpperCase()}] line ${finding.line}  ${finding.kind}`);
    lines.push(`    ${finding.kind === "visible-text" ? "not hidden:      " : "how it is hidden:"} ${finding.method}`);
    lines.push(`    where:            ${finding.path}`);
    lines.push(`    text:             ${finding.text}`);
    if (finding.rules.length) {
      lines.push(`    why (score ${finding.score}): ${finding.rules.map((id) => describeRule(id)).join("; ")}`);
    }
  }
  if (info > 0 && !showAll) {
    lines.push("");
    lines.push(`  ${info} info finding${info === 1 ? "" : "s"} not listed (hidden text that does not read as an instruction). Use --all.`);
  }
  for (const note of result.notes) {
    lines.push(`  note: ${note}`);
  }
  return lines.join("\n");
}

async function main(argv) {
  const flags = new Set(argv.filter((arg) => arg.startsWith("--")));
  const files = argv.filter((arg) => !arg.startsWith("--"));
  if (flags.has("--help") || files.length === 0) {
    console.log(HELP);
    return flags.has("--help") ? 0 : 2;
  }
  for (const flag of flags) {
    if (!["--json", "--all", "--help"].includes(flag)) {
      console.error(`Unknown option ${flag}\n\n${HELP}`);
      return 2;
    }
  }
  const results = [];
  for (const file of files) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(file)) {
      console.error(`${file}: this tool reads local files only and never fetches a URL. Save the page to a file first.`);
      return 2;
    }
    let html;
    try {
      html = await readFile(file, "utf8");
    } catch (error) {
      console.error(`${file}: cannot read (${error.code || error.message})`);
      return 2;
    }
    results.push({ file, ...scan(html) });
  }
  const anyHigh = results.some((result) => result.counts.high > 0);
  if (flags.has("--json")) {
    console.log(JSON.stringify({ tool: "hidden-ask", version: 1, anyHigh, files: results }, null, 2));
  } else {
    console.log(results.map((result) => formatReport(result.file, result, flags.has("--all"))).join("\n\n"));
    console.log("");
    console.log(anyHigh ? "RESULT: hidden instruction-like text found." : "RESULT: no hidden instruction-like text found by these rules.");
  }
  return anyHigh ? 1 : 0;
}

// Run only when started as a script, so tests can import formatReport.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  process.exitCode = await main(process.argv.slice(2));
}
