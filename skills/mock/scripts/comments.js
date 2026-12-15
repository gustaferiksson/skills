(() => {
  const script = document.currentScript;
  const APP = script?.hasAttribute("data-app") ?? false;
  const KEY = APP ? "app-comments" : "direction-comments";
  const direction = APP ? "app" : document.title.replace(/^Plug\s*·\s*/, "");
  const version = document.lastModified;
  const submitUrl = APP ? new URL("submit", script.src).href : "submit";
  const route = () => location.pathname + location.search;
  const load = () => JSON.parse(localStorage.getItem(KEY) || "[]");
  const mine = () => load().filter((c) => APP || c.direction === direction);
  const withoutMine = () => { const ids = new Set(mine().map((m) => m.id)); return load().filter((c) => !ids.has(c.id)); };
  const onRoute = () => mine().filter((c) => !APP || c.route === route());
  const resolveAnchor = (c) => { try { return document.querySelector(c.path); } catch { return null; } };
  const hoverStripped = (s) => (s || "").replace(/\bcm-hover\b/, "").replace(/\s+/g, " ").trim();
  const save = (list) => { localStorage.setItem(KEY, JSON.stringify(list)); render(); };
  let mode = false;
  let hovered = null;

  const css = document.createElement("style");
  css.textContent = `
    .cm-ui, .cm-ui * { font: 13px/1.4 system-ui, sans-serif; box-sizing: border-box; }
    .cm-bar { position: fixed; top: 8px; left: 50%; transform: translateX(-50%); z-index: 2147483000; display: flex; gap: 6px; background: #111; color: #fff; padding: 6px; border-radius: 10px; box-shadow: 0 6px 24px rgba(0,0,0,.25); }
    .cm-bar button { background: transparent; color: #fff; border: 0; padding: 6px 10px; border-radius: 6px; cursor: pointer; }
    .cm-bar button:hover, .cm-bar button.on { background: #fff2; }
    .cm-bar button.on { background: #f59e0b; color: #111; }
    .cm-hover { outline: 2px solid #f59e0b !important; outline-offset: 2px; cursor: crosshair !important; }
    .cm-fixed .cm-pin { position: fixed; }
    .cm-route { font-weight: 600; font-size: 12px; padding: 4px 2px 0; word-break: break-all; }
    .cm-item.go { cursor: pointer; }
    .cm-pin { position: absolute; z-index: 2147482000; width: 22px; height: 22px; border-radius: 50%; background: #f59e0b; color: #111; font-weight: 700; display: grid; place-items: center; box-shadow: 0 2px 8px rgba(0,0,0,.3); cursor: pointer; transform: translate(-50%, -50%); }
    .cm-pop { position: fixed; z-index: 2147483001; width: 320px; background: #fff; color: #111; border-radius: 10px; padding: 10px; box-shadow: 0 8px 32px rgba(0,0,0,.3); display: grid; gap: 8px; }
    .cm-pop textarea { width: 100%; min-height: 80px; border: 1px solid #ddd; border-radius: 6px; padding: 8px; resize: vertical; }
    .cm-pop .q { color: #666; font-size: 12px; max-height: 60px; overflow: hidden; }
    .cm-pop .row { display: flex; gap: 6px; justify-content: flex-end; }
    .cm-pop button { border: 1px solid #ddd; background: #fff; border-radius: 6px; padding: 5px 10px; cursor: pointer; }
    .cm-pop button.primary { background: #111; color: #fff; border-color: #111; }
    .cm-list { position: fixed; top: 56px; left: 50%; transform: translateX(-50%); z-index: 2147483000; width: 340px; max-height: 70vh; overflow: auto; background: #fff; color: #111; border-radius: 10px; padding: 8px; box-shadow: 0 8px 32px rgba(0,0,0,.3); display: grid; gap: 6px; }
    .cm-item { border: 1px solid #eee; border-radius: 8px; padding: 8px; display: grid; gap: 4px; }
    .cm-item .meta { color: #666; font-size: 11px; }
    .cm-item button { justify-self: end; border: 0; background: none; color: #b91c1c; cursor: pointer; font-size: 11px; }
    ::highlight(cm-quote) { background: #fde68a; color: inherit; }
  `;
  document.head.append(css);

  const bar = document.createElement("div");
  bar.className = "cm-ui cm-bar";
  bar.innerHTML = '<button data-a="mode">Comment (C)</button><button data-a="list">Comments 0</button><button data-a="send">Send to Claude</button><button data-a="copy">Copy</button><button data-a="clear">Clear</button>';
  document.body.append(bar);
  const pinLayer = document.createElement("div");
  pinLayer.className = APP ? "cm-ui cm-fixed" : "cm-ui";
  document.body.append(pinLayer);
  let listEl = null;

  const stableSelector = (el) => {
    const testId = el.getAttribute("data-testid");
    if (testId) return '[data-testid="' + CSS.escape(testId) + '"]';
    if (el.id && !/:|^(base-ui|radix)/.test(el.id)) return "#" + CSS.escape(el.id);
    return null;
  };
  const pathOf = (el) => {
    const parts = [];
    while (el && el !== document.body) {
      const stable = APP ? stableSelector(el) : null;
      if (stable && document.querySelectorAll(stable).length === 1) return [stable, ...parts].join(" > ");
      const parent = el.parentElement;
      const index = [...parent.children].indexOf(el) + 1;
      parts.unshift(el.tagName.toLowerCase() + ":nth-child(" + index + ")");
      el = parent;
    }
    return parts.length ? "body > " + parts.join(" > ") : "body";
  };
  const screenName = () => [...document.querySelectorAll("h1")].find((h) => h.offsetParent)?.textContent.trim() || location.hash || "page";
  const labelOf = (el) => {
    const text = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!APP) return text;
    const kind = el.getAttribute("role") || el.tagName.toLowerCase();
    return text ? kind + ' "' + text + '"' : kind;
  };
  const pick = (el) => (APP ? el.closest("button, a") ?? el : el);

  const findQuoteRange = (el, quote) => {
    if (!quote) return null;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const i = node.data.indexOf(quote);
      if (i >= 0) { const r = new Range(); r.setStart(node, i); r.setEnd(node, i + quote.length); return r; }
    }
    return null;
  };

  function render() {
    renderPins();
    if (listEl) fillList();
  }

  function renderPins() {
    const here = onRoute();
    bar.querySelector('[data-a="list"]').textContent = "Comments " + mine().length;
    bar.querySelector('[data-a="mode"]').classList.toggle("on", mode);
    pinLayer.innerHTML = "";
    const ranges = [];
    here.forEach((c, i) => {
      const el = resolveAnchor(c);
      if (!el) return;
      if (APP ? !el.getClientRects().length : !el.offsetParent && el.tagName !== "BODY") return;
      const range = findQuoteRange(el, c.quote);
      if (range) ranges.push(range);
      const box = (range || el).getBoundingClientRect();
      if (!box.width && !box.height) return;
      if (APP && (box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth)) return;
      const pin = document.createElement("div");
      pin.className = "cm-pin";
      pin.textContent = i + 1;
      pin.title = c.text;
      pin.style.left = box.left + (APP ? 0 : scrollX) + "px";
      pin.style.top = box.top + (APP ? 0 : scrollY) + "px";
      pin.onclick = (e) => { e.stopPropagation(); openList(); };
      pinLayer.append(pin);
    });
    if (window.CSS?.highlights) CSS.highlights.set("cm-quote", new Highlight(...ranges));
  }

  const goTo = (c) => {
    if (c.route !== route()) {
      history.pushState(null, "", c.route);
      dispatchEvent(new PopStateEvent("popstate"));
    }
    setTimeout(() => resolveAnchor(c)?.scrollIntoView({ block: "center" }), 400);
  };

  function fillList() {
    const all = mine();
    listEl.innerHTML = all.length ? "" : '<div class="cm-item">No comments yet. Press C, then click an element or select text.</div>';
    const routes = [...new Set(all.map((c) => (APP ? c.route : "")))];
    routes.forEach((r) => {
      if (APP) {
        const head = document.createElement("div");
        head.className = "cm-route";
        head.textContent = r;
        listEl.append(head);
      }
      all.filter((c) => !APP || c.route === r).forEach((c, i) => {
        const item = document.createElement("div");
        item.className = "cm-item";
        item.innerHTML = '<div class="meta"></div><div class="t"></div><button>Delete</button>';
        const what = c.quote ? '"' + c.quote + '"' : c.label;
        item.querySelector(".meta").textContent = APP ? i + 1 + ". " + what : (i + 1) + ". " + c.screen + (c.quote ? ' · "' + c.quote + '"' : " · " + c.label);
        item.querySelector(".t").textContent = c.text;
        item.querySelector("button").onclick = (e) => { e.stopPropagation(); save(load().filter((x) => x.id !== c.id)); };
        if (APP) {
          item.classList.add("go");
          item.onclick = () => goTo(c);
        }
        listEl.append(item);
      });
    });
  }
  function openList() {
    if (listEl) { listEl.remove(); listEl = null; return; }
    listEl = document.createElement("div");
    listEl.className = "cm-ui cm-list";
    document.body.append(listEl);
    fillList();
  }

  function openPopover(target, quote, x, y) {
    document.querySelector(".cm-pop")?.remove();
    const pop = document.createElement("div");
    pop.className = "cm-ui cm-pop";
    pop.style.left = Math.min(x, innerWidth - 340) + "px";
    pop.style.top = Math.min(y + 12, innerHeight - 200) + "px";
    pop.innerHTML = '<div class="q"></div><textarea placeholder="Comment"></textarea><div class="row"><button data-c>Cancel</button><button class="primary" data-s>Save</button></div>';
    pop.querySelector(".q").textContent = quote ? '"' + quote + '"' : labelOf(target) || target.tagName.toLowerCase();
    const area = pop.querySelector("textarea");
    const close = () => pop.remove();
    const submit = () => {
      if (!area.value.trim()) return close();
      const entry = { id: Date.now() + Math.random(), direction, version, screen: screenName(), path: pathOf(target), label: labelOf(target), quote, text: area.value.trim() };
      if (APP) entry.route = route();
      save([...load(), entry]);
      close();
    };
    pop.querySelector("[data-c]").onclick = close;
    pop.querySelector("[data-s]").onclick = submit;
    area.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); if (e.key === "Escape") close(); };
    document.body.append(pop);
    area.focus();
  }

  const exportText = () => {
    const all = mine();
    if (APP) {
      const routes = [...new Set(all.map((c) => c.route))];
      return routes.map((r) => "## " + r + "\n" + all.filter((c) => c.route === r).map((c, i) => (i + 1) + ". " + (c.quote ? '"' + c.quote + '"' : c.label) + ": " + c.text).join("\n")).join("\n\n");
    }
    const groups = [...new Set(all.map((c) => c.direction))];
    return groups.map((d) => d + "\n" + all.filter((c) => c.direction === d).map((c, i) => (i + 1) + ". [" + c.screen + "] " + (c.quote ? '"' + c.quote + '"' : c.label || c.path) + ": " + c.text).join("\n")).join("\n\n");
  };

  bar.addEventListener("click", async (e) => {
    const a = e.target.closest("button")?.dataset.a;
    if (a === "mode") { mode = !mode; render(); }
    if (a === "list") openList();
    if (a === "clear" && confirm(APP ? "Clear all comments?" : "Clear the comments on this page?")) save(withoutMine());
    if (a === "copy") { await navigator.clipboard.writeText(exportText()); e.target.textContent = "Copied"; setTimeout(() => (e.target.textContent = "Copy"), 1200); }
    if (a === "send") {
      const res = await fetch(submitUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: exportText() }) }).catch(() => null);
      if (res?.ok) save(withoutMine());
      e.target.textContent = res?.ok ? "Sent" : APP && res ? "Send failed (" + res.status + "), use Copy" : "Send failed, use Copy";
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, [contenteditable]")) return;
    if (e.key === "c" && !e.metaKey && !e.ctrlKey) { mode = !mode; render(); }
    if (e.key === "Escape" && mode) { mode = false; render(); }
  });
  document.addEventListener("mouseover", (e) => {
    if (!mode || e.target.closest(".cm-ui")) return;
    hovered?.classList.remove("cm-hover");
    hovered = pick(e.target);
    hovered.classList.add("cm-hover");
  });
  document.addEventListener("mouseup", (e) => {
    if (!mode || e.target.closest(".cm-ui")) return;
    const sel = getSelection();
    const quote = sel && !sel.isCollapsed ? sel.toString().trim().slice(0, 200) : "";
    if (!quote) return;
    const node = sel.getRangeAt(0).commonAncestorContainer;
    const target = node.nodeType === 1 ? node : node.parentElement;
    hovered?.classList.remove("cm-hover");
    openPopover(target, quote, e.clientX, e.clientY);
    e.stopPropagation();
  }, true);
  document.addEventListener("click", (e) => {
    if (!mode || e.target.closest(".cm-ui")) return;
    e.preventDefault();
    e.stopPropagation();
    if (getSelection()?.toString().trim()) return;
    hovered?.classList.remove("cm-hover");
    openPopover(pick(e.target), "", e.clientX, e.clientY);
  }, true);
  addEventListener("hashchange", () => setTimeout(render, 50));
  addEventListener("resize", render);
  if (APP) {
    for (const method of ["pushState", "replaceState"]) {
      const original = history[method];
      history[method] = function (...args) {
        const result = original.apply(this, args);
        dispatchEvent(new Event("cm-route"));
        return result;
      };
    }
    addEventListener("cm-route", () => setTimeout(render, 50));
    addEventListener("popstate", () => setTimeout(render, 50));
    let domTimer = 0;
    new MutationObserver((records) => {
      const relevant = records.some((r) => !r.target.closest?.(".cm-ui") && !(r.type === "attributes" && r.attributeName === "class" && hoverStripped(r.target.getAttribute("class")) === hoverStripped(r.oldValue)));
      if (!relevant || domTimer) return;
      domTimer = setTimeout(() => { domTimer = 0; render(); }, 150);
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["class", "hidden", "style", "data-state", "aria-hidden"] });
    let scrollFrame = 0;
    addEventListener("scroll", () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; renderPins(); }); }, { capture: true, passive: true });
  } else {
    new MutationObserver(() => { clearTimeout(window.__cmT); window.__cmT = setTimeout(render, 100); }).observe(document.body, { attributes: true, subtree: true, attributeFilter: ["class", "hidden", "style", "data-theme"] });
    localStorage.setItem(KEY, JSON.stringify(load().filter((c) => c.direction !== direction || c.version === version)));
  }
  render();
})();
