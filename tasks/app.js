(() => {
"use strict";
const CFG = window.PELO_CONFIG || {};
const COLORS = ["#F5F3EF", "#F8A720", "#9fc6e8", "#c9a7f0", "#8fd6a8"];
const USERS = (CFG.USERS || []).map((u, i) => ({ ...u, color: COLORS[i % COLORS.length] }));
const ST = [["חדש", "var(--new)", "#fff"], ["בעבודה", "var(--work)", "#141414"], ["בוצע", "var(--done)", "#fff"]];
const DAYS = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];
const DEMO = /[?&]demo\b/.test(location.search) || !(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);

const $ = id => document.getElementById(id);
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const iso = d => { const z = new Date(d); z.setMinutes(z.getMinutes() - z.getTimezoneOffset()); return z.toISOString().slice(0, 10); };
const today = () => iso(new Date());
const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const late = t => t.status !== 2 && t.due && t.due < today();
const dayDiff = d => Math.round((new Date(d + "T00:00") - new Date(today() + "T00:00")) / 864e5);
const when = d => {
  if (!d) return "—";
  const x = dayDiff(d);
  if (x === 0) return "היום";
  if (x === 1) return "מחר";
  if (x === -1) return "אתמול";
  const z = new Date(d + "T00:00");
  return z.getDate() + "." + (z.getMonth() + 1);
};
const ago = ts => {
  const m = Math.round((Date.now() - new Date(ts)) / 6e4);
  if (m < 1) return "עכשיו";
  if (m < 60) return `לפני ${m} דק׳`;
  const h = Math.round(m / 60);
  if (h < 24) return `לפני ${h} שע׳`;
  const z = new Date(ts);
  return z.getDate() + "." + (z.getMonth() + 1);
};
const userOf = n => USERS.find(u => u.name === n) || {};
const av = (n, cls = "av") => { const u = userOf(n); return u.photo ? `<img class="${cls}" src="${esc(u.photo)}" alt="">` : `<span class="${cls} ph">${esc((n || "?")[0])}</span>`; };
const money = n => "₪" + Number(n || 0).toLocaleString("he-IL", { maximumFractionDigits: 2 });

let ui = ls.get("pelo-ui", { f: "open", closed: {} });
ui.tag = null; ui.adding = null; ui.evAdd = false; ui.feedAll = false;
let me = null;            // the signed-in partner's name
let picked = null;        // name chosen on the "who" screen, before the code
const data = { tasks: [], finance: [], events: [], activity: [] };
const saveUi = () => ls.set("pelo-ui", { f: ui.f, closed: ui.closed });

/* ---------- data layer: Supabase, or the browser in demo mode ---------- */
let sb = null;
const NEWEST_FIRST = { finance: true, activity: true };
const local = {
  load() { for (const t in data) data[t] = ls.get("pelo-demo-" + t, []); },
  persist() { for (const t in data) ls.set("pelo-demo-" + t, data[t]); },
  id() { return "d" + Date.now() + Math.random().toString(36).slice(2, 6); },
  log(text) { data.activity.unshift({ id: local.id(), who: me, text, created_at: new Date().toISOString() }); }
};
const db = {
  async load() {
    if (DEMO) return local.load();
    const r = await Promise.all([
      sb.from("tasks").select("*").order("created_at"),
      sb.from("finance").select("*").order("created_at", { ascending: false }),
      sb.from("events").select("*").gte("day", plusDays(-1)).order("day").order("at", { nullsFirst: true }),
      sb.from("activity").select("*").order("id", { ascending: false }).limit(30)
    ]);
    const err = r.find(x => x.error);
    if (err) throw err.error;
    [data.tasks, data.finance, data.events, data.activity] = r.map(x => x.data);
  },
  async add(table, row) {
    if (DEMO) {
      row = { ...row, id: local.id(), created_at: new Date().toISOString() };
      NEWEST_FIRST[table] ? data[table].unshift(row) : data[table].push(row);
      if (table === "tasks") local.log(row.owner === me ? "הוסיף משימה לעצמו: " + row.title : "הוסיף משימה ל" + row.owner + ": " + row.title);
      if (table === "finance") local.log((row.kind === "in" ? "רשם הכנסה: " : "רשם הוצאה: ") + row.title);
      if (table === "events") local.log("הוסיף ליומן: " + row.title);
      return local.persist();
    }
    const { data: d, error } = await sb.from(table).insert(row).select().single();
    if (error) throw error;
    upsert(table, d);
  },
  async update(table, id, patch) {
    if (DEMO) {
      const t = data[table].find(x => x.id === id) || {};
      if (table === "tasks" && "status" in patch && patch.status === 2) local.log("סיים: " + t.title);
      Object.assign(t, patch); return local.persist();
    }
    const { error } = await sb.from(table).update(patch).eq("id", id);
    if (error) throw error;
  },
  async remove(table, id) {
    data[table] = data[table].filter(t => t.id !== id);
    if (DEMO) return local.persist();
    const { error } = await sb.from(table).delete().eq("id", id);
    if (error) throw error;
  },
  subscribe() {
    if (DEMO) return;
    for (const table of Object.keys(data)) {
      sb.channel(table).on("postgres_changes", { event: "*", schema: "public", table }, p => {
        if (p.eventType === "DELETE") data[table] = data[table].filter(t => t.id !== p.old.id);
        else upsert(table, p.new);
        render();
      }).subscribe();
    }
  }
};
function upsert(table, row) {
  const arr = data[table], i = arr.findIndex(t => t.id === row.id);
  if (i >= 0) arr[i] = row;
  else if (NEWEST_FIRST[table]) arr.unshift(row);
  else arr.push(row);
  if (table === "events") arr.sort((a, b) => (a.day + (a.at || "")).localeCompare(b.day + (b.at || "")));
}
async function act(fn) {
  try { await fn(); $("sync").hidden = true; }
  catch (e) { console.error(e); $("sync").textContent = "לא הצלחתי לשמור. בדקו חיבור לאינטרנט ונסו שוב."; $("sync").hidden = false; }
  render();
}

/* ---------- screens ---------- */
const APP_PARTS = ["tabs", "me", "cal", "tagbar", "feed", "money"];
function show(screen) {
  for (const id of ["who", "login", "board"]) $(id).hidden = id !== screen;
  const inApp = screen === "board";
  for (const id of APP_PARTS) $(id).hidden = !inApp;
  $("demo").hidden = !DEMO || !inApp;
  if (!inApp) $("pushbar").hidden = true;
}
function renderWho() {
  $("people").innerHTML = USERS.map(u => `<button data-pick="${esc(u.name)}" style="--c:${u.color}">${av(u.name, "pav")}<span>${esc(u.name)}</span></button>`).join("");
  show("who");
}
function renderLogin() {
  $("hello").textContent = "שלום " + picked;
  $("loginErr").hidden = true;
  $("code").value = "";
  show("login");
  $("code").focus();
}

function render() {
  if ($("board").hidden) return;
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.f === ui.f));
  if (!$("me").dataset.sure) $("me").innerHTML = av(me, "mav");
  $("me").title = me ? "מחובר כ" + me + ". לחיצה ליציאה" : "";
  renderCal();
  renderTagbar();
  renderBoard();
  renderFeed();
  renderMoney();
}

