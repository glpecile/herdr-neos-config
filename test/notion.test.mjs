import { test } from "node:test";
import assert from "node:assert/strict";
import { notionToMarkdown } from "../mods/neos-alius/util.js";

const notion = `<!-- MIRROR of a Notion page. Edit here. -->

<callout icon="🔭" color="gray_bg">
  How to see what your service is doing.
  Hub: <mention-page url="https://www.notion.so/xyz">Infrastructure</mention-page>.
</callout>
<empty-block/>
## Start with the tags
`;

test("Notion tags become Markdown", () => {
  const md = notionToMarkdown(notion);
  assert.ok(!md.includes("<!--"));
  assert.ok(!md.includes("<empty-block"));
  assert.ok(md.includes("> 🔭 How to see what your service is doing."));
  assert.ok(md.includes("> Hub: [Infrastructure](https://www.notion.so/xyz)."));
  assert.ok(md.includes("## Start with the tags"));
});

test("a file without Notion tags keeps its text, comments too", () => {
  const md = "# Hi\n\n```html\n<!-- keep -->\n```\n";
  assert.equal(notionToMarkdown(md), md);
});
