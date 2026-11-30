(() => {
"use strict";
const CFG = window.PELO_CONFIG || {};
const COLORS = ["#F8A720", "#F5F3EF", "#9fc6e8", "#c9a7f0", "#8fd6a8"];
const PEOPLE = (CFG.PEOPLE || ["ישי", "שחר", "גל"]).map((n, i) => [n, COLORS[i % COLORS.length]]);
const ST = [["חדש", "var(--new)", "#fff"], ["בעבודה", "var(--work)", "#141414"], ["בוצע", "var(--done)", "#fff"]];
const LIVE = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && CFG.TEAM_EMAIL && window.supabase);

const $ = id => document.getElementById(id);
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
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

let ui = ls.get("pelo-ui", { f: "open", closed: {} });
let me = ls.get("pelo-me", null);
let tasks = [];
const saveUi = () => ls.set("pelo-ui", ui);

/* ---------- data layer: Supabase, or the browser in demo mode ---------- */
let sb = null;
const store = LIVE ? {
  async load() {
    const { data, error } = await sb.from("tasks").select("*").order("created_at");
    if (error) throw error;
    tasks = data;
  },
  async add(t) { const { data, error } = await sb.from("tasks").insert(t).select().single(); if (error) throw error; upsertLocal(data); },
  async update(id, patch) { const { error } = await sb.from("tasks").update(patch).eq("id", id); if (error) throw error; },
  async remove(id) { const { error } = await sb.from("tasks").delete().eq("id", id); if (error) throw error; },
  subscribe() {
    sb.channel("tasks").on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, p => {
      if (p.eventType === "DELETE") tasks = tasks.filter(t => t.id !== p.old.id);
      else upsertLocal(p.new);
      render();
    }).subscribe();
  }
} : {
  async load() { tasks = ls.get("pelo-demo-tasks", []); },
  persist() { ls.set("pelo-demo-tasks", tasks); },
  async add(t) { tasks.push({ ...t, id: "d" + Date.now() + Math.random().toString(36).slice(2, 6), created_at: new Date().toISOString() }); this.persist(); },
  async update(id, patch) { Object.assign(tasks.find(t => t.id === id) || {}, patch); this.persist(); },
  async remove(id) { tasks = tasks.filter(t => t.id !== id); this.persist(); },
  subscribe() {}
};
function upsertLocal(row) {
  const i = tasks.findIndex(t => t.id === row.id);
  if (i < 0) tasks.push(row); else tasks[i] = row;
}
async function act(fn) {
  try { await fn(); $("sync").hidden = true; }
  catch (e) { console.error(e); $("sync").textContent = "לא הצלחתי לשמור. בדקו חיבור לאינטרנט ונסו שוב."; $("sync").hidden = false; }
  render();
}

/* ---------- screens ---------- */
function show(screen) {
  for (const id of ["login", "who", "board"]) $(id).hidden = id !== screen;
  $("tabs").hidden = $("me").hidden = screen !== "board";
  $("demo").hidden = LIVE || screen !== "board";
}

function renderWho() {
  $("people").innerHTML = PEOPLE.map(([p, c]) => `<button data-me="${esc(p)}" style="--c:${c}">${esc(p)}</button>`).join("");
  show("who");
}

