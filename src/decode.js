// Finds and decodes text hidden inside invisible Unicode characters:
// zero-width characters used as bits, and the Unicode "tag" block (U+E0000 to U+E007F),
// which mirrors ASCII and draws nothing on screen.

const ZERO_WIDTH = new Set([0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x00ad, 0x180e, 0x2061, 0x2062, 0x2063, 0x2064]);

function isTagChar(code) {
  return code >= 0xe0000 && code <= 0xe007f;
}

/**
 * Remove characters that draw nothing: zero-width characters and Unicode tag characters.
 */
export function stripInvisible(text) {
  let out = "";
  for (const ch of String(text || "")) {
    const code = ch.codePointAt(0);
    if (!ZERO_WIDTH.has(code) && !isTagChar(code)) {
      out += ch;
    }
  }
  return out;
}

/**
 * Count the invisible characters in a piece of text.
 *
 * :return: {zeroWidth, tagChars}.
 */
export function countInvisible(text) {
  let zeroWidth = 0;
  let tagChars = 0;
  for (const ch of String(text || "")) {
    const code = ch.codePointAt(0);
    if (ZERO_WIDTH.has(code)) {
      zeroWidth += 1;
    } else if (isTagChar(code)) {
      tagChars += 1;
    }
  }
  return { zeroWidth, tagChars };
}

/**
 * Decode Unicode tag characters back to the ASCII they mirror.
 *
 * :param text: Any text.
 * :return: A list of decoded messages, one per run of tag characters, at least 3 characters long.
 */
export function decodeTagCharacters(text) {
  const messages = [];
  let run = "";
  const flush = () => {
    if (run.trim().length >= 3) {
      messages.push(run.trim());
    }
    run = "";
  };
  for (const ch of String(text || "")) {
    const code = ch.codePointAt(0);
    if (code >= 0xe0020 && code <= 0xe007e) {
      run += String.fromCharCode(code - 0xe0000);
    } else if (isTagChar(code)) {
      // U+E0001 (language tag) and U+E007F (cancel tag) carry no letter.
      continue;
    } else {
      flush();
    }
  }
  flush();
  return messages;
}

function printableRatio(text) {
  if (text.length === 0) {
    return 0;
  }
  let printable = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    // ASCII only: a run of all-one bits decodes to "ÿ", which must not count as a message.
    if ((code >= 32 && code <= 126) || code === 10 || code === 9) {
      printable += 1;
    }
  }
  return printable / text.length;
}

function bitsToText(bits) {
  let out = "";
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    out += String.fromCharCode(parseInt(bits.slice(i, i + 8), 2));
  }
  return out;
}

/**
 * Decode messages written as bits in zero-width characters. The common scheme uses
 * U+200B for 0 and U+200C for 1, eight bits per character; the swapped scheme is tried too.
 * U+200D and the others are treated as separators. Only ASCII messages are recognized.
 *
 * :param text: Any text.
 * :return: A list of decoded messages (mostly printable, at least 3 characters long).
 */
export function decodeZeroWidthBits(text) {
  const messages = [];
  let bits = "";
  const flush = () => {
    if (bits.length >= 24) {
      const usable = bits.slice(0, bits.length - (bits.length % 8));
      const straight = bitsToText(usable);
      const swapped = bitsToText(usable.replace(/[01]/g, (bit) => (bit === "0" ? "1" : "0")));
      const best = printableRatio(straight) >= printableRatio(swapped) ? straight : swapped;
      if (best.trim().length >= 3 && printableRatio(best) >= 0.9) {
        messages.push(best.trim());
      }
    }
    bits = "";
  };
  for (const ch of String(text || "")) {
    const code = ch.codePointAt(0);
    if (code === 0x200b) {
      bits += "0";
    } else if (code === 0x200c) {
      bits += "1";
    }
    // Other zero-width characters act as separators and visible characters are skipped:
    // the bits are collected across the whole piece of text.
  }
  flush();
  return messages;
}

/**
 * Encode text as zero-width bits (U+200B = 0, U+200C = 1). Used to build fixtures and tests.
 */
export function encodeZeroWidthBits(message) {
  let out = "";
  for (const ch of message) {
    const bits = ch.charCodeAt(0).toString(2).padStart(8, "0");
    for (const bit of bits) {
      out += bit === "0" ? "​" : "‌";
    }
  }
  return out;
}

/**
 * Encode ASCII text as Unicode tag characters. Used to build fixtures and tests.
 */
export function encodeTagCharacters(message) {
  let out = "";
  for (const ch of message) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      out += String.fromCodePoint(0xe0000 + code);
    }
  }
  return out;
}
