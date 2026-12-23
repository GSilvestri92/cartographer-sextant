"use strict";

// The small part of Markdown that answers use, built as DOM nodes: a model's
// text is data and never becomes HTML. From Inset, except for the wiki links:
// titleOf(id) names a page the model was given, and onLink(id) opens it. An id
// it was not given has no title and stays plain text.
const renderMarkdown = (text, titleOf, onLink) => {
  const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(([^)\s]+)\)/;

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
        link.title = title ? id : "Citazione scartata: il modello non ha letto questa pagina";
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
        for (const cell of lines[i].trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/)) make(first ? "th" : "td", row, cell.trim());
        first = false;
      }
    } else if (/^\s*([-*]|\d+\.)\s/.test(line)) {
      const list = make(/^\s*\d/.test(line) ? "ol" : "ul", out);
      for (; i < lines.length && (m = /^(\s*)(?:[-*]|\d+\.)\s+(.*)/.exec(lines[i])); ) {
        let item = m[2];
        // Lines indented under the item belong to it.
        for (i++; i < lines.length && /^\s+\S/.test(lines[i]) && !BLOCK.test(lines[i]); i++) item += " " + lines[i].trim();
        make("li", list, item).style.marginLeft = `${Math.min(m[1].length, 8) * 8}px`;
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
