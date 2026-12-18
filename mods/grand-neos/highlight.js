// A small line tokenizer for the Changes diff. The native editor highlights whole
// documents only, so diff rows are colored here: keywords, strings, comments,
// numbers, types, calls, constants and annotations, per file extension.

const words = (s) => new Set(s.split(/\s+/).filter(Boolean));

const C_FAMILY = "if else for while do switch case default break continue return goto";
const JAVA = words(`${C_FAMILY} abstract assert boolean byte catch char class const double enum extends final finally float implements import instanceof int interface long native new package private protected public short static strictfp super synchronized this throw throws transient try void volatile var record sealed permits non-sealed yield module requires exports opens uses provides with to transitive`);
const KOTLIN = words(`${C_FAMILY} as break class continue do else fun for if in interface is object package return super this throw try typealias typeof val var when while by catch constructor delegate dynamic field file finally get import init param property receiver set setparam where actual abstract annotation companion const crossinline data enum expect external final infix inline inner internal lateinit noinline open operator out override private protected public reified sealed suspend tailrec vararg`);
const SCALA = words(`${C_FAMILY} abstract case catch class def do else extends final finally for forSome if implicit import lazy match new object override package private protected return sealed super this throw trait try type val var while with yield given using enum then export extension`);
const JS = words(`${C_FAMILY} async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield as interface type enum implements private protected public readonly declare namespace abstract keyof satisfies infer is`);
const GO = words(`${C_FAMILY} chan const defer fallthrough func go import interface map package range select struct type var`);
const RUST = words(`${C_FAMILY} as async await const crate dyn enum extern fn impl in let loop match mod move mut pub ref self Self static struct super trait type unsafe use where`);
const C = words(`${C_FAMILY} auto char const double enum extern float inline int long register restrict short signed sizeof static struct typedef union unsigned void volatile class namespace template typename using virtual public private protected new delete operator friend explicit override final constexpr noexcept try catch throw bool`);
const CSHARP = words(`${C_FAMILY} abstract as base bool byte catch char checked class const decimal delegate double enum event explicit extern finally fixed float foreach implicit in int interface internal is lock long namespace new object operator out override params private protected public readonly record ref sbyte sealed short sizeof stackalloc static string struct this throw try typeof uint ulong unchecked unsafe ushort using var virtual void volatile async await get set init value where yield`);
const SWIFT = words(`${C_FAMILY} as associatedtype async await catch class defer deinit enum extension fallthrough fileprivate func guard import in init inout internal is let open operator private protocol public repeat rethrows self Self static struct subscript super throw throws try typealias var where`);
const PYTHON = words("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case");
const RUBY = words("alias and begin break case class def defined? do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require attr_reader attr_accessor attr_writer private protected public");
const SHELL = words("if then else elif fi for while until do done case esac in function return local export readonly declare unset shift source exit");
const SQL = words("select from where and or not insert into values update set delete create table alter drop index join left right inner outer full on as group by order having limit offset union all distinct case when then else end null is in exists primary key foreign references default constraint begin commit rollback returning with");

const CONSTANTS = words("true false null nil None True False undefined NaN Infinity this self super it");

const cStyle = (keywords, extra = {}) => ({ keywords, line: "//", block: true, char: true, annotation: true, ...extra });

const LANGS = {
  java: cStyle(JAVA, { triple: true }),
  kotlin: cStyle(KOTLIN, { triple: true }),
  scala: cStyle(SCALA, { triple: true }),
  groovy: cStyle(JAVA, { triple: true, char: false }),
  js: cStyle(JS, { char: false, backtick: true }),
  go: cStyle(GO, { backtick: true, annotation: false }),
  rust: cStyle(RUST, { annotation: false }),
  c: cStyle(C, { annotation: false }),
  csharp: cStyle(CSHARP, { annotation: false }),
  swift: cStyle(SWIFT, { triple: true, char: false }),
  dart: cStyle(JS, { char: false, triple: true }),
  python: { keywords: PYTHON, line: "#", triple: true, annotation: true },
  ruby: { keywords: RUBY, line: "#" },
  shell: { keywords: SHELL, line: "#" },
  yaml: { keywords: new Set(), line: "#" },
  sql: { keywords: SQL, line: "--", block: true, caseless: true },
  json: { keywords: new Set() },
};

const EXT = {
  java: "java", kt: "kotlin", kts: "kotlin", scala: "scala", sc: "scala", groovy: "groovy", gradle: "groovy",
  js: "js", jsx: "js", mjs: "js", cjs: "js", ts: "js", tsx: "js", mts: "js", cts: "js", vue: "js", svelte: "js",
  go: "go", rs: "rust", c: "c", h: "c", cc: "c", cpp: "c", cxx: "c", hpp: "c", hh: "c", m: "c", mm: "c",
  cs: "csharp", swift: "swift", dart: "dart", py: "python", pyi: "python", rb: "ruby",
  sh: "shell", bash: "shell", zsh: "shell", yml: "yaml", yaml: "yaml", toml: "yaml", properties: "yaml",
  sql: "sql", json: "json", jsonc: "json",
};