function renderCal() {
  const evs = data.events.filter(e => e.day >= today()).slice(0, 12);
  const card = e => {
    const d = new Date(e.day + "T00:00"), x = dayDiff(e.day);
    return `<div class="ev ${x <= 1 ? "soon" : ""}">
      <div class="evd"><b>${d.getDate()}.${d.getMonth() + 1}</b><span>${x === 0 ? "היום" : x === 1 ? "מחר" : "יום " + DAYS[d.getDay()]}${e.at ? " · " + esc(e.at.slice(0, 5)) : ""}</span></div>
      <p>${esc(e.title)}</p>
      <button class="x" data-evx="${esc(e.id)}" aria-label="מחיקה מהיומן">×</button>
    </div>`;
  };
  $("cal").innerHTML = `<div class="sh"><h2>קרוב</h2><button class="plus sm" data-evadd aria-label="הוספה ליומן">+</button></div>
    <form class="evform" id="evform" ${ui.evAdd ? "" : "hidden"}>
      <input name="t" placeholder="מה? (פגישה, צילום, אירוע)" maxlength="200" required aria-label="מה">
      <input name="d" type="date" required value="${plusDays(1)}" aria-label="תאריך">
      <input name="h" type="time" aria-label="שעה (לא חובה)">
      <button>הוספה</button>
    </form>
    <div class="evs">${evs.length ? evs.map(card).join("") : `<div class="evempty">אין אירועים קרובים. לחצו + להוספה.</div>`}</div>`;
}

