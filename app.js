import { firebaseConfig } from "./firebase-config.js";

let initializeApp;
let collection;
let doc;
let getDocs;
let getFirestore;
let limit;
let onSnapshot;
let query;
let runTransaction;
let serverTimestamp;
let updateDoc;

const $ = (selector) => document.querySelector(selector);
const STORAGE_KEY = "zaalvoetbal-drankbeurt-team";
const MIN_PLAYERS = 10;

const state = {
  db: null,
  teamId: null,
  players: [],
  sessions: [],
  playersReady: false,
  sessionsReady: false,
  activeTab: "matchday",
  listenerStops: [],
  ensuringOpen: false,
  autoProcessing: new Set(),
  pendingCorrectionId: null,
  statusMessage: "",
  statusIsError: false
};

const loadingScreen = $("#loading-screen");
const loginScreen = $("#login-screen");
const appScreen = $("#app-screen");

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftDate(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  const result = new Date(year, month - 1, day);
  result.setDate(result.getDate() + days);
  return localDateString(result);
}

function nextTuesday(dateString = localDateString()) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const daysUntilTuesday = (2 - date.getDay() + 7) % 7;
  date.setDate(date.getDate() + daysUntilTuesday);
  return localDateString(date);
}

function formatDate(dateString, options = {}) {
  if (!dateString || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return "Datum onbekend";
  const [year, month, day] = dateString.split("-").map(Number);
  const formatted = new Intl.DateTimeFormat("nl-NL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    ...options
  }).format(new Date(year, month - 1, day));
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function getErrorCode(error) {
  return String(error?.code ?? "").toLowerCase();
}

function isPermissionDenied(error) {
  return getErrorCode(error).includes("permission-denied");
}

function friendlyError(error) {
  if (isPermissionDenied(error)) return "Onjuiste teampincode";
  if (error instanceof TypeError) return "Firebase kon niet worden geladen. Controleer je internetverbinding en Firebase-configuratie.";
  if (getErrorCode(error).includes("unavailable")) return "Geen verbinding met Firebase. Controleer je internet en probeer opnieuw.";
  if (getErrorCode(error).includes("failed-precondition")) return "De database is nog niet goed ingesteld. Controleer de Firestore-configuratie.";
  return "Er ging iets mis. Probeer het opnieuw.";
}

function setStatus(message = "", isError = false) {
  state.statusMessage = message;
  state.statusIsError = isError;
  const status = $("#app-status");
  status.textContent = message;
  status.classList.toggle("is-error", isError);
}

function setLoginError(message) {
  $("#login-error").textContent = message;
}

function escapeTeamId(teamId) {
  if (!teamId || teamId.includes("/")) {
    throw new Error("De teampincode mag geen schuine streep bevatten.");
  }
  return teamId;
}

function databaseReady() {
  return !Object.values(firebaseConfig).some((value) => String(value).includes("PLAK_HIER"));
}

async function loadFirebaseSdk() {
  if (initializeApp) return;
  const [appSdk, firestoreSdk] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js")
  ]);
  initializeApp = appSdk.initializeApp;
  ({
    collection,
    doc,
    getDocs,
    getFirestore,
    limit,
    onSnapshot,
    query,
    runTransaction,
    serverTimestamp,
    updateDoc
  } = firestoreSdk);
}

function setScreen(screen) {
  loadingScreen.hidden = screen !== "loading";
  loginScreen.hidden = screen !== "login";
  appScreen.hidden = screen !== "app";
  $("#logout-button").hidden = screen !== "app";
}

function teamCollection(name) {
  return collection(state.db, "teams", state.teamId, name);
}

function teamDoc(name, id) {
  return doc(state.db, "teams", state.teamId, name, id);
}

function stopListeners() {
  state.listenerStops.forEach((stop) => stop());
  state.listenerStops = [];
  state.playersReady = false;
  state.sessionsReady = false;
}

