// Run from the project folder:  node --test tests/*.test.js
// Loads the conversion logic straight from each HTML file, so there is no build step or copy to drift.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function load(file) {
  const html = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const core = /<script id="core">([\s\S]*?)\n<\/script>/.exec(html)[1];
  const context = vm.createContext({});
  vm.runInContext(core, context);
  // Run calls inside the VM with a timeout, so a parser hang fails the test instead of stalling it.
  return (expression, vars = {}) => {
    Object.assign(context, vars);
    return vm.runInContext(expression, context, { timeout: 2000 });
  };
}

const code = load("vostan-code-converter.html");
const md = load("vostan-markdown-converter.html");

const codeDefaults = { mode: "baked-css", theme: "dark", copyBtn: true, langBadge: true, lineNumbers: true, wrap: false, assets: "shared" };
const file = (source, extra) => ({ code: source, title: "", lang: "auto", highlight: "", ...extra });
const snippet = (files, o) => code("buildSnippet(files, o)", { files, o: { ...codeDefaults, ...o } });
const page = (text, o) => md("buildSnippet(text, o)", { text, o: { mode: "semantic-raw", theme: "light", includeCss: true, ...o } });
const body = (text, o) => page(text, o).replace(/^<div[^>]*>\n/, "").replace(/\n<\/div>$/, "");
const textOf = (html) => [...html.matchAll(/<code[^>]*>([\s\S]*?)<\/code>/g)][0][1]
  .replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/* ---------- code converter ---------- */

test("detects languages", () => {
  const cases = {
    c: '#include <stdio.h>\nint main(void) { printf("x"); }',
    cpp: "#include <iostream>\nint main() { std::cout << 1; }",
    python: "def f(x):\n    return x",
    javascript: "const a = () => { console.log(1); };",
    typescript: "interface User { name: string }",
    java: "public class A { public static void main(String[] a) {} }",
    csharp: "using System;\npublic class A { }",
    html: "<!DOCTYPE html>\n<html></html>",
    css: ".a:hover {\n  color: red;\n}",
    json: '{"a": [1, 2]}',
    sql: "SELECT * FROM users;",
    bash: "#!/bin/bash\necho hi",
    plaintext: "just a sentence"
  };
  for (const [lang, source] of Object.entries(cases)) assert.equal(code("detectLanguage(s)", { s: source }), lang, source);
});

test("code text survives conversion exactly, in every mode", () => {
  const source = 'a = "<b> & </script>"  # c\n\n\tindented\n/* open';
  for (const mode of ["baked-css", "inline-strict", "prism"]) {
    for (const lang of ["python", "javascript", "html", "css", "bash"]) {
      assert.equal(textOf(snippet([file(source, { lang })], { mode, lineNumbers: false })), source, `${mode} ${lang}`);
    }
  }
});

test("shell and yaml '#' only starts a comment after whitespace", () => {
  for (const lang of ["bash", "yaml"]) {
    const out = snippet([file("echo ${#name} $#", { lang })]);
    assert.ok(!out.includes("<i class=vc>"), lang);
  }
});

test("line ranges", () => {
  assert.deepEqual([...code("parseLineRanges('2, 7-5, x, 9')")], [2, 5, 6, 7, 9]);
});

test("strict mode has no style, script or link tags", () => {
  const out = snippet([file("x = 1", { lang: "python" }), file("y")], { mode: "inline-strict", wrap: true });
  assert.ok(!/<(style|script|link)\b/i.test(out));
  assert.ok(code("validateSnippet(h, 'inline-strict')", { h: out }));
});

test("output never contains page-level tags, and CSS source is not flagged", () => {
  const out = snippet([file("a {}\nbody {\n  margin: 0;\n}\n<body></body>", { lang: "css" })], { mode: "prism" });
  assert.ok(!/<\/?(html|head|body)\b/i.test(out.replace(/<script>[\s\S]*?<\/script>/g, "")));
  assert.ok(code("validateSnippet(h, 'prism')", { h: out }));
  assert.equal(code("validateSnippet('<style>body { margin: 0 }</style>', 'baked-css')"), false);
});

test("wrapped blocks number each line instead of using a gutter", () => {
  const wrapped = snippet([file("a\nb")], { wrap: true });
  assert.equal((wrapped.match(/<span class=vl>/g) || []).length, 2);
  assert.ok(!wrapped.includes("<div class=vg"));
  const straight = snippet([file("a\nb")]);
  assert.ok(!straight.includes("<span class=vl>") && straight.includes("<div class=vg aria-hidden=true>1\n2</div>"));
});

test("only highlighted lines, and an empty last line, get their own element", () => {
  const out = snippet([file("a\nb\nc\n", { highlight: "2" })], { assets: "none" });
  assert.ok(out.includes("<code>a\n<span class=vh>b\n</span>c\n<span class=ve></span></code>"), out);
});

test("a shared first block ships every function later blocks may call", () => {
  const out = snippet([file("x")], { copyBtn: false });
  for (const name of ["vcText", "vcCopy", "vcView", "vcTab"]) assert.ok(out.includes(`function ${name}(`), name);
  assert.ok(!snippet([file("x")], { assets: "none" }).includes("<script"));
});