const allTags = () => [...new Set(data.tasks.map(t => t.tag).filter(Boolean))].sort();
function renderTagbar() {
  const tags = allTags();
  if (ui.tag && !tags.includes(ui.tag)) ui.tag = null;
  $("tagbar").hidden = !tags.length;
  $("tagbar").innerHTML = [`<button class="chip ${ui.tag ? "" : "on"}" data-tag="">הכל</button>`, ...tags.map(t => `<button class="chip ${ui.tag === t ? "on" : ""}" data-tag="${esc(t)}">${esc(t)}</button>`)].join("");
}

function renderBoard() {
  const order = [...USERS.filter(u => u.name === me), ...USERS.filter(u => u.name !== me)];
  $("board").innerHTML = order.map(({ name: p, color: c }) => {
    const mine = data.tasks.filter(t => t.owner === p && (!ui.tag || t.tag === ui.tag));
    const shown = mine.filter(t => ui.f === "all" || t.status !== 2)
      .sort((a, b) => a.status - b.status || String(a.due || "9").localeCompare(String(b.due || "9")));
    const open = mine.filter(t => t.status !== 2).length;
    return `<section class="grp ${ui.closed[p] ? "closed" : ""}" style="--c:${c}">
      <button class="gh" data-g="${esc(p)}"><i>▾</i>${av(p, "gav")}<h2>${esc(p)}${p === me ? ' <small>(אני)</small>' : ""}</h2><span>${open} פתוחות</span></button>
      <div class="box">
        <div class="r h"><div>משימה</div><div>סטטוס</div><div style="justify-content:center">עד</div></div>
        ${shown.length ? "" : `<div class="empty">${mine.length ? "הכל בוצע" : "אין משימות"}</div>`}
        ${shown.map(t => `<div class="r ${t.status === 2 ? "done" : ""}">
          <div class="tt"><div class="tcol"><input value="${esc(t.title)}" data-e="${esc(t.id)}" aria-label="משימה" maxlength="300">
            ${t.tag || t.notes || progress(t) || (t.files || []).length ? `<div class="tmeta">${t.tag ? `<span class="tag">${esc(t.tag)}</span>` : ""}${progress(t) ? `<span class="cnt">☑ ${progress(t)}</span>` : ""}${(t.files || []).length ? `<span class="cnt">📎 ${t.files.length}</span>` : ""}${t.notes ? `<span class="nprev">${esc(t.notes.split("\n")[0].slice(0, 60))}</span>` : ""}</div>` : ""}</div>
            <button class="more ${t.notes || (t.checklist || []).length || (t.files || []).length ? "has" : ""}" data-open="${esc(t.id)}" aria-label="פרטים, תגית והערה">⋯</button></div>
          <div class="st"><button data-s="${esc(t.id)}" style="background:${ST[t.status][1]};color:${ST[t.status][2]}">${ST[t.status][0]}</button></div>
          <div class="dt ${late(t) ? "late" : ""}">${when(t.due)}<input type="date" data-d="${esc(t.id)}" value="${esc(t.due || "")}" aria-label="תאריך יעד"></div>
        </div>`).join("")}
        <form class="add" data-a="${esc(p)}"><input placeholder="+ משימה חדשה ל${esc(p === me ? "עצמי" : p)}${ui.tag ? " (" + esc(ui.tag) + ")" : ""}" aria-label="משימה חדשה ל${esc(p)}" maxlength="300" enterkeyhint="send"><button>הוסף</button></form>
      </div></section>`;
  }).join("");
}

function renderFeed() {
  const items = data.activity.slice(0, ui.feedAll ? 30 : 5);
  $("feed").innerHTML = `<div class="sh"><h2>מה חדש</h2></div>
    <div class="fbox">${items.length ? items.map(a => `<div class="fi">${av(a.who, "fav")}<p><b>${esc(a.who || "")}</b> ${esc(a.text)}</p><time>${esc(ago(a.created_at))}</time></div>`).join("") : `<div class="fempty">עוד אין פעילות.</div>`}
    ${data.activity.length > 5 ? `<button class="fmore" data-feedmore>${ui.feedAll ? "פחות" : "עוד"}</button>` : ""}</div>`;
}

