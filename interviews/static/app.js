"use strict";

const $ = (id) => document.getElementById(id);
const els = {
  history: $("history"), viewSwitch: $("view-switch"), viewFolders: $("view-folders"), viewAll: $("view-all"), fileInput: $("file-input"), offline: $("offline"), scroll: $("scroll"),
  empty: $("empty"), doc: $("doc"), title: $("title"), meta: $("meta"), folder: $("folder"), folderList: $("folder-list"),
  editToggle: $("edit-toggle"), exportBox: $("export"), exportButton: $("export-button"), exportMenu: $("export-menu"),
  exportDocx: $("export-docx"), exportTxt: $("export-txt"), saveState: $("save-state"), deleteButton: $("delete-button"),
  docHead: $("doc-head"), moreButton: $("more-button"), moreMenu: $("more-menu"), app: $("app"), sidebarToggle: $("sidebar-toggle"),
  laneLabels: $("lane-labels"), laneTracks: $("lane-tracks"), playhead: $("playhead"), speakerPop: $("speaker-pop"),
  speakers: $("speakers"), processing: $("processing"), editHint: $("edit-hint"), transcript: $("transcript"), assign: $("assign"),
  quitButton: $("quit-button"), settingsButton: $("settings-button"), settings: $("settings"),
  settingsStatus: $("settings-status"), settingsUrl: $("settings-url"), settingsKey: $("settings-key"), settingsMessage: $("settings-message"),
  settingsSave: $("settings-save"), settingsTest: $("settings-test"), settingsRemove: $("settings-remove"),
  localOnlyRow: $("local-only-row"), localOnly: $("local-only"), favPop: $("fav-pop"), markers: $("markers"),
  favPanel: $("favorites"), favList: $("fav-list"), favCount: $("fav-count"), favEmpty: $("fav-empty"),
  favToggle: $("fav-toggle"), favClose: $("fav-close"),
  player: $("player"), audio: $("audio"), play: $("play"), back: $("back"), forward: $("forward"),
  time: $("time"), seek: $("seek"), duration: $("duration"), rate: $("rate"), drop: $("drop"),
};

const state = {
  interviews: [],        // summaries shown in the sidebar
  uploads: [],           // { name, progress } while files are being sent
  current: null,         // full interview on screen
  editing: false,
  currentIndex: -1,      // sentence highlighted by playback
  lastManualScroll: 0,
  seeking: false,
  view: "folders",                // "folders" or "all"
  openFolders: new Set([""]),     // folders are folded by default; "Sans dossier" stays open so new imports show up
  favPanelOpen: innerWidth >= 1100, // open by default when there is room beside the text
  sidebarOpen: true,
  beforeEdit: null,      // which panels were open before correction mode hid them
  server: { configured: false, url: null },  // remote transcription service (the key stays on the Mac)
};
const DRAG_TYPE = "text/x-interview";
const pendingSaves = new Set();

const LANGUAGES = { French: "Français", English: "Anglais", German: "Allemand", Italian: "Italien", Spanish: "Espagnol", Portuguese: "Portugais" };