function render() {
  if ($("board").hidden) return;
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.f === ui.f));
  $("me").textContent = me ? me[0] : "?";
  $("me").title = me ? "מחובר כ" + me + ". לחיצה להחלפה" : "";
  $("board").innerHTML = PEOPLE.map(([p, c]) => {
    const mine = tasks.filter(t => t.owner === p);
    const shown = mine.filter(t => ui.f === "all" || t.status !== 2)
      .sort((a, b) => a.status - b.status || String(a.due || "9").localeCompare(String(b.due || "9")));
    const open = mine.filter(t => t.status !== 2).length;
    return `<section class="grp ${ui.closed[p] ? "closed" : ""}" style="--c:${c}">
      <button class="gh" data-g="${esc(p)}"><i>▾</i><h2>${esc(p)}</h2><span>${open} פתוחות</span></button>
      <div class="box">
        <div class="r h"><div>משימה</div><div>סטטוס</div><div style="justify-content:center">עד</div></div>
        ${shown.length ? "" : `<div class="empty">${open || mine.length ? "הכל בוצע" : "אין משימות"}</div>`}
        ${shown.map(t => `<div class="r ${t.status === 2 ? "done" : ""}">
          <div class="tt"><input value="${esc(t.title)}" data-e="${esc(t.id)}" aria-label="משימה" maxlength="300"></div>
          <div class="st"><button data-s="${esc(t.id)}" style="background:${ST[t.status][1]};color:${ST[t.status][2]}">${ST[t.status][0]}</button></div>
          <div class="dt ${late(t) ? "late" : ""}">${when(t.due)}<input type="date" data-d="${esc(t.id)}" value="${esc(t.due || "")}" aria-label="תאריך יעד"></div>
        </div>`).join("")}
        <form class="add" data-a="${esc(p)}"><input placeholder="+ משימה חדשה ל${esc(p)}" aria-label="משימה חדשה ל${esc(p)}" maxlength="300" enterkeyhint="send"><button>הוסף</button></form>
      </div></section>`;
  }).join("");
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
      if (b.dataset.sure) { closeMenu(); act(() => store.remove(t.id)); }
      else { b.dataset.sure = "1"; b.textContent = "בטוח? לחיצה נוספת מוחקת"; }
      return;
    }
    closeMenu();
    t.status = +b.dataset.i;
    act(() => store.update(t.id, { status: t.status }));
  };
}

document.addEventListener("click", e => {
  const q = s => e.target.closest(s);
  let el;
  if (!q("#menu")) closeMenu();
  if (el = q("[data-me]")) { me = el.dataset.me; ls.set("pelo-me", me); startBoard(); }
  else if (q("#me")) renderWho();
  else if (el = q("[data-f]")) { ui.f = el.dataset.f; saveUi(); render(); }
  else if (el = q("[data-g]")) { const g = el.dataset.g; ui.closed[g] = !ui.closed[g]; saveUi(); render(); }
  else if (el = q("[data-s]")) { const t = tasks.find(x => x.id === el.dataset.s); if (t) statusMenu(el, t); }
});

document.addEventListener("submit", e => {
  e.preventDefault();
  if (e.target.id === "login") return login();
  const owner = e.target.dataset.a;
  if (!owner) return;
  const input = e.target.querySelector("input"), title = input.value.trim();
  if (!title) return;
  input.value = "";
  act(async () => {
    await store.add({ owner, title, status: 0, due: plusDays(7), created_by: me });
  }).then(() => document.querySelector(`[data-a="${CSS.escape(owner)}"] input`)?.focus());
});

document.addEventListener("change", e => {
  const el = e.target;
  if (el.dataset.e) {
    const t = tasks.find(x => x.id === el.dataset.e), title = el.value.trim();
    if (!t) return;
    if (!title) { el.value = t.title; return; }
    t.title = title;
    act(() => store.update(t.id, { title }));
  } else if (el.dataset.d) {
    const t = tasks.find(x => x.id === el.dataset.d);
    if (!t) return;
    t.due = el.value || null;
    act(() => store.update(t.id, { due: t.due }));
  }
});

/* ---------- start ---------- */
async function login() {
  const code = $("code").value.trim();
  $("loginErr").hidden = true;
  if (!code) return;
  const { error } = await sb.auth.signInWithPassword({ email: CFG.TEAM_EMAIL, password: "pelo-team:" + code.toLowerCase() });
  if (error) { $("loginErr").textContent = "הקוד לא נכון. נסו שוב."; $("loginErr").hidden = false; return; }
  me ? startBoard() : renderWho();
}

let started = false;
async function startBoard() {
  show("board");
  render();
  if (started) return;
  started = true;
  await act(() => store.load());
  store.subscribe();
}

async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (LIVE) {
    sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data } = await sb.auth.getSession();
    if (!data.session) { show("login"); $("code").focus(); return; }
  }
  me ? startBoard() : renderWho();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && started && LIVE) act(() => store.load()); });
boot();
})();