const ym = ts => iso(ts).slice(0, 7);
const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const monthName = k => MONTHS[+k.slice(5) - 1] + " " + k.slice(0, 4);
const tagOptions = () => [...new Set([...allTags(), ...data.finance.map(f => f.tag).filter(Boolean)])].sort();
function renderMoney() {
  const months = [...new Set([ym(new Date()), ...data.finance.map(f => ym(f.created_at))])].sort().reverse();
  if (!ui.month || (ui.month !== "all" && !months.includes(ui.month))) ui.month = ym(new Date());
  const fin = data.finance.filter(f => ui.month === "all" || ym(f.created_at) === ui.month);
  const sum = rows => rows.reduce((s, f) => s + Number(f.amount), 0);
  const col = (kind, label) => {
    const rows = fin.filter(f => f.kind === kind);
    return `<div class="mcol ${kind}">
      <div class="mh"><h3>${label}</h3><b>${money(sum(rows))}</b><button class="plus" data-plus="${kind}" aria-label="הוספת ${label}">+</button></div>
      <form class="madd" data-m="${kind}" ${ui.adding === kind ? "" : "hidden"}>
        <input name="t" placeholder="על מה" maxlength="200" aria-label="על מה" required>
        <input name="a" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="סכום" aria-label="סכום" required>
        <input name="g" list="ftags" placeholder="לקוח (לא חובה)" maxlength="40" aria-label="לקוח">
        <button>שמירה</button>
      </form>
      <div class="mlist">${rows.length ? rows.map(f => `<div class="mrow"><span class="mt">${esc(f.title)}<small>${f.tag ? `<span class="tag">${esc(f.tag)}</span> ` : ""}${esc(f.created_by || "")} · ${esc(new Date(f.created_at).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" }))}</small></span><span class="ma">${money(f.amount)}</span><button class="x" data-fx="${esc(f.id)}" aria-label="מחיקה">×</button></div>`).join("") : `<div class="mempty">אין ${label} ${ui.month === "all" ? "" : "בחודש הזה"}</div>`}</div>
    </div>`;
  };
  const tin = sum(fin.filter(f => f.kind === "in")), tout = sum(fin.filter(f => f.kind === "out"));
  const byTag = {};
  for (const f of fin.filter(f => f.kind === "in" && f.tag)) byTag[f.tag] = (byTag[f.tag] || 0) + Number(f.amount);
  const tagRows = Object.entries(byTag).sort((a, b) => b[1] - a[1]);
  const top = tagRows.length ? tagRows[0][1] : 0;
  $("money").innerHTML = `<div class="mtop"><h2>הכנסות והוצאות</h2>
      <select id="month" aria-label="חודש"><option value="all" ${ui.month === "all" ? "selected" : ""}>כל הזמן</option>${months.map(k => `<option value="${k}" ${k === ui.month ? "selected" : ""}>${monthName(k)}</option>`).join("")}</select>
      <span class="net ${tin - tout < 0 ? "neg" : ""}">מאזן: ${money(tin - tout)}</span></div>
    <datalist id="ftags">${tagOptions().map(x => `<option value="${esc(x)}">`).join("")}</datalist>
    <div class="mgrid">${col("in", "הכנסות")}${col("out", "הוצאות")}</div>
    ${tagRows.length ? `<div class="bytag"><h3>הכנסות לפי לקוח</h3>${tagRows.map(([k, v]) => `<div class="bt"><span>${esc(k)}</span><i style="--w:${Math.max(4, Math.round(v / top * 100))}%"></i><b>${money(v)}</b></div>`).join("")}</div>` : ""}`;
  if (ui.adding) document.querySelector(`[data-m="${ui.adding}"] input`)?.focus();
}

/* ---------- task details sheet: tag, note, owner, checklist, files ---------- */
let sheetTask = null;
const progress = t => { const c = t.checklist || []; return c.length ? c.filter(x => x.done).length + "/" + c.length : ""; };
function openSheet(t) {
  sheetTask = t;
  const s = $("sheet");
  s.innerHTML = `<form class="sbox" id="sform" data-id="${esc(t.id)}">
    <h3>${esc(t.title)}</h3>
    <div class="sec"><span class="lbl">צ'קליסט</span><div id="scl"></div>
      <div class="cladd"><input id="clnew" placeholder="+ שלב חדש" maxlength="200" enterkeyhint="done" aria-label="שלב חדש"><button type="button" data-cladd>הוספה</button></div></div>
    <div class="sec"><span class="lbl">קבצים</span><div id="sfiles"></div>
      ${DEMO ? `<p class="smeta">העלאת קבצים לא זמינה במצב הדגמה.</p>` : `<label class="upl">+ צירוף קובץ או תמונה<input type="file" id="fup" multiple hidden></label>`}</div>
    <label>תגית (לקוח או פרויקט)
      <input name="tag" list="taglist" value="${esc(t.tag || "")}" maxlength="40" placeholder="למשל LA MANO">
      <datalist id="taglist">${tagOptions().map(x => `<option value="${esc(x)}">`).join("")}</datalist>
    </label>
    <label>הערה
      <textarea name="notes" rows="4" maxlength="2000" placeholder="פרטים, קישור, טלפון...">${esc(t.notes || "")}</textarea>
    </label>
    <label>אחראי
      <select name="owner">${USERS.map(u => `<option ${u.name === t.owner ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select>
    </label>
    <p class="smeta">נוצרה ע״י ${esc(t.created_by || "—")}</p>
    <div class="sbtn"><button class="big">שמירה</button><button type="button" class="ghost" data-close>ביטול</button></div>
  </form>`;
  s.hidden = false;
  renderChecklist(); renderFiles();
}
function renderChecklist() {
  const t = sheetTask; if (!t) return;
  $("scl").innerHTML = (t.checklist || []).map((c, i) => `<div class="cl ${c.done ? "done" : ""}"><button type="button" class="ck" data-ck="${i}" aria-label="סימון">${c.done ? "✓" : ""}</button><span>${esc(c.t)}</span><button type="button" class="x" data-clx="${i}" aria-label="מחיקת שלב">×</button></div>`).join("");
}
async function renderFiles() {
  const t = sheetTask; if (!t) return;
  const files = t.files || [];
  $("sfiles").innerHTML = files.map((f, i) => `<div class="fl"><a id="fl${i}" target="_blank" rel="noopener">📎 ${esc(f.name)}</a><button type="button" class="x" data-flx="${i}" aria-label="מחיקת קובץ">×</button></div>`).join("");
  if (DEMO || !files.length) return;
  const { data: urls } = await sb.storage.from("files").createSignedUrls(files.map(f => f.path), 3600);
  (urls || []).forEach((u, i) => { const a = $("fl" + i); if (a && u.signedUrl) a.href = u.signedUrl; });
}
function saveChecklist() {
  const t = sheetTask; renderChecklist();
  act(() => db.update("tasks", t.id, { checklist: t.checklist }));
}
function addCheck() {
  const inp = $("clnew"), v = inp.value.trim();
  if (!v || !sheetTask) return;
  sheetTask.checklist = [...(sheetTask.checklist || []), { t: v, done: false }];
  inp.value = ""; inp.focus();
  saveChecklist();
}
async function uploadFiles(list) {
  const t = sheetTask; if (!t || !list.length) return;
  const label = document.querySelector(".upl");
  label.firstChild.textContent = "מעלה...";
  try {
    const added = [];
    for (const file of list) {
      const ext = (file.name.match(/\.[A-Za-z0-9]{1,8}$/) || [""])[0].toLowerCase();
      const path = `${t.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`;
      const { error } = await sb.storage.from("files").upload(path, file, { contentType: file.type || undefined });
      if (error) throw error;
      added.push({ name: file.name.slice(0, 120), path });
    }
    t.files = [...(t.files || []), ...added];
    await db.update("tasks", t.id, { files: t.files });
    render();
  } catch (e) {
    console.error(e); alert("ההעלאה נכשלה. קובץ עד 25MB.");
  }
  if (label.isConnected) label.firstChild.textContent = "+ צירוף קובץ או תמונה";
  renderFiles();
}
async function removeFile(i) {
  const t = sheetTask, f = t.files[i];
  t.files = t.files.filter((_, j) => j !== i);
  renderFiles();
  await act(() => db.update("tasks", t.id, { files: t.files }));
  if (!DEMO) sb.storage.from("files").remove([f.path]);
}
const closeSheet = () => { sheetTask = null; $("sheet").hidden = true; $("sheet").innerHTML = ""; };

/* ---------- push notifications ---------- */
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const b64 = s => { const p = "=".repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function pushState() {
  const bar = $("pushbar");
  if (DEMO || !me) { bar.hidden = true; return; }
  if (isIOS && !standalone) {
    bar.innerHTML = `כדי לקבל התראות באייפון: <b>שיתוף ← הוסף למסך הבית</b>, ואז לפתוח את האפליקציה משם.`;
    bar.hidden = false; return;
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { bar.hidden = true; return; }
  if (Notification.permission === "denied") { bar.hidden = true; return; }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub && Notification.permission === "granted") { saveSub(sub); bar.hidden = true; return; }
  bar.innerHTML = `<span>לקבל התראה כשמישהו נותן לך משימה?</span><button id="pushOn">הפעלת התראות</button>`;
  bar.hidden = false;
}
async function saveSub(sub) {
  const j = sub.toJSON();
  await sb.from("push_subs").upsert({ endpoint: j.endpoint, person: me, p256dh: j.keys.p256dh, auth: j.keys.auth });
}
async function enablePush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { $("pushbar").hidden = true; return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CFG.VAPID_PUBLIC) });
    await saveSub(sub);
    $("pushbar").innerHTML = "התראות הופעלו ✓";
    setTimeout(() => { $("pushbar").hidden = true; }, 2500);
  } catch (e) {
    console.error(e);
    $("pushbar").innerHTML = "לא הצלחתי להפעיל התראות בטלפון הזה.";
  }
}

/* ---------- events ---------- */
const closeMenu = () => $("menu")?.remove();
const findTask = id => data.tasks.find(x => x.id === id);
function statusMenu(anchor, t) {
  closeMenu();
  const m = document.createElement("div");
  m.className = "menu"; m.id = "menu";
  m.innerHTML = ST.map((s, i) => `<button data-i="${i}" style="background:${s[1]};color:${s[2]}">${s[0]}</button>`).join("") +
    `<button class="del" data-del="1">מחיקה</button>`;
  document.body.append(m);
  const r = anchor.getBoundingClientRect(), mr = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - mr.width - 8)) + "px";
  m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - mr.height - 8)) + "px";
  m.onclick = ev => {
    const b = ev.target.closest("button");
    if (!b) return;
    if (b.dataset.del) {
      if (b.dataset.sure) { closeMenu(); act(() => db.remove("tasks", t.id)); }
      else { b.dataset.sure = "1"; b.textContent = "בטוח? לחיצה נוספת מוחקת"; }
      return;
    }
    closeMenu();
    t.status = +b.dataset.i;
    act(() => db.update("tasks", t.id, { status: t.status }));
  };
}
function twoTap(el, label, fn) {
  if (el.dataset.sure) return fn();
  el.dataset.sure = "1"; el.textContent = label; el.classList.add("sure");
}