async function validateTeamCode(teamId) {
  escapeTeamId(teamId);
  if (!databaseReady()) {
    throw new Error("Vul eerst de Firebase-instellingen in firebase-config.js in.");
  }
  await loadFirebaseSdk();
  if (!state.db) state.db = getFirestore(initializeApp(firebaseConfig));
  const playersQuery = query(collection(state.db, "teams", teamId, "players"), limit(1));
  await getDocs(playersQuery);
}

async function signIn(teamId, remember = true) {
  setScreen("loading");
  setLoginError("");
  try {
    await validateTeamCode(teamId);
    state.teamId = teamId;
    if (remember) localStorage.setItem(STORAGE_KEY, teamId);
    startListeners();
  } catch (error) {
    setScreen("login");
    if (isPermissionDenied(error)) localStorage.removeItem(STORAGE_KEY);
    const explicitError = error.message === "Vul eerst de Firebase-instellingen in firebase-config.js in."
      || error.message === "De teampincode mag geen schuine streep bevatten.";
    setLoginError(explicitError ? error.message : friendlyError(error));
  }
}

function startListeners() {
  stopListeners();
  setScreen("loading");
  const playersStop = onSnapshot(teamCollection("players"), (snapshot) => {
    state.players = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    state.playersReady = true;
    onDataReady();
  }, handleListenerError);
  const sessionsStop = onSnapshot(teamCollection("sessions"), (snapshot) => {
    state.sessions = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    state.sessionsReady = true;
    onDataReady();
  }, handleListenerError);
  state.listenerStops = [playersStop, sessionsStop];
}

function handleListenerError(error) {
  if (isPermissionDenied(error)) {
    localStorage.removeItem(STORAGE_KEY);
    stopListeners();
    state.teamId = null;
    setScreen("login");
    setLoginError("Onjuiste teampincode");
    return;
  }
  setScreen("app");
  setStatus(friendlyError(error), true);
}

function onDataReady() {
  if (!state.playersReady || !state.sessionsReady) return;
  setScreen("app");
  render();
  ensureOpenSession().catch((error) => setStatus(friendlyError(error), true));
  processOverdueSession();
}

function currentOpenSession() {
  return state.sessions
    .filter((session) => session.status === "open")
    .sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")))[0] ?? null;
}

function attendanceFor(session) {
  return session?.attendance && typeof session.attendance === "object" ? session.attendance : {};
}

function getTotals(session) {
  const attendance = attendanceFor(session);
  let present = 0;
  let guests = 0;
  for (const [playerId, entry] of Object.entries(attendance)) {
    if (entry?.present === true) {
      present += 1;
      guests += Math.max(0, Number(entry.guests) || 0);
    }
  }
  return { present, guests, total: present + guests };
}

function calculateStats() {
  const stats = new Map();
  for (const player of state.players) {
    stats.set(player.id, { attended: 0, drinks: 0, lastDrinkDate: null });
  }
  const completed = state.sessions.filter((session) => session.status === "completed");
  for (const session of completed) {
    const attendance = attendanceFor(session);
    for (const [playerId, entry] of Object.entries(attendance)) {
      if (entry?.present !== true) continue;
      if (!stats.has(playerId)) stats.set(playerId, { attended: 0, drinks: 0, lastDrinkDate: null });
      stats.get(playerId).attended += 1;
    }
    if (session.drinkPlayerId) {
      if (!stats.has(session.drinkPlayerId)) {
        stats.set(session.drinkPlayerId, { attended: 0, drinks: 0, lastDrinkDate: null });
      }
      const playerStats = stats.get(session.drinkPlayerId);
      playerStats.drinks += 1;
      if (!playerStats.lastDrinkDate || String(session.date) > playerStats.lastDrinkDate) {
        playerStats.lastDrinkDate = session.date ?? null;
      }
    }
  }
  return stats;
}

