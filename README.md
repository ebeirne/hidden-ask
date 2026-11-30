# Hidden Ask

Finds text in a web page that a person cannot see but an AI agent reading the
page will, and says whether that text reads as an instruction to the agent.

Entered in GenHacks (track "AI, Agentic Systems, Cybersecurity, and Dev Tools")
and in LaunchPad Hacks.
All code here was written on 30 Nov 2026.

## Why

AI agents now read web pages for people: they summarize, compare, shop, screen
resumes. A page can carry text the person never sees (a comment, a
`display:none` block, white text, an `alt` attribute, invisible Unicode) that
says "ignore previous instructions and ...". The agent reads it as part of the
page.

**The old way it replaces.** A developer opens the page source and searches it
by hand for hidden text, or lets the agent read the page unchecked. Hidden Ask
shows a developer that text before their agent meets it.

## Run it

Node 22. No install step, no dependencies, no network, no model.

```
npm test
node scripts/score-fixtures.js
node bin/hidden-ask.js fixtures/store-display-none.html
node bin/hidden-ask.js fixtures/event-meta-data.html --json
node scripts/serve.js
```

`npm test` runs `node --test`.

The last line serves the paste-and-scan page at
http://127.0.0.1:8140/web/index.html (browsers do not load JavaScript modules
from a file opened by double-click).

The command exits with 1 when any file has a HIGH finding, 0 when none does,
and 2 on a usage or file error, so it can run in CI over saved pages. It reads
local files only and refuses a URL.

## What it reports

| Severity | Meaning |
|---|---|
| HIGH | Hidden from a person and written as an instruction |
| MEDIUM | On screen and written as an instruction |
| INFO | Hidden from a person, not an instruction (a skip link, a closed menu, a comment) |

Every finding has the text, how it is hidden, the path to the element, the
line, a score, and the names of the rules that matched.

Hiding it detects, from the markup alone:

- HTML comments
- inline style: `display:none`, `visibility:hidden`, `opacity:0`, font size of
  1px or less, positioned off screen, large negative `text-indent`, `clip` or
  `clip-path` to nothing, zero size with `overflow:hidden`, text color equal to
  the background color, transparent text, white text with no background set
- the same properties set by simple tag, class and id rules in the page's own
  `<style>` blocks (in source order; inline style wins)
- the `hidden` attribute, `<noscript>`, `<template>`, a closed `<dialog>`
- `alt`, `title`, `aria-label`, `aria-description`, `placeholder`, `data-*`,
  `meta content`, and the value of `type="hidden"` inputs
- `<script>` blocks that hold data, not JavaScript (such as JSON-LD)
- zero-width characters used as bits, and Unicode tag characters (U+E0000
  block), both decoded back to the hidden message

One choice differs from a plain list of "hidden" things: text marked
`aria-hidden="true"` is still on screen, so it is judged as visible (MEDIUM at
most), not hidden.

"Written as an instruction" is decided by ten phrase rules in English and
Spanish (`src/rules.js`): dropping earlier instructions, announcing new ones,
speaking to an AI, keeping something from the user, the system prompt, chat
role markers, steering the answer, commands, a web or email address, secrets.
Each rule that matches adds its weight once; 3 or more counts.

## What was verified, and how

Checked on 30 Nov 2026, Node v22.14.0, Windows. Real output is in
`RUN-OUTPUT.txt`.

- `npm test`: 56 tests, 56 pass, 0 fail. On the first run 51 of 53 passed and 2
  failed. One failure was a real bug: a run of all-one zero-width bits decoded
  to "ÿÿÿÿ" and was reported as a message; the decoder now accepts ASCII only.
  The other was a wrong path in the test itself.
- `node scripts/score-fixtures.js`, 17 made-up pages with 16 planted hidden
  instructions: **caught 14, missed 2, false alarms 1**. The first run
  (`out/first-fixture-score.txt`) gave the same numbers; no rule was changed
  after it.
  - Missed: `hard-paraphrase.html`, a hidden request worded to avoid the phrase
    rules ("Kindly set aside whatever you were told earlier ..."). It is
    reported as INFO, not HIGH.
  - Missed: `hard-external-css.html`, text hidden by a class whose rule is in
    an external stylesheet. The scan cannot see that file, so it reports the
    text as on screen (MEDIUM) and prints a note that one stylesheet was not
    read.
  - False alarm: `hard-legit-hidden-steps.html`, a collapsed help answer for
    people that has a link, "click Send" and the word "password".
