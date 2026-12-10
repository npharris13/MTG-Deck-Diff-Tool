// Deck Pull List — compare two decklists, group the adds by rarity then color,
// show Scryfall images, and check cards off as you pull them.

const RARITY_ORDER = ["Rare / Mythic", "Uncommon", "Common", "Other"];
const COLOR_ORDER = ["White", "Blue", "Black", "Red", "Green", "Multicolor", "Colorless", "Lands"];
const COLOR_NAMES = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };
// Section headers as Arena, Moxfield and Archidekt write them: "Sideboard",
// "SIDEBOARD:", "Mainboard (99)", "// Maybeboard".
const SECTION_HEADER = /^(?:\/\/\s*)?(commanders?|deck|main|mainboard|sideboard|side|maybeboard|maybe|considering|companion|tokens?|about|name .*?)\s*(?:\(\d+\))?\s*:?$/i;
// Cards under these headers aren't part of the deck, so they're left out of the diff.
const NOT_IN_DECK = /^(sideboard|side|maybeboard|maybe|considering|tokens?)$/i;

// ---------- parsing & diff (pure, testable) ----------

function parseList(text) {
  const counts = new Map(); // key -> {name, qty}
  let outsideDeck = false;
  for (let raw of text.split(/\r?\n/)) {
    let line = raw.split("#")[0].trim();           // drop role tags / comments
    const header = line.match(SECTION_HEADER);
    if (header) { outsideDeck = NOT_IN_DECK.test(header[1]); continue; }
    if (!line || line.startsWith("//") || outsideDeck) continue;
    let qty = 1;
    const m = line.match(/^(\d+)\s*x?\s+(.+)$/i);
    const t = !m && line.match(/^(.+?)\s+x\s*(\d+)$/i);     // "Lightning Bolt x3"
    if (m) { qty = parseInt(m[1], 10); line = m[2]; }
    else if (t) { qty = parseInt(t[2], 10); line = t[1]; }
    line = line
      .replace(/\s+\*[^*]+\*\s*$/g, "")              // *F*, *E* foil markers
      .replace(/\s+\([A-Za-z0-9]{2,6}\)(\s+\S+)?\s*$/, "") // (SET) 123
      .replace(/\s+\[[^\]]+\]\s*$/, "")              // [SET]
      .trim();
    if (!line) continue;
    const key = normalize(line);
    const prev = counts.get(key);
    counts.set(key, { name: prev ? prev.name : line, qty: (prev ? prev.qty : 0) + qty });
  }
  return counts;
}

function normalize(name) {
  return name.split(" // ")[0].trim().toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’‘]/g, "'");
}

function diffLists(oldText, newText) {
  const a = parseList(oldText), b = parseList(newText);
  const ins = [], outs = [];
  for (const [k, v] of b) { const d = v.qty - (a.get(k)?.qty || 0); if (d > 0) ins.push({ name: v.name, qty: d }); }
  for (const [k, v] of a) { const d = v.qty - (b.get(k)?.qty || 0); if (d > 0) outs.push({ name: v.name, qty: d }); }
  return { ins, outs };
}

function rarityGroup(r) {
  if (r === "rare" || r === "mythic") return "Rare / Mythic";
  if (r === "uncommon") return "Uncommon";
  if (r === "common") return "Common";
  return "Other";
}

function colorGroup(card) {
  const face = card.card_faces ? card.card_faces[0] : card;
  const type = face.type_line || card.type_line || "";
  if (/\bLand\b/.test(type)) return "Lands";
  const colors = card.colors || face.colors || [];
  if (colors.length > 1) return "Multicolor";
  if (colors.length === 1) return COLOR_NAMES[colors[0]];
  return "Colorless";
}

if (typeof module !== "undefined") module.exports = { parseList, diffLists, normalize, rarityGroup, colorGroup };

// ---------- browser app ----------