document.addEventListener("click", e => {
  const q = s => e.target.closest(s);
  let el;
  if (!q("#menu")) closeMenu();
  if (e.target.id === "sheet" || q("[data-close]")) return closeSheet();
  if (el = q("[data-pick]")) { picked = el.dataset.pick; DEMO ? signedIn(picked) : renderLogin(); }
  else if (q("#back")) renderWho();
  else if (el = q("#me")) {
    if (el.dataset.sure) logout();
    else { el.dataset.sure = "1"; el.textContent = "יציאה?"; el.classList.add("wide"); setTimeout(() => { delete el.dataset.sure; el.classList.remove("wide"); render(); }, 3000); }
  }
  else if (q("#pushOn")) enablePush();
  else if (el = q("[data-f]")) { ui.f = el.dataset.f; saveUi(); render(); }
  else if (el = q("[data-tag]")) { ui.tag = el.dataset.tag || null; render(); }
  else if (el = q("[data-g]")) { const g = el.dataset.g; ui.closed[g] = !ui.closed[g]; saveUi(); render(); }
  else if (el = q("[data-s]")) { const t = findTask(el.dataset.s); if (t) statusMenu(el, t); }
  else if (el = q("[data-open]")) { const t = findTask(el.dataset.open); if (t) openSheet(t); }
  else if (el = q("[data-plus]")) { ui.adding = ui.adding === el.dataset.plus ? null : el.dataset.plus; renderMoney(); }
  else if (q("[data-evadd]")) { ui.evAdd = !ui.evAdd; renderCal(); if (ui.evAdd) document.querySelector("#evform input")?.focus(); }
  else if (q("[data-feedmore]")) { ui.feedAll = !ui.feedAll; renderFeed(); }
  else if (el = q("[data-ck]")) { const c = sheetTask.checklist[+el.dataset.ck]; c.done = !c.done; saveChecklist(); }
  else if (el = q("[data-clx]")) { sheetTask.checklist = sheetTask.checklist.filter((_, i) => i !== +el.dataset.clx); saveChecklist(); }
  else if (q("[data-cladd]")) addCheck();
  else if (el = q("[data-flx]")) twoTap(el, "מחק?", () => removeFile(+el.dataset.flx));
  else if (el = q("[data-fx]")) twoTap(el, "מחק?", () => act(() => db.remove("finance", el.dataset.fx)));
  else if (el = q("[data-evx]")) twoTap(el, "מחק?", () => act(() => db.remove("events", el.dataset.evx)));
});