export function languageFor(path) {
  const name = path.split("/").pop() ?? "";
  if (/^(Dockerfile|Makefile)$/.test(name)) return LANGS.shell;
  const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  return LANGS[EXT[ext]] ?? null;
}

const NUMBER = /^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[a-zA-Z]*/;
const IDENT = /^[A-Za-z_$][\w$]*/;
const CHAR = /^'(?:\\.[^']*|[^\\'])'/;

// Inside comments: Javadoc/HTML tags recede, @tags read as keywords, inline code as code.
const DOC = /(<\/?[A-Za-z][^<>]*>)|(\{@(?:code|literal|link|linkplain|value)\s[^{}]*\})|(@[A-Za-z]+)|(`[^`]+`)/g;

// Tokenizes one line. `state` carries an open block comment ("*/") or
// multi-line string (its closing delimiter) from the previous line.
export function tokenize(text, lang, state) {
  const spans = [];
  const add = (kind, value) => {
    if (!value) return;
    const last = spans[spans.length - 1];
    if (last && last.kind === kind) last.text += value;
    else spans.push({ kind, text: value });
  };
  const push = (kind, value) => {
    if (kind !== "comment" || !value) return add(kind, value);
    let at = 0;
    // The " * " that starts each line of a block comment is margin, not text.
    const margin = !spans.length && /^\s*\*(?!\/)\s?/.exec(value);
    if (margin) { add("doctag", margin[0]); at = margin[0].length; }
    for (const m of value.matchAll(DOC)) {
      if (m.index < at) continue;
      add("comment", value.slice(at, m.index));
      add(m[1] ? "doctag" : m[3] ? "docword" : "doccode", m[0]);
      at = m.index + m[0].length;
    }
    add("comment", value.slice(at));
  };
  let i = 0;
  const n = text.length;
  if (state) {
    const end = text.indexOf(state);
    const kind = state === "*/" ? "comment" : "string";
    if (end < 0) { push(kind, text); return { spans, state }; }
    push(kind, text.slice(0, end + state.length));
    i = end + state.length;
    state = null;
  }
  while (i < n) {
    const rest = text.slice(i), ch = text[i];
    if (ch === " ") { const m = /^ +/.exec(rest)[0]; push("plain", m); i += m.length; continue; }
    if (lang.line && rest.startsWith(lang.line)) { push("comment", rest); break; }
    if (lang.block && rest.startsWith("/*")) {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) { push("comment", rest); state = "*/"; break; }
      push("comment", text.slice(i, end + 2)); i = end + 2; continue;
    }
    if (lang.triple && (rest.startsWith('"""') || (lang === LANGS.python && rest.startsWith("'''")))) {
      const delim = rest.slice(0, 3), end = text.indexOf(delim, i + 3);
      if (end < 0) { push("string", rest); state = delim; break; }
      push("string", text.slice(i, end + 3)); i = end + 3; continue;
    }
    if (ch === "'" && lang.char) {
      const m = CHAR.exec(rest);
      if (m) { push("string", m[0]); i += m[0].length; } else { push("plain", ch); i++; }
      continue;
    }
    if (ch === '"' || ch === "'" || (ch === "`" && lang.backtick)) {
      let j = i + 1;
      while (j < n && text[j] !== ch) j += text[j] === "\\" ? 2 : 1;
      if (j >= n && ch === "`") { push("string", rest); state = "`"; break; }
      push("string", text.slice(i, j + 1)); i = j + 1; continue;
    }
    if (ch === "@" && lang.annotation) {
      const m = /^@[A-Za-z_][\w.]*/.exec(rest);
      if (m) { push("annotation", m[0]); i += m[0].length; continue; }
    }
    if (/\d/.test(ch) && !(i > 0 && /[\w$]/.test(text[i - 1]))) {
      const m = NUMBER.exec(rest);
      if (m) { push("number", m[0]); i += m[0].length; continue; }
    }
    const id = IDENT.exec(rest);
    if (id) {
      const word = id[0], key = lang.caseless ? word.toLowerCase() : word;
      let kind = "plain";
      if (lang.keywords.has(key)) kind = "keyword";
      else if (CONSTANTS.has(word)) kind = "constant";
      else if (/^[A-Z][A-Z0-9_]+$/.test(word)) kind = "constant";
      else if (/^\s*\(/.test(text.slice(i + word.length))) kind = "function";
      else if (/^[A-Z]/.test(word)) kind = "type";
      push(kind, word); i += word.length; continue;
    }
    push("plain", ch); i++;
  }
  return { spans, state };
}

export const colors = (t) => ({
  keyword: t.ansi5, string: t.ansi2, comment: t.muted, function: t.ansi4,
  type: t.ansi3, number: t.ansi1, constant: t.ansi6, annotation: t.ansi6,
  // Comments: prose readable, markup quiet, doc tags and inline code picked out.
  doctag: t.dim, docword: t.ansi5, doccode: t.ansi6,
  // Rendered doc comments (javadoc.js).
  docprose: t.muted, docmark: t.dim, dochead: t.dim, docname: t.ansi4, doclink: t.ansi3,
});
