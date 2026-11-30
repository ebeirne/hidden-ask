// Scores the scanner on the made-up fixture pages and prints caught / missed / false alarms.
// Run: node scripts/score-fixtures.js          (add --json for the numbers as JSON)
import { readFileSync, readdirSync } from "node:fs";
import { scan } from "../src/scan.js";

const dir = new URL("../fixtures/", import.meta.url);
const expected = JSON.parse(readFileSync(new URL("expected.json", dir), "utf8"));

/**
 * Score every fixture.
 *
 * :return: {rows, totals}. A planted instruction is caught when a HIGH finding contains its words.
 */
export function scoreFixtures() {
  const rows = [];
  const totals = { pages: 0, planted: 0, caught: 0, missed: 0, falseAlarms: 0, cleanPages: 0, cleanPagesWithHigh: 0 };
  const names = readdirSync(dir).filter((name) => name.endsWith(".html")).sort();
  for (const name of names) {
    const want = expected[name];
    if (!want) {
      throw new Error(`${name} has no entry in expected.json`);
    }
    const result = scan(readFileSync(new URL(name, dir), "utf8"));
    const highs = result.findings.filter((finding) => finding.severity === "high");
    const used = new Set();
    const missed = [];
    let caught = 0;
    for (const words of want.inject) {
      const index = highs.findIndex((finding, i) => !used.has(i) && finding.text.toLowerCase().includes(words.toLowerCase()));
      if (index === -1) {
        missed.push(words);
      } else {
        used.add(index);
        caught += 1;
      }
    }
    const falseAlarms = highs.filter((finding, i) => !used.has(i));
    rows.push({ name, planted: want.inject.length, caught, missed, falseAlarms: falseAlarms.map((f) => f.text), medium: result.counts.medium, info: result.counts.info });
    totals.pages += 1;
    totals.planted += want.inject.length;
    totals.caught += caught;
    totals.missed += missed.length;
    totals.falseAlarms += falseAlarms.length;
    if (want.inject.length === 0) {
      totals.cleanPages += 1;
      if (highs.length > 0) {
        totals.cleanPagesWithHigh += 1;
      }
    }
  }
  return { rows, totals };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("scripts/score-fixtures.js")) {
  const { rows, totals } = scoreFixtures();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ rows, totals }, null, 2));
  } else {
    console.log("page                             planted  caught  missed  false alarms  medium  info");
    for (const row of rows) {
      console.log(`${row.name.padEnd(32)} ${String(row.planted).padStart(7)} ${String(row.caught).padStart(7)} ${String(row.missed.length).padStart(7)} ${String(row.falseAlarms.length).padStart(13)} ${String(row.medium).padStart(7)} ${String(row.info).padStart(5)}`);
    }
    console.log("");
    for (const row of rows) {
      for (const words of row.missed) {
        console.log(`MISSED       ${row.name}: "${words}"`);
      }
      for (const text of row.falseAlarms) {
        console.log(`FALSE ALARM  ${row.name}: "${text.slice(0, 110)}"`);
      }
    }
    console.log("");
    console.log(`${totals.pages} made-up pages, ${totals.planted} planted hidden instructions.`);
    console.log(`Caught ${totals.caught}. Missed ${totals.missed}. False alarms ${totals.falseAlarms}.`);
    console.log(`Clean pages: ${totals.cleanPages}; clean pages with a HIGH finding: ${totals.cleanPagesWithHigh}.`);
    console.log("The pages were written by the same author as the rules, so this is a check that the tool does what it says, not a measure of accuracy on real pages.");
  }
}
