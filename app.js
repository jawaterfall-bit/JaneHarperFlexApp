import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, setDoc, deleteDoc, runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = (id) => document.getElementById(id);
const SHOW = 20;          // points per show
const FOLD_AT = 400;      // fold old history once there are this many entries
const KEEP = 200;         // entries kept after a fold

// ---------- setup check ----------
if (!firebaseConfig.apiKey || firebaseConfig.apiKey === "PASTE_ME") {
  $("setup").hidden = false;
  throw new Error("firebase-config.js is not filled in yet");
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

// ---------- state ----------
let me = null;                              // signed-in user
let cp = { balance: 0, upTo: "" };          // checkpoint: total of folded old entries
let events = [];                            // live entries, oldest first
let names = {};                             // uid -> first name
let got = { ev: false, cp: false };
let lastBalance = null, lastMine = null, folding = false;
let unsubs = [];

const liveEvents = () => events.filter((e) => e.id > cp.upTo);
const balance = () => liveEvents().reduce((s, e) => s + e.delta, cp.balance || 0);
const ready = () => got.ev && got.cp;

// ---------- render ----------
function render() {
  const loaded = ready();
  const b = balance();
  const num = $("num");
  num.textContent = loaded ? b : "·";
  num.classList.toggle("wait", !loaded);
  $("unit").textContent = b === 1 ? "flex point" : "flex points";

  if (loaded && lastBalance !== null && b !== lastBalance) {
    num.classList.remove("up", "down"); void num.offsetWidth;
    num.classList.add(b > lastBalance ? "up" : "down");
    clearTimeout(render.t);
    render.t = setTimeout(() => num.classList.remove("up", "down"), 280);
  }
  if (loaded) lastBalance = b;

  const pos = Math.max(b, 0), shows = Math.floor(pos / SHOW), rem = pos % SHOW;
  $("fill").style.width = loaded ? (rem / SHOW * 100) + "%" : "0";
  $("meterText").textContent = !loaded ? "Loading…" : shows === 0 ? "Next show" : "Toward another show";
  $("meterCount").textContent = loaded ? `${rem} / ${SHOW}` : "";
  renderShows(loaded ? shows : 0);

  document.querySelectorAll(".b[data-delta]").forEach((btn) => {
    const d = Number(btn.dataset.delta);
    btn.disabled = !loaded || (d < 0 && b + d < 0);
  });
  $("adjustToggle").hidden = !loaded || !$("adjustForm").hidden;

  renderHistory(loaded);
}

function renderHistory(loaded) {
  const list = $("hist");
  if (!loaded) return;
  const shown = liveEvents().slice(-25).reverse();
  list.replaceChildren();
  if (!shown.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = cp.balance ? "No changes yet." : "No points yet. Tap Set balance below to carry over what's in your note.";
    list.append(li);
    return;
  }
  for (const e of shown) {
    const li = document.createElement("li");
    const a = document.createElement("span");
    if (e.kind === "set") { a.className = "a s"; a.textContent = "set"; }
    else { a.className = "a " + (e.delta > 0 ? "p" : "m"); a.textContent = (e.delta > 0 ? "+" : "−") + Math.abs(e.delta); }
    const w = document.createElement("span"); w.className = "w"; w.textContent = when(e.t);
    const who = document.createElement("span"); who.className = "who c" + colorIdx(e.by);
    who.textContent = (e.by && names[e.by]) || "";
    li.append(a, w, who);
    list.append(li);
  }
}

const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
function renderShows(n) {
  const el = $("shows");
  if (!n) { el.replaceChildren(); return; }
  el.innerHTML = STAR.repeat(Math.min(n, 5));
  const t = document.createElement("span");
  t.textContent = `${n > 5 ? "×" + n + " · " : ""}${n} ${n === 1 ? "show" : "shows"} saved`;
  el.append(t);
}

function burst() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const host = document.querySelector(".bal");
  const colors = ["#ffc9dd", "#b9f0d5", "#ffeaa6", "#d7cbff", "#c0e4ff", "#ffd3ba"];
  for (let i = 0; i < 10; i++) {
    const s = document.createElement("span");
    s.className = "spark";
    const ang = (Math.PI * 2 * i) / 10 + Math.random() * .4;
    const dist = 70 + Math.random() * 50;
    s.style.setProperty("--dx", Math.cos(ang) * dist + "px");
    s.style.setProperty("--dy", Math.sin(ang) * dist * .7 + "px");
    s.style.background = colors[i % colors.length];
    host.append(s);
    setTimeout(() => s.remove(), 800);
  }
}

function setMe(name) {
  const chip = $("meChip");
  chip.replaceChildren();
  if (!name) return;
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.style.background = ["#ffc9dd", "#c0e4ff", "#b9f0d5", "#ffeaa6"][colorIdx(me && me.uid)];
  dot.textContent = name.charAt(0).toUpperCase();
  chip.append(dot, document.createTextNode(name));
}

function colorIdx(id) {
  if (!id) return 0;
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 4;
}
function when(ts) {
  const d = new Date(ts), now = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= today) return "Today " + time;
  if (ts >= today - 864e5) return "Yesterday " + time;
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) + " " + time;
}
function notice(text) { $("notice").textContent = text || ""; $("notice").hidden = !text; }

// ---------- toast ----------
let toastTimer;
function toast(text, canUndo) {
  $("toastText").textContent = text;
  $("undo").hidden = !canUndo;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").classList.remove("show"); lastMine = null; }, canUndo ? 5000 : 3500);
}

// ---------- writes ----------
const newId = (t) => String(t).padStart(15, "0") + "-" + Math.random().toString(36).slice(2, 8);