function sortCandidates(players, stats) {
  return players.slice().sort((first, second) => {
    const a = stats.get(first.id) ?? { attended: 0, drinks: 0, lastDrinkDate: null };
    const b = stats.get(second.id) ?? { attended: 0, drinks: 0, lastDrinkDate: null };
    const scoreDifference = a.attended * (b.drinks + 1) - b.attended * (a.drinks + 1);
    if (scoreDifference !== 0) return scoreDifference > 0 ? -1 : 1;
    if (!a.lastDrinkDate && b.lastDrinkDate) return -1;
    if (a.lastDrinkDate && !b.lastDrinkDate) return 1;
    if (a.lastDrinkDate !== b.lastDrinkDate) return String(a.lastDrinkDate).localeCompare(String(b.lastDrinkDate));
    if (a.attended !== b.attended) return b.attended - a.attended;
    return String(first.name ?? "").localeCompare(String(second.name ?? ""), "nl", { sensitivity: "base" });
  });
}

function getCurrentCandidates(session) {
  const attendance = attendanceFor(session);
  const activeById = new Map(state.players.filter((player) => player.active !== false).map((player) => [player.id, player]));
  const attendees = Object.entries(attendance)
    .filter(([, entry]) => entry?.present === true)
    .map(([playerId]) => activeById.get(playerId))
    .filter(Boolean);
  const stats = calculateStats();
  return { ordered: sortCandidates(attendees, stats), stats };
}

function createSessionData(date) {
  return {
    date,
    status: "open",
    drinkPlayerId: null,
    attendance: {},
    completedAt: null
  };
}

function successorSessionId(sessionId) {
  let hash = 14695981039346656037n;
  for (const character of sessionId) {
    hash ^= BigInt(character.charCodeAt(0));
    hash = (hash * 1099511628211n) & 0xffffffffffffffffn;
  }
  return `next-${hash.toString(16).padStart(16, "0")}`;
}

async function ensureOpenSession() {
  if (state.ensuringOpen || !state.playersReady || !state.sessionsReady || currentOpenSession()) return;
  state.ensuringOpen = true;
  try {
    const sessions = teamCollection("sessions");
    const date = nextTuesday();
    const existingIds = new Set(state.sessions.map((session) => session.id));
    let suffix = 0;
    while (existingIds.has(`initial-${date}-${suffix}`)) suffix += 1;
    const newSession = doc(sessions, `initial-${date}-${suffix}`);
    await runTransaction(state.db, async (transaction) => {
      const existing = await transaction.get(newSession);
      if (!existing.exists()) transaction.set(newSession, createSessionData(date));
    });
  } finally {
    state.ensuringOpen = false;
  }
}

async function transitionSession(sessionId, status, drinkPlayerId = null) {
  const sourceRef = teamDoc("sessions", sessionId);
  const sessions = teamCollection("sessions");
  const nextRef = doc(sessions, successorSessionId(sessionId));
  const result = await runTransaction(state.db, async (transaction) => {
    const sourceSnapshot = await transaction.get(sourceRef);
    if (!sourceSnapshot.exists() || sourceSnapshot.data().status !== "open") {
      return { changed: false, createdNext: false };
    }
    const nextSnapshot = await transaction.get(nextRef);
    const source = sourceSnapshot.data();
    transaction.update(sourceRef, {
      status,
      drinkPlayerId: status === "completed" ? drinkPlayerId : null,
      completedAt: status === "completed" ? serverTimestamp() : null
    });
    if (!nextSnapshot.exists()) {
      transaction.set(nextRef, createSessionData(shiftDate(source.date, 14)));
    }
    return { changed: true, createdNext: !nextSnapshot.exists() };
  });
  return result;
}

async function processOverdueSession() {
  const session = currentOpenSession();
  const today = localDateString();
  if (!session?.date || session.date >= today || state.autoProcessing.has(session.id)) return;
  const totals = getTotals(session);
  if (totals.total < MIN_PLAYERS) return;
  state.autoProcessing.add(session.id);
  try {
    const { ordered } = getCurrentCandidates(session);
    const result = await transitionSession(session.id, "completed", ordered[0]?.id ?? null);
    if (result.changed) setStatus("De achterstallige speeldag is automatisch afgerond. De volgende datum staat klaar.");
  } catch (error) {
    setStatus(friendlyError(error), true);
  }
}