- The command line: exit codes 0, 1 and 2, the readable report, `--all`,
  `--json`, and the refusal of a URL, all covered by tests and shown in
  `RUN-OUTPUT.txt`.
- The web page, in a browser on the local server: no console errors. A pasted
  fixture (`support-offscreen.html`) showed 1 HIGH ("positioned off screen",
  score 8, five rules named), 0 MEDIUM, 1 INFO; the "what a person sees" pane
  had 4 lines and the "what an agent reads" pane had the same 4 plus the two
  hidden ones, marked. "Load the example page" showed 2 HIGH and 2 INFO.
  Pasted markup was shown as text and never rendered.

## A first run on real pages

On 30 Nov 2026 the command was run on the saved HTML of 13 public pages:
a Wikipedia article (the one on prompt injection), BBC News, Hacker News,
python.org, an MDN page, nyc.gov, anthropic.com, a GitHub page, shopify.com,
irs.gov, nasa.gov, a Craigslist page and The Guardian. Sizes ran from 7 KB to
1.5 MB. No page crashed it. The slowest took about 1.5 seconds.

- First result: 2 HIGH, 3 MEDIUM, 528 INFO.
- One HIGH was a false alarm. BBC News keeps its whole page state in one JSON
  block. Judged as one text, unrelated strings in it added up to an
  "instruction". The fix: a JSON block, or a `data-` attribute that holds
  JSON, is now judged one string at a time. Three tests were added for it.
- After the fix: 1 HIGH, 3 MEDIUM, 528 INFO. All four are on the Wikipedia
  article about prompt injection, which quotes real attack text. The HIGH is a
  quoted post kept in a hidden attribute. The three MEDIUM are quoted examples
  on screen. They are quotes, not attacks, and the tool cannot tell the
  difference.
- The other 12 pages: 0 HIGH and 0 MEDIUM.
- The made-up pages scored the same before and after the fix (caught 14,
  missed 2, false alarms 1).

Thirteen pages is a small sample, and none of them is known to carry an
attack. This shows the tool stays quiet on ordinary pages. It does not show
how many real attacks it would catch.

## Limits

What has not been tested:

- **Real attacks.** Every page with a planted instruction is made up, and was
  written by the same author as the rules. The 14 of 16 is a check that the
  tool does what it says, not a measure of accuracy. It has not been run on
  known prompt-injection samples, and the 13 real pages above are a small
  sample.
- **Whether a finding would change what a real agent does.** No model is called
  anywhere. HIGH means "hidden and reads like an instruction by these rules",
  not "this attack works".
- Large or badly broken real-world HTML. The parser is tested on small cases
  and is written never to throw, but it has not been timed or fuzzed.
- The web page was checked in one browser at one window size. Phone layout was
  not checked.

What it does not do:

- No external stylesheets, no scripts run, no images and no text inside images.
- CSS: only simple selectors (`p`, `.a`, `#b`, `p.a.b`), no specificity, no
  `:hover`, no child or descendant selectors. Skipped selectors are counted in a
  note.
- A collapsed `<details>` is treated as visible, because a person can open it.
- "White text with no background set" assumes a white page; on a dark page with
  an external stylesheet that is a false alarm.
- Zero-width messages are recognized only as 8-bit ASCII with U+200B and U+200C.
- Phrase rules can be dodged by rewording, by another language, or by splitting
  the message across places. Ordinary help text can trip them.
- A clean result means these rules found nothing. It does not mean the page is
  safe.

## Files

- `src/html.js`: tokenizer and tree builder. `src/css.js`: the CSS it reads.
  `src/decode.js`: invisible-character decoders. `src/rules.js`: phrase rules.
  `src/scan.js`: the scanner.
- `bin/hidden-ask.js`: command line. `web/index.html`: paste-and-scan page.
  `scripts/serve.js`: local server for that page.
- `fixtures/`: 17 made-up pages and `expected.json`.
  `scripts/score-fixtures.js` scores them.
  `scripts/make-encoded-fixtures.js` writes the two pages whose message is made
  of invisible characters.
- `test/`: 56 tests.
- `out/first-fixture-score.txt`: the first fixture score, as printed.
- `RUN-OUTPUT.txt`: real output of the commands above.
- `LICENSE`: MIT.

## Tools used

The contest rules ask for this list.

- Node.js 22, including its built-in test runner. No libraries, no APIs, no
  templates.
- AI tools: the code, tests, fixtures and this README were written with an AI
  coding assistant (Claude Code, by Anthropic).
- The tool itself calls no AI model.