document.addEventListener("submit", e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === "login") return login();
  if (f.id === "sform") {
    const t = findTask(f.dataset.id);
    if (!t) return closeSheet();
    const patch = { tag: f.tag.value.trim() || null, notes: f.notes.value.trim() || null, owner: f.owner.value };
    Object.assign(t, patch);
    closeSheet();
    return act(() => db.update("tasks", t.id, patch));
  }
  if (f.id === "evform") {
    const title = f.t.value.trim(), day = f.d.value, at = f.h.value || null;
    if (!title || !day) return;
    ui.evAdd = false;
    return act(() => db.add("events", { title, day, at, created_by: me }));
  }
  if (f.dataset.m) {
    const title = f.t.value.trim(), amount = Math.round(parseFloat(f.a.value) * 100) / 100;
    if (!title || !(amount > 0)) return;
    ui.adding = null;
    return act(() => db.add("finance", { kind: f.dataset.m, title, amount, tag: f.g.value.trim() || null, created_by: me }));
  }
  const owner = f.dataset.a;
  if (!owner) return;
  const input = f.querySelector("input"), title = input.value.trim();
  if (!title) return;
  input.value = "";
  act(() => db.add("tasks", { owner, title, status: 0, due: plusDays(7), created_by: me, tag: ui.tag || null }))
    .then(() => document.querySelector(`[data-a="${CSS.escape(owner)}"] input`)?.focus());
});

