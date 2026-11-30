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
ui.view = ui.view || "list"; ui.tag = null; ui.adding = null; ui.evAdd = false; ui.feedAll = false; ui.mOff = 0; ui.day = null;
let me = null;            // the signed-in partner's name
let picked = null;        // name chosen on the "who" screen, before the code
const data = { tasks: [], finance: [], events: [], activity: [], comments: [], templates: [] };
const saveUi = () => ls.set("pelo-ui", { f: ui.f, closed: ui.closed, view: ui.view });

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
      sb.from("events").select("*").gte("day", plusDays(-62)).order("day").order("at", { nullsFirst: true }),
      sb.from("activity").select("*").order("id", { ascending: false }).limit(30),
      sb.from("comments").select("*").order("created_at"),
      sb.from("templates").select("*").order("name")
    ]);
    const err = r.find(x => x.error);
    if (err) throw err.error;
    [data.tasks, data.finance, data.events, data.activity, data.comments, data.templates] = r.map(x => x.data);
  },
  async add(table, row) {
    if (DEMO) {
      row = { ...row, id: local.id(), created_at: new Date().toISOString() };
      NEWEST_FIRST[table] ? data[table].unshift(row) : data[table].push(row);
      if (table === "tasks") local.log(row.owner === me ? "הוסיף משימה לעצמו: " + row.title : "הוסיף משימה ל" + row.owner + ": " + row.title);
      if (table === "finance") local.log((row.kind === "in" ? "רשם הכנסה: " : "רשם הוצאה: ") + row.title);
      if (table === "events") local.log("הוסיף ליומן: " + row.title);
      if (table === "comments") local.log("הגיב על: " + (findTask(row.task_id) || {}).title);
      return local.persist();
    }
    const { data: d, error } = await sb.from(table).insert(row).select().single();
    if (error) throw error;
    upsert(table, d);
  },
  async update(table, id, patch) {
    if (DEMO) {
      const t = data[table].find(x => x.id === id) || {};
      if (table === "tasks" && "status" in patch && (patch.status === 2) !== !!t.done_at) {
        if (patch.status === 2) {
          local.log("סיים: " + t.title); patch.done_at = new Date().toISOString();
          if (t.repeat) {
            const d = new Date((t.due || today()) + "T00:00");
            t.repeat === "week" ? d.setDate(d.getDate() + 7) : d.setMonth(d.getMonth() + 1);
            data.tasks.push({ ...t, id: local.id(), status: 0, due: iso(d), done_at: null, minutes: 0, timer_start: null, created_at: new Date().toISOString(), checklist: (t.checklist || []).map(c => ({ ...c, done: false })) });
          }
        } else patch.done_at = null;
      }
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
        if (sheetTask) { sheetTask = findTask(sheetTask.id) || sheetTask; renderChecklist(); renderTimer(); renderComments(); }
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
const APP_PARTS = ["tabs", "wa", "me", "cal", "tagbar", "viewbar", "feed", "money"];
function show(screen) {
  for (const id of ["who", "login", "board"]) $(id).hidden = id !== screen;
  const inApp = screen === "board";
  for (const id of APP_PARTS) $(id).hidden = !inApp;
  $("demo").hidden = !DEMO || !inApp;
  if (!inApp) pushHide();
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
  renderViewbar();
  ({ list: renderBoard, kanban: renderKanban, month: renderMonthView, dash: renderDash })[ui.view]();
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

const ARCH_MS = 7 * 864e5;
const archived = t => t.status === 2 && t.done_at && Date.now() - new Date(t.done_at) > ARCH_MS;
const visible = t => (!ui.tag || t.tag === ui.tag) && (ui.f === "archive" ? archived(t) : ui.f === "open" ? t.status !== 2 : !archived(t));
const byPriority = (a, b) => (a.status === 2) - (b.status === 2) || (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || a.status - b.status || String(a.due || "9").localeCompare(String(b.due || "9"));
const hm = m => Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0");
const liveMin = t => (t.minutes || 0) + (t.timer_start ? Math.floor((Date.now() - new Date(t.timer_start)) / 6e4) : 0);
const ncom = t => data.comments.filter(c => c.task_id === t.id).length;
function meta(t) {
  const bits = [
    t.urgent ? `<span class="urg">דחוף</span>` : "",
    t.tag ? `<span class="tag">${esc(t.tag)}</span>` : "",
    t.repeat ? `<span class="cnt">🔁 ${t.repeat === "week" ? "שבועי" : "חודשי"}</span>` : "",
    progress(t) ? `<span class="cnt">☑ ${progress(t)}</span>` : "",
    (t.files || []).length ? `<span class="cnt">📎 ${t.files.length}</span>` : "",
    ncom(t) ? `<span class="cnt">💬 ${ncom(t)}</span>` : "",
    t.timer_start ? `<span class="cnt run">⏱ פועל</span>` : t.minutes ? `<span class="cnt">⏱ ${hm(t.minutes)}</span>` : "",
    t.notes ? `<span class="nprev">${esc(t.notes.split("\n")[0].slice(0, 60))}</span>` : ""
  ].join("");
  return bits ? `<div class="tmeta">${bits}</div>` : "";
}
function renderViewbar() {
  const V = [["list", "רשימה"], ["kanban", "קנבן"], ["month", "חודש"], ["dash", "דשבורד"]];
  $("viewbar").innerHTML = `<div class="seg">${V.map(([k, l]) => `<button class="${ui.view === k ? "on" : ""}" data-view="${k}">${l}</button>`).join("")}</div>
    <button class="tplbtn" data-tpl>תבניות</button>`;
  const c = ui.tag && clientCard(ui.tag);
  $("client").innerHTML = c || ""; $("client").hidden = !c;
}
function clientCard(tag) {
  const ts = data.tasks.filter(t => t.tag === tag);
  const fin = data.finance.filter(f => f.tag === tag);
  const inc = fin.filter(f => f.kind === "in").reduce((s, f) => s + Number(f.amount), 0);
  const out = fin.filter(f => f.kind === "out").reduce((s, f) => s + Number(f.amount), 0);
  const mins = ts.reduce((s, t) => s + liveMin(t), 0);
  const open = ts.filter(t => t.status !== 2).length, lateN = ts.filter(late).length;
  return `<h2>${esc(tag)}</h2><div class="kpis">
    <div><b>${open}</b><span>פתוחות</span></div>
    <div><b>${ts.length - open}</b><span>בוצעו</span></div>
    <div class="${lateN ? "bad" : ""}"><b>${lateN}</b><span>באיחור</span></div>
    <div><b>${money(inc)}</b><span>הכנסות</span></div>
    ${out ? `<div><b>${money(out)}</b><span>הוצאות</span></div>` : ""}
    <div><b>${hm(mins)}</b><span>שעות עבודה</span></div></div>`;
}

function renderBoard() {
  const order = [...USERS.filter(u => u.name === me), ...USERS.filter(u => u.name !== me)];
  $("board").innerHTML = order.map(({ name: p, color: c }) => {
    const mine = data.tasks.filter(t => t.owner === p && (!ui.tag || t.tag === ui.tag));
    const shown = mine.filter(visible).sort(byPriority);
    const open = mine.filter(t => t.status !== 2).length;
    return `<section class="grp ${ui.closed[p] ? "closed" : ""}" style="--c:${c}">
      <button class="gh" data-g="${esc(p)}"><i>▾</i>${av(p, "gav")}<h2>${esc(p)}${p === me ? ' <small>(אני)</small>' : ""}</h2><span>${open} פתוחות</span></button>
      <div class="box">
        <div class="r h"><div>משימה</div><div>סטטוס</div><div style="justify-content:center">עד</div></div>
        ${shown.length ? "" : `<div class="empty">${ui.f === "archive" ? "אין משימות בארכיון" : mine.length ? "הכל בוצע" : "אין משימות"}</div>`}
        ${shown.map(t => `<div class="r ${t.status === 2 ? "done" : ""} ${t.urgent ? "hot" : ""}">
          <div class="tt"><div class="tcol"><input value="${esc(t.title)}" data-e="${esc(t.id)}" aria-label="משימה" maxlength="300">
            ${meta(t)}</div>
            <button class="more ${t.notes || (t.checklist || []).length || (t.files || []).length || ncom(t) ? "has" : ""}" data-open="${esc(t.id)}" aria-label="פרטים, תגית והערה">⋯</button></div>
          <div class="st"><button data-s="${esc(t.id)}" style="background:${ST[t.status][1]};color:${ST[t.status][2]}">${ST[t.status][0]}</button></div>
          <div class="dt ${late(t) ? "late" : ""}">${when(t.due)}<input type="date" data-d="${esc(t.id)}" value="${esc(t.due || "")}" aria-label="תאריך יעד"></div>
        </div>`).join("")}
        <form class="add" data-a="${esc(p)}"><input placeholder="+ משימה חדשה ל${esc(p === me ? "עצמי" : p)}${ui.tag ? " (" + esc(ui.tag) + ")" : ""}" aria-label="משימה חדשה ל${esc(p)}" maxlength="300" enterkeyhint="send"><button>הוסף</button></form>
      </div></section>`;
  }).join("");
}

function renderKanban() {
  const ts = data.tasks.filter(t => (!ui.tag || t.tag === ui.tag) && !archived(t)).sort(byPriority);
  $("board").innerHTML = `<div class="kan">${ST.map((st, i) => {
    const col = ts.filter(t => t.status === i);
    return `<div class="kcol" data-drop="${i}"><div class="kh" style="--k:${st[1]}"><b>${st[0]}</b><span>${col.length}</span></div>
      ${col.map(t => `<div class="kc ${t.urgent ? "hot" : ""} ${late(t) ? "lt" : ""}" draggable="true" data-drag="${esc(t.id)}" data-open="${esc(t.id)}">
        <p>${esc(t.title)}</p>${meta(t)}
        <div class="kf">${av(t.owner, "fav")}<span class="${late(t) ? "late" : ""}">${when(t.due)}</span></div></div>`).join("") || `<div class="kempty">גוררים לכאן</div>`}
    </div>`;
  }).join("")}</div><p class="note">במחשב גוררים בין עמודות. בטלפון לוחצים על כרטיס ומשנים סטטוס.</p>`;
}
function renderMonthView() {
  const base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + ui.mOff);
  const y = base.getFullYear(), m = base.getMonth(), first = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate();
  const key = d => iso(new Date(y, m, d));
  const ts = data.tasks.filter(t => t.due && (!ui.tag || t.tag === ui.tag) && !archived(t));
  const cells = [];
  for (let i = 0; i < first; i++) cells.push(`<div class="mc empty"></div>`);
  for (let d = 1; d <= n; d++) {
    const k = key(d), dt = ts.filter(t => t.due === k), de = data.events.filter(e => e.day === k);
    cells.push(`<button class="mc ${k === today() ? "today" : ""} ${ui.day === k ? "sel" : ""}" data-day="${k}"><b>${d}</b>
      <div class="dots">${de.map(() => `<i class="evdot"></i>`).join("")}${dt.slice(0, 6).map(t => `<i style="--c:${userOf(t.owner).color || "#888"}" class="${t.status === 2 ? "dn" : ""}"></i>`).join("")}</div></button>`);
  }
  const sel = ui.day && ui.day.startsWith(`${y}-${String(m + 1).padStart(2, "0")}`) ? ui.day : null;
  const list = sel ? [...data.events.filter(e => e.day === sel).map(e => `<div class="dl ev1"><span>📅</span><p>${esc(e.title)}${e.at ? " · " + esc(e.at.slice(0, 5)) : ""}</p></div>`),
    ...ts.filter(t => t.due === sel).map(t => `<button class="dl" data-open="${esc(t.id)}">${av(t.owner, "fav")}<p class="${t.status === 2 ? "dn" : ""}">${t.urgent ? "🔥 " : ""}${esc(t.title)}</p><span class="pill" style="background:${ST[t.status][1]};color:${ST[t.status][2]}">${ST[t.status][0]}</span></button>`)] : [];
  $("board").innerHTML = `<div class="mv"><div class="mvh"><button data-moff="-1" aria-label="חודש קודם">›</button><h2>${MONTHS[m]} ${y}</h2><button data-moff="1" aria-label="חודש הבא">‹</button></div>
    <div class="mgridc">${DAYS.map(d => `<span class="wd">${d}</span>`).join("")}${cells.join("")}</div>
    ${sel ? `<div class="dlist"><h3>${when(sel)}</h3>${list.join("") || `<p class="smeta">אין כלום ביום הזה.</p>`}</div>` : `<p class="note">לוחצים על יום כדי לראות מה בו. זהב = אירוע ביומן.</p>`}</div>`;
}
function renderDash() {
  const mStart = ym(new Date());
  const cards = USERS.map(u => {
    const ts = data.tasks.filter(t => t.owner === u.name);
    const doneM = ts.filter(t => t.status === 2 && t.done_at && ym(t.done_at) === mStart).length;
    return `<div class="dc" style="--c:${u.color}">${av(u.name, "gav")}<h3>${esc(u.name)}</h3>
      <div class="kpis sm"><div><b>${ts.filter(t => t.status !== 2).length}</b><span>פתוחות</span></div><div class="${ts.filter(late).length ? "bad" : ""}"><b>${ts.filter(late).length}</b><span>באיחור</span></div><div><b>${doneM}</b><span>בוצעו החודש</span></div></div></div>`;
  }).join("");
  const months = []; for (let i = 5; i >= 0; i--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); months.push(ym(d)); }
  const sums = months.map(k => { const f = data.finance.filter(x => ym(x.created_at) === k); return [k, f.filter(x => x.kind === "in").reduce((s, x) => s + +x.amount, 0), f.filter(x => x.kind === "out").reduce((s, x) => s + +x.amount, 0)]; });
  const max = Math.max(1, ...sums.flatMap(x => [x[1], x[2]]));
  const tags = {}; for (const t of data.tasks) if (t.tag) tags[t.tag] = (tags[t.tag] || 0) + liveMin(t);
  const tagRows = Object.entries(tags).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  $("board").innerHTML = `<div class="dash"><div class="dcs">${cards}</div>
    <div class="dbox"><h3>הכנסות מול הוצאות, חצי שנה</h3><div class="bars">${sums.map(([k, a, b]) => `<div class="bcol"><div class="bb"><i class="bi" style="height:${a / max * 100}%" title="${money(a)}"></i><i class="bo" style="height:${b / max * 100}%" title="${money(b)}"></i></div><span>${MONTHS[+k.slice(5) - 1].slice(0, 3)}</span></div>`).join("")}</div>
    <div class="leg"><span><i class="bi"></i>הכנסות</span><span><i class="bo"></i>הוצאות</span></div></div>
    ${tagRows.length ? `<div class="dbox"><h3>שעות עבודה לפי לקוח</h3>${tagRows.map(([k, v]) => `<div class="bt"><span>${esc(k)}</span><i style="--w:${Math.max(4, Math.round(v / tagRows[0][1] * 100))}%"></i><b>${hm(v)}</b></div>`).join("")}</div>` : ""}</div>`;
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
    <div class="sst" id="sst"></div>
    <div class="srow"><label class="tog"><input type="checkbox" name="urgent" ${t.urgent ? "checked" : ""}> 🔥 דחוף</label>
      <select name="repeat" aria-label="חזרה"><option value="">לא חוזרת</option><option value="week" ${t.repeat === "week" ? "selected" : ""}>🔁 כל שבוע</option><option value="month" ${t.repeat === "month" ? "selected" : ""}>🔁 כל חודש</option></select></div>
    <div class="sec"><span class="lbl">שעון עבודה</span><div class="timer" id="stimer"></div></div>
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
    <div class="sec"><span class="lbl">תגובות</span><div id="scom"></div>
      <div class="cladd"><input id="comnew" placeholder="כתיבת תגובה... (@ישי מתייג)" maxlength="2000" enterkeyhint="send" aria-label="תגובה"><button type="button" data-comadd>שליחה</button></div>
      <div class="ats">${USERS.filter(u => u.name !== me).map(u => `<button type="button" data-at="${esc(u.name)}">@${esc(u.name)}</button>`).join("")}</div></div>
    <p class="smeta">נוצרה ע״י ${esc(t.created_by || "—")}${t.repeat ? " · כשמסמנים בוצע, נוצרת אוטומטית הבאה בתור" : ""}</p>
    <div class="sbtn"><button class="big">שמירה</button><button type="button" class="ghost" data-close>ביטול</button></div>
  </form>`;
  s.hidden = false;
  renderChecklist(); renderFiles(); renderTimer(); renderComments(); renderSheetStatus();
}
function renderSheetStatus() {
  const t = sheetTask; if (!t || !$("sst")) return;
  $("sst").innerHTML = ST.map((st, i) => `<button type="button" data-sst="${i}" class="${t.status === i ? "on" : ""}" style="--k:${st[1]};--kt:${st[2]}">${st[0]}</button>`).join("");
}
function renderTimer() {
  const t = sheetTask; if (!t || !$("stimer")) return;
  const run = !!t.timer_start;
  $("stimer").innerHTML = `<b>${hm(liveMin(t))}</b>${run ? `<span class="smeta">רץ אצל ${esc(t.timer_by || "")}</span>` : ""}
    <button type="button" class="${run ? "stop" : "go"}" data-timer>${run ? "⏹ עצירה" : "▶ התחלה"}</button>
    <button type="button" class="ghost sm" data-addmin="15">+15 דק׳</button>`;
}
function renderComments() {
  const t = sheetTask; if (!t || !$("scom")) return;
  const cs = data.comments.filter(c => c.task_id === t.id);
  $("scom").innerHTML = cs.map(c => `<div class="cm ${c.who === me ? "mine" : ""}">${av(c.who, "fav")}<div><p>${esc(c.text).replace(/@(\S+)/g, '<b class="at">@$1</b>')}</p><time>${esc(c.who)} · ${esc(ago(c.created_at))}</time></div></div>`).join("");
}
function toggleTimer() {
  const t = sheetTask; if (!t) return;
  const patch = t.timer_start ? { minutes: liveMin(t), timer_start: null, timer_by: null } : { timer_start: new Date().toISOString(), timer_by: me };
  Object.assign(t, patch); renderTimer();
  act(() => db.update("tasks", t.id, patch));
}
function addComment() {
  const inp = $("comnew"), text = inp.value.trim();
  if (!text || !sheetTask) return;
  inp.value = "";
  act(() => db.add("comments", { task_id: sheetTask.id, who: me, text })).then(renderComments);
}

/* ---------- templates ---------- */
function openTemplates() {
  const s = $("sheet");
  sheetTask = null;
  s.innerHTML = `<div class="sbox">
    <h3>תבניות</h3>
    <p class="smeta">לחיצה אחת פותחת סט משימות קבוע. אפשר לבחור לקוח, והתאריכים נספרים מהיום.</p>
    ${data.templates.length ? data.templates.map(tp => `<div class="tp"><div><b>${esc(tp.name)}</b><span class="smeta">${(tp.items || []).length} משימות</span></div>
      <button type="button" class="go" data-tplrun="${esc(tp.id)}">הפעלה</button><button type="button" class="x" data-tplx="${esc(tp.id)}" aria-label="מחיקת תבנית">×</button></div>`).join("") : `<p class="smeta">עוד אין תבניות.</p>`}
    <label>לקוח לתבנית שמפעילים (לא חובה)<input id="tpltag" list="taglist2" maxlength="40" value="${esc(ui.tag || "")}"><datalist id="taglist2">${tagOptions().map(x => `<option value="${esc(x)}">`).join("")}</datalist></label>
    <form id="tplform" class="sec"><span class="lbl">תבנית חדשה</span>
      <input name="n" placeholder="שם, למשל: לקוח ליווי חדש" maxlength="80" required>
      <textarea name="i" rows="5" required placeholder="שורה לכל משימה: אחראי: משימה +ימים&#10;שחר: שיחת פתיחה +1&#10;ישי: הצעת מחיר +3&#10;גל: צילום +10"></textarea>
      <button class="big">שמירת תבנית</button></form>
    <button type="button" class="ghost" data-close>סגירה</button></div>`;
  s.hidden = false;
}
function parseTemplate(txt) {
  return txt.split("\n").map(l => l.trim()).filter(Boolean).map(l => {
    let owner = me, title = l, days = 7;
    const m = l.match(/^([^:]{1,10}):\s*(.+)$/);
    if (m && USERS.some(u => u.name === m[1].trim())) { owner = m[1].trim(); title = m[2]; }
    const d = title.match(/\s\+(\d{1,3})$/);
    if (d) { days = +d[1]; title = title.slice(0, d.index); }
    return { owner, title: title.trim().slice(0, 300), days };
  }).filter(x => x.title);
}
async function runTemplate(id) {
  const tp = data.templates.find(x => x.id === id); if (!tp) return;
  const tag = ($("tpltag")?.value || "").trim() || null;
  closeSheet();
  await act(async () => { for (const it of tp.items || []) await db.add("tasks", { owner: it.owner, title: it.title, status: 0, due: plusDays(it.days), created_by: me, tag }); });
  if (tag) { ui.tag = tag; render(); }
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
let popLater = (() => { try { return localStorage.getItem("pelo-pop-seen") === "1"; } catch { return false; } })();
const pushMsg = (html, btn) => {
  const bar = $("pushbar"), pop = $("pushpop");
  const body = `<span>${html}</span>` + (btn ? `<button id="pushOn">${btn}</button>` : "");
  if (!popLater) {
    pop.innerHTML = `<div class="pp"><div class="ppi">🔔</div><h2>להפעיל התראות</h2><div class="ppb">${body}</div><button class="link" id="popLater">אחר כך</button></div>`;
    pop.hidden = false; bar.hidden = true;
  } else { pop.hidden = true; bar.innerHTML = body; bar.hidden = false; }
};
const pushHide = () => { $("pushbar").hidden = true; $("pushpop").hidden = true; };
const DENIED = isIOS
  ? `🔕 ההתראות חסומות. פותחים <b>הגדרות ← התראות ← PELO BOARD</b> ומדליקים, ואז חוזרים לאפליקציה.`
  : `🔕 ההתראות חסומות בדפדפן. לוחצים על המנעול ליד הכתובת ← הרשאות ← התראות ← לאפשר, ואז מרעננים.`;
async function pushState() {
  const bar = $("pushbar");
  if (DEMO || !me) { pushHide(); return; }
  if (isIOS && !standalone) {
    pushMsg(`באייפון זה עובד רק מהאייקון במסך הבית:<ol><li>לוחצים על כפתור השיתוף למטה (ריבוע עם חץ)</li><li>"הוסף למסך הבית"</li><li>סוגרים את ספארי ופותחים את <b>PELO BOARD</b> מהאייקון</li><li>לוחצים "הפעלת התראות"</li></ol>`);
    return;
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    pushMsg(isIOS ? "צריך iOS 16.4 ומעלה כדי לקבל התראות. מעדכנים את האייפון ומנסים שוב." : "הדפדפן הזה לא תומך בהתראות. עדיף לפתוח בכרום.");
    return;
  }
  if (Notification.permission === "denied") { pushMsg(DENIED); return; }
  const reg = await swReady();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub && Notification.permission === "granted") {
    const err = await saveSub(sub);
    if (!err) { pushHide(); return; }
  }
  pushMsg("בלי זה לא תדע כשנותנים לך משימה או מגיבים לך. לחיצה אחת ואישור.", "הפעלת התראות");
}
function swReady() {
  return Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 8000))]);
}
async function saveSub(sub) {
  const j = sub.toJSON();
  const { error } = await sb.from("push_subs").upsert({ endpoint: j.endpoint, person: me, p256dh: j.keys.p256dh, auth: j.keys.auth });
  if (error) console.error(error);
  return error;
}
async function enablePush() {
  const btn = $("pushOn"); if (btn) { btn.disabled = true; btn.textContent = "רגע..."; }
  try {
    const perm = await Notification.requestPermission();
    if (perm === "denied") { pushMsg(DENIED); return; }
    if (perm !== "granted") { pushMsg("לא אישרת את ההתראות. אפשר לנסות שוב.", "הפעלת התראות"); return; }
    let reg = await swReady();
    if (!reg) { await navigator.serviceWorker.register("sw.js"); reg = await swReady(); }
    if (!reg) throw new Error("service worker לא עלה");
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CFG.VAPID_PUBLIC) });
    const err = await saveSub(sub);
    if (err) throw new Error("שמירה נכשלה: " + (err.message || err.code));
    pushMsg("התראות הופעלו ✓ מעכשיו תקבל התראה כשנותנים לך משימה.");
    setTimeout(pushHide, 2500);
  } catch (e) {
    console.error(e);
    pushMsg(`לא הצלחתי להפעיל התראות <small>(${esc(String(e && e.message || e))})</small>. באייפון: למחוק את האייקון, להוסיף שוב למסך הבית ולנסות מהאייקון.`, "לנסות שוב");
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
  else if (q("#popLater") || e.target.id === "pushpop") { popLater = true; try { localStorage.setItem("pelo-pop-seen", "1"); } catch {} pushState().catch(() => {}); }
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
  else if (el = q("[data-view]")) { ui.view = el.dataset.view; saveUi(); render(); }
  else if (q("[data-tpl]")) openTemplates();
  else if (el = q("[data-tplrun]")) runTemplate(el.dataset.tplrun);
  else if (el = q("[data-tplx]")) twoTap(el, "מחק?", () => { act(() => db.remove("templates", el.dataset.tplx)).then(openTemplates); });
  else if (el = q("[data-moff]")) { ui.mOff += +el.dataset.moff; ui.day = null; render(); }
  else if (el = q("[data-day]")) { ui.day = ui.day === el.dataset.day ? null : el.dataset.day; render(); }
  else if (el = q("[data-sst]")) { const t = sheetTask; t.status = +el.dataset.sst; renderSheetStatus(); act(() => db.update("tasks", t.id, { status: t.status })); }
  else if (q("[data-timer]")) toggleTimer();
  else if (el = q("[data-addmin]")) { const t = sheetTask; t.minutes = (t.minutes || 0) + 15; renderTimer(); act(() => db.update("tasks", t.id, { minutes: t.minutes })); }
  else if (q("[data-comadd]")) addComment();
  else if (el = q("[data-at]")) { const i = $("comnew"); i.value = (i.value ? i.value.trimEnd() + " " : "") + "@" + el.dataset.at + " "; i.focus(); }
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
    const patch = { tag: f.tag.value.trim() || null, notes: f.notes.value.trim() || null, owner: f.owner.value, urgent: f.urgent.checked, repeat: f.repeat.value || null };
    Object.assign(t, patch);
    closeSheet();
    return act(() => db.update("tasks", t.id, patch));
  }
  if (f.id === "tplform") {
    const items = parseTemplate(f.i.value), name = f.n.value.trim();
    if (!name || !items.length) return;
    return act(() => db.add("templates", { name, items, created_by: me })).then(openTemplates);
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
  if (e.key === "Enter" && e.target.id === "comnew") { e.preventDefault(); addComment(); }
});

let dragId = null;
document.addEventListener("dragstart", e => { const c = e.target.closest?.("[data-drag]"); if (c) { dragId = c.dataset.drag; e.dataTransfer.effectAllowed = "move"; } });
document.addEventListener("dragover", e => { if (dragId && e.target.closest?.("[data-drop]")) { e.preventDefault(); } });
document.addEventListener("drop", e => {
  const col = e.target.closest?.("[data-drop]"); if (!col || !dragId) return;
  e.preventDefault();
  const t = findTask(dragId); dragId = null;
  if (t && t.status !== +col.dataset.drop) { t.status = +col.dataset.drop; act(() => db.update("tasks", t.id, { status: t.status })); }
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
  setInterval(() => { if (!document.hidden) { renderFeed(); renderTimer(); } }, 30000);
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
