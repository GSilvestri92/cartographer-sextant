"use strict";

// The small part of Markdown that answers use, built as DOM nodes: a model's
// text is data and never becomes HTML. From Inset, except for the wiki links:
// titleOf(id) names a page the model was given, and onLink(id) opens it. An id
// it was not given has no title and stays plain text.
const renderMarkdown = (text, titleOf, onLink) => {
  const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/;

  const make = (name, parent, content = null) => {
    const node = document.createElement(name);
    if (content !== null) inline(content, node);
    parent.append(node);
    return node;
  };

  function inline(source, parent) {
    let rest = source;
    for (let m = INLINE.exec(rest); m; m = INLINE.exec(rest)) {
      parent.append(rest.slice(0, m.index));
      if (m[1] !== undefined) make("code", parent).textContent = m[1];
      else if (m[2] !== undefined) make("strong", parent, m[2]);
      else if (m[3] !== undefined) {
        const id = m[3].trim();
        const title = titleOf(id);
        const link = make(title ? "button" : "span", parent);
        link.className = title ? "link" : "discarded";
        link.textContent = m[4] || title || id;
        link.title = title ? id : "Not a source: the model did not read this page";
        if (title) link.addEventListener("click", () => onLink(id));
      } else {
        // The sandbox opens no page: show where the link goes.
        const span = make("span", parent);
        span.className = "outside";
        span.textContent = m[5];
        span.title = m[6];
      }
      rest = rest.slice(m.index + m[0].length);
    }
    parent.append(rest);
  }

  const out = document.createDocumentFragment();
  const lines = text.split(/\r?\n/);
  const BLOCK = /^(#{1,6}\s|\s*([-*]|\d+\.)\s|\s*```|\s*\||>)/;
  const ITEM = /^(\s*)(?:[-*]|(\d+)\.)\s+(.*)/;
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    let m;
    if (!line.trim()) i++;
    else if (/^\s*```/.test(line)) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      make("pre", out).textContent = code.join("\n");
    } else if ((m = /^(#{1,6})\s+(.*)/.exec(line))) {
      make(`h${Math.min(6, m[1].length + 1)}`, out, m[2]);
      i++;
    } else if (/^\s*\|/.test(line)) {
      const table = make("table", make("div", out));
      table.parentNode.className = "table";
      for (let first = true; i < lines.length && /^\s*\|/.test(lines[i]); i++) {
        if (/^[\s|:-]+$/.test(lines[i])) continue;
        const row = make("tr", table);
        for (const cell of lines[i].trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/)) make(first ? "th" : "td", row, cell.trim().replace(/\\\|/g, "|"));
        first = false;
      }
    } else if (ITEM.test(line)) {
      const open = []; // the lists around the current item, outermost first
      while (i < lines.length && (m = ITEM.exec(lines[i]))) {
        const indent = m[1].replace(/\t/g, "    ").length;
        const name = m[2] ? "ol" : "ul";
        let item = m[3];
        // Lines indented under the item belong to it.
        for (i++; i < lines.length && /^\s+\S/.test(lines[i]) && !BLOCK.test(lines[i]); i++) item += " " + lines[i].trim();
        while (open.length > 1 && indent < open.at(-1).indent) open.pop();
        let last = open.at(-1);
        const nested = last && indent >= last.indent + 2;
        if (!last || nested || last.name !== name) {
          if (last && !nested) open.pop();
          const list = make(name, nested ? last.item : last ? last.list.parentNode || out : out);
          if (m[2] && m[2] !== "1") list.setAttribute("start", m[2]);
          open.push((last = { indent, name, list }));
        }
        last.item = make("li", last.list, item);
        // A blank line between two items does not end the list.
        let next = i;
        while (next < lines.length && !lines[next].trim()) next++;
        if (next < lines.length && ITEM.test(lines[next])) i = next;
      }
    } else {
      const quote = line.startsWith(">");
      let paragraph = line.replace(/^>\s?/, "");
      for (i++; i < lines.length && lines[i].trim() && (quote ? lines[i].startsWith(">") : !BLOCK.test(lines[i])); i++) {
        paragraph += " " + lines[i].replace(/^>\s?/, "").trim();
      }
      make(quote ? "blockquote" : "p", out, paragraph);
    }
  }
  return out;
};