test("'only this block' leaves out what the block does not use", () => {
  const out = snippet([file("x = 1", { lang: "python" })], { assets: "block" });
  for (const unused of ["vcView", "vcTab", ".vcts", ".vlt", ".vh", ".vcx"]) assert.ok(!out.includes(unused), unused);
  assert.ok(out.includes("function vcCopy(") && out.includes(".vcw .vn{"));
  assert.ok(out.length < snippet([file("x = 1", { lang: "python" })]).length * 0.6);
  assert.ok(!snippet([file("x")], { assets: "block", copyBtn: false }).includes("<script"));
});

test("Preview switch is only visible while an HTML tab is active", () => {
  const out = snippet([file("x = 1", { lang: "python" }), file("<p></p>", { lang: "html" })]);
  assert.match(out, /class="vcv voff"/);
  assert.match(out, /data-lang=html/);
});

test("titles are escaped and empty input gives empty output", () => {
  assert.ok(snippet([file("x", { title: '<img onerror="x">' })]).includes("&lt;img onerror=&quot;x&quot;&gt;"));
  assert.equal(snippet([file("  \n ")]), "");
});

/* ---------- markdown converter ---------- */

test("half-typed syntax never hangs the parser", () => {
  const fragments = ["#", "# ", "## ", ">", "> ", "-", "- ", "1.", "1. ", "```", "~~~", "|", "| a |", "---", "===", "*", "**", "[", "![](", "<", "\\",
    "a\n# ", "- a\n\n", "    x", "> ".repeat(200), "- ".repeat(200) + "x", "*a ".repeat(2000)];
  for (const f of fragments) assert.doesNotThrow(() => page(f), JSON.stringify(f.slice(0, 40)));
});

test("links keep their URLs intact", () => {
  assert.match(body("[a](http://x.com/?a=1&b=2)"), /href="http:\/\/x\.com\/\?a=1&amp;b=2"/);
  assert.match(body("[a](http://x.com/_foo_/b)"), /href="http:\/\/x\.com\/_foo_\/b"/);
  assert.match(body('[a](http://x.com "T")'), /title="T"/);
  assert.match(body("[w](https://en.wikipedia.org/wiki/A_(b))"), /href="https:\/\/en\.wikipedia\.org\/wiki\/A_\(b\)"/);
  assert.match(body("see https://x.com/a_b_c."), /href="https:\/\/x\.com\/a_b_c"[^>]*>https:\/\/x\.com\/a_b_c<\/a>\./);
});

test("unsafe URLs and raw HTML are neutralised", () => {
  for (const url of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\u0001script:alert(1)", "vbscript:x", "data:text/html,x"]) {
    assert.match(body(`[a](${url})`), /href="#"|^<p>\[a\]/, url);
  }
  assert.ok(!body('<script>alert(1)</script> ![x"onerror="y](a.png)').includes("<script"));
  assert.match(body('![x"onerror="y](a.png)'), /alt="x&quot;onerror=&quot;y"/);
});

test("emphasis leaves arithmetic, snake_case and escapes alone", () => {
  assert.equal(body("2 * 3 * 4"), "<p>2 * 3 * 4</p>");
  assert.equal(body("a_b_c"), "<p>a_b_c</p>");
  assert.equal(body("\\*no\\*"), "<p>*no*</p>");
  assert.equal(body("**b** *i* ~~d~~ ***bi***"), "<p><strong>b</strong> <em>i</em> <del>d</del> <strong><em>bi</em></strong></p>");
  assert.equal(body("`**x**` [`y`](a)"), '<p><code>**x**</code> <a href="a"><code>y</code></a></p>');
});

test("nested, loose and numbered lists", () => {
  assert.equal((body("- a\n  - b\n    - c\n- d").match(/<ul>/g) || []).length, 3);
  const loose = body("1. a\n\n2. b\n\n3. c");
  assert.equal((loose.match(/<ol/g) || []).length, 1);
  assert.match(body("4. d\n5. e"), /<ol start="4">/);
  assert.match(body("- [x] done\n- [ ] todo"), /disabled checked> done[\s\S]*disabled> todo/);
  assert.match(body("1. step\n\n   ```\n   code\n   ```\n2. next"), /<pre><code>code<\/code><\/pre>/);
});

test("blocks: headings, rules, quotes, tables, breaks", () => {
  assert.equal(body("Title\n==="), "<h1>Title</h1>");
  assert.equal(body("- - -"), "<hr>");
  assert.match(body("> - a\n> - b"), /<blockquote>\n<ul>/);
  assert.match(body("text\n| a | b |\n|:--|--:|\n| 1 \\| 2 | 3 |"), /<p>text<\/p>\n<table>[\s\S]*text-align:right;[\s\S]*1 \| 2/);
  assert.match(body("a  \nb"), /a<br>\nb/);
  assert.equal(body("````\n```\n````"), "<pre><code>```</code></pre>");
});

test("Armenian text and file-level newlines are preserved", () => {
  assert.equal(body("# Բարև\r\n\r\n**աշխարհ**"), "<h1>Բարև</h1>\n<p><strong>աշխարհ</strong></p>");
});

test("output modes are Vostan safe; code about body{} is not flagged", () => {
  const text = "```css\nbody {\n  margin: 0;\n}\n```\n\nx";
  for (const mode of ["scoped-css", "inline-strict", "semantic-raw"]) {
    for (const theme of ["light", "dark"]) {
      const out = page(text, { mode, theme });
      assert.ok(md("validateSnippet(h, m)", { h: out, m: mode }), `${mode} ${theme}`);
    }
  }
});

test("dark theme brings its own background", () => {
  for (const mode of ["scoped-css", "inline-strict"]) assert.match(page("x", { mode, theme: "dark" }), /background:#17171d/);
});