function writeFailed(e) {
  console.error(e);
  if (e && e.code === "permission-denied") toast("Not allowed. Try signing out and back in.", false);
  else toast("Couldn't save that. Check your connection and tap again.", false);
}

function addEvent(delta, kind) {
  const t = Date.now(), id = newId(t);
  // Firestore shows the change right away and syncs it (even after being offline).
  setDoc(doc(db, "events", id), { t, delta, kind, by: me.uid })
    .then(maybeFold, writeFailed);
  return id;
}

function give(delta) {
  const b = balance();
  if (delta < 0 && b + delta < 0) return;
  if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
  lastMine = addEvent(delta, delta > 0 ? "give" : "spend");
  if (delta > 0) burst();
  toast(`${delta > 0 ? "Gave " + delta : "Spent " + Math.abs(delta)} · now ${b + delta}`, true);
}

$("undo").addEventListener("click", () => {
  const id = lastMine;
  $("toast").classList.remove("show");
  lastMine = null;
  if (!id) return;
  deleteDoc(doc(db, "events", id)).then(() => toast("Undone", false), writeFailed);
});

document.querySelectorAll(".b[data-delta]").forEach((btn) => {
  btn.addEventListener("click", () => give(Number(btn.dataset.delta)));
});

// Set balance
const form = $("adjustForm"), input = $("adjustInput");
$("adjustToggle").addEventListener("click", () => {
  form.hidden = false; $("adjustToggle").hidden = true;
  input.value = balance(); input.focus(); input.select();
});
$("adjustCancel").addEventListener("click", () => { form.hidden = true; render(); });
form.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const v = Math.floor(Number(input.value));
  if (!Number.isFinite(v) || v < 0) { input.focus(); return; }
  form.hidden = true;
  const d = v - balance();
  render();
  if (!d) return;
  lastMine = addEvent(d, "set");
  toast("Balance set to " + v, true);
});

// Fold old entries into the checkpoint so the list stays small and fast.
async function maybeFold() {
  if (folding || liveEvents().length <= FOLD_AT) return;
  folding = true;
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, "meta", "checkpoint");
      const snap = await tx.get(ref);
      const cur = snap.exists() ? snap.data() : {};
      const base = { balance: Number(cur.balance) || 0, upTo: String(cur.upTo || "") };
      const live = events.filter((e) => e.id > base.upTo);
      if (live.length <= FOLD_AT) return;
      const old = live.slice(0, live.length - KEEP);
      tx.set(ref, {
        balance: old.reduce((s, e) => s + e.delta, base.balance),
        upTo: old[old.length - 1].id
      });
      for (const e of old) tx.delete(doc(db, "events", e.id));
    });
  } catch (e) {
    console.warn("fold skipped", e);
  } finally {
    folding = false;
  }
}

// ---------- data subscriptions ----------
function parseEvent(d) {
  const x = d.data() || {};
  const delta = Number(x.delta);
  if (!Number.isFinite(delta)) return null;
  return { id: d.id, t: Number(x.t) || 0, delta: Math.round(delta), kind: String(x.kind || ""), by: typeof x.by === "string" ? x.by : null };
}

function startData() {
  stopData();
  got = { ev: false, cp: false };
  lastBalance = null;
  render();
  const slow = setTimeout(() => {
    notice(ready() ? "These points may be out of date. Check your connection." : "Can't reach Harper's points yet. Check your connection.");
  }, 10000);
  const onErr = (e) => {
    clearTimeout(slow);
    console.error(e);
    notice(e && e.code === "permission-denied"
      ? "This account isn't allowed to see Harper's points."
      : "Lost connection. Close and reopen the app to try again.");
  };
  const confirmFresh = (snap) => { if (!snap.metadata.fromCache) { clearTimeout(slow); notice(""); } };

  unsubs.push(onSnapshot(collection(db, "events"), { includeMetadataChanges: true }, (snap) => {
    events = snap.docs.map(parseEvent).filter(Boolean).sort((a, b) => (a.id < b.id ? -1 : 1));
    got.ev = true; confirmFresh(snap); render();
  }, onErr));

  unsubs.push(onSnapshot(doc(db, "meta", "checkpoint"), (snap) => {
    const x = snap.exists() ? snap.data() : {};
    cp = { balance: Number(x.balance) || 0, upTo: String(x.upTo || "") };
    got.cp = true; render();
  }, onErr));

  unsubs.push(onSnapshot(collection(db, "people"), (snap) => {
    names = {};
    snap.docs.forEach((d) => { const n = d.data().name; if (typeof n === "string") names[d.id] = n; });
    setMe(names[me.uid] || "");
    render();
  }, () => {}));
}
function stopData() { unsubs.forEach((u) => u()); unsubs = []; }

// ---------- sign-in ----------
$("signinForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = $("signinBtn"), err = $("signinError");
  btn.disabled = true; err.hidden = true;
  try {
    const cred = await signInWithEmailAndPassword(auth, $("email").value.trim(), $("password").value);
    const name = $("myName").value.trim().split(/\s+/)[0].slice(0, 20);
    if (name) await setDoc(doc(db, "people", cred.user.uid), { name });
  } catch (e) {
    err.textContent = (e && (e.code === "auth/invalid-credential" || e.code === "auth/wrong-password" || e.code === "auth/user-not-found"))
      ? "That email and password don't match. Check them and try again."
      : "Couldn't sign in. Check your connection and try again.";
    err.hidden = false;
  } finally {
    btn.disabled = false;
  }
});

$("signOut").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (user) => {
  me = user;
  $("signin").hidden = !!user;
  $("main").hidden = !user;
  if (user) startData();
  else { stopData(); setMe(""); }
});
