(() => {
"use strict";
const CFG = window.PELO_CONFIG || {};
const COLORS = ["#F5F3EF", "#F8A720", "#9fc6e8", "#c9a7f0", "#8fd6a8"];
const USERS = (CFG.USERS || []).map((u, i) => ({ ...u, color: COLORS[i % COLORS.length] }));
const ST = [["חדש", "var(--new)", "#fff"], ["בעבודה", "var(--work)", "#141414"], ["בוצע", "var(--done)", "#fff"]];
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
const when = d => {
  if (!d) return "—";
  const x = Math.round((new Date(d + "T00:00") - new Date(today() + "T00:00")) / 864e5);
  if (x === 0) return "היום";
  if (x === 1) return "מחר";
  if (x === -1) return "אתמול";
  const z = new Date(d + "T00:00");
  return z.getDate() + "." + (z.getMonth() + 1);
};
const userOf = n => USERS.find(u => u.name === n) || {};
const av = (n, cls = "av") => { const u = userOf(n); return u.photo ? `<img class="${cls}" src="${esc(u.photo)}" alt="">` : `<span class="${cls} ph">${esc((n || "?")[0])}</span>`; };
const money = n => "₪" + Number(n || 0).toLocaleString("he-IL", { maximumFractionDigits: 2 });

let ui = ls.get("pelo-ui", { f: "open", closed: {} });
let me = null;            // the signed-in partner's name
let picked = null;        // name chosen on the "who" screen, before the code
let tasks = [], fin = [];
const saveUi = () => ls.set("pelo-ui", ui);

/* ---------- data layer: Supabase, or the browser in demo mode ---------- */
let sb = null;
const local = {
  load() { tasks = ls.get("pelo-demo-tasks", []); fin = ls.get("pelo-demo-fin", []); },
  persist() { ls.set("pelo-demo-tasks", tasks); ls.set("pelo-demo-fin", fin); },
  id() { return "d" + Date.now() + Math.random().toString(36).slice(2, 6); }
};
const db = {
  async load() {
    if (DEMO) return local.load();
    const [a, b] = await Promise.all([
      sb.from("tasks").select("*").order("created_at"),
      sb.from("finance").select("*").order("created_at", { ascending: false })
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
    tasks = a.data; fin = b.data;
  },
  async add(table, row) {
    if (DEMO) { (table === "tasks" ? tasks : fin)[table === "tasks" ? "push" : "unshift"]({ ...row, id: local.id(), created_at: new Date().toISOString() }); return local.persist(); }
    const { data, error } = await sb.from(table).insert(row).select().single();
    if (error) throw error;
    upsert(table, data);
  },
  async update(table, id, patch) {
    if (DEMO) { Object.assign(list(table).find(t => t.id === id) || {}, patch); return local.persist(); }
    const { error } = await sb.from(table).update(patch).eq("id", id);
    if (error) throw error;
  },
  async remove(table, id) {
    if (DEMO) { setList(table, list(table).filter(t => t.id !== id)); return local.persist(); }
    const { error } = await sb.from(table).delete().eq("id", id);
    if (error) throw error;
    setList(table, list(table).filter(t => t.id !== id));
  },
  subscribe() {
    if (DEMO) return;
    for (const table of ["tasks", "finance"]) {
      sb.channel(table).on("postgres_changes", { event: "*", schema: "public", table }, p => {
        if (p.eventType === "DELETE") setList(table, list(table).filter(t => t.id !== p.old.id));
        else upsert(table, p.new);
        render();
      }).subscribe();
    }
  }
};
const list = t => t === "tasks" ? tasks : fin;
const setList = (t, v) => { if (t === "tasks") tasks = v; else fin = v; };
function upsert(table, row) {
  const arr = list(table), i = arr.findIndex(t => t.id === row.id);
  if (i < 0) { if (table === "tasks") arr.push(row); else arr.unshift(row); } else arr[i] = row;
}
async function act(fn) {
  try { await fn(); $("sync").hidden = true; }
  catch (e) { console.error(e); $("sync").textContent = "לא הצלחתי לשמור. בדקו חיבור לאינטרנט ונסו שוב."; $("sync").hidden = false; }
  render();
}

/* ---------- screens ---------- */
function show(screen) {
  for (const id of ["who", "login", "board"]) $(id).hidden = id !== screen;
  const inApp = screen === "board";
  $("tabs").hidden = $("me").hidden = $("money").hidden = !inApp;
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
  const order = [...USERS.filter(u => u.name === me), ...USERS.filter(u => u.name !== me)];
  $("board").innerHTML = order.map(({ name: p, color: c }) => {
    const mine = tasks.filter(t => t.owner === p);
    const shown = mine.filter(t => ui.f === "all" || t.status !== 2)
      .sort((a, b) => a.status - b.status || String(a.due || "9").localeCompare(String(b.due || "9")));
    const open = mine.filter(t => t.status !== 2).length;
    return `<section class="grp ${ui.closed[p] ? "closed" : ""}" style="--c:${c}">
      <button class="gh" data-g="${esc(p)}"><i>▾</i>${av(p, "gav")}<h2>${esc(p)}${p === me ? ' <small>(אני)</small>' : ""}</h2><span>${open} פתוחות</span></button>
      <div class="box">
        <div class="r h"><div>משימה</div><div>סטטוס</div><div style="justify-content:center">עד</div></div>
        ${shown.length ? "" : `<div class="empty">${mine.length ? "הכל בוצע" : "אין משימות"}</div>`}
        ${shown.map(t => `<div class="r ${t.status === 2 ? "done" : ""}">
          <div class="tt"><input value="${esc(t.title)}" data-e="${esc(t.id)}" aria-label="משימה" maxlength="300"></div>
          <div class="st"><button data-s="${esc(t.id)}" style="background:${ST[t.status][1]};color:${ST[t.status][2]}">${ST[t.status][0]}</button></div>
          <div class="dt ${late(t) ? "late" : ""}">${when(t.due)}<input type="date" data-d="${esc(t.id)}" value="${esc(t.due || "")}" aria-label="תאריך יעד"></div>
        </div>`).join("")}
        <form class="add" data-a="${esc(p)}"><input placeholder="+ משימה חדשה ל${esc(p === me ? "עצמי" : p)}" aria-label="משימה חדשה ל${esc(p)}" maxlength="300" enterkeyhint="send"><button>הוסף</button></form>
      </div></section>`;
  }).join("");
  renderMoney();
}

function renderMoney() {
  const col = (kind, label) => {
    const rows = fin.filter(f => f.kind === kind);
    const total = rows.reduce((s, f) => s + Number(f.amount), 0);
    return `<div class="mcol ${kind}">
      <div class="mh"><h3>${label}</h3><b>${money(total)}</b><button class="plus" data-plus="${kind}" aria-label="הוספת ${label}">+</button></div>
      <form class="madd" data-m="${kind}" ${ui.adding === kind ? "" : "hidden"}>
        <input name="t" placeholder="על מה" maxlength="200" aria-label="על מה" required>
        <input name="a" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="סכום" aria-label="סכום" required>
        <button>שמירה</button>
      </form>
      <div class="mlist">${rows.length ? rows.map(f => `<div class="mrow"><span class="mt">${esc(f.title)}<small>${esc(f.created_by || "")} · ${esc(new Date(f.created_at).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" }))}</small></span><span class="ma">${money(f.amount)}</span><button class="x" data-fx="${esc(f.id)}" aria-label="מחיקה">×</button></div>`).join("") : `<div class="mempty">עדיין אין ${label}</div>`}</div>
    </div>`;
  };
  const tin = fin.filter(f => f.kind === "in").reduce((s, f) => s + Number(f.amount), 0);
  const tout = fin.filter(f => f.kind === "out").reduce((s, f) => s + Number(f.amount), 0);
  $("money").innerHTML = `<div class="mtop"><h2>הכנסות והוצאות</h2><span class="net ${tin - tout < 0 ? "neg" : ""}">מאזן: ${money(tin - tout)}</span></div>
    <div class="mgrid">${col("in", "הכנסות")}${col("out", "הוצאות")}</div>`;
  if (ui.adding) document.querySelector(`[data-m="${ui.adding}"] input`)?.focus();
}

/* ---------- push notifications ---------- */
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const b64 = s => { const p = "=".repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function pushState() {
  const bar = $("pushbar");
  if (DEMO || !me) { bar.hidden = true; return; }
  if (isIOS && !standalone) {
    bar.innerHTML = `כדי לקבל התראות באייפון: <b>שיתוף ← הוסף למסך הבית</b>, ואז לפתוח את האפליקציה משם.`;
    bar.hidden = ls.get("pelo-pushbar-x", false); return;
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

document.addEventListener("click", e => {
  const q = s => e.target.closest(s);
  let el;
  if (!q("#menu")) closeMenu();
  if (el = q("[data-pick]")) { picked = el.dataset.pick; DEMO ? signedIn(picked) : renderLogin(); }
  else if (q("#back")) renderWho();
  else if (el = q("#me")) {
    if (el.dataset.sure) logout();
    else { el.dataset.sure = "1"; el.textContent = "יציאה?"; el.classList.add("wide"); setTimeout(() => { delete el.dataset.sure; el.classList.remove("wide"); render(); }, 3000); }
  }
  else if (q("#pushOn")) enablePush();
  else if (el = q("[data-f]")) { ui.f = el.dataset.f; saveUi(); render(); }
  else if (el = q("[data-g]")) { const g = el.dataset.g; ui.closed[g] = !ui.closed[g]; saveUi(); render(); }
  else if (el = q("[data-s]")) { const t = tasks.find(x => x.id === el.dataset.s); if (t) statusMenu(el, t); }
  else if (el = q("[data-plus]")) { ui.adding = ui.adding === el.dataset.plus ? null : el.dataset.plus; renderMoney(); }
  else if (el = q("[data-fx]")) {
    if (el.dataset.sure) act(() => db.remove("finance", el.dataset.fx));
    else { el.dataset.sure = "1"; el.textContent = "מחק?"; el.classList.add("sure"); }
  }
});

document.addEventListener("submit", e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === "login") return login();
  if (f.dataset.m) {
    const title = f.t.value.trim(), amount = Math.round(parseFloat(f.a.value) * 100) / 100;
    if (!title || !(amount > 0)) return;
    ui.adding = null;
    return act(() => db.add("finance", { kind: f.dataset.m, title, amount, created_by: me }));
  }
  const owner = f.dataset.a;
  if (!owner) return;
  const input = f.querySelector("input"), title = input.value.trim();
  if (!title) return;
  input.value = "";
  act(() => db.add("tasks", { owner, title, status: 0, due: plusDays(7), created_by: me }))
    .then(() => document.querySelector(`[data-a="${CSS.escape(owner)}"] input`)?.focus());
});

document.addEventListener("change", e => {
  const el = e.target;
  if (el.dataset.e) {
    const t = tasks.find(x => x.id === el.dataset.e), title = el.value.trim();
    if (!t) return;
    if (!title) { el.value = t.title; return; }
    t.title = title;
    act(() => db.update("tasks", t.id, { title }));
  } else if (el.dataset.d) {
    const t = tasks.find(x => x.id === el.dataset.d);
    if (!t) return;
    t.due = el.value || null;
    act(() => db.update("tasks", t.id, { due: t.due }));
  }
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
}

async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (DEMO) { const n = ls.get("pelo-demo-me", null); return n ? signedIn(n) : renderWho(); }
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  const u = data.session && USERS.find(x => x.email === data.session.user.email);
  if (u) return signedIn(u.name);
  if (data.session) await sb.auth.signOut();   // an old shared-team login
  renderWho();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && started && !DEMO) act(() => db.load()); });
boot();
})();