function render() {
  const session = currentOpenSession();
  const visiblePlayers = state.players.filter((player) => player.active !== false)
    .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "nl", { sensitivity: "base" }));
  const totals = getTotals(session);
  const { ordered, stats } = getCurrentCandidates(session);

  $("#match-date").textContent = session?.date ? formatDate(session.date) : "Speeldag wordt klaargezet…";
  $("#date-subtitle").textContent = session ? "Pas de datum aan wanneer nodig." : "We maken automatisch een speeldag aan.";
  $("#change-date-button").disabled = !session;
  $("#attendance-summary").innerHTML = `${totals.total} / ${MIN_PLAYERS} spelers <span>(${totals.present} vast + ${totals.guests} gasten)</span>`;
  const countCard = $(".count-card");
  countCard.classList.toggle("is-ready", totals.total >= MIN_PLAYERS);
  countCard.classList.toggle("is-insufficient", totals.total < MIN_PLAYERS);
  const countStatus = $("#attendance-status");
  countStatus.textContent = totals.total >= MIN_PLAYERS ? "Team compleet" : "Nog niet genoeg";
  countStatus.classList.toggle("is-ready", totals.total >= MIN_PLAYERS);
  $("#attendance-progress").style.width = `${Math.min(100, (totals.total / MIN_PLAYERS) * 100)}%`;
  $("#active-player-count").textContent = `${visiblePlayers.length} spelers`;
  $("#player-list").innerHTML = visiblePlayers.length
    ? visiblePlayers.map((player) => renderPlayer(player, attendanceFor(session)[player.id])).join("")
    : '<div class="empty-state">Er zijn nog geen actieve spelers. Voeg spelers toe via Stand &amp; Spelers.</div>';
  renderDrinkRanking(ordered, stats);
  renderNotice(session, totals);
  renderStand(stats);
  renderRoster();
  renderHistory();
  renderTabs();
}

function renderPlayer(player, attendance = {}) {
  const present = attendance?.present === true;
  const guests = Math.max(0, Number(attendance?.guests) || 0);
  const initials = String(player.name ?? "?").trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0)).join("").toUpperCase();
  return `<article class="player-row">
    <div class="player-ident">
      <span class="avatar" aria-hidden="true">${esc(initials)}</span>
      <span><span class="player-name">${esc(player.name || "Naamloos")}</span><span class="player-state">${present ? "Aanwezig" : "Afwezig"}</span></span>
    </div>
    <div class="player-controls">
      ${present ? `<div class="guest-control" aria-label="Gastspelers voor ${esc(player.name)}">
        <button class="step-button" type="button" data-action="guest" data-delta="-1" data-player="${esc(player.id)}" aria-label="Gast verwijderen" ${guests === 0 ? "disabled" : ""}>−</button>
        <span class="guest-count" aria-label="${guests} gasten">${guests}</span>
        <button class="step-button" type="button" data-action="guest" data-delta="1" data-player="${esc(player.id)}" aria-label="Gast toevoegen">+</button>
        <span class="guest-label">gasten</span>
      </div>` : ""}
      <button class="switch" type="button" role="switch" aria-checked="${present}" aria-label="Zet ${esc(player.name)} ${present ? "op afwezig" : "op aanwezig"}" data-action="attendance" data-player="${esc(player.id)}"></button>
    </div>
  </article>`;
}

function renderDrinkRanking(ordered, stats) {
  const ranking = $("#drink-ranking");
  if (!ordered.length) {
    $("#drink-description").textContent = "Zet spelers op aanwezig om de beurt te berekenen.";
    ranking.innerHTML = "";
    return;
  }
  $("#drink-description").textContent = "Live berekend op basis van aanwezigen en eerdere speeldagen.";
  ranking.innerHTML = ordered.slice(0, 3).map((player, index) => {
    const playerStats = stats.get(player.id) ?? { attended: 0, drinks: 0 };
    const score = playerStats.attended / (playerStats.drinks + 1);
    const label = ["Aan de beurt", "Reserve 1", "Reserve 2"][index];
    return `<div class="drink-rank"><span class="rank-label">${label}</span><span class="rank-name">${esc(player.name || "Naamloos")}</span><span class="rank-score">Score ${score.toFixed(2)}</span></div>`;
  }).join("");
}

