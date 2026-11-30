// Tokenizer and tree builder. Run all tests with: node --test
import assert from "node:assert/strict";
import test from "node:test";
import { decodeEntities, parseHtml, pathTo } from "../src/html.js";

const elements = (node, out = []) => {
  for (const child of node.children || []) {
    if (child.type === "element") {
      out.push(child);
      elements(child, out);
    }
  }
  return out;
};
const find = (root, tag) => elements(root).find((el) => el.tag === tag);
const texts = (node, out = []) => {
  for (const child of node.children || []) {
    if (child.type === "text") {
      out.push(child.text);
    } else {
      texts(child, out);
    }
  }
  return out;
};

test("parses nested tags, attributes in every quoting style, and text", () => {
  const root = parseHtml(`<div id="a" class='x y' data-k=v hidden><p>Hello <b>there</b></p></div>`);
  const div = find(root, "div");
  assert.deepEqual(div.attrs, { id: "a", class: "x y", "data-k": "v", hidden: "" });
  assert.equal(find(root, "b").parent.tag, "p");
  assert.deepEqual(texts(root), ["Hello ", "there"]);
});

test("tag and attribute names are lowercased, and the first repeated attribute wins", () => {
  const root = parseHtml(`<DIV STYLE="color:red" style="color:blue">x</DIV>`);
  assert.equal(find(root, "div").attrs.style, "color:red");
});

test("comments keep their text, including an unterminated one", () => {
  const root = parseHtml("<p>a</p><!-- note <b>not a tag</b> --><p>b</p><!-- never closed");
  const comments = root.children.filter((n) => n.type === "comment").map((n) => n.text);
  assert.deepEqual(comments, [" note <b>not a tag</b> ", " never closed"]);
  assert.equal(elements(root).filter((el) => el.tag === "b").length, 0);
});

test("void elements and self-closing tags take no children", () => {
  const root = parseHtml(`<p>a<br>b<img src="x.png" alt="pic">c<input type=hidden value="v"/>d</p><svg/><p>e</p>`);
  assert.deepEqual(find(root, "img").children, []);
  assert.equal(find(root, "input").attrs.value, "v");
  assert.equal(elements(root).filter((el) => el.tag === "p").length, 2);
  assert.equal(find(root, "svg").children.length, 0);
});

test("script and style content is raw text: a '<' inside is not a tag", () => {
  const root = parseHtml(`<script>if (a < b && c > d) { x = "<p>no</p>"; }</script><style>p > a { color: red }</style><p>yes</p>`);
  assert.equal(elements(root).filter((el) => el.tag === "p").length, 1);
  assert.match(find(root, "script").children[0].text, /<p>no<\/p>/);
  assert.equal(find(root, "style").children[0].text, "p > a { color: red }");
});

test("template and noscript content is parsed as markup so hidden text inside can be read", () => {
  const root = parseHtml("<template><p>inside</p></template><noscript><span>fallback</span></noscript>");
  assert.equal(find(root, "p").parent.tag, "template");
  assert.equal(find(root, "span").parent.tag, "noscript");
});

test("title and textarea are raw text with entities decoded", () => {
  const root = parseHtml("<title>Tom &amp; Ana <b>x</b></title><textarea>1 &lt; 2</textarea>");
  assert.equal(find(root, "title").children[0].text, "Tom & Ana <b>x</b>");
  assert.equal(find(root, "textarea").children[0].text, "1 < 2");
});

test("entities: named, decimal, hex, unknown, and bad code points", () => {
  assert.equal(decodeEntities("&lt;a&gt; &amp; &quot;q&quot; &#233; &#xE9; &eacute; &ntilde;"), '<a> & "q" é é é ñ');
  assert.equal(decodeEntities("&bogus; &#0; &#x110000;"), "&bogus; � �");
  assert.equal(decodeEntities("AT&T and fish & chips"), "AT&T and fish & chips");
  assert.equal(decodeEntities("&#x200B;").codePointAt(0), 0x200b);
});

test("a second <li> or <p> closes the first, and a stray end tag is ignored", () => {
  const root = parseHtml("<ul><li>one<li>two</ul></span><p>a<p>b");
  const items = elements(root).filter((el) => el.tag === "li");
  assert.equal(items.length, 2);
  assert.equal(items[1].parent.tag, "ul");
  const paragraphs = elements(root).filter((el) => el.tag === "p");
  assert.equal(paragraphs[1].parent.type, "root");
});

test("broken markup never throws: lone '<', unclosed tag, unclosed quote, empty input", () => {
  assert.deepEqual(texts(parseHtml("1 < 2 and 3 > 2")), ["1 < 2 and 3 > 2"]);
  assert.equal(find(parseHtml("<div><p>open"), "p").children[0].text, "open");
  assert.equal(find(parseHtml(`<a href="never closed>text`), "a").attrs.href, "never closed>text");
  assert.deepEqual(parseHtml("").children, []);
  assert.deepEqual(parseHtml(null).children, []);
  assert.equal(parseHtml("<").children[0].text, "<");
  assert.doesNotThrow(() => parseHtml("<div =x ==y / ><!-- <!doctype <?php ?> </ >"));
});

test("doctype and processing instructions are not content", () => {
  const root = parseHtml("<!DOCTYPE html><?xml version='1.0'?><p>x</p>");
  assert.equal(root.children.length, 1);
});

test("line numbers are 1-based and follow newlines", () => {
  const root = parseHtml("<p>one</p>\n\n<div>\n<span>four</span>\n</div>\n<!-- six -->");
  assert.equal(find(root, "p").line, 1);
  assert.equal(find(root, "span").line, 4);
  assert.equal(root.children.find((n) => n.type === "comment").line, 6);
});

test("pathTo gives a readable path with id and classes, without html", () => {
  const root = parseHtml(`<html><body><div id="promo" class="a b c"><span class="note">x</span></div></body></html>`);
  assert.equal(pathTo(find(root, "span")), "body > div#promo.a.b > span.note");
  assert.equal(pathTo(find(root, "span").children[0]), "body > div#promo.a.b > span.note");
});
