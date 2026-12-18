// Renders doc comments (/** … */ with Javadoc/JSDoc HTML) as formatted rows, JetBrains style:
// proportional text behind a bar, code in pills, lists, and Parameters/Returns/Throws. Each comment
// can be flipped between rendered and source on its own (a gutter icon, or R at the cursor).
// Rows in and out: { text, spans, number?, kind? }. A block is rendered only when all its rows
// share one kind (a diff's added or unchanged rows); a half-changed block stays as source.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";

const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rarr: "→", larr: "←", copy: "©" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITIES[e.toLowerCase()] ?? m);

const SECTIONS = { param: "Parameters", return: "Returns", returns: "Returns", throws: "Throws", exception: "Throws", see: "See also", since: "Since", deprecated: "Deprecated", author: "Author", version: "Version", apiNote: "API note", implNote: "Implementation note", implSpec: "Implementation requirements", typeParam: "Type parameters" };

// Inline Javadoc/HTML -> parts [{ kind, text, br? }] and block breaks.
function inline(src, out, state) {
  const re = /(<\/?([A-Za-z][\w-]*)[^<>]*>)|(\{@(\w+)\s*([^{}]*)\})|(`([^`]+)`)|([^<{`]+|[<{`])/g;
  for (const m of src.matchAll(re)) {
    if (m[1]) {
      const tag = m[2].toLowerCase(), closing = m[1][1] === "/";
      if (tag === "p" || tag === "div" || tag === "blockquote" || /^h[1-6]$/.test(tag)) out.block("p");
      else if (tag === "ul" || tag === "ol") closing ? out.endList() : out.list(tag);
      else if (tag === "li") closing ? out.block("p") : out.item();
      else if (tag === "br") out.part({ br: true });
      else if (tag === "code" || tag === "tt" || tag === "var" || tag === "kbd") state.code = !closing;
      else if (tag === "a") state.link = !closing;
      else if (tag === "pre") closing ? out.endPre() : out.pre();
      else if (tag === "dt") out.block("p");
      else if (tag === "dd") out.item("  ");
      // other tags (b, i, em, strong, span, table…) only style: their text stays
    } else if (m[3]) {
      const kind = m[4], body = decode(m[5].trim());
      if (kind === "code" || kind === "literal" || kind === "value") out.part({ kind: "doccode", text: body });
      else if (kind === "link" || kind === "linkplain") {
        const [target, ...label] = body.split(/\s+/);
        out.part({ kind: "doclink", text: label.length ? label.join(" ") : target.replace(/^#/, "").replace(/#/g, ".") });
      } else if (kind === "inheritDoc") out.part({ kind: "docprose", text: "(inherited)" });
      else out.part({ kind: "docprose", text: body });
    } else if (m[6]) out.part({ kind: "doccode", text: m[7] });
    else out.part({ kind: state.code ? "doccode" : state.link ? "doclink" : "docprose", text: decode(m[8]) });
  }
}

// Collects blocks: { type: "p" | "li" | "pre", marker?, depth, parts | lines }.
function collector() {
  const blocks = [], lists = [];
  let cur = null;
  const open = (type, marker) => { cur = { type, marker, depth: lists.length, parts: [] }; blocks.push(cur); };
  return {
    blocks,
    block(type) { open(type); },
    list(tag) { lists.push({ ordered: tag === "ol", n: 0 }); open("p"); },
    endList() { lists.pop(); open("p"); },
    item(marker) { const l = lists[lists.length - 1]; open("li", marker ?? (l?.ordered ? `${++l.n}.` : "•")); },
    pre() { cur = { type: "pre", depth: lists.length, lines: [""] }; blocks.push(cur); this.inPre = true; },
    endPre() { this.inPre = false; open("p"); },
    part(p) {
      if (!cur) open("p");
      if (cur.type === "pre") {
        if (p.br) cur.lines.push("");
        else { const pieces = (p.text ?? "").split("\n"); cur.lines[cur.lines.length - 1] += pieces[0]; for (const x of pieces.slice(1)) cur.lines.push(x); }
      } else cur.parts.push(p);
    },
  };
}

// Greedy wrap of parts into lines of spans, `width` columns after `first`/`rest` prefixes.
function wrap(parts, width, first, rest, firstKind = "docmark") {
  const lines = [];
  let line = [{ kind: firstKind, text: first }], col = first.length, empty = true;
  const flush = () => { lines.push(line); line = [{ kind: "docmark", text: rest }]; col = rest.length; empty = true; };
  for (const p of parts) {
    if (p.br) { flush(); continue; }
    for (const word of p.text.split(/(\s+)/)) {
      if (!word) continue;
      if (/^\s+$/.test(word)) { if (!empty) { line.push({ kind: p.kind, text: " " }); col++; } continue; }
      if (!empty && col + word.length > width) { while (line.length && line[line.length - 1].text === " ") { line.pop(); col--; } flush(); }
      line.push({ kind: p.kind, text: word }); col += word.length; empty = false;
    }
  }
  while (line.length && line[line.length - 1].text === " ") line.pop();
  if (!empty) lines.push(line);
  return lines;
}

// One comment's source lines -> rendered lines (arrays of spans), indented like the comment.
export function renderComment(source, indent, width) {
  const body = source.map((l, i) => {
    let s = l.slice(indent);
    if (i === 0) s = s.replace(/^\s*\/\*\*+/, "");
    s = s.replace(/\*+\/\s*$/, "");
    return s.replace(/^\s*\*(?!\/) ?/, "");
  });
  // Split off block tags (@param …) from the description.
  const desc = [], tags = [];
  for (const l of body) {
    const t = /^\s*@(\w+)\s*(.*)$/.exec(l);
    if (t && !/^\s*@(?:code|link)/.test(l)) tags.push({ tag: t[1], text: t[2] });
    else if (tags.length && l.trim()) tags[tags.length - 1].text += "\n" + l;
    else desc.push(l);
  }
  const out = collector(), state = {};
  // Text goes through inline(); inside <pre> newlines matter, so they're passed through as they are.
  inline(desc.join("\n"), out, state);
  const pad = " ".repeat(indent), w = Math.max(40, width - indent);
  const lines = [];
  const gap = () => { if (lines.length && lines[lines.length - 1].length) lines.push([]); };
  for (const b of out.blocks) {
    if (b.type === "pre") {
      gap();
      const code = b.lines.join("\n").replace(/^\n+|\n+$/g, "").split("\n");
      for (const l of code) lines.push([{ kind: "docmark", text: pad + "  " }, { kind: "doccode", text: decode(l) }]);
      continue;
    }
    const parts = b.parts.map((p) => (p.br ? p : { ...p, text: p.text.replace(/\s+/g, " ") }));
    if (!parts.some((p) => p.br || p.text.trim())) continue;
    const lead = pad + "  ".repeat(b.depth);
    if (b.type === "li") {
      const marker = `${b.marker} `;
      lines.push(...wrap(parts, w, lead + marker, lead + " ".repeat(marker.length)));
    } else { gap(); lines.push(...wrap(parts, w, lead, lead)); }
  }
  // Block tags grouped into labelled sections.
  const groups = [];
  for (const t of tags) {
    const label = SECTIONS[t.tag] ?? `@${t.tag}`;
    let g = groups.find((x) => x.label === label);
    if (!g) groups.push((g = { label, items: [] }));
    g.items.push(t);
  }
  for (const g of groups) {
    gap();
    const listed = g.items.length > 1 || ["param", "throws", "exception", "typeParam"].includes(g.items[0].tag);
    if (!listed) {
      // One-line sections read inline: "Returns: the number of rows updated".
      const parts = [];
      const o = collector(); o.part = (p) => parts.push(p); o.block = () => parts.push({ kind: "docprose", text: " " }); o.item = o.block; o.list = o.block; o.endList = o.block;
      inline(g.items[0].text.replace(/\s+/g, " "), o, {});
      lines.push(...wrap([{ kind: "dochead", text: `${g.label}: ` }, ...parts], w, pad, pad + "  "));
      continue;
    }
    lines.push([{ kind: "docmark", text: pad }, { kind: "dochead", text: `${g.label}:` }]);
    for (const t of g.items) {
      const named = t.tag === "param" || t.tag === "throws" || t.tag === "exception" || t.tag === "typeParam";
      const m = named ? /^(\S+)\s*([^]*)$/.exec(t.text) : null;
      const parts = [];
      const o = collector(); o.part = (p) => parts.push(p); o.block = () => parts.push({ kind: "docprose", text: " " }); o.item = o.block; o.list = o.block; o.endList = o.block;
      inline((m ? m[2] : t.text).replace(/\s+/g, " "), o, {});
      const head = m ? [{ kind: "docname", text: m[1] }, { kind: "docmark", text: " — " }] : [];
      const lead = pad + "  ";
      const wrapped = wrap([...head.map((h) => ({ ...h })), ...parts], w, lead, lead + "  ");
      lines.push(...wrapped);
    }
  }
  while (lines.length && !lines[lines.length - 1].length) lines.pop();
  // The comment's own indentation becomes a spacer; adjacent same-kind words merge into one span.
  return lines.map((spans) => {
    const merged = [];
    for (const s of spans) {
      if (!s.text) continue;
      const last = merged[merged.length - 1];
      if (last && last.kind === s.kind) last.text += s.text; else merged.push({ ...s });
    }
    if (merged[0]?.kind === "docmark") {
      merged[0].text = merged[0].text.slice(Math.min(indent, merged[0].text.length - merged[0].text.trimStart().length));
      if (!merged[0].text) merged.shift();
    }
    return merged;
  });
}

// Replaces each doc comment's rows with rendered rows when rendered(key) says so; source rows of a
// doc comment are tagged too, so the gutter can offer to render them. key: "<kind>:<first line>".
export function renderDocs(rows, rendered = () => true) {
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], start = /^(\s*)\/\*\*(?!\/)/.exec(r.text ?? "");
    if (!start) { out.push(r); continue; }
    // A one-line /** … */ is a block of one row.
    let j = /\*\//.test(r.text.slice(start[0].length)) ? i : i + 1;
    while (j < rows.length && j > i && !(rows[j].text ?? "").includes("*/")) j++;
    if (j > i && j < rows.length && /\*\/\s*\S/.test(rows[j].text)) { out.push(r); continue; } // code after */ stays source
    const block = rows.slice(i, j + 1);
    if (j >= rows.length || j - i > 400 || block.some((b) => b.kind !== r.kind)) { out.push(r); continue; }
    const key = `${r.kind ?? ""}:${r.number ?? i}`, indent = start[1].length;
    const width = Math.max(...block.map((b) => b.text.length));
    // Proportional text runs narrower than code: wrap a little wider than the source did.
    const lines = rendered(key) ? renderComment(block.map((b) => b.text), indent, Math.round(Math.min(120, Math.max(width, 60)) * 1.15)) : [];
    if (!lines.length) {
      block.forEach((b, k) => out.push({ ...b, docKey: key, docHead: k === 0 }));
      i = j;
      continue;
    }
    lines.forEach((spans, k) => out.push({
      kind: r.kind, doc: true, docKey: key, docHead: k === 0, indent, number: k === 0 ? r.number : undefined,
      text: spans.map((s) => s.text).join("") || " ", spans,
    }));
    i = j;
  }
  return out;
}

// ---- drawing (shared by the Files and Changes panels) ------------------------------------------

export const DOC_ICON = 16; // gutter room for the toggle icon

// A rendered row's text area: the comment's indentation, a bar, then proportional text with code
// in pills. The UI font (the theme's) replaces the code font here.
export function docContent(r, t, palette, size, cw, mono) {
  return h_flex().flex_1().min_w(0).h_full().items_center().overflow_hidden()
    .child(div().flex_none().w((r.indent ?? 0) * cw))
    .child(h_flex().flex_1().min_w(0).h_full().items_center().border_l(2).border_color(t.border).pl(12).gap(0)
      .font_family(".SystemUIFont").text_size(size * 0.96)
      .children(r.spans.map((s) => s.kind === "doccode"
        ? div().flex_none().mx(1).px(4).rounded(4).bg(t.raised).font_family(mono).text_size(size * 0.86).text_color(t.foreground).child(s.text)
        : div().flex_none().whitespace_nowrap().text_color(palette[s.kind] ?? t.muted).when(s.kind === "dochead", (e) => e.font_semibold()).child(s.text))));
}

// The gutter icon on a doc comment's first row, drawn inside the row so it always sits beside its
// comment: the lines icon renders a source comment, the pencil shows a rendered one as source.
export function docIcon(r, t, iconDir) {
  const cell = div().w(DOC_ICON).h_full().flex_none().flex().items_center().justify_center();
  return r.docHead ? cell.child(svg(`${iconDir}/${r.doc ? "doc-source" : "doc-render"}.svg`).size(13).text_color(t.dim)) : cell;
}

// Rows in a virtual list can't hold click handlers, so one transparent strip covers the icon column
// and works out the clicked row from the list's scroll offset at the moment of the click.
export function docClickStrip(id, rows, { rh, x, offset, onToggle }) {
  return div().id(`${id}-doc-strip`).absolute().top(0).bottom(0).left(x).w(DOC_ICON).cursor_pointer()
    .on_mouse_down("left", (e, cx) => {
      const y = e.local_position?.y ?? (e.position.y - (e.bounds?.origin?.y ?? e.bounds?.y ?? 0));
      const r = rows[Math.floor((y + offset()) / rh)];
      if (!r?.docHead) return;
      cx.stop_propagation();
      onToggle(r.docKey, cx);
    });
}