// ---------- Helpers ----------

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, { ...options, headers: options.body ? { "Content-Type": "application/json" } : undefined });
  } catch {
    // the engine on this Mac no longer answers (quit, restarted, Mac asleep): say so instead of the browser's raw error
    if (path !== "/api/shutdown") showClosed();
    throw new Error("Interviews ne répond plus. Rouvrez l'application Interviews.");
  }
  if (!response.ok) {
    let message = response.statusText;
    try { message = (await response.json()).detail || message; } catch { /* not JSON */ }
    throw new Error(message);
  }
  return response.status === 204 ? null : response.json();
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function timecode(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const two = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

function durationLabel(seconds) {
  if (!seconds) return "";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

function dateLabel(iso) {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

function statusLabel(item) {
  if (item.status === "queued") return "En attente";
  if (item.status === "processing") return `${item.stage || "Traitement"} · ${Math.round((item.progress || 0) * 100)} %`;
  if (item.status === "error") return "Erreur";
  return "";
}

function isReady(interview) {
  return interview?.status === "done" && Array.isArray(interview.sentences);
}

// Text already transcribed by the remote service while the rest (and the voices) is still on its way: read and listen only.
function isPartial(interview) {
  return Boolean(interview) && interview.status !== "done" && interview.sentences?.length > 0;
}

// ---------- Sidebar & polling ----------

let dragging = false;  // the sidebar is not redrawn mid-drag, or the polling refresh would drop the dragged item
function renderHistory() {
  if (dragging) return;
  // the list is redrawn every few seconds during a transcription: keep keyboard focus on the same entry
  const focused = els.history.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  els.history.replaceChildren();
  for (const upload of state.uploads) {
    const li = el("li", "uploading");
    li.append(el("div", "h-title", upload.name), el("span", "pill", `Envoi · ${Math.round(upload.progress * 100)} %`));
    els.history.append(li);
  }
  const groups = new Map();
  for (const item of state.interviews) {
    const name = item.folder || "";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  const folders = [...groups.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, "fr"));
  const order = [...folders, ""];  // "Sans dossier" always shown: it is where you drop an interview to take it out of its folder
  const flat = !folders.length || state.view === "all";
  els.viewSwitch.hidden = !folders.length;
  els.viewFolders.classList.toggle("on", !flat);
  els.viewAll.classList.toggle("on", flat);
  if (flat) {
    for (const item of state.interviews) els.history.append(historyItem(item, true));
  } else {
    for (const name of order) {
      const members = groups.get(name) || [];
      els.history.append(folderHeader(name, members.length));
      if (state.openFolders.has(name)) for (const item of members) els.history.append(historyItem(item, false));
    }
  }
  els.folderList.replaceChildren(...folders.map((name) => Object.assign(el("option"), { value: name })));
  if (focused) els.history.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

function historyItem(item, showFolder) {
  const li = el("li");
  li.classList.toggle("active", state.current?.id === item.id);
  li.draggable = true;
  li.addEventListener("dragstart", (event) => {
    event.dataTransfer.setData(DRAG_TYPE, item.id);
    event.dataTransfer.effectAllowed = "move";
    dragging = true;
  });
  li.addEventListener("dragend", () => {
    dragging = false;
    renderHistory();
  });
  li.append(el("div", "h-title", item.title));
  li.append(el("div", "h-meta", [dateLabel(item.created_at), durationLabel(item.duration)].filter(Boolean).join(" · ")));
  if (showFolder && item.folder) li.append(el("span", "pill folder-pill", item.folder));
  const label = statusLabel(item);
  if (label) li.append(el("span", item.status === "error" ? "pill error" : "pill", label));
  li.addEventListener("click", () => openInterview(item.id));
  li.tabIndex = 0;
  li.dataset.key = `i:${item.id}`;
  if (state.current?.id === item.id) li.setAttribute("aria-current", "true");
  li.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openInterview(item.id);
  });
  return li;
}

function folderHeader(name, count) {
  const open = state.openFolders.has(name);
  const li = el("li", "folder");
  const toggle = el("button", "folder-toggle");
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", String(open));
  toggle.dataset.key = `f:${name}`;
  toggle.append(el("span", "chevron", open ? "▾" : "▸"), el("span", "folder-name", name || "Sans dossier"), el("span", "folder-count", String(count)));
  toggle.addEventListener("click", () => {
    if (open) state.openFolders.delete(name);
    else state.openFolders.add(name);
    renderHistory();
  });
  li.append(toggle);
  // Drop an interview on a folder title to move it there ("Sans dossier" takes it out of its folder).
  li.addEventListener("dragover", (event) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    li.classList.add("drop-target");
  });
  li.addEventListener("dragleave", () => li.classList.remove("drop-target"));
  li.addEventListener("drop", (event) => {
    const id = event.dataTransfer.getData(DRAG_TYPE);
    li.classList.remove("drop-target");
    dragging = false;
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    moveToFolder(id, name);
  });
  return li;
}

async function moveToFolder(id, folder) {
  const item = state.interviews.find((interview) => interview.id === id);
  if (!item || (item.folder || "") === folder) return;
  try {
    await api(`/api/interviews/${id}`, { method: "PATCH", body: JSON.stringify({ folder }) });
  } catch (error) {
    alert(`Impossible de déplacer l'interview : ${error.message}`);
    return;
  }
  state.openFolders.add(folder);
  if (state.current?.id === id) {
    state.current.folder = folder;
    if (document.activeElement !== els.folder) els.folder.value = folder;
  }
  refresh();
}

function setView(view) {
  state.view = view;
  try { localStorage.setItem("view", view); } catch { /* storage unavailable */ }
  renderHistory();
}
els.viewFolders.addEventListener("click", () => setView("folders"));
els.viewAll.addEventListener("click", () => setView("all"));

let pollTimer = null;
// Full page while the engine is stopped; when it answers again, reload so the page matches the version now running.
function showClosed() {
  if (!els.offline.hidden) return;
  els.offline.hidden = false;
  els.audio.pause();
  const knock = () => fetch("/api/health").then((r) => r.ok ? location.reload() : Promise.reject()).catch(() => setTimeout(knock, 3000));
  setTimeout(knock, 3000);
}
async function refresh() {
  clearTimeout(pollTimer);
  try {
    state.interviews = await api("/api/interviews");
  } catch {
    if (els.offline.hidden) pollTimer = setTimeout(refresh, 3000);  // a server error, not a stop: try again
    return;
  }
  renderHistory();

  const current = state.current;
  if (current) {
    const summary = state.interviews.find((item) => item.id === current.id);
    if (!summary) {
      state.current = null;
      showCurrent();
    } else if (!isReady(current)) {
      if (summary.status === "done") {
        await openInterview(current.id);
      } else if (summary.status !== current.status || summary.stage !== current.stage || summary.progress !== current.progress) {
        await openInterview(current.id);  // fetches the text transcribed so far, if any
      }
    }
  } else if (!state.interviews.length) {
    showCurrent();
  }

  const busy = state.uploads.length || state.interviews.some((item) => item.status === "queued" || item.status === "processing");
  pollTimer = setTimeout(refresh, busy ? 1500 : 10000);
}

async function openInterview(id) {
  let data;
  try {
    data = await api(`/api/interviews/${id}`);
  } catch (error) {
    alert(`Impossible d'ouvrir cette interview : ${error.message}`);
    return;
  }
  const switching = state.current?.id !== id;
  state.current = data;
  if (location.hash.slice(1) !== id) history.replaceState(null, "", `#${id}`);
  if (switching) {
    state.editing = false;
    restorePanelsAfterEditing();
    state.currentIndex = -1;
    undoStack.length = 0;
    els.scroll.scrollTop = 0;
    state.openFolders.add(data.folder || "");
  }
  showCurrent();
  renderHistory();
}

// ---------- Interview view ----------

function showCurrent() {
  const current = state.current;
  applySidebar();
  els.empty.hidden = Boolean(current);
  els.doc.hidden = !current;
  els.docHead.hidden = !current;
  if (!current) {
    setupPlayer(false);
    return;
  }
  const ready = isReady(current);
  if (document.activeElement !== els.title) els.title.value = current.title;
  if (document.activeElement !== els.folder) els.folder.value = current.folder || "";
  const named = ready ? current.speakers.filter((speaker) => current.sentences.some((sentence) => sentence.speaker === speaker.id)) : [];
  els.meta.textContent = [
    dateLabel(current.created_at),
    durationLabel(current.duration),
    named.map((speaker) => speaker.name).join(", ") || null,
    LANGUAGES[current.language] || current.language,
    current.engine === "server" ? "Transcrite sur le serveur"
      : current.engine === "local" ? `Transcrite sur ce Mac${current.engine_note ? ` (${current.engine_note})` : ""}` : null,
    current.source_name,
  ].filter(Boolean).join(" · ");

  els.editToggle.hidden = !ready;
  els.exportBox.hidden = !ready;
  els.editToggle.classList.toggle("on", state.editing);
  els.editToggle.textContent = state.editing ? "Terminer les corrections" : "Corriger le texte";
  els.doc.classList.toggle("editing", state.editing && ready);
  els.editHint.hidden = !(state.editing && ready);
  const partial = isPartial(current);
  els.processing.hidden = ready;
  if (!ready) renderProcessing(partial);
  renderSpeakers(ready);
  renderTranscript(ready || partial, partial);
  setupPlayer(ready || partial);
  renderTimeline();
  renderFavoritePanel();
}

function renderFavoritePanel() {
  const current = state.current;
  const ready = isReady(current);
  const favorites = ready ? resolvedFavorites() : [];
  els.favToggle.textContent = favorites.length ? `★ ${favorites.length}` : "☆";
  els.favToggle.classList.toggle("on", state.favPanelOpen);
  els.favPanel.hidden = !(ready && state.favPanelOpen);
  els.favCount.textContent = favorites.length ? `(${favorites.length})` : "";
  els.favEmpty.hidden = favorites.length > 0;
  const names = new Map(ready ? current.speakers.map((speaker) => [speaker.id, speaker.name]) : []);
  els.favList.replaceChildren(...favorites.map(({ favorite, index, time }) => {
    const item = el("button", "fav-item");
    item.type = "button";
    const who = names.get(current.sentences[index].speaker) || "?";
    item.append(el("div", "fav-when", `${timecode(time)} · ${who}`), el("div", "fav-text", favorite.text));
    item.addEventListener("click", () => jumpTo(index, time));
    const li = el("li");
    li.append(item);
    return li;
  }));
}

function setFavoritePanel(open) {
  state.favPanelOpen = open;
  try { localStorage.setItem("favPanel", open ? "1" : "0"); } catch { /* storage unavailable */ }
  renderFavoritePanel();
}

// The interview list can be hidden to give the text more room (never with no interview open: it holds import and settings).
function setSidebar(open) {
  state.sidebarOpen = open;
  try { localStorage.setItem("sidebar", open ? "1" : "0"); } catch { /* storage unavailable */ }
  applySidebar();
}
function applySidebar() {
  els.app.classList.toggle("sidebar-hidden", !state.sidebarOpen && Boolean(state.current));
  const label = state.sidebarOpen ? "Masquer la liste des interviews" : "Afficher la liste des interviews";
  els.sidebarToggle.setAttribute("aria-label", label);
  els.sidebarToggle.title = `${label} (⌃⌘S)`;
}
els.sidebarToggle.addEventListener("click", () => setSidebar(!state.sidebarOpen));

// Correction mode hides both panels without changing the saved preference; leaving it brings back those it hid.
function hidePanelsForEditing() {
  state.beforeEdit = { sidebar: state.sidebarOpen, favorites: state.favPanelOpen };
  state.sidebarOpen = state.favPanelOpen = false;
}
function restorePanelsAfterEditing() {
  if (!state.beforeEdit) return;
  state.sidebarOpen ||= state.beforeEdit.sidebar;
  state.favPanelOpen ||= state.beforeEdit.favorites;
  state.beforeEdit = null;
}
els.favToggle.addEventListener("click", () => setFavoritePanel(!state.favPanelOpen));
els.favClose.addEventListener("click", () => setFavoritePanel(false));

const GUEST_COLORS = ["var(--guest)", "var(--guest2)", "var(--guest3)"];
function speakerColor(speaker) {
  if (speaker?.questions) return "var(--accent)";
  const guests = state.current.speakers.filter((s) => !s.questions);
  return GUEST_COLORS[guests.indexOf(speaker)] || "var(--muted)";
}
const timelineDuration = () => (Number.isFinite(els.audio.duration) && els.audio.duration > 0 ? els.audio.duration : state.current?.duration);

// One track per person who speaks, showing where each of their blocks sits; the favorites have their own track below.
function renderTimeline() {
  els.markers.replaceChildren();
  els.laneLabels.replaceChildren();
  els.laneTracks.replaceChildren();
  const current = state.current;
  const duration = timelineDuration();
  if (!current || !duration || !(isReady(current) || isPartial(current))) return;
  const ready = isReady(current);
  const lanes = ready ? current.speakers.filter((speaker) => current.sentences.some((sentence) => sentence.speaker === speaker.id)) : [];
  if (!ready) lanes.push({ id: null, name: "Texte", questions: false });  // voices not known yet: one track
  const pct = (t) => `${Math.min(100, (t / duration) * 100)}%`;
  for (const speaker of lanes) {
    const label = el("span", "lane-label", speaker.name);
    label.style.color = speaker.id ? speakerColor(speaker) : "var(--muted)";
    els.laneLabels.append(label);
    const track = el("div", "track");
    let block = null;
    current.sentences.forEach((sentence, index) => {
      if (speaker.id !== null && sentence.speaker !== speaker.id) { block = null; return; }
      if (!block) {
        block = { start: sentence.start, node: el("div", "segment") };
        block.node.style.background = speaker.id ? speakerColor(speaker) : "var(--strong)";
        track.append(block.node);
      }
      block.node.style.left = pct(block.start);
      block.node.style.width = `max(2px, calc(${pct(sentence.end)} - ${pct(block.start)}))`;
    });
    els.laneTracks.append(track);
  }
  if (!ready) return;
  els.laneLabels.append(el("span", "lane-label lane-fav", "★ Favoris"));
  els.laneTracks.append(el("div", "track"));
  for (const { favorite, index, time } of resolvedFavorites()) {
    const marker = el("button", "marker", "★");
    marker.type = "button";
    marker.style.left = pct(time);
    marker.title = `${timecode(time)} — ${favorite.text}`;
    marker.setAttribute("aria-label", `Favori à ${timecode(time)}`);
    marker.addEventListener("click", () => jumpTo(index, time));
    els.markers.append(marker);
  }
}

// ---------- Favorites: any excerpt, from a few words to several sentences ----------

// Where each favorite sits now: its character range in every sentence it covers, and when it starts.
// The text is looked up again each time, so a corrected sentence keeps its favorite (whole sentences if the words changed).
function resolvedFavorites() {
  const sentences = state.current?.sentences || [];
  const indexById = new Map(sentences.map((sentence, index) => [sentence.id, index]));
  const found = [];
  for (const favorite of state.current?.favorites || []) {
    const first = indexById.get(favorite.start);
    if (first === undefined) continue;  // its block was deleted: it comes back with ⌘Z
    const last = Math.max(first, indexById.get(favorite.end) ?? first);
    const joined = sentences.slice(first, last + 1).map((sentence) => sentence.text).join(" ");
    let from = joined.startsWith(favorite.text, favorite.offset) ? favorite.offset : joined.indexOf(favorite.text);
    let to = from + favorite.text.length;
    if (from < 0) [from, to] = [0, joined.length];
    const ranges = new Map();
    let base = 0;
    for (let index = first; index <= last; index++) {
      const length = sentences[index].text.length;
      const a = Math.max(from - base, 0), b = Math.min(to - base, length);
      if (b > a) ranges.set(index, [a, b]);
      base += length + 1;
    }
    if (!ranges.size) continue;
    const [index, [a]] = ranges.entries().next().value;
    const sentence = sentences[index];
    // shortcut: start time interpolated by characters within the sentence (±1 s); store word times if that is too loose
    const time = sentence.start + (a / Math.max(sentence.text.length, 1)) * (sentence.end - sentence.start);
    found.push({ favorite, ranges, index, time });
  }
  return found.sort((x, y) => x.time - y.time);
}

// What ⌘Z undoes, most recent last: a favorites change (with the list before it) or a deleted block (kept on the server).
const undoStack = [];

function saveFavorites(favorites, { undoable = true } = {}) {
  const before = state.current.favorites || [];
  if (undoable) undoStack.push({ favorites: before });
  state.current.favorites = favorites;
  hideFav();
  window.getSelection()?.removeAllRanges();
  renderTranscript(true);
  renderTimeline();
  renderFavoritePanel();
  const request = save({ favorites });
  if (undoable && favorites.length < before.length) request.then(() => tellUndo("Favori retiré — ⌘Z pour l'annuler"));
  return request;
}

function tellUndo(message) {
  els.saveState.textContent = message;
  clearTimeout(saveStateTimer);
  saveStateTimer = setTimeout(() => { els.saveState.textContent = ""; }, 6000);
}

function undo() {
  const last = undoStack.pop();
  if (!last?.favorites) return restoreBlock();  // blocks deleted before a reload are still on the server
  saveFavorites(last.favorites, { undoable: false }).then(() => tellUndo("Favoris rétablis"));
}

// The favorites list after toggling a whole sentence: removes what touches it, or adds it whole.
function toggledFavorites(index) {
  const sentence = state.current.sentences[index];
  const touching = new Set(resolvedFavorites().filter(({ ranges }) => ranges.has(index)).map(({ favorite }) => favorite));
  return touching.size
    ? state.current.favorites.filter((favorite) => !touching.has(favorite))
    : [...state.current.favorites || [], { id: `f${Date.now().toString(36)}`, start: sentence.id, end: sentence.id, offset: 0, text: sentence.text }];
}

// The selected words, widened to whole words, as a favorite; null if nothing in the transcript is selected.
function selectedExcerpt() {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!els.transcript.contains(range.commonAncestorContainer)) return null;
  let spans = [...els.transcript.querySelectorAll(".s")].filter((span) => range.intersectsNode(span));
  const offsetIn = (span, node, offset) => {
    const before = document.createRange();
    before.selectNodeContents(span);
    before.setEnd(node, offset);
    return before.toString().length;
  };
  if (spans.length > 1 && spans.at(-1).contains(range.endContainer) && offsetIn(spans.at(-1), range.endContainer, range.endOffset) === 0) spans = spans.slice(0, -1);
  if (!spans.length) return null;
  const sentences = spans.map((span) => state.current.sentences[Number(span.dataset.index)]);
  const firstText = sentences[0].text, lastText = sentences.at(-1).text;
  let from = spans[0].contains(range.startContainer) ? offsetIn(spans[0], range.startContainer, range.startOffset) : 0;
  let to = spans.at(-1).contains(range.endContainer) ? offsetIn(spans.at(-1), range.endContainer, range.endOffset) : lastText.length;
  // widen only a cut word: a selection ending just before a word must not swallow it
  while (from > 0 && /\S/.test(firstText[from - 1]) && /\S/.test(firstText[from] || "")) from--;
  while (to > 0 && to < lastText.length && /\S/.test(lastText[to - 1]) && /\S/.test(lastText[to])) to++;
  while (/\s/.test(firstText[from] || "")) from++;
  const text = sentences.length === 1
    ? firstText.slice(from, to)
    : [firstText.slice(from), ...sentences.slice(1, -1).map((sentence) => sentence.text), lastText.slice(0, to)].join(" ");
  if (!text.trim()) return null;
  return { id: `f${Date.now().toString(36)}`, start: sentences[0].id, end: sentences.at(-1).id, offset: from, text: text.trimEnd() };
}