document.addEventListener("change", e => {
  const el = e.target;
  if (el.id === "month") { ui.month = el.value; return renderMoney(); }
  if (el.id === "fup") return uploadFiles([...el.files]);
  if (el.dataset.e) {
    const t = findTask(el.dataset.e), title = el.value.trim();
    if (!t) return;
    if (!title) { el.value = t.title; return; }
    t.title = title;
    act(() => db.update("tasks", t.id, { title }));
  } else if (el.dataset.d) {
    const t = findTask(el.dataset.d);
    if (!t) return;
    t.due = el.value || null;
    act(() => db.update("tasks", t.id, { due: t.due }));
  }
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") { closeSheet(); closeMenu(); }
  if (e.key === "Enter" && e.target.id === "clnew") { e.preventDefault(); addCheck(); }
});

/* ---------- sign in / out ---------- */
async function login() {
  const code = $("code").value.trim().toLowerCase();
  const u = USERS.find(x => x.name === picked);
  $("loginErr").hidden = true;
  if (!code || !u) return;
  const { error } = await sb.auth.signInWithPassword({ email: u.email, password: "pelo-team:" + code });
  if (error) { $("loginErr").textContent = "הקוד לא נכון. נסו שוב."; $("loginErr").hidden = false; return; }
  signedIn(u.name);
}
async function logout() {
  if (!DEMO) await sb.auth.signOut();
  ls.del("pelo-demo-me");
  location.reload();
}

let started = false;
async function signedIn(name) {
  me = name;
  if (DEMO) ls.set("pelo-demo-me", name);
  show("board");
  render();
  if (started) return;
  started = true;
  await act(() => db.load());
  db.subscribe();
  pushState().catch(() => {});
  setInterval(() => { if (!document.hidden) renderFeed(); }, 60000);
}

async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (DEMO) { const n = ls.get("pelo-demo-me", null); return n ? signedIn(n) : renderWho(); }
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data: s } = await sb.auth.getSession();
  const u = s.session && USERS.find(x => x.email === s.session.user.email);
  if (u) return signedIn(u.name);
  if (s.session) await sb.auth.signOut();   // an old shared-team login
  renderWho();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && started && !DEMO) act(() => db.load()); });
boot();
})();
