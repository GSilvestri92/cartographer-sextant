"use strict";

// The small part of Markdown that answers use, built as DOM nodes: a model's
// text is data and never becomes HTML. From Inset, except for the wiki links:
// titleOf(id) names a page the model was given, and onLink(id) opens it. An id
// it was not given has no title and stays plain text.
const renderMarkdown = (text, titleOf, onLink) => {
  const make = (name, parent, content = null) => {
    const node = document.createElement(name);
    if (content !== null) inline(content, node);
    parent.append(node);
    return node;
  };

  function link(parent, { label, id, href }) {
    if (id === undefined) {
      // The sandbox opens no page: show where the link goes.
      const span = make("span", parent);
      span.className = "outside";
      span.textContent = label;
      span.title = href;
      return;
    }
    const title = titleOf(id);
    const node = make(title ? "button" : "span", parent);
    node.className = title ? "link" : "discarded";
    node.textContent = label || title || id;
    node.title = title ? id : "Not a source: the model did not read this page";
    if (title) node.addEventListener("click", () => onLink(id));
  }

  function inline(source, parent) {
    // Bold ends at the first ** after one character, so its body cannot nest bold.
    const token = /`([^`]+)`|\*\*(.+?)\*\*|\[/g;
    const wiki = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/y;
    // An address may hold (one level) of parentheses.
    const address = /\(((?:[^()\s]|\([^()\s]*\))+)\)/y;
    let close = -1, href = null, canWiki = false;

    function linkAt(i) {
      // All openers before the next ] share the same closing delimiters.
      if (i > close) {
        close = source.indexOf("]", i + 1);
        if (close < 0) close = source.length;
        canWiki = source[close + 1] === "]";
        address.lastIndex = close + 1;
        href = address.exec(source);
      }
      if (canWiki && source[i + 1] === "[" && !"]|#".includes(source[i + 2])) {
        // With a nonempty id only an empty label can fail, for all later openers too.
        canWiki = false;
        wiki.lastIndex = i;
        const m = wiki.exec(source);
        if (m) return { id: m[1].trim(), label: m[2], next: wiki.lastIndex };
      }
      if (close <= i + 1 || !href) return null;
      return { label: source.slice(i + 1, close), href: href[1], next: close + 1 + href[0].length };
    }

    let start = 0;
    for (let m = token.exec(source); m; m = token.exec(source)) {
      const match = m[0] === "[" ? linkAt(m.index) : null;
      if (m[0] === "[" && !match) continue;
      parent.append(source.slice(start, m.index));
      if (match) {
        link(parent, match);
        token.lastIndex = match.next;
      } else if (m[1] !== undefined) make("code", parent).textContent = m[1];
      else make("strong", parent, m[2]);
      start = token.lastIndex;
    }
    parent.append(source.slice(start));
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