function showExcerptFav(excerpt, range) {
  const button = el("button", "", "☆ Mettre le passage en favori");
  button.type = "button";
  button.title = "Touche Entrée";
  button.addEventListener("mousedown", (event) => event.preventDefault());  // keep the selection visible
  button.addEventListener("click", () => saveFavorites([...state.current.favorites || [], excerpt]));
  els.favPop.replaceChildren(button);
  placePopover(els.favPop, range);
}

function renderProcessing(partial = false) {
  const current = state.current;
  els.processing.replaceChildren();
  if (current.status === "error") {
    const retry = el("button", "primary", "Réessayer");
    retry.type = "button";
    retry.addEventListener("click", async () => {
      await api(`/api/interviews/${current.id}/retry`, { method: "POST" });
      await openInterview(current.id);
      refresh();
    });
    els.processing.append(el("h2", null, "La transcription a échoué"), el("p", "error-text", current.error || "Erreur inconnue."), retry,
      el("p", null, "Réessayez. Si l'erreur revient, transmettez les détails techniques à la personne qui vous a installé l'application."));
    if (current.details) {
      const details = el("details");
      details.append(el("summary", null, "Détails techniques"), el("pre", null, current.details));
      els.processing.append(details);
    }
    return;
  }
  const waiting = current.status === "queued";
  const bar = el("div", "bar");
  const fill = el("div");
  const percent = Math.round((current.progress || 0) * 100);
  fill.style.width = `${percent}%`;
  bar.append(fill);
  Object.entries({ role: "progressbar", "aria-label": "Progression", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": percent })
    .forEach(([name, value]) => bar.setAttribute(name, value));
  const left = current.stage_left;
  const when = left == null ? "" : left < 60 ? " · moins d'une minute pour cette étape" : ` · environ ${Math.round(left / 60)} min pour cette étape`;
  els.processing.append(
    el("h2", null, waiting ? "En attente de transcription" : `${current.stage || "Traitement"}…`),
    bar,
    ...(waiting ? [] : [el("p", "progress-text", `${percent} %${when}`)]),
    el("p", null, waiting
      ? "Elle démarrera dès que la transcription en cours sera terminée."
      : partial
        ? "Le début est déjà là : vous pouvez le lire et l'écouter. Les intervenants seront reconnus à la fin ; corrections et favoris seront alors possibles."
        : "Vous pouvez continuer à utiliser l'application pendant ce temps."),
  );
}

function renderSpeakers(ready) {
  els.speakers.replaceChildren();
  els.speakers.hidden = !ready || !state.editing;
  if (!ready || !state.editing) return;
  const used = new Set(state.current.sentences.map((sentence) => sentence.speaker));
  const heading = el("div", "speakers-head");
  heading.append(el("span", "kicker", "Intervenants"), el("span", "speakers-hint", "ou cliquez sur un nom dans la marge"));
  els.speakers.append(heading);
  for (const speaker of state.current.speakers) {
    if (!used.has(speaker.id) && !state.editing) continue;
    const chip = el("div", speaker.questions ? "speaker questions" : "speaker");
    const name = el("input");
    name.type = "text";
    name.value = speaker.name;
    name.size = Math.max(6, speaker.name.length);
    name.placeholder = "Nom";
    name.dataset.speaker = speaker.id;
    name.setAttribute("aria-label", speaker.questions ? "Nom de la personne qui pose les questions" : "Nom de la personne interviewée");
    name.addEventListener("input", () => { name.size = Math.max(6, name.value.length); });
    name.addEventListener("change", () => {
      const request = save({ speakers: [{ id: speaker.id, name: name.value }] }, { rerender: true });
      // the server keeps the journalist's name for the next interviews: say so, once it is saved
      if (speaker.questions && name.value.trim()) request.then(() => tellUndo("Nom retenu pour vos prochaines interviews"));
    });
    name.addEventListener("keydown", (event) => { if (event.key === "Enter") name.blur(); });

    const label = el("label");
    const box = el("input");
    box.type = "checkbox";
    box.checked = speaker.questions;
    box.addEventListener("change", () => save({ speakers: [{ id: speaker.id, questions: box.checked }] }, { rerender: true }));
    label.append(box, "Pose les questions");
    const pen = el("span", "pen", "✎");
    pen.setAttribute("aria-hidden", "true");
    pen.addEventListener("click", () => name.focus());
    chip.append(name, pen, label);
    els.speakers.append(chip);
  }
  if (state.editing) {
    const add = el("button", "add-speaker", "+ Intervenant");
    add.type = "button";
    add.addEventListener("click", () => {
      const taken = new Set(state.current.speakers.map((speaker) => speaker.id));
      let n = 0;
      while (taken.has(`S${n}`)) n++;
      const guests = state.current.speakers.filter((speaker) => !speaker.questions).length;
      save({ speakers: [{ id: `S${n}`, name: `Invité ${guests + 1}`, questions: false }] }, { rerender: true });
    });
    els.speakers.append(add);

    const rerun = el("div", "rerun");
    const count = el("select");
    count.setAttribute("aria-label", "Nombre d'intervenants");
    for (const value of ["", "1", "2", "3", "4", "5", "6"]) {
      const option = el("option", null, value ? `${value} intervenant${value === "1" ? "" : "s"}` : "Nombre automatique");
      option.value = value;
      count.append(option);
    }
    count.value = used.size <= 6 ? String(used.size) : "";
    const go = el("button", null, "Relancer la reconnaissance des voix");
    go.type = "button";
    go.addEventListener("click", () => rerunVoices(count.value ? Number(count.value) : null));
    rerun.append(count, go);
    els.speakers.append(rerun);
  }
}

async function rerunVoices(count) {
  const id = state.current.id;
  await Promise.allSettled([...pendingSaves]);
  try {
    state.current = await api(`/api/interviews/${id}/speakers`, { method: "POST", body: JSON.stringify({ count }) });
  } catch (error) {
    alert(`Impossible de relancer la reconnaissance des voix : ${error.message}`);
    return;
  }
  state.editing = false;
  showCurrent();
  refresh();
}

async function removeBlock(ids) {
  undoStack.push({ block: true });
  await save({ delete_sentences: ids }, { rerender: true });
  tellUndo("Bloc supprimé — ⌘Z pour le rétablir");
}

async function restoreBlock() {
  const current = state.current;
  if (!isReady(current)) return;
  await Promise.allSettled([...pendingSaves]);
  try {
    state.current = await api(`/api/interviews/${current.id}/restore`, { method: "POST" });
  } catch {
    els.saveState.textContent = "Aucun bloc supprimé à rétablir";
    return;
  }
  showCurrent();
  els.saveState.textContent = "Bloc rétabli";
}

function renderTranscript(visible, partial = false) {
  hideAssign();
  hideSpeakerPop();
  hideFav();
  els.transcript.replaceChildren();
  if (!visible) return;
  const speakers = new Map(state.current.speakers.map((speaker) => [speaker.id, speaker]));
  let text = null;
  let lastSpeaker = null;
  let blockIds = [];
  let previousEnd = 0;
  const favoriteRanges = new Map();
  if (visible && isReady(state.current)) {
    for (const { ranges, index: first } of resolvedFavorites()) {
      for (const [index, [a, b]] of ranges) {
        if (!favoriteRanges.has(index)) favoriteRanges.set(index, []);
        favoriteRanges.get(index).push([a, b, index === first]);
      }
    }
  }
  state.current.sentences.forEach((sentence, index) => {
    // voices are not known yet in a partial transcript: start a new paragraph at each real pause instead
    const pause = partial && sentence.start - previousEnd > 0.9;
    previousEnd = sentence.end;
    if (sentence.speaker !== lastSpeaker || !text || pause) {
      const speaker = speakers.get(sentence.speaker) || { name: "?", questions: false };
      const para = el("div", speaker.questions ? "para question" : "para");
      const margin = el("div", "margin");
      if (!partial) {
        const who = el("button", "who", speaker.name);
        who.type = "button";
        who.dataset.speaker = sentence.speaker;
        who.dataset.index = index;
        who.setAttribute("aria-haspopup", "dialog");
        who.style.color = speakerColor(speakers.get(sentence.speaker));
        margin.append(who);
      }
      const stamp = el("button", "tc", timecode(sentence.start));
      stamp.type = "button";
      stamp.dataset.index = index;
      margin.append(stamp);
      const body = el("div", "body");
      text = el("p", "text");
      body.append(text);
      if (state.editing) {
        const ids = (blockIds = []);
        const remove = el("button", "remove-block", "Supprimer");
        remove.type = "button";
        remove.addEventListener("click", () => removeBlock(ids));
        body.append(remove);
      }
      para.append(margin, body);
      els.transcript.append(para);
      lastSpeaker = sentence.speaker;
    }
    if (text.childNodes.length) text.append(" ");
    const span = el("span", "s");
    const marks = state.editing ? [] : favoriteRanges.get(index) || [];
    let position = 0;
    for (const [a, b, starts] of marks.sort((x, y) => x[0] - y[0])) {
      const from = Math.max(a, position);
      if (b <= from) continue;
      span.append(sentence.text.slice(position, from), el("mark", starts && from === a ? "fav fav-start" : "fav", sentence.text.slice(from, b)));
      position = b;
    }
    span.append(sentence.text.slice(position));
    span.dataset.index = index;
    if (state.editing) {
      try { span.contentEditable = "plaintext-only"; } catch { span.contentEditable = "true"; }
      span.spellcheck = true;
    }
    if (index === state.currentIndex) span.classList.add("current");
    text.append(span);
    blockIds.push(sentence.id);
  });
}

// ---------- Saving corrections ----------

let saveStateTimer = null;
function save(change, { rerender = false } = {}) {
  const id = state.current.id;
  els.saveState.textContent = "Enregistrement…";
  const request = (async () => {
    try {
      // keepalive lets the request finish even if the page is being closed
      const data = await api(`/api/interviews/${id}`, { method: "PATCH", body: JSON.stringify(change), keepalive: true });
      if (state.current?.id !== id) return;
      if (rerender) {
        state.current = data;
        showCurrent();
      }
      if (change.title !== undefined || change.folder !== undefined) {
        state.current.title = data.title;
        state.current.folder = data.folder;
        state.openFolders.add(data.folder || "");
        refresh();
      }
      els.saveState.textContent = "Modifications enregistrées";
      clearTimeout(saveStateTimer);
      saveStateTimer = setTimeout(() => { els.saveState.textContent = ""; }, 2500);
    } catch (error) {
      els.saveState.textContent = `Échec de l'enregistrement : ${error.message}`;
    }
  })();
  pendingSaves.add(request);
  request.finally(() => pendingSaves.delete(request));
  return request;
}

function sentenceText(span) {
  return span.textContent.replace(/\s+/g, " ").trim();
}

let assignIndex = -1;
function showAssign(span) {
  assignIndex = Number(span.dataset.index);
  const sentence = state.current.sentences[assignIndex];
  els.assign.replaceChildren(el("span", "assign-label", "Dit par"));
  for (const speaker of state.current.speakers) {
    const button = el("button", speaker.id === sentence.speaker ? "on" : "", speaker.name);
    button.type = "button";
    button.addEventListener("mousedown", (event) => event.preventDefault()); // keep the caret in the sentence
    button.addEventListener("click", () => assignSpeaker(assignIndex, speaker.id));
    els.assign.append(button);
  }
  placePopover(els.assign, span);
}

function placePopover(pop, span) {
  pop.hidden = false;
  pop.style.left = "0px"; // measure the toolbar at full width before placing it
  const docBox = els.doc.getBoundingClientRect();
  const line = span.getClientRects()[0] || span.getBoundingClientRect();
  const maxLeft = els.doc.clientWidth - pop.offsetWidth - 8;
  pop.style.left = `${Math.max(0, Math.min(line.left - docBox.left, maxLeft))}px`;
  pop.style.top = `${line.top - docBox.top - pop.offsetHeight - 6}px`;
}

let favIndex = -1;
function showFav(span) {
  favIndex = Number(span.dataset.index);
  const on = resolvedFavorites().some(({ ranges }) => ranges.has(favIndex));
  const button = el("button", on ? "on" : "", on ? "★ Retirer des favoris" : "☆ Favori");
  button.type = "button";
  button.title = "Touche F pour la phrase en cours de lecture";
  const index = favIndex;
  button.addEventListener("click", () => saveFavorites(toggledFavorites(index)));
  els.favPop.replaceChildren(button);
  placePopover(els.favPop, span);
}

function hideFav() {
  els.favPop.hidden = true;
  favIndex = -1;
}

// From the name in the margin: rename that person everywhere, say whether they ask the questions,
// or say that this block is in fact someone else's.
let speakerPopIndex = -1;
function showSpeakerPop(who) {
  hideFav();
  const index = Number(who.dataset.index);
  const current = state.current;
  const speaker = current.speakers.find((s) => s.id === who.dataset.speaker);
  if (!speaker) return;
  speakerPopIndex = index;
  const block = [];
  for (let i = index; i < current.sentences.length && current.sentences[i].speaker === speaker.id; i++) block.push(current.sentences[i]);

  const name = el("input");
  name.type = "text";
  name.value = speaker.name;
  name.spellcheck = false;
  const rename = () => {
    const value = name.value.trim();
    if (!value || value === speaker.name) return;
    hideSpeakerPop();
    const request = save({ speakers: [{ id: speaker.id, name: value }] }, { rerender: true });
    if (speaker.questions) request.then(() => tellUndo("Nom retenu pour vos prochaines interviews"));
  };
  name.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); rename(); }
    if (event.key === "Escape") { event.preventDefault(); hideSpeakerPop(); who.focus(); }
  });
  name.addEventListener("change", rename);
  const nameRow = el("label", "pop-row");
  nameRow.append(el("span", "pop-label", "Nom"), name);

  const asks = el("label", "pop-check");
  const box = el("input");
  box.type = "checkbox";
  box.checked = speaker.questions;
  box.addEventListener("change", () => { hideSpeakerPop(); save({ speakers: [{ id: speaker.id, questions: box.checked }] }, { rerender: true }); });
  asks.append(box, " Pose les questions (texte en gras)");

  const parts = [nameRow, asks];
  const others = current.speakers.filter((s) => s.id !== speaker.id);
  if (others.length) {
    const said = el("div", "pop-said");
    said.append(el("span", "pop-label", block.length > 1 ? "Ce passage est en fait dit par" : "Cette phrase est en fait dite par"));
    const row = el("div", "pop-buttons");
    for (const other of others) {
      const button = el("button", null, other.name);
      button.type = "button";
      button.addEventListener("click", () => {
        hideSpeakerPop();
        save({ sentences: block.map((sentence) => ({ id: sentence.id, speaker: other.id })) }, { rerender: true });
      });
      row.append(button);
    }
    said.append(row);
    parts.push(said);
  }
  els.speakerPop.replaceChildren(...parts);
  els.speakerPop.hidden = false;
  const docBox = els.doc.getBoundingClientRect();
  const whoBox = who.getBoundingClientRect();
  els.speakerPop.style.left = `${Math.max(0, whoBox.left - docBox.left)}px`;
  els.speakerPop.style.top = `${whoBox.bottom - docBox.top + 4}px`;
  name.focus();
  name.select();
}