function renderNotice(session, totals) {
  const region = $("#notice-region");
  if (!session || !session.date || session.date >= localDateString() || totals.total >= MIN_PLAYERS) {
    region.innerHTML = "";
    return;
  }
  region.innerHTML = `<aside class="notice">
    <p><strong>Deze speeldag is voorbij</strong>Er zijn ${totals.total} spelers aangemeld; minder dan de ${MIN_PLAYERS} die nodig zijn. Rond toch af of sla deze datum over.</p>
    <div class="notice-actions">
      <button class="primary-button" type="button" data-action="finish">Toch afronden</button>
      <button class="outline-button" type="button" data-action="skip">Speeldag overslaan</button>
    </div>
  </aside>`;
}

function renderStand(stats) {
  const activePlayers = state.players.filter((player) => player.active !== false)
    .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "nl", { sensitivity: "base" }));
  $("#stand-table").innerHTML = activePlayers.length ? activePlayers.map((player) => {
    const value = stats.get(player.id) ?? { attended: 0, drinks: 0 };
    const score = value.attended / (value.drinks + 1);
    return `<tr><td>${esc(player.name || "Naamloos")}</td><td>${value.attended}</td><td>${value.drinks}</td><td><span class="score-chip">${score.toFixed(2)}</span></td></tr>`;
  }).join("") : '<tr><td colspan="4">Voeg de eerste speler toe.</td></tr>';
}

function renderRoster() {
  const sorted = state.players.slice().sort((a, b) => {
    if ((a.active !== false) !== (b.active !== false)) return a.active === false ? 1 : -1;
    return String(a.name ?? "").localeCompare(String(b.name ?? ""), "nl", { sensitivity: "base" });
  });
  $("#roster-list").innerHTML = sorted.length ? sorted.map((player) => {
    const archived = player.active === false;
    return `<div class="roster-row">
      <span class="roster-name">${esc(player.name || "Naamloos")}</span>
      <span class="roster-actions">${archived ? '<span class="archived-label">Gearchiveerd</span>' : ""}
        <button class="text-button ${archived ? "" : "danger"}" type="button" data-action="archive" data-player="${esc(player.id)}" data-active="${!archived}">${archived ? "Heractiveren" : "Archiveren"}</button>
      </span>
    </div>`;
  }).join("") : '<div class="empty-state">Nog geen spelers toegevoegd.</div>';
}

function renderHistory() {
  const history = state.sessions.filter((session) => session.status === "completed" || session.status === "skipped")
    .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
  const playersById = new Map(state.players.map((player) => [player.id, player]));
  $("#history-list").innerHTML = history.length ? history.map((session) => {
    const totals = getTotals(session);
    const player = playersById.get(session.drinkPlayerId);
    const completed = session.status === "completed";
    return `<article class="history-card">
      <div>
        <div class="history-date">${esc(formatDate(session.date, { weekday: undefined }))}</div>
        <div class="history-meta">${completed ? "Afgerond" : "Overgeslagen"} · ${totals.total} spelers (${totals.present} vast + ${totals.guests} gasten)</div>
        ${completed ? `<div class="history-drink">Drank: ${esc(player?.name ?? (session.drinkPlayerId ? "Onbekende speler" : "Niet ingevuld"))}</div>` : ""}
      </div>
      ${completed ? `<button class="text-button" type="button" data-action="correct-drink" data-session="${esc(session.id)}">Drankbeurt wijzigen</button>` : ""}
    </article>`;
  }).join("") : '<div class="empty-state">Er zijn nog geen afgeronde of overgeslagen speeldagen.</div>';
}

