"use strict";

// Draws a subgraph answer in an <svg>. It knows nothing of Inset's page or
// tools, so Sextant can copy this file as it is (with vendor/ and the
// ":root" and "Graph" parts of style.css).
//
//   const view = createGraph(svg, { onOpen(node), onToggle(node) });
//   view.show(answer);          // {nodes, edges, groups}, as subgraph returns
//   view.select(id);
//   view.hideTypes(new Set(["Journal"]));
//   view.fit();
//   view.look(type);            // {slot, shape}, for a legend
const createGraph = (svg, { onOpen, onToggle }) => {
  const NS = "http://www.w3.org/2000/svg";
  const GAP = 70; // between groups
  const SHAPES = [
    "M0,-9A9,9 0 1,1 0,9A9,9 0 1,1 0,-9Z", // circle
    "M-8,-8H8V8H-8Z", // square
    "M0,-10.5L10,7.5H-10Z", // triangle
    "M0,-11L11,0L0,11L-11,0Z", // diamond
    "M-5.5,-9.5H5.5L11,0L5.5,9.5H-5.5L-11,0Z", // hexagon
    "M0,10.5L-10,-7.5H10Z", // triangle, down
    "M-3.5,-10H3.5V-3.5H10V3.5H3.5V10H-3.5V3.5H-10V-3.5H-3.5Z", // plus
    "M0,-11L10.5,-3.4L6.5,8.9H-6.5L-10.5,-3.4Z", // pentagon
  ];
  const looks = new Map(); // type -> look, kept while the page lives
  const drawn = new Map(); // id -> {x, y} within its group, to redraw steadily
  let hidden = new Set();
  let selected = null;
  let elements = new Map(); // id -> <g>
  let lines = []; // {line, source, target}
  let near = new Map(); // id -> Set of ids
  let types = new Map(); // id -> type
  let box = { x: 0, y: 0, width: 1, height: 1 };
  let view = { x: 0, y: 0, k: 1 };
  let touched = false; // the user has moved the view

  const el = (name, attributes = {}, parent = null, text = null) => {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (text !== null) node.textContent = text;
    parent?.append(node);
    return node;
  };
  const world = el("g", {}, svg);

  function look(type) {
    if (!looks.has(type)) {
      const slot = looks.size;
      // Past the last slot a type is grey: a repeated colour would lie.
      looks.set(type, slot < SHAPES.length ? { slot: slot + 1, shape: SHAPES[slot] } : { slot: 0, shape: SHAPES[0] });
    }
    return looks.get(type);
  }

  const short = (text, max) => (text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text);

  // A title on at most two lines, cut where it does not fit.
  function wrap(title) {
    const MAX = 18;
    if (title.length <= MAX) return [title];
    const at = title.lastIndexOf(" ", MAX);
    const first = at > 5 ? title.slice(0, at) : title.slice(0, MAX);
    return [first, short(title.slice(first.length).trim(), MAX)];
  }

  // Positions of one group, around its own origin.
  function layout(nodes, edges) {
    const points = nodes.map((n) => ({ id: n.id, ...drawn.get(n.id) }));
    d3.forceSimulation(points)
      .force("link", d3.forceLink(edges.map((e) => ({ ...e }))).id((p) => p.id).distance(130))
      .force("charge", d3.forceManyBody().strength(-600).distanceMax(700))
      .force("x", d3.forceX().strength(0.05))
      .force("y", d3.forceY().strength(0.08))
      .force("collide", d3.forceCollide(62))
      .stop()
      .tick(300);
    for (const p of points) drawn.set(p.id, { x: p.x, y: p.y });
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const left = Math.min(...xs) - 80;
    const top = Math.min(...ys) - 55;
    return { points, left, top, width: Math.max(...xs) + 80 - left, height: Math.max(...ys) + 65 - top };
  }

  // Groups side by side, in rows about as wide as the stage's proportions ask.
  function place(groups) {
    const area = groups.reduce((sum, g) => sum + (g.width + GAP) * (g.height + GAP), 0);
    const ratio = svg.clientWidth / Math.max(svg.clientHeight, 1) || 1.5;
    const limit = Math.max(Math.sqrt(area * ratio), ...groups.map((g) => g.width));
    let x = 0;
    let y = 0;
    let row = 0;
    let width = 0;
    for (const g of groups) {
      if (x && x + g.width > limit * 1.15) {
        x = 0;
        y += row + GAP;
        row = 0;
      }
      g.x = x;
      g.y = y;
      x += g.width + GAP;
      row = Math.max(row, g.height);
      width = Math.max(width, x - GAP);
    }
    box = { x: 0, y: 0, width, height: y + row };
  }

  function show({ nodes, edges, groups: count }) {
    const focused = keyboardFocus();
    world.replaceChildren();
    elements = new Map();
    lines = [];
    near = new Map(nodes.map((n) => [n.id, new Set()]));
    types = new Map(nodes.map((n) => [n.id, n.type]));
    const groupOf = new Map(nodes.map((n) => [n.id, n.group]));
    const groups = [];
    for (let i = 0; i < count; i++) {
      const members = nodes.filter((n) => n.group === i);
      groups.push({ ...layout(members, edges.filter((e) => groupOf.get(e.source) === i)), nodes: members });
    }
    place(groups);

    const at = new Map();
    for (const g of groups) for (const p of g.points) at.set(p.id, { x: p.x - g.left + g.x, y: p.y - g.top + g.y });
    if (count > 1) {
      for (const g of groups) {
        const name = g.nodes.filter((n) => n.seed).map((n) => n.title).join(" · ");
        el("rect", { class: "group", x: g.x, y: g.y, width: g.width, height: g.height, rx: 10 }, world);
        const label = el("text", { class: "group-name", x: g.x + 12, y: g.y + 20 }, world, short(name, Math.floor(g.width / 7.5)));
        el("title", {}, label, name);
      }
    }
    for (const { source, target } of edges) {
      const a = at.get(source);
      const b = at.get(target);
      lines.push({ line: el("line", { class: "edge", x1: a.x, y1: a.y, x2: b.x, y2: b.y }, world), source, target });
      near.get(source).add(target);
      near.get(target).add(source);
    }
    for (const n of nodes) elements.set(n.id, drawNode(n, at.get(n.id)));
    paint();
    if (!touched || !inView(at)) fit();
    if (focused) {
      const g = elements.get(focused.id);
      (g?.querySelector(focused.part) || g?.querySelector(".open"))?.focus({ preventScroll: true });
    }
  }

  // What the keyboard is on, to give it back after a redraw.
  function keyboardFocus() {
    const active = document.activeElement;
    if (!active || !world.contains(active) || !active.matches(":focus-visible")) return null;
    for (const [id, g] of elements) {
      if (g.contains(active)) return { id, part: active.matches(".badge") ? ".badge" : ".open" };
    }
    return null;
  }

  // Whether the view, as the user left it, shows at least one node.
  function inView(at) {
    for (const p of at.values()) {
      const x = view.x + p.x * view.k;
      const y = view.y + p.y * view.k;
      if (x >= 0 && x <= svg.clientWidth && y >= 0 && y <= svg.clientHeight) return true;
    }
    return false;
  }

  function drawNode(n, { x, y }) {
    const { slot, shape } = look(n.type);
    const g = el("g", {
      class: `node slot-${slot}${n.seed ? " seed" : ""}${n.hub ? " hub" : ""}`,
      transform: `translate(${x},${y})`,
    }, world);
    el("title", {}, g, `${n.title}\n${n.id}\n${n.type || "no type"} · distance ${n.distance} · degree ${n.degree}`);
    // Beside the badge and not around it: a button cannot hold another one.
    const open = el("g", {
      class: "open",
      tabindex: 0,
      role: "button",
      "aria-label": `${n.title}, ${n.type || "no type"}${n.seed ? ", seed" : ""}${n.hub ? ", hub" : ""}`,
    }, g);
    el("circle", { class: "hit", r: 20 }, open);
    if (n.seed) el("circle", { class: "ring", r: 16 }, open);
    el("path", { class: "mark", d: shape }, open);
    const label = el("text", { class: "label", y: n.seed ? 31 : 26 }, open);
    for (const [i, line] of wrap(n.title).entries()) el("tspan", { x: 0, dy: i * 14 }, label, line);
    open.addEventListener("click", () => onOpen(n));
    open.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      onOpen(n);
    });
    g.addEventListener("pointerenter", () => paint(n.id));
    g.addEventListener("pointerleave", () => paint());
    open.addEventListener("focus", () => paint(n.id));
    open.addEventListener("blur", () => paint());
    if (n.hub && !n.seed) {
      const verb = n.expanded ? "Collapse" : "Expand";
      const badge = el("g", { class: "badge", transform: "translate(13,-13)", tabindex: 0, role: "button", "aria-label": `${verb} ${n.title}` }, g);
      el("title", {}, badge, `${verb}: ${n.degree} linked pages`);
      el("circle", { r: 8.5 }, badge);
      el("path", { d: n.expanded ? "M-4,0H4" : "M-4,0H4M0,-4V4" }, badge);
      badge.addEventListener("click", () => onToggle(n));
      badge.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onToggle(n);
      });
    }
    return g;
  }

  // Visibility by type, the selected node, and the neighbours of the one pointed at.
  function paint(focus = null) {
    const visible = (id) => !hidden.has(types.get(id));
    for (const [id, g] of elements) {
      g.classList.toggle("off", !visible(id));
      g.classList.toggle("selected", id === selected);
      g.classList.toggle("dim", focus !== null && id !== focus && !near.get(focus).has(id));
    }
    for (const { line, source, target } of lines) {
      line.classList.toggle("off", !visible(source) || !visible(target));
      line.classList.toggle("dim", focus !== null && source !== focus && target !== focus);
    }
  }

  const apply = () => world.setAttribute("transform", `translate(${view.x},${view.y}) scale(${view.k})`);

  function fit() {
    const width = svg.clientWidth;
    const height = svg.clientHeight;
    if (!width || !height) return;
    const k = Math.min(1.4, (width - 24) / box.width, (height - 24) / box.height);
    view = { k, x: (width - box.width * k) / 2, y: (height - box.height * k) / 2 };
    touched = false;
    apply();
  }

  svg.addEventListener("wheel", (event) => {
    event.preventDefault();
    const { left, top } = svg.getBoundingClientRect();
    const px = event.clientX - left;
    const py = event.clientY - top;
    const k = Math.min(4, Math.max(0.1, view.k * Math.exp(-event.deltaY * 0.0015)));
    view = { k, x: px - ((px - view.x) * k) / view.k, y: py - ((py - view.y) * k) / view.k };
    touched = true;
    apply();
  }, { passive: false });

  let drag = null;
  svg.addEventListener("pointerdown", (event) => {
    if (event.button || event.target.closest(".node")) return;
    drag = { x: event.clientX - view.x, y: event.clientY - view.y };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener("pointermove", (event) => {
    if (!drag) return;
    view = { ...view, x: event.clientX - drag.x, y: event.clientY - drag.y };
    touched = true;
    apply();
  });
  for (const type of ["pointerup", "pointercancel"]) svg.addEventListener(type, () => (drag = null));
  new ResizeObserver(() => touched || fit()).observe(svg);

  return {
    show,
    fit,
    look,
    select(id) {
      selected = id;
      paint();
    },
    hideTypes(set) {
      hidden = set;
      paint();
    },
  };
};