function hideSpeakerPop() {
  els.speakerPop.hidden = true;
  speakerPopIndex = -1;
}

function hideAssign() {
  els.assign.hidden = true;
  assignIndex = -1;
}

async function assignSpeaker(index, speakerId) {
  const sentence = state.current.sentences[index];
  if (!sentence || sentence.speaker === speakerId) return;
  const change = { id: sentence.id, speaker: speakerId };
  const span = els.transcript.querySelector(`.s[data-index="${index}"]`);
  if (span && sentenceText(span) !== sentence.text) change.text = sentenceText(span);
  await save({ sentences: [change] }, { rerender: true });
  els.transcript.querySelector(`.s[data-index="${index}"]`)?.focus();
}

els.transcript.addEventListener("click", (event) => {
  const who = event.target.closest(".who");
  if (who) return speakerPopIndex === Number(who.dataset.index) ? hideSpeakerPop() : showSpeakerPop(who);
  const stamp = event.target.closest(".tc");
  if (stamp) return playFrom(Number(stamp.dataset.index));
  if (state.editing) return;
  const ready = isReady(state.current);  // favorites would be lost when the final transcript arrives
  const excerpt = ready && selectedExcerpt();
  if (excerpt) return showExcerptFav(excerpt, window.getSelection().getRangeAt(0));
  const span = event.target.closest(".s");
  if (!span) return hideFav();
  playFrom(Number(span.dataset.index));
  if (ready) showFav(span);
});