function renderTabs() {
  document.querySelectorAll(".tab-button").forEach((button) => {
    const active = button.dataset.tab === state.activeTab;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.hidden = panel.id !== `tab-${state.activeTab}`;
  });
}

function openFinishDialog() {
  const session = currentOpenSession();
  if (!session) return;
  const { ordered } = getCurrentCandidates(session);
  const select = $("#drink-player-select");
  select.innerHTML = `<option value="">Niemand / niet ingevuld</option>${ordered.map((player) => `<option value="${esc(player.id)}">${esc(player.name)}</option>`).join("")}`;
  if (ordered.length) select.value = ordered[0].id;
  const totals = getTotals(session);
  $("#finish-summary").textContent = `${formatDate(session.date)} · ${totals.total} spelers (${totals.present} vast + ${totals.guests} gasten). Controleer wie het drinken meeneemt.`;
  $("#finish-dialog").showModal();
}

function openCorrectionDialog(sessionId) {
  const session = state.sessions.find((item) => item.id === sessionId);
  if (!session) return;
  state.pendingCorrectionId = sessionId;
  const select = $("#history-drink-select");
  select.innerHTML = `<option value="">Niemand / niet ingevuld</option>${state.players
    .slice().sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "nl", { sensitivity: "base" }))
    .map((player) => `<option value="${esc(player.id)}">${esc(player.name || "Naamloos")}${player.active === false ? " (gearchiveerd)" : ""}</option>`).join("")}`;
  select.value = session.drinkPlayerId ?? "";
  $("#history-dialog-title").textContent = `Drankbeurt · ${formatDate(session.date)}`;
  $("#history-dialog").showModal();
}

async function finishCurrentSession(drinkPlayerId) {
  const session = currentOpenSession();
  if (!session) return;
  const allowed = new Set(getCurrentCandidates(session).ordered.map((player) => player.id));
  if (drinkPlayerId && !allowed.has(drinkPlayerId)) {
    throw new Error("Kies een aanwezige speler voor de drankbeurt.");
  }
  const result = await transitionSession(session.id, "completed", drinkPlayerId || null);
  if (result.changed) setStatus("Speeldag afgerond. De volgende speeldag is 14 dagen later.");
}

async function skipCurrentSession() {
  const session = currentOpenSession();
  if (!session) return;
  const result = await transitionSession(session.id, "skipped");
  if (result.changed) setStatus("Speeldag overgeslagen. De volgende datum staat klaar.");
}

async function updateAttendance(playerId, present, guestDelta = null) {
  const session = currentOpenSession();
  if (!session) return;
  const sessionRef = teamDoc("sessions", session.id);
  await runTransaction(state.db, async (transaction) => {
    const snapshot = await transaction.get(sessionRef);
    if (!snapshot.exists() || snapshot.data().status !== "open") return;
    const entry = snapshot.data().attendance?.[playerId] ?? { present: false, guests: 0 };
    if (guestDelta !== null) {
      if (entry.present !== true) return;
      const guests = Math.max(0, (Number(entry.guests) || 0) + guestDelta);
      transaction.update(sessionRef, { [`attendance.${playerId}.guests`]: guests });
      return;
    }
    transaction.update(sessionRef, {
      [`attendance.${playerId}.present`]: present,
      [`attendance.${playerId}.guests`]: present ? Math.max(0, Number(entry.guests) || 0) : 0
    });
  });
}

