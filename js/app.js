/* Doom Clock - plain JS, no build step. All data lives in localStorage on this device. */
(function () {
  "use strict";
  const CFG = window.DOOM_CONFIG, AUDIO = window.DoomAudio, PACKS = window.DOOM_PACKS;
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const CAP = window.Capacitor, IS_NATIVE = !!(CAP && CAP.isNativePlatform && CAP.isNativePlatform());
  const MIN = 60000, H = 3600000, DAY = 86400000;
  document.documentElement.classList.toggle("native", IS_NATIVE); // store builds hide web-only purchase/support UI

  /* ---------- stages ---------- */
  const STAGES = [
    { name: "Quiet on the creek", short: "Quiet", sub: "Nothing is happening. Enjoy it while it lasts.", emoji: "🌿" },
    { name: "Faint saxophone in the distance", short: "Faint", sub: "Was that a saxophone? Probably nothing.", emoji: "🎷" },
    { name: "Saxophones warming up", short: "Warming up", sub: "They are definitely tuning up out there.", emoji: "🎷" },
    { name: "Saxophones getting louder", short: "Louder", sub: "It is time to do something. Now-ish.", emoji: "🎷" },
    { name: "FULL DOOM", short: "FULL DOOM", sub: "The saxophones have arrived.", emoji: "💀" }
  ];
  const LEVEL_PTS = [[14 * DAY, 0], [7 * DAY, 0.08], [2 * DAY, 0.3], [12 * H, 0.55], [1 * H, 0.8], [0, 1]]; // [ms left, doom 0..1]
  function stageOf(ms) { return ms <= 1 * H ? 4 : ms <= 12 * H ? 3 : ms <= 2 * DAY ? 2 : ms <= 7 * DAY ? 1 : 0; }
  function levelOf(ms) {
    if (ms <= 0) return 1; if (ms >= LEVEL_PTS[0][0]) return 0;
    for (let i = 0; i < LEVEL_PTS.length - 1; i++) {
      const [a, la] = LEVEL_PTS[i], [b, lb] = LEVEL_PTS[i + 1];
      if (ms <= a && ms >= b) { const f = (Math.log(ms + 60000) - Math.log(b + 60000)) / (Math.log(a + 60000) - Math.log(b + 60000)); return lb + (la - lb) * f; }
    }
    return 0;
  }

  /* ---------- themes ---------- */
  const T = (id, name, pack, o) => Object.assign({ id, name, pack, fg: "#eef3f5", card: "rgba(255,255,255,.07)", line: "rgba(255,255,255,.12)", mono: false, light: false }, o);
  const THEMES = [
    T("creek", "Creek", false, { st: [["#4fd1c5", "#0d2a2e", "#06121a"], ["#a3d977", "#13281d", "#08130e"], ["#f6c453", "#2a210d", "#140f06"], ["#ff8a3d", "#33160a", "#170a04"], ["#ff2d4a", "#3d0713", "#14030a"]] }),
    T("ember", "Ember", false, { st: [["#f4b183", "#2b1a12", "#120b07"], ["#f2a65a", "#30190c", "#150b05"], ["#f08a3c", "#38170a", "#170804"], ["#ef5b2f", "#3f1008", "#170504"], ["#ff1f3d", "#46060f", "#160208"]] }),
    T("neon", "Neon Noir", true, { st: [["#27f3ff", "#0c1a3a", "#070718"], ["#4d9bff", "#141846", "#090620"], ["#b04dff", "#241050", "#0c0620"], ["#ff3dcb", "#3a0c48", "#12051f"], ["#ff1744", "#4a0620", "#16030f"]] }),
    T("sunset", "Sunset Siren", true, { st: [["#ffd6a5", "#3a2347", "#150c25"], ["#ffb36b", "#44224a", "#180c25"], ["#ff8661", "#522045", "#1b0b22"], ["#ff4f7b", "#5b1840", "#1d0a1f"], ["#ff1850", "#6a0f35", "#1c0618"]] }),
    T("terminal", "Terminal Green", true, { mono: true, fg: "#c9ffd9", st: [["#39ff88", "#06240f", "#020a05"], ["#8dff39", "#0c2606", "#030a02"], ["#e6ff3a", "#1f2406", "#0a0c02"], ["#ffb000", "#2a1a04", "#0c0701"], ["#ff3b30", "#330806", "#0e0201"]] }),
    T("bubblegum", "Bubblegum Panic", true, { light: true, fg: "#40102a", card: "rgba(255,255,255,.7)", line: "rgba(64,16,42,.15)", st: [["#ff7fb5", "#fff0f6", "#ffd9ea"], ["#ff5ea3", "#ffe9f1", "#ffc7e0"], ["#ff3d8f", "#ffe0ec", "#ffb4d3"], ["#ff1f6f", "#ffd2e2", "#ff9bc2"], ["#e0002f", "#ffc2cf", "#ff8aa3"]] })
  ];
  const PACK_SOUNDS = { alto: false, bari: true, glass: true };

  /* ---------- storage ---------- */
  const KEY = "doomclock.v1";
  const defaults = { deadlines: [], theme: "creek", pack: "alto", vol: 0.7, muted: false, alerts: false, unlocked: false, soundOn: false, notified: {} };
  let S = load();
  function load() { try { return Object.assign({}, defaults, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { return Object.assign({}, defaults); } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast("Could not save (storage is full or blocked)."); } }
  const uid = () => Math.random().toString(36).slice(2, 10);

  /* ---------- Doom Pack code check (client-side; casual protection only) ---------- */
  function h32(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
  function codeCheck(body) { return h32("doomclock|pack1|" + body).toString(36).toUpperCase().padStart(7, "0").slice(-4); }
  function validCode(raw) {
    const m = /^DOOM-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-Z0-9]{4})$/.exec(String(raw || "").trim().toUpperCase());
    return !!m && codeCheck(m[1] + "-" + m[2]) === m[3];
  }
  const packUnlocked = () => !IS_NATIVE && S.unlocked === true;
  const themeAllowed = (t) => !t.pack || packUnlocked();
  const soundAllowed = (id) => !PACK_SOUNDS[id] || packUnlocked();

  /* ---------- helpers ---------- */
  function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2800); }
  function fmtLeft(ms) {
    const a = Math.abs(ms), d = Math.floor(a / DAY), h = Math.floor((a % DAY) / H), m = Math.floor((a % H) / MIN), s = Math.floor((a % MIN) / 1000);
    if (a >= 2 * DAY) return d + "d " + h + "h";
    if (a >= H) return Math.floor(a / H) + "h " + String(m).padStart(2, "0") + "m";
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
  const fmtDate = (ts) => new Date(ts).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const active = () => S.deadlines.filter((d) => !d.done).sort((a, b) => a.ts - b.ts);
  const theme = () => THEMES.find((t) => t.id === S.theme && themeAllowed(t)) || THEMES[0];
  let preview = null; // {stage, until}

  /* ---------- render ---------- */
  function currentDoom() {
    const now = Date.now();
    if (preview && preview.until > now) return { stage: preview.stage, level: [0.02, 0.2, 0.42, 0.7, 1][preview.stage], previewing: true };
    preview = null;
    const a = active(); if (!a.length) return { stage: 0, level: 0 };
    const ms = a[0].ts - now; return { stage: stageOf(ms), level: levelOf(ms) };
  }
  function applyTheme(stage, level) {
    const t = theme(), c = t.st[stage], r = document.documentElement.style;
    r.setProperty("--a", c[0]); r.setProperty("--b1", c[1]); r.setProperty("--b2", c[2]);
    r.setProperty("--fg", t.fg); r.setProperty("--card", t.card); r.setProperty("--line", t.line);
    r.setProperty("--level", level.toFixed(3));
    document.documentElement.dataset.stage = stage;
    document.documentElement.classList.toggle("mono", t.mono); document.documentElement.classList.toggle("light", t.light);
    const meta = $('meta[name="theme-color"]'); if (meta) meta.content = c[2];
  }
  function render() {
    const now = Date.now(), a = active(), doom = currentDoom(), st = STAGES[doom.stage];
    applyTheme(doom.stage, doom.level);
    const hero = $("#hero"); hero.dataset.stage = doom.stage;
    $("#stageName").textContent = st.name; $("#stageSub").textContent = doom.previewing ? "Previewing this stage. Back to normal in a few seconds." : st.sub;
    $("#heroEmoji").textContent = st.emoji;
    $("#meterFill").style.width = Math.round(doom.level * 100) + "%"; $("#meterPct").textContent = Math.round(doom.level * 100) + "% doom";
    const nxt = a[0];
    if (nxt && !doom.previewing) {
      const ms = nxt.ts - now;
      $("#heroName").textContent = (nxt.emoji || "⏳") + " " + nxt.name;
      $("#heroCount").textContent = ms < 0 ? "-" + fmtLeft(ms) : fmtLeft(ms);
      $("#heroWhen").textContent = ms < 0 ? "OVERDUE since " + fmtDate(nxt.ts) : "due " + fmtDate(nxt.ts);
    } else if (!nxt) {
      $("#heroName").textContent = "No deadlines yet"; $("#heroCount").textContent = "all clear"; $("#heroWhen").textContent = "Add one and the saxophones start tuning up.";
    } else { $("#heroName").textContent = "Stage preview"; $("#heroCount").textContent = st.short; $("#heroWhen").textContent = ""; }
    // list (only rebuild when structure changes, so taps are never lost to the 1-second tick)
    const list = $("#list"), done = S.deadlines.filter((d) => d.done);
    const build = (t) => {
      let html = "";
      a.forEach((d) => { const ms = d.ts - now; html += card(d, ms, stageOf(ms), false, t); });
      if (done.length) { html += '<h3 class="sect">Done</h3>'; done.forEach((d) => { html += card(d, d.ts - now, 0, true, t); }); }
      if (!a.length && !done.length) html = '<div class="empty"><div class="big">🌿</div><p>Quiet on the creek.</p><p class="muted">Add rent, a bill, propane, an appointment, anything you are dreading.</p><button class="btn ghost" id="exampleBtn">Add an example</button></div>';
      return html;
    };
    const sig = build(false);
    if (list._sig !== sig) { list._sig = sig; list.innerHTML = build(true); }
    else a.forEach((d) => { const el = $('.dl[data-id="' + d.id + '"] .cd', list); if (el) { const ms = d.ts - now; el.textContent = (ms < 0 ? "-" : "") + fmtLeft(ms); } });
    $("#soundBtn").textContent = !S.soundOn ? "🔈 Tap to hear the doom" : S.muted ? "🔇 Muted" : "🔊 Doom is playing";
    $("#soundBtn").classList.toggle("on", S.soundOn && !S.muted);
    $$(".chip.stagechip").forEach((c) => c.classList.toggle("sel", doom.previewing && preview.stage === +c.dataset.s));
    if (AUDIO.on || AUDIO.ctx) AUDIO.setLevel(doom.level);
  }
  function card(d, ms, s, done, withTime) {
    const label = done ? "done" : ms < 0 ? "OVERDUE" : STAGES[s].short;
    return '<button class="dl stage' + s + (done ? " done" : "") + '" data-id="' + d.id + '"><span class="dl-e">' + esc(d.emoji || "⏳") + '</span><span class="dl-m"><b>' + esc(d.name) + '</b><small>' + (d.cat ? esc(d.cat) + " · " : "") + fmtDate(d.ts) + '</small></span><span class="dl-r"><b class="cd">' + (done ? "✓" : withTime ? (ms < 0 ? "-" : "") + fmtLeft(ms) : "") + '</b><small>' + label + "</small></span></button>";
  }

  /* ---------- sheets ---------- */
  let sheetOpen = false;
  function openSheet(id) { $$(".sheet").forEach((s) => s.classList.remove("open")); $("#" + id).classList.add("open"); $("#scrim").classList.add("open"); document.body.classList.add("noscroll"); if (!sheetOpen) { sheetOpen = true; try { history.pushState({ sheet: 1 }, ""); } catch (e) {} } }
  function closeSheets(fromPop) { $$(".sheet").forEach((s) => s.classList.remove("open")); $("#scrim").classList.remove("open"); document.body.classList.remove("noscroll"); if (sheetOpen) { sheetOpen = false; if (fromPop !== true) { try { history.back(); } catch (e) {} } } }
  window.addEventListener("popstate", () => { if (sheetOpen) closeSheets(true); }); // Android back button closes a sheet first
  const EMOJIS = [["🏠", "Rent"], ["💡", "Bill"], ["🔥", "Propane"], ["🚐", "Vehicle"], ["💊", "Health"], ["📄", "Paperwork"], ["📞", "Call"], ["🎓", "School"], ["💼", "Work"], ["🎂", "Event"]];
  let editing = null, pickedEmoji = EMOJIS[0][0], pickedCat = EMOJIS[0][1];
  function localInput(ts) { const d = new Date(ts - new Date(ts).getTimezoneOffset() * MIN); return d.toISOString().slice(0, 16); }
  function openEditor(id) {
    editing = id ? S.deadlines.find((d) => d.id === id) : null;
    $("#edTitle").textContent = editing ? "Edit deadline" : "New deadline";
    const d = editing || {}, def = new Date(); def.setDate(def.getDate() + 1); def.setHours(9, 0, 0, 0);
    $("#fName").value = d.name || ""; $("#fWhen").value = localInput(d.ts || def.getTime());
    pickedEmoji = d.emoji || EMOJIS[0][0]; pickedCat = d.cat != null ? d.cat : EMOJIS[0][1]; $("#fCat").value = pickedCat;
    drawEmojiChips(); $("#edDelete").hidden = !editing; $("#edDone").hidden = !editing;
    $("#edDone").textContent = editing && editing.done ? "Mark not done" : "Mark done";
    openSheet("editSheet"); if (!editing) setTimeout(() => $("#fName").focus(), 300);
  }
  function drawEmojiChips() {
    $("#emojiRow").innerHTML = EMOJIS.map((e) => '<button type="button" class="chip emo' + (e[0] === pickedEmoji ? " sel" : "") + '" data-e="' + e[0] + '" data-c="' + e[1] + '">' + e[0] + "</button>").join("");
  }
  function saveEditor() {
    const name = $("#fName").value.trim(), ts = new Date($("#fWhen").value).getTime();
    if (!name) { toast("Give it a name first."); return; }
    if (!isFinite(ts)) { toast("Pick a date and time."); return; }
    const cat = $("#fCat").value.trim();
    if (editing) Object.assign(editing, { name, ts, emoji: pickedEmoji, cat }); else S.deadlines.push({ id: uid(), name, ts, emoji: pickedEmoji, cat, done: false });
    S.notified = {}; save(); closeSheets(); render(); scheduleNative(); toast("Saved. The saxophones know.");
  }

  /* ---------- settings ---------- */
  function drawSettings() {
    $("#vol").value = Math.round(S.vol * 100); $("#muteChk").checked = S.muted;
    $("#themeRow").innerHTML = THEMES.filter((t) => !IS_NATIVE || !t.pack).map((t) => { const ok = themeAllowed(t); return '<button class="chip theme' + (t.id === S.theme && ok ? " sel" : "") + '" data-t="' + t.id + '" style="--sw:' + t.st[3][0] + '"><i></i>' + t.name + (ok ? "" : " 🔒") + "</button>"; }).join("");
    $("#packRow").innerHTML = Object.keys(PACKS).filter((id) => !IS_NATIVE || !PACK_SOUNDS[id]).map((id) => { const ok = soundAllowed(id); return '<button class="chip' + (id === S.pack && ok ? " sel" : "") + '" data-p="' + id + '">' + PACKS[id].name + (ok ? "" : " 🔒") + "</button>"; }).join("");
    $("#alertsChk").checked = !!S.alerts;
    const ph = CFG.GUMROAD_URL.indexOf("YOUR_") >= 0, kh = CFG.KOFI_URL.indexOf("YOUR_") >= 0;
    $("#buyPack").classList.toggle("disabled", ph); $("#buyPack").textContent = ph ? "Buy Doom Pack (coming soon)" : "Get the Doom Pack on Gumroad";
    $("#buyPack").href = ph ? "#" : CFG.GUMROAD_URL;
    $("#kofi").classList.toggle("disabled", kh); $("#kofi").textContent = kh ? "☕ Tip jar (coming soon)" : "☕ Leave a tip on Ko-fi"; $("#kofi").href = kh ? "#" : CFG.KOFI_URL;
    $("#packState").textContent = packUnlocked() ? "Doom Pack unlocked. Thank you! 🎷" : "Unlock 4 more themes and 2 more saxophone sounds.";
    $("#codeBox").hidden = packUnlocked();
  }

  /* ---------- sound ---------- */
  async function toggleSound() {
    if (!S.soundOn) {
      const ok = await AUDIO.start(); if (!ok) { toast("This browser can't play the doom sounds."); return; }
      AUDIO.setPack(soundAllowed(S.pack) ? S.pack : "alto"); AUDIO.setVolume(S.vol); AUDIO.setMuted(S.muted); S.soundOn = true; AUDIO.setLevel(currentDoom().level);
    } else if (!S.muted) { S.muted = true; AUDIO.setMuted(true); } else { S.muted = false; AUDIO.setMuted(false); }
    save(); render();
  }
  function pauseAudio() { if (AUDIO.on) { AUDIO.stop(); S._wasOn = true; } }
  function resumeAudio() { if (S._wasOn && S.soundOn) { S._wasOn = false; AUDIO.start(); } }
  document.addEventListener("visibilitychange", () => (document.hidden ? pauseAudio() : resumeAudio()));
  if (IS_NATIVE && CAP.Plugins && CAP.Plugins.App) CAP.Plugins.App.addListener("appStateChange", (s) => (s.isActive ? resumeAudio() : pauseAudio()));

  /* ---------- notifications ---------- */
  const NOTE_LINES = [["24h", DAY, "Saxophones are warming up"], ["1h", H, "Saxophones getting louder"], ["0", 0, "FULL DOOM"]];
  const noteId = (d, i) => (h32(d.id) % 100000000) * 4 + i + 1; // positive 32-bit int
  function LN() { return IS_NATIVE && CAP.Plugins && CAP.Plugins.LocalNotifications; }
  async function ensureAlerts(on) {
    if (!on) { S.alerts = false; save(); cancelNative(); return true; }
    try {
      if (LN()) { const r = await LN().requestPermissions(); if (r.display !== "granted") { toast("Notifications are blocked in system settings."); return false; } }
      else if ("Notification" in window) { const r = await Notification.requestPermission(); if (r !== "granted") { toast("Notifications were not allowed."); return false; } }
      else { toast("This browser doesn't support notifications."); return false; }
    } catch (e) { toast("Couldn't turn on alerts."); return false; }
    S.alerts = true; save(); scheduleNative(); return true;
  }
  async function cancelNative() { try { const l = LN(); if (!l) return; const p = await l.getPending(); if (p.notifications.length) await l.cancel({ notifications: p.notifications }); } catch (e) {} }
  async function scheduleNative() {
    const l = LN(); if (!l || !S.alerts) return;
    try {
      await cancelNative(); const now = Date.now(), list = [];
      active().forEach((d) => NOTE_LINES.forEach((n, i) => { const at = d.ts - n[1]; if (at > now + 5000) list.push({ id: noteId(d, i), title: "🎷 " + n[2], body: d.name + (n[1] ? " is due in " + n[0] : " is due now"), schedule: { at: new Date(at), allowWhileIdle: true } }); }));
      if (list.length) await l.schedule({ notifications: list.slice(0, 60) });
    } catch (e) {}
  }
  function webAlertsTick() { // web only: fires while the page/installed app is running
    if (IS_NATIVE || !S.alerts || !("Notification" in window) || Notification.permission !== "granted") return;
    const now = Date.now();
    active().forEach((d) => NOTE_LINES.forEach((n, i) => {
      const k = d.id + ":" + d.ts + ":" + i;
      if (now >= d.ts - n[1] && now < d.ts - n[1] + 6 * H && !S.notified[k]) {
        S.notified[k] = 1; save();
        const title = "🎷 " + n[2], body = d.name + (n[1] ? " is due in " + n[0] : " is due now");
        if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then((r) => r.showNotification(title, { body, icon: "icons/icon-192.png", tag: k })).catch(() => { try { new Notification(title, { body }); } catch (e) {} });
        else try { new Notification(title, { body }); } catch (e) {}
      }
    }));
  }

  /* ---------- share card ---------- */
  function wrap(ctx, text, x, y, maxW, lh, maxLines) {
    const words = String(text).split(/\s+/); let line = "", lines = [];
    words.forEach((w) => { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; });
    lines.push(line); if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "") + "…"; }
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh)); return lines.length;
  }
  function renderCard() {
    const W = 1080, Hh = 1350, cv = document.createElement("canvas"); cv.width = W; cv.height = Hh; const c = cv.getContext("2d");
    const doom = currentDoom(), st = STAGES[doom.stage], th = theme(), col = th.st[doom.stage], a = active(), now = Date.now();
    const fg = th.light ? "#40102a" : "#ffffff", font = th.mono ? "ui-monospace, Menlo, Consolas, monospace" : "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, col[1]); g.addColorStop(1, col[2]); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
    // rings: more and tighter as doom rises
    c.save(); c.strokeStyle = col[0]; const rings = 4 + Math.round(doom.level * 8);
    for (let i = 1; i <= rings; i++) { c.globalAlpha = 0.07 + (0.35 * (rings - i + 1)) / rings * (0.4 + doom.level); c.lineWidth = 3 + doom.level * 5; c.beginPath(); c.arc(W / 2, 470, 90 + i * (300 / rings) * (1.6 - doom.level * 0.6), 0, Math.PI * 2); c.stroke(); }
    c.restore();
    c.textAlign = "center"; c.fillStyle = col[0]; c.font = "800 38px " + font; c.fillText("D O O M   F O R E C A S T", W / 2, 120);
    c.fillStyle = fg; c.globalAlpha = 0.6; c.font = "500 32px " + font; c.fillText(new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }), W / 2, 170); c.globalAlpha = 1;
    c.font = "230px system-ui, 'Apple Color Emoji', 'Noto Color Emoji', sans-serif"; c.fillText(st.emoji, W / 2, 560);
    c.fillStyle = col[0]; c.font = "900 " + (doom.stage === 4 ? 110 : 70) + "px " + font;
    const nl = wrap(c, st.name.toUpperCase(), W / 2, 700, W - 140, 78, 2);
    let y = 700 + (nl - 1) * 78 + 62; c.fillStyle = fg; c.font = "500 34px " + font; c.globalAlpha = 0.85; c.fillText(st.sub, W / 2, y); c.globalAlpha = 1; y += 44;
    // meter
    const mx = 120, mw = W - 240; c.fillStyle = th.light ? "rgba(64,16,42,.15)" : "rgba(255,255,255,.14)"; rr(c, mx, y, mw, 30, 15); c.fill();
    c.fillStyle = col[0]; rr(c, mx, y, Math.max(30, mw * doom.level), 30, 15); c.fill();
    c.fillStyle = fg; c.font = "700 28px " + font; c.fillText(Math.round(doom.level * 100) + "% doom", W / 2, y + 72); y += 134;
    // next deadlines
    c.textAlign = "left"; c.font = "600 38px " + font;
    a.slice(0, 3).forEach((d) => { const ms = d.ts - now; c.fillStyle = th.light ? "rgba(255,255,255,.65)" : "rgba(255,255,255,.08)"; rr(c, 90, y - 46, W - 180, 76, 22); c.fill(); c.fillStyle = fg; c.font = "40px system-ui, 'Noto Color Emoji', sans-serif"; c.fillText(d.emoji || "⏳", 112, y + 6); c.font = "600 36px " + font; c.save(); c.beginPath(); c.rect(180, y - 46, 520, 76); c.clip(); c.fillText(d.name, 180, y + 4); c.restore(); c.textAlign = "right"; c.fillStyle = col[0]; c.font = "800 36px " + font; c.fillText(ms < 0 ? "OVERDUE" : fmtLeft(ms), W - 112, y + 4); c.textAlign = "left"; y += 90; });
    if (!a.length) { c.textAlign = "center"; c.fillStyle = fg; c.globalAlpha = 0.7; c.font = "500 36px " + font; c.fillText("No deadlines. Suspiciously calm.", W / 2, y + 10); c.globalAlpha = 1; }
    c.textAlign = "center"; c.fillStyle = fg; c.globalAlpha = 0.7; c.font = "700 34px " + font; c.fillText("🎷 " + CFG.SITE_LABEL + " · the saxophones are getting louder", W / 2, Hh - 44); c.globalAlpha = 1;
    return cv;
  }
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  let cardBlob = null;
  function openShare() {
    const cv = renderCard(); const img = $("#cardImg"); img.src = cv.toDataURL("image/png");
    cv.toBlob((b) => { cardBlob = b; }, "image/png"); openSheet("shareSheet");
  }
  async function doShare() {
    if (!cardBlob) { toast("One sec, rendering…"); return; }
    const file = new File([cardBlob], "doom-forecast.png", { type: "image/png" });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: "My Doom Forecast", text: "The saxophones are getting louder." }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    saveCard();
  }
  function saveCard() {
    if (!cardBlob) return; const u = URL.createObjectURL(cardBlob), a = document.createElement("a"); a.href = u; a.download = "doom-forecast.png"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); toast("Saved your Doom Forecast.");
  }

  /* ---------- install hint (web only) ---------- */
  let deferredInstall = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; showInstall(); });
  function standalone() { return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; }
  function showInstall() {
    if (IS_NATIVE || standalone() || localStorage.getItem("doomclock.nohint")) return;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), box = $("#installHint"); box.hidden = false;
    $("#installText").innerHTML = deferredInstall ? "Install Doom Clock on your home screen so it opens like an app." : ios ? "To install: tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>." : "To install: open your browser menu (⋮) and tap <b>Add to Home screen</b> or <b>Install app</b>.";
    $("#installGo").hidden = !deferredInstall;
  }

  /* ---------- wiring ---------- */
  function init() {
    $("#addBtn").onclick = () => openEditor(null); $("#scrim").onclick = () => closeSheets();
    $$(".closeSheet").forEach((b) => (b.onclick = () => closeSheets()));
    $("#soundBtn").onclick = toggleSound;
    $("#settingsBtn").onclick = () => { drawSettings(); openSheet("settingsSheet"); };
    $("#shareBtn").onclick = openShare; $("#doShare").onclick = doShare; $("#doSave").onclick = saveCard;
    $("#edSave").onclick = saveEditor;
    $("#editForm").onsubmit = (e) => { e.preventDefault(); saveEditor(); };
    $("#edDelete").onclick = () => { if (editing && confirm("Delete this deadline?")) { S.deadlines = S.deadlines.filter((d) => d !== editing); save(); closeSheets(); render(); scheduleNative(); } };
    $("#edDone").onclick = () => { if (editing) { editing.done = !editing.done; save(); closeSheets(); render(); scheduleNative(); toast(editing.done ? "Done. The saxophones fade away. 🌿" : "Back on the list."); } };
    $("#emojiRow").onclick = (e) => { const b = e.target.closest(".emo"); if (!b) return; pickedEmoji = b.dataset.e; $("#fCat").value = b.dataset.c; drawEmojiChips(); };
    $("#list").onclick = (e) => { if (e.target.id === "exampleBtn") { const d = new Date(Date.now() + 26 * H); S.deadlines.push({ id: uid(), name: "Rent", emoji: "🏠", cat: "Rent", ts: d.getTime(), done: false }); save(); render(); return; } const b = e.target.closest(".dl"); if (b) openEditor(b.dataset.id); };
    $$(".stagechip").forEach((c) => (c.onclick = () => { preview = { stage: +c.dataset.s, until: Date.now() + 9000 }; render(); if (!S.soundOn) toast("Tap “hear the doom” to turn the sound on."); }));
    $("#vol").oninput = (e) => { S.vol = e.target.value / 100; AUDIO.setVolume(S.vol); save(); };
    $("#muteChk").onchange = (e) => { S.muted = e.target.checked; AUDIO.setMuted(S.muted); save(); render(); };
    $("#themeRow").onclick = (e) => { const b = e.target.closest("[data-t]"); if (!b) return; const t = THEMES.find((x) => x.id === b.dataset.t); if (!themeAllowed(t)) { toast("That theme is in the Doom Pack."); return; } S.theme = t.id; save(); drawSettings(); render(); };
    $("#packRow").onclick = (e) => { const b = e.target.closest("[data-p]"); if (!b) return; if (!soundAllowed(b.dataset.p)) { toast("That sound is in the Doom Pack."); return; } S.pack = b.dataset.p; AUDIO.setPack(S.pack); save(); drawSettings(); if (AUDIO.ctx && S.soundOn) toast("Sound: " + PACKS[S.pack].name); };
    $("#alertsChk").onchange = async (e) => { const ok = await ensureAlerts(e.target.checked); if (!ok) e.target.checked = false; };
    $("#unlockBtn").onclick = () => { const v = $("#codeIn").value; if (validCode(v)) { S.unlocked = true; save(); drawSettings(); render(); toast("Doom Pack unlocked! 🎷"); $("#codeIn").value = ""; } else toast("That code doesn't look right."); };
    $("#resetBtn").onclick = () => { if (confirm("Erase all deadlines and settings on this device?")) { localStorage.removeItem(KEY); S = load(); AUDIO.stop(); closeSheets(); render(); toast("Erased."); } };
    ["buyPack", "kofi"].forEach((id) => ($("#" + id).onclick = (e) => { if (e.currentTarget.classList.contains("disabled")) { e.preventDefault(); toast("Coming soon."); } }));
    $("#installGo").onclick = async () => { if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; $("#installHint").hidden = true; } };
    $("#installX").onclick = () => { $("#installHint").hidden = true; localStorage.setItem("doomclock.nohint", "1"); };
    $("#privacyLink").href = CFG.PRIVACY_URL;
    setTimeout(showInstall, 2500);
    render(); scheduleNative();
    setInterval(() => { render(); webAlertsTick(); }, 1000);
    if (!IS_NATIVE && "serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  window.__doom = { stageOf, levelOf, validCode, codeCheck, renderCard, state: () => S };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