els.transcript.addEventListener("focusin", (event) => {
  const span = event.target.closest(".s");
  if (span && state.editing) showAssign(span);
});

const textSaveTimers = new Map();
function saveSentenceText(span) {
  const index = Number(span.dataset.index);
  clearTimeout(textSaveTimers.get(index));
  textSaveTimers.delete(index);
  const sentence = state.current?.sentences[index];
  const text = sentenceText(span);
  if (!sentence || text === sentence.text) return;
  sentence.text = text;
  save({ sentences: [{ id: sentence.id, text }] });
}

// Save while typing too, so closing the tab right after a correction doesn't lose it.
els.transcript.addEventListener("input", (event) => {
  const span = event.target.closest(".s");
  if (!span || !state.editing) return;
  const index = Number(span.dataset.index);
  clearTimeout(textSaveTimers.get(index));
  textSaveTimers.set(index, setTimeout(() => saveSentenceText(span), 800));
});

window.addEventListener("pagehide", () => {
  const span = document.activeElement?.closest?.(".s");
  if (span && state.editing) saveSentenceText(span);
});

els.transcript.addEventListener("focusout", (event) => {
  const span = event.target.closest(".s");
  if (!span || !state.editing) return;
  saveSentenceText(span);
  setTimeout(() => {
    if (!document.activeElement?.closest?.(".s")) hideAssign();
  }, 0);
});