async function handleAction(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, player: playerId, session: sessionId } = button.dataset;
  try {
    if (action === "attendance") {
      await updateAttendance(playerId, button.getAttribute("aria-checked") !== "true");
      return;
    }
    if (action === "guest") {
      await updateAttendance(playerId, true, Number(button.dataset.delta));
      return;
    }
    if (action === "finish") {
      openFinishDialog();
      return;
    }
    if (action === "skip") {
      if (window.confirm("Deze speeldag overslaan? Er wordt een nieuwe speeldag over 14 dagen aangemaakt.")) await skipCurrentSession();
      return;
    }
    if (action === "archive") {
      const shouldArchive = button.dataset.active === "true";
      const session = currentOpenSession();
      const playerRef = teamDoc("players", playerId);
      const sessionRef = shouldArchive && session ? teamDoc("sessions", session.id) : null;
      await runTransaction(state.db, async (transaction) => {
        const playerSnapshot = await transaction.get(playerRef);
        const sessionSnapshot = sessionRef ? await transaction.get(sessionRef) : null;
        if (!playerSnapshot.exists()) return;
        transaction.update(playerRef, { active: !shouldArchive });
        const entry = sessionSnapshot?.data().attendance?.[playerId];
        if (sessionSnapshot?.data().status === "open" && entry?.present === true) {
          transaction.update(sessionRef, {
            [`attendance.${playerId}.present`]: false,
            [`attendance.${playerId}.guests`]: 0
          });
        }
      });
      return;
    }
    if (action === "correct-drink") {
      openCorrectionDialog(sessionId);
    }
  } catch (error) {
    setStatus(error.message || friendlyError(error), true);
  }
}

$("#login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const code = $("#team-code").value.trim();
  if (!code) return;
  signIn(code);
});

$("#logout-button").addEventListener("click", () => {
  stopListeners();
  localStorage.removeItem(STORAGE_KEY);
  state.teamId = null;
  state.players = [];
  state.sessions = [];
  setLoginError("");
  $("#team-code").value = "";
  setScreen("login");
});

document.querySelectorAll(".tab-button").forEach((button) => {
  button.addEventListener("click", () => {
    state.activeTab = button.dataset.tab;
    renderTabs();
  });
});

$("#player-list").addEventListener("click", handleAction);
$("#notice-region").addEventListener("click", handleAction);
$("#roster-list").addEventListener("click", handleAction);
$("#history-list").addEventListener("click", handleAction);
$("#finish-button").addEventListener("click", openFinishDialog);

$("#change-date-button").addEventListener("click", () => {
  const session = currentOpenSession();
  if (!session) return;
  $("#new-date").value = session.date ?? "";
  $("#date-dialog").showModal();
});

$("#date-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = currentOpenSession();
  const newDate = $("#new-date").value;
  if (!session || !/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return;
  try {
    await updateDoc(teamDoc("sessions", session.id), { date: newDate });
    $("#date-dialog").close();
    setStatus("De speeldatum is aangepast.");
  } catch (error) {
    setStatus(friendlyError(error), true);
  }
});

$("#finish-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await finishCurrentSession($("#drink-player-select").value);
    $("#finish-dialog").close();
  } catch (error) {
    setStatus(error.message || friendlyError(error), true);
  }
});

$("#history-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.pendingCorrectionId) return;
  try {
    await updateDoc(teamDoc("sessions", state.pendingCorrectionId), { drinkPlayerId: $("#history-drink-select").value || null });
    $("#history-dialog").close();
    setStatus("De drankbeurt in de historie is aangepast.");
  } catch (error) {
    setStatus(friendlyError(error), true);
  }
});

$("#add-player-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $("#player-name");
  const name = input.value.trim();
  if (!name) return;
  try {
    const playerRef = doc(teamCollection("players"));
    await runTransaction(state.db, async (transaction) => {
      transaction.set(playerRef, { name, active: true, createdAt: serverTimestamp() });
    });
    input.value = "";
    setStatus(`${name} is toegevoegd.`);
  } catch (error) {
    setStatus(friendlyError(error), true);
  }
});

document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () => $(`#${button.dataset.close}`).close());
});

document.querySelectorAll("dialog").forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
});

async function initialize() {
  if (!databaseReady()) {
    setScreen("login");
    setLoginError("Vul eerst de Firebase-instellingen in firebase-config.js in.");
    return;
  }
  const savedTeamId = localStorage.getItem(STORAGE_KEY);
  if (savedTeamId) {
    await signIn(savedTeamId, false);
  } else {
    setScreen("login");
  }
}

initialize().catch((error) => {
  setScreen("login");
  setLoginError(error.message || "Firebase kon niet worden geladen. Controleer je internetverbinding.");
});