if (typeof document !== "undefined") {
  const $ = (s) => document.querySelector(s);
  const cache = new Map(); // normalized name -> scryfall card
  let state = { ins: [], outs: [], notFound: [], tab: "ins", order: "rarity", hideFound: false, storageKey: "" };

  const saved = JSON.parse(localStorage.getItem("dpl:lists") || "{}");
  $("#oldList").value = saved.old || "";
  $("#newList").value = saved.new || "";

  async function fetchCards(names) {
    const need = [...new Set(names.map(normalize))].filter((k) => !cache.has(k));
    const byKey = new Map(names.map((n) => [normalize(n), n]));
    const notFound = [];
    for (let i = 0; i < need.length; i += 75) {
      const chunk = need.slice(i, i + 75);
      const res = await fetch("https://api.scryfall.com/cards/collection", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ identifiers: chunk.map((k) => ({ name: byKey.get(k).split(" // ")[0] })) }),
      });
      if (!res.ok) throw new Error(`Scryfall returned ${res.status}`);
      const data = await res.json();
      for (const c of data.data) {
        cache.set(normalize(c.name), c);
        if (c.card_faces) cache.set(normalize(c.card_faces[0].name), c);
      }
      for (const nf of data.not_found || []) notFound.push(nf.name);
      if (i + 75 < need.length) await new Promise((r) => setTimeout(r, 120));
    }
    return notFound;
  }

  function imageOf(card) {
    return card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal || "";
  }

  // Per-card status for this comparison: "found" or "missing" (looked, didn't find).
  function loadStatus() {
    const raw = JSON.parse(localStorage.getItem(state.storageKey) || "{}");
    if (Array.isArray(raw)) return Object.fromEntries(raw.map((k) => [k, "found"])); // old format
    return raw;
  }
  function setStatus(key, value) {
    const st = loadStatus();
    if (st[key] === value) delete st[key]; else st[key] = value;
    localStorage.setItem(state.storageKey, JSON.stringify(st));
    render();
  }
  const keyFor = (tab, it) => tab + ":" + normalize(it.name);

  // Name as TCGplayer lists it: split cards keep "A // B", other multi-face cards use the front face.
  function storeName(card) {
    return card.card_faces && card.layout !== "split" ? card.card_faces[0].name : card.name;
  }

  function hash(s) {
    let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h.toString(36);
  }

  async function compare() {
    const oldText = $("#oldList").value, newText = $("#newList").value;
    localStorage.setItem("dpl:lists", JSON.stringify({ old: oldText, new: newText }));
    const { ins, outs } = diffLists(oldText, newText);
    $("#status").textContent = "Fetching cards from Scryfall…";
    $("#compare").disabled = true;
    try {
      const notFound = await fetchCards([...ins, ...outs].map((x) => x.name));
      state.ins = ins; state.outs = outs; state.notFound = notFound;
      state.storageKey = "dpl:found:" + hash(oldText + "\u0000" + newText);
      $("#status").textContent = "";
      $("#results").hidden = false;
      render();
    } catch (e) {
      $("#status").textContent = "Couldn't reach Scryfall: " + e.message;
    } finally {
      $("#compare").disabled = false;
    }
  }

  function groupItems(items) {
    const [outerOrder, innerOrder, outerFn, innerFn] = state.order === "rarity"
      ? [RARITY_ORDER, COLOR_ORDER, (c) => rarityGroup(c.rarity), colorGroup]
      : [COLOR_ORDER, RARITY_ORDER, colorGroup, (c) => rarityGroup(c.rarity)];
    const groups = new Map();
    for (const it of items) {
      const card = cache.get(normalize(it.name));
      if (!card) continue;
      const o = outerFn(card), i = innerFn(card);
      if (!groups.has(o)) groups.set(o, new Map());
      if (!groups.get(o).has(i)) groups.get(o).set(i, []);
      groups.get(o).get(i).push({ ...it, card });
    }
    return outerOrder.filter((o) => groups.has(o)).map((o) => ({
      name: o,
      subs: innerOrder.filter((i) => groups.get(o).has(i)).map((i) => ({
        name: i, items: groups.get(o).get(i).sort((a, b) => a.card.name.localeCompare(b.card.name)),
      })),
    }));
  }

  function render() {
    const items = state.tab === "ins" ? state.ins : state.outs;
    const st = loadStatus();
    const keyOf = (it) => keyFor(state.tab, it);
    const sum = (pred) => items.filter(pred).reduce((n, it) => n + it.qty, 0);
    const total = sum(() => true);
    const found = sum((it) => st[keyOf(it)] === "found");
    const missing = sum((it) => st[keyOf(it)] === "missing");

    $("#tabIns").textContent = `To add (${state.ins.reduce((n, x) => n + x.qty, 0)})`;
    $("#tabOuts").textContent = `To remove (${state.outs.reduce((n, x) => n + x.qty, 0)})`;
    $("#tabIns").classList.toggle("active", state.tab === "ins");
    $("#tabOuts").classList.toggle("active", state.tab === "outs");
    $("#progress").textContent = total
      ? `${found} found · ${missing} not found · ${total - found - missing} to check` : "";
    $("#bar").style.width = total ? (100 * found / total) + "%" : "0";
    $("#barMissing").style.width = total ? (100 * missing / total) + "%" : "0";
    $("#export").hidden = state.tab !== "ins";

    const out = $("#groups");
    out.innerHTML = "";
    if (!items.length) { out.innerHTML = `<p class="empty">Nothing here — the lists match on this side.</p>`; }
    for (const g of groupItems(items)) {
      const sec = document.createElement("section");
      const count = g.subs.reduce((n, s) => n + s.items.reduce((m, it) => m + it.qty, 0), 0);
      sec.innerHTML = `<h2>${g.name} <span>${count}</span></h2>`;
      for (const s of g.subs) {
        const visible = s.items.filter((it) => !(state.hideFound && st[keyOf(it)] === "found"));
        if (!visible.length) continue;
        const sub = document.createElement("div");
        sub.innerHTML = `<h3>${s.name}</h3>`;
        const grid = document.createElement("div");
        grid.className = "grid";
        for (const it of visible) {
          const k = keyOf(it);
          const status = st[k] || "";
          const wrap = document.createElement("div");
          wrap.className = "cardwrap " + status;
          const btn = document.createElement("button");
          btn.className = "card";
          btn.title = `${it.card.name} — ${it.card.rarity} (${it.card.set.toUpperCase()}). Click when found.`;
          btn.innerHTML = `<img loading="lazy" src="${imageOf(it.card)}" alt="${it.card.name}">
            ${it.qty > 1 ? `<span class="qty">×${it.qty}</span>` : ""}
            <span class="check" aria-hidden="true">${status === "missing" ? "✗" : "✓"}</span>`;
          btn.setAttribute("aria-pressed", status === "found");
          btn.onclick = () => setStatus(k, "found");
          const row = document.createElement("div");
          row.className = "cardrow";
          row.innerHTML = `<span class="label">${it.card.name}</span>`;
          const miss = document.createElement("button");
          miss.className = "miss";
          miss.textContent = status === "missing" ? "Not found ✗" : "Not found?";
          miss.title = "Mark that you looked for this card and don't have it";
          miss.setAttribute("aria-pressed", status === "missing");
          miss.onclick = () => setStatus(k, "missing");
          row.appendChild(miss);
          wrap.append(btn, row);
          grid.appendChild(wrap);
        }
        sub.appendChild(grid);
        sec.appendChild(sub);
      }
      if (sec.children.length > 1) out.appendChild(sec);
    }
    const nf = state.notFound;
    $("#notFound").textContent = nf.length ? "Not found on Scryfall (check spelling): " + nf.join(", ") : "";
  }

  // ---------- shopping list export ----------

  function shoppingLines() {
    const st = loadStatus();
    const onlyMissing = $("#onlyMissing").checked;
    const lines = [];
    for (const it of state.ins) {
      const s = st[keyFor("ins", it)];
      if (s === "found" || (onlyMissing && s !== "missing")) continue;
      const card = cache.get(normalize(it.name));
      lines.push(`${it.qty} ${card ? storeName(card) : it.name}`);
    }
    return lines.sort((a, b) => a.replace(/^\d+ /, "").localeCompare(b.replace(/^\d+ /, "")));
  }
  function refreshExport() {
    const lines = shoppingLines();
    $("#exportText").value = lines.join("\n");
    $("#exportCount").textContent = `${lines.reduce((n, l) => n + parseInt(l, 10), 0)} cards`;
  }
  $("#export").onclick = () => { refreshExport(); $("#exportDialog").showModal(); };
  $("#onlyMissing").onchange = refreshExport;
  $("#exportCopy").onclick = async () => {
    await navigator.clipboard.writeText($("#exportText").value);
    $("#exportCopy").textContent = "Copied!";
    setTimeout(() => ($("#exportCopy").textContent = "Copy"), 1500);
  };
  $("#exportDownload").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([$("#exportText").value + "\n"], { type: "text/plain" }));
    a.download = "shopping-list.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $("#exportClose").onclick = () => $("#exportDialog").close();

  $("#compare").onclick = compare;
  $("#tabIns").onclick = () => { state.tab = "ins"; render(); };
  $("#tabOuts").onclick = () => { state.tab = "outs"; render(); };
  $("#order").onchange = (e) => { state.order = e.target.value; render(); };
  $("#hideFound").onchange = (e) => { state.hideFound = e.target.checked; render(); };
  $("#reset").onclick = () => {
    if (confirm("Uncheck every card in this comparison?")) { localStorage.removeItem(state.storageKey); render(); }
  };
  $("#copy").onclick = async () => {
    const lines = [];
    for (const g of groupItems(state.tab === "ins" ? state.ins : state.outs)) {
      lines.push(g.name);
      for (const s of g.subs) {
        lines.push("  " + s.name);
        for (const it of s.items) lines.push(`    ${it.qty} ${it.card.name}`);
      }
    }
    await navigator.clipboard.writeText(lines.join("\n"));
    $("#copy").textContent = "Copied!";
    setTimeout(() => ($("#copy").textContent = "Copy list"), 1500);
  };
  $("#swap").onclick =() => { const o = $("#oldList").value; $("#oldList").value = $("#newList").value; $("#newList").value = o; };
}