els.transcript.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.closest(".s")) {
    event.preventDefault();
    event.target.blur();
  }
});

els.editToggle.addEventListener("click", () => {
  if (document.activeElement?.closest?.(".s")) document.activeElement.blur();
  // correction mode adds lines under each block: keep the sentence being read at the same height on screen
  const top = els.scroll.getBoundingClientRect().top;
  const anchor = [...els.transcript.querySelectorAll(".s")].find((span) => span.getBoundingClientRect().bottom > top);
  const before = anchor?.getBoundingClientRect().top;
  state.editing = !state.editing;
  if (state.editing) hidePanelsForEditing();
  else restorePanelsAfterEditing();
  showCurrent();
  const again = anchor && els.transcript.querySelector(`.s[data-index="${anchor.dataset.index}"]`);
  if (again) els.scroll.scrollTop += again.getBoundingClientRect().top - before;
});

els.title.addEventListener("change", () => save({ title: els.title.value }));
els.moreButton.addEventListener("click", (event) => {
  event.stopPropagation();
  els.exportMenu.hidden = true;
  els.moreMenu.hidden = !els.moreMenu.hidden;
});
els.moreMenu.addEventListener("click", (event) => event.stopPropagation());  // typing a folder name keeps it open
els.folder.addEventListener("change", () => save({ folder: els.folder.value }));
els.folder.addEventListener("keydown", (event) => { if (event.key === "Enter") els.folder.blur(); });
els.title.addEventListener("keydown", (event) => { if (event.key === "Enter") els.title.blur(); });

els.exportButton.addEventListener("click", (event) => {
  event.stopPropagation();
  els.moreMenu.hidden = true;
  els.exportMenu.hidden = !els.exportMenu.hidden;
});
for (const [link, format] of [[els.exportDocx, "docx"], [els.exportTxt, "txt"]]) {
  link.addEventListener("click", async (event) => {
    event.preventDefault();
    els.exportMenu.hidden = true;
    await Promise.allSettled([...pendingSaves]);
    location.href = `/api/interviews/${state.current.id}/export?format=${format}`;
  });
}
document.addEventListener("click", (event) => {
  els.exportMenu.hidden = true;
  els.moreMenu.hidden = true;
  if (!event.target.closest?.("#speaker-pop, .who")) hideSpeakerPop();
  if (!event.target.closest?.("#transcript, #fav-pop")) hideFav();  // the transcript handles its own clicks
});

els.deleteButton.addEventListener("click", async () => {
  const current = state.current;
  if (!current || !confirm(`Supprimer « ${current.title} » ? La transcription et l'enregistrement seront effacés.`)) return;
  await api(`/api/interviews/${current.id}`, { method: "DELETE" });
  state.current = null;
  history.replaceState(null, "", location.pathname);
  await refresh();
  if (state.interviews[0]) await openInterview(state.interviews[0].id);
  else showCurrent();
});

els.quitButton.addEventListener("click", async () => {
  if (!confirm("Quitter Interviews ? Une transcription en cours sera interrompue — vous pourrez la relancer plus tard.")) return;
  try {
    await api("/api/shutdown", { method: "POST" });
  } catch {
    // the server may close the connection before answering; that's the point
  }
  clearTimeout(pollTimer);
  showClosed();
});

// ---------- Remote transcription settings ----------

function showServer(settings) {
  state.server = settings;
  els.localOnlyRow.hidden = !settings.configured;
  els.settingsStatus.textContent = settings.configured
    ? `Actif : ${settings.url}. Les interviews y sont transcrites, sauf si « Transcrire sur ce Mac uniquement » est cochée ; s'il est injoignable, ce Mac prend le relais.`
    : "Aucun serveur réglé : les interviews sont transcrites sur ce Mac.";
  els.settingsRemove.hidden = !settings.configured;
  els.settingsTest.hidden = !settings.configured;
}

async function settingsAction(request, success) {
  els.settingsMessage.textContent = "Vérification…";
  try {
    const result = await request();
    if (result && "configured" in result) showServer(result);
    els.settingsMessage.textContent = result?.warning || success;
  } catch (error) {
    els.settingsMessage.textContent = error.message;
  }
}

els.settingsButton.addEventListener("click", () => {
  els.settingsMessage.textContent = "";
  els.settingsUrl.value = state.server.url || "";
  els.settingsKey.value = "";
  els.settingsKey.placeholder = state.server.configured ? "Clé enregistrée — laissez vide pour la garder" : "Collez la clé reçue";
  els.settings.showModal();
});
els.settingsSave.addEventListener("click", () => settingsAction(async () => {
  const body = { url: els.settingsUrl.value, key: els.settingsKey.value };
  const result = await api("/api/settings/transcription", { method: "PUT", body: JSON.stringify(body) });
  els.settingsKey.value = "";  // the key does not stay on screen
  return result;
}, "Serveur enregistré : il répond et la clé est acceptée."));
els.settingsTest.addEventListener("click", () => settingsAction(
  () => api("/api/settings/transcription/test", { method: "POST" }), "Le serveur répond et la clé est acceptée."));
els.settingsRemove.addEventListener("click", () => settingsAction(
  () => api("/api/settings/transcription", { method: "DELETE" }), "Serveur retiré : les interviews seront transcrites sur ce Mac."));

// ---------- Player ----------

function setupPlayer(ready) {
  els.player.hidden = !ready;
  const audio = els.audio;
  if (!ready) {
    if (audio.dataset.id) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      delete audio.dataset.id;
    }
    return;
  }
  if (audio.dataset.id !== state.current.id) {
    audio.src = `/api/interviews/${state.current.id}/audio`;
    audio.dataset.id = state.current.id;
    audio.playbackRate = audio.defaultPlaybackRate = Number(els.rate.value);
    updateClock();
  }
}

// From a star or the favorites panel the sentence may be far away: bring it to the middle of the view.
const scrollBehavior = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

// Only moves the playhead: a paused recording stays paused, Space starts it from the favorite.
function jumpTo(index, time) {
  const sentence = state.current?.sentences[index];
  if (!sentence) return;
  els.audio.currentTime = time ?? sentence.start;
  setCurrent(index, false);
  state.lastManualScroll = 0;  // an explicit jump wins over a recent manual scroll
  els.transcript.querySelector(`.s[data-index="${index}"]`)?.scrollIntoView({ block: "center", behavior: scrollBehavior() });
}

function playFrom(index, time) {
  const sentence = state.current?.sentences[index];
  if (!sentence) return;
  els.audio.currentTime = time ?? sentence.start;
  setCurrent(index, false);
  els.audio.play().catch(() => {});
}

function togglePlay() {
  if (els.audio.paused) els.audio.play().catch(() => {});
  else els.audio.pause();
}

function nudge(delta) {
  const audio = els.audio;
  audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + delta));
}

function updateClock() {
  const { currentTime, duration } = els.audio;
  els.time.textContent = timecode(currentTime);
  els.duration.textContent = Number.isFinite(duration) ? timecode(duration) : "--:--";
  if (!state.seeking && Number.isFinite(duration) && duration > 0) {
    els.seek.value = Math.round((currentTime / duration) * 1000);
  }
  const total = timelineDuration();
  if (total) els.playhead.style.left = `${Math.min(100, (currentTime / total) * 100)}%`;
}

function sentenceAt(time) {
  const list = state.current?.sentences;
  if (!list?.length) return -1;
  let low = 0, high = list.length - 1, found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (list[mid].start <= time + 0.05) { found = mid; low = mid + 1; } else { high = mid - 1; }
  }
  return found;
}

function setCurrent(index, scroll) {
  els.transcript.querySelector(".s.current")?.classList.remove("current");
  state.currentIndex = index;
  const span = index >= 0 ? els.transcript.querySelector(`.s[data-index="${index}"]`) : null;
  if (!span) return;
  span.classList.add("current");
  if (scroll && !state.editing && Date.now() - state.lastManualScroll > 4000) {
    const box = els.scroll.getBoundingClientRect();
    const rect = span.getBoundingClientRect();
    if (rect.top < box.top + box.height * 0.2 || rect.bottom > box.top + box.height * 0.7) {
      span.scrollIntoView({ block: "center", behavior: scrollBehavior() });
    }
  }
}

function tick() {
  updateClock();
  const index = sentenceAt(els.audio.currentTime);
  if (index !== state.currentIndex) setCurrent(index, !els.audio.paused);
}

let looping = false;
function startLoop() {
  if (looping) return;
  looping = true;
  const step = () => {
    tick();
    if (els.audio.paused) { looping = false; return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

els.audio.addEventListener("play", () => { els.play.classList.add("playing"); startLoop(); });
els.audio.addEventListener("pause", () => els.play.classList.remove("playing"));
els.audio.addEventListener("loadedmetadata", () => { updateClock(); renderTimeline(); });
els.audio.addEventListener("seeked", tick);
els.audio.addEventListener("timeupdate", tick); // also covers tabs where animation frames are throttled
els.play.addEventListener("click", togglePlay);
els.back.addEventListener("click", () => nudge(-5));
els.forward.addEventListener("click", () => nudge(5));
els.seek.addEventListener("input", () => {
  state.seeking = true;
  const { duration } = els.audio;
  if (Number.isFinite(duration)) els.audio.currentTime = (els.seek.value / 1000) * duration;
});
els.seek.addEventListener("change", () => { state.seeking = false; });
els.rate.addEventListener("change", () => {
  els.audio.playbackRate = els.audio.defaultPlaybackRate = Number(els.rate.value);
  try { localStorage.setItem("rate", els.rate.value); } catch { /* storage unavailable */ }
});
for (const type of ["wheel", "touchmove"]) {
  els.scroll.addEventListener(type, () => { state.lastManualScroll = Date.now(); }, { passive: true });
}

document.addEventListener("keydown", (event) => {
  const target = event.target;
  if (event.defaultPrevented) return;
  if (event.metaKey && event.ctrlKey && event.key.toLowerCase() === "s") {  // ⌃⌘S: the Mac shortcut for a sidebar
    event.preventDefault();
    setSidebar(!state.sidebarOpen);
    return;
  }
  if (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
  // ⌘Z outside a text field undoes the last deleted block or favorites change (inside one, it undoes typing as usual)
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
    event.preventDefault();
    undo();
    return;
  }
  if (!state.current || els.player.hidden) return;
  if (favoriteKey(event)) return;
  if (event.key === " " && !(target instanceof HTMLButtonElement)) {
    event.preventDefault();
    togglePlay();
  } else if (event.key === "ArrowLeft") {
    nudge(-5);
  } else if (event.key === "ArrowRight") {
    nudge(5);
  }
});

// Favorites without the mouse: F for the sentence being played, ⇧← ⇧→ to select a passage word by word, Entrée to keep it.
function favoriteKey(event) {
  if (event.metaKey || event.ctrlKey || event.altKey || state.editing || !isReady(state.current)) return false;
  const selection = window.getSelection();
  const selecting = selection.rangeCount && !selection.isCollapsed && els.transcript.contains(selection.anchorNode);
  if (event.key.toLowerCase() === "f" && !event.shiftKey) {
    if (state.currentIndex < 0) return false;
    saveFavorites(toggledFavorites(state.currentIndex));
  } else if (event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    if (!selecting) {
      const span = els.transcript.querySelector(`.s[data-index="${Math.max(state.currentIndex, 0)}"]`);
      if (!span) return false;
      const start = document.createRange();
      start.setStart(span, 0);
      selection.removeAllRanges();
      selection.addRange(start);
    }
    selection.modify("extend", event.key === "ArrowRight" ? "forward" : "backward", "word");
    const excerpt = selectedExcerpt();
    if (excerpt) showExcerptFav(excerpt, selection.getRangeAt(0));
  } else if (event.key === "Enter" && selecting) {
    const excerpt = selectedExcerpt();
    if (!excerpt) return false;
    saveFavorites([...state.current.favorites || [], excerpt]);
  } else if (event.key === "Escape" && (selecting || !els.favPop.hidden)) {
    selection.removeAllRanges();
    hideFav();
  } else {
    return false;
  }
  event.preventDefault();
  return true;
}

// ---------- Import ----------

function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    form.append("local_only", state.server.configured && els.localOnly.checked ? "true" : "false");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/interviews");
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    xhr.onload = () => (xhr.status < 300 ? resolve(JSON.parse(xhr.responseText)) : reject(new Error(xhr.statusText || `HTTP ${xhr.status}`)));
    xhr.onerror = () => reject(new Error("connexion interrompue"));
    xhr.send(form);
  });
}

async function importFiles(files) {
  for (const file of files) {
    const upload = { name: file.name, progress: 0 };
    state.uploads.push(upload);
    renderHistory();
    try {
      const { id } = await uploadFile(file, (progress) => { upload.progress = progress; renderHistory(); });
      state.uploads.splice(state.uploads.indexOf(upload), 1);
      await refresh();
      await openInterview(id);
    } catch (error) {
      state.uploads.splice(state.uploads.indexOf(upload), 1);
      renderHistory();
      alert(`Impossible d'importer « ${file.name} » : ${error.message}`);
    }
  }
}

for (const button of [$("import-button"), $("empty-import")]) {
  button.addEventListener("click", () => els.fileInput.click());
}
els.fileInput.addEventListener("change", () => {
  importFiles([...els.fileInput.files]);
  els.fileInput.value = "";
});

let dragDepth = 0;
const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes("Files");
window.addEventListener("dragenter", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth++;
  els.drop.hidden = false;
});
window.addEventListener("dragover", (event) => { if (hasFiles(event)) event.preventDefault(); });
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) els.drop.hidden = true;
});
window.addEventListener("drop", (event) => {
  event.preventDefault();
  dragDepth = 0;
  els.drop.hidden = true;
  const files = [...(event.dataTransfer?.files || [])];
  if (files.length) importFiles(files);
});

// ---------- Start ----------

(async function init() {
  try {
    const rate = localStorage.getItem("rate");
    if (rate) els.rate.value = rate;
    if (localStorage.getItem("view") === "all") state.view = "all";
    const panel = localStorage.getItem("favPanel");
    if (panel !== null) state.favPanelOpen = panel === "1";
    state.sidebarOpen = localStorage.getItem("sidebar") !== "0";
  } catch { /* storage unavailable */ }
  try { showServer(await api("/api/settings/transcription")); } catch { /* the app works without it */ }
  await refresh();
  const wanted = state.interviews.find((item) => item.id === location.hash.slice(1)) || state.interviews[0];
  if (wanted) await openInterview(wanted.id);
  else showCurrent();
})();
