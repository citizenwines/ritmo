
/* ============================================================================
   RITMO — DINAMIČKI PROFILI, PRISUTNOST, ZAKLJUČAVANJE SEGMENATA I SINKRONIZACIJA
   (Bez ugrađenih osobnih podataka u kodu — profili se učitavaju iz baze ili datoteke)
   ============================================================================ */

const RitmoCollab = (() => {
  const AVATAR_PALETTE = [
    { color: "#e11d48", bg: "#ffe4e6" },
    { color: "#9333ea", bg: "#f3e8ff" },
    { color: "#0284c7", bg: "#e0f2fe" },
    { color: "#059669", bg: "#d1fae5" },
    { color: "#d97706", bg: "#fef3c7" },
    { color: "#4f46e5", bg: "#e0e7ff" },
    { color: "#0d9488", bg: "#ccfbf1" },
    { color: "#c2410c", bg: "#ffedd5" }
  ];

  const PALETTES = {
    ritmo:   { name: "RITMO Crvena", accent: "#da3039", hover: "#b2272e", topbar: "#da3039" },
    ocean:   { name: "Plava",        accent: "#0284c7", hover: "#0369a1", topbar: "#0369a1" },
    emerald: { name: "Smaragdna",    accent: "#059669", hover: "#047857", topbar: "#047857" },
    amber:   { name: "Jantarna",     accent: "#d97706", hover: "#b45309", topbar: "#b45309" },
    violet:  { name: "Ljubičasta",   accent: "#7c3aed", hover: "#6d28d9", topbar: "#6d28d9" },
    custom:  { name: "Po želji",     accent: "#da3039", hover: "#b2272e", topbar: "#da3039" }
  };

  const DEFAULT_USER_PREFS = {
    theme: "light",
    palette: "ritmo",
    customColor: "#da3039",
    uiScale: 100,
    sidebarHidden: false,
    autosave: true,
    pvLyricSize: 16.5,
    pvChordSize: 15,
    pvLineGap: 7,
    pvBlockGap: 18,
    pvSpacingPreset: "normal",
    pvCompact: false,
    previewLayers: { chords: true, melody: true, highlights: true, notes: true, notation: true, audio: true },
    quickNotes: ["na stih", "dum", "trz.", "prijelaz", "dva takta", "stop", "n.c.", "okt.", "arpeggio"]
  };

  const DB_NAME = "RitmoDB_v4";
  const STORE_DATA = "appData";
  const STORE_PROFILES = "userProfiles";
  const STORE_HANDLES = "fsHandles";

  const SESSION_USER_KEY = "ritmo_session_user_v4";
  const CLIENT_ID_KEY = "ritmo_client_id_v4";
  const FIREBASE_URL_KEY = "ritmo_firebase_url_v4";
  const LOCK_TTL_MS = 22000;
  const PRESENCE_TTL_MS = 20000;

  let clientId = sessionStorage.getItem(CLIENT_ID_KEY);
  if (!clientId) {
    clientId = "tab_" + Math.random().toString(36).slice(2, 9);
    sessionStorage.setItem(CLIENT_ID_KEY, clientId);
  }

  let members = []; // Populated dynamically from Firebase / shared folder / private JSON / manual creation
  let currentUserId = sessionStorage.getItem(SESSION_USER_KEY) || null;
  let dirHandle = null;
  let firebaseUrl = (localStorage.getItem(FIREBASE_URL_KEY) || "").trim().replace(/\/+$/, "");
  let bc = null;
  let heartbeatTimer = null;
  let pollTimer = null;
  let lastCloudRev = 0;
  let lastFolderMtime = 0;

  let presenceMap = new Map();
  let callbacks = {
    onRemoteState: null,
    onPresenceChange: null,
    onSyncStatus: null
  };

  function getMembers() { return members; }
  function setMembers(list) {
    members = Array.isArray(list) ? list.filter(m => m && m.id && m.name) : [];
  }
  function createMemberObj(name) {
    const clean = String(name || "").trim();
    const id = clean.toLowerCase()
      .replace(/[čć]/g, "c").replace(/š/g, "s").replace(/ž/g, "z").replace(/đ/g, "dj")
      .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || ("u_" + Date.now().toString(36));
    const words = clean.split(/\s+/).filter(Boolean);
    const initials = words.length >= 2
      ? (words[0][0] + words[1][0]).toUpperCase()
      : clean.slice(0, 2).toUpperCase();
    const pal = AVATAR_PALETTE[members.length % AVATAR_PALETTE.length];
    return { id, name: clean, initials, color: pal.color, bg: pal.bg };
  }

  function getMember(id) { return members.find(m => m.id === id) || null; }
  function getCurrentUser() { return getMember(currentUserId); }
  function setCurrentUser(userId) {
    currentUserId = userId;
    if (userId) sessionStorage.setItem(SESSION_USER_KEY, userId);
    else sessionStorage.removeItem(SESSION_USER_KEY);
  }
  function getDefaultPrefs() { return JSON.parse(JSON.stringify(DEFAULT_USER_PREFS)); }

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB nije dostupan"));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DATA)) db.createObjectStore(STORE_DATA);
        if (!db.objectStoreNames.contains(STORE_PROFILES)) db.createObjectStore(STORE_PROFILES);
        if (!db.objectStoreNames.contains(STORE_HANDLES)) db.createObjectStore(STORE_HANDLES);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(store, key) {
    try {
      const db = await openDB();
      return await new Promise((res, rej) => {
        const tx = db.transaction(store, "readonly");
        const r = tx.objectStore(store).get(key);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    } catch (e) { return null; }
  }

  async function idbPut(store, key, val) {
    try {
      const db = await openDB();
      await new Promise((res, rej) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).put(val, key);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    } catch (e) {}
  }

  function mergePrefs(def, src) {
    return {
      ...def,
      ...src,
      previewLayers: { ...def.previewLayers, ...(src.previewLayers || {}) },
      quickNotes: Array.isArray(src.quickNotes) ? src.quickNotes : [...def.quickNotes]
    };
  }

  async function loadUserPrefs(userId) {
    const def = getDefaultPrefs();
    if (!userId) return def;

    if (dirHandle) {
      const remoteP = await readFolderJson(["profiles", `profile_${userId}.json`]);
      if (remoteP && typeof remoteP === "object") {
        const merged = mergePrefs(def, remoteP);
        await idbPut(STORE_PROFILES, userId, merged);
        return merged;
      }
    }
    if (firebaseUrl) {
      try {
        const r = await fetch(`${firebaseUrl}/profiles/${userId}.json`);
        if (r.ok) {
          const data = await r.json();
          if (data && typeof data === "object") {
            const merged = mergePrefs(def, data);
            await idbPut(STORE_PROFILES, userId, merged);
            return merged;
          }
        }
      } catch (e) {}
    }
    const localP = await idbGet(STORE_PROFILES, userId);
    if (localP && typeof localP === "object") return mergePrefs(def, localP);
    return def;
  }

  async function saveUserPrefs(userId, prefsObj) {
    if (!userId) return;
    await idbPut(STORE_PROFILES, userId, prefsObj);
    if (dirHandle) await writeFolderJson(["profiles", `profile_${userId}.json`], prefsObj);
    if (firebaseUrl) {
      fetch(`${firebaseUrl}/profiles/${userId}.json`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prefsObj)
      }).catch(() => {});
    }
    broadcast({ type: "profile_updated", userId, clientId });
  }

  async function loadSharedState(fallbackInitial) {
    if (firebaseUrl) {
      try {
        const r = await fetch(`${firebaseUrl}/sharedState.json`);
        if (r.ok) {
          const d = await r.json();
          if (d && (Array.isArray(d.songs) || Array.isArray(d.members))) {
            lastCloudRev = d.rev || Date.now();
            if (Array.isArray(d.members)) setMembers(d.members);
            await idbPut(STORE_DATA, "main", d);
            return d;
          }
        }
      } catch (e) {}
    }
    if (dirHandle) {
      const fData = await readFolderJson(["ritmo-db.json"]);
      if (fData && (Array.isArray(fData.songs) || Array.isArray(fData.members))) {
        lastCloudRev = fData.rev || Date.now();
        if (Array.isArray(fData.members)) setMembers(fData.members);
        await idbPut(STORE_DATA, "main", fData);
        return fData;
      }
    }
    const local = await idbGet(STORE_DATA, "main");
    if (local && (Array.isArray(local.songs) || Array.isArray(local.members))) {
      if (Array.isArray(local.members)) setMembers(local.members);
      return local;
    }
    return JSON.parse(JSON.stringify(fallbackInitial));
  }

  function mergeSharedStates(localState, incomingState) {
    if (!incomingState) return localState;
    if (!localState) return incomingState;

    // Merge members deduplicated by id
    const memMap = new Map();
    [...(localState.members || []), ...(incomingState.members || [])].forEach(m => {
      if (m && m.id && m.name) memMap.set(m.id, m);
    });
    const mergedMembers = [...memMap.values()];
    setMembers(mergedMembers);

    const mergedSongs = [];
    const localById = new Map((localState.songs || []).map(s => [s.id, s]));
    const seen = new Set();

    (incomingState.songs || []).forEach(incSong => {
      seen.add(incSong.id);
      const locSong = localById.get(incSong.id);
      if (!locSong) { mergedSongs.push(incSong); return; }
      const locBlocks = new Map((locSong.blocks || []).map(b => [b.id, b]));
      const incBlocks = (incSong.blocks || []).map(ib => {
        const lb = locBlocks.get(ib.id);
        if (lb && (lb.updatedAt || 0) > (ib.updatedAt || 0)) return lb;
        return ib;
      });
      const base = (incSong.updatedAt || 0) >= (locSong.updatedAt || 0) ? incSong : locSong;
      mergedSongs.push({ ...base, blocks: incBlocks });
    });

    (localState.songs || []).forEach(ls => {
      if (!seen.has(ls.id) && (ls.updatedAt || 0) > (incomingState.rev || 0)) mergedSongs.unshift(ls);
    });

    const histMap = new Map();
    [...(incomingState.history || []), ...(localState.history || [])].forEach(h => histMap.set(h.id, h));
    const history = [...histMap.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 300);

    const snapMap = new Map();
    [...(incomingState.snapshots || []), ...(localState.snapshots || [])].forEach(sn => snapMap.set(sn.id, sn));
    const snapshots = [...snapMap.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 50);

    return {
      version: 4,
      rev: Math.max(localState.rev || 0, incomingState.rev || 0),
      members: mergedMembers,
      songs: mergedSongs,
      history,
      snapshots
    };
  }

  async function saveSharedState(stateObj, opts = {}) {
    stateObj.rev = Date.now();
    stateObj.members = members;
    lastCloudRev = stateObj.rev;
    await idbPut(STORE_DATA, "main", stateObj);

    if (dirHandle) {
      try {
        const disk = await readFolderJson(["ritmo-db.json"]);
        const toWrite = (disk && (disk.rev || 0) > (opts.prevRev || 0) && !opts.forceOverwrite)
          ? mergeSharedStates(stateObj, disk)
          : stateObj;
        toWrite.rev = Date.now();
        lastCloudRev = toWrite.rev;
        await writeFolderJson(["ritmo-db.json"], toWrite);
        if (opts.snapshotEntry) {
          const safeTs = new Date(opts.snapshotEntry.ts).toISOString().replace(/[:.]/g, "-");
          await writeFolderJson(["snapshots", `ver_${safeTs}_${opts.snapshotEntry.userId}.json`], opts.snapshotEntry);
        }
      } catch (e) { console.warn("Folder write error:", e); }
    }

    if (firebaseUrl) {
      fetch(`${firebaseUrl}/sharedState.json`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stateObj)
      }).catch(() => {});
    }

    broadcast({ type: "state_updated", rev: stateObj.rev, userId: currentUserId, clientId });
    notifySyncStatus();
  }

  function isFolderApiSupported() { return typeof window.showDirectoryPicker === "function"; }

  async function connectSharedFolder() {
    if (!isFolderApiSupported()) {
      throw new Error("Ovaj preglednik ne podržava izravno povezivanje mape (koristite Chrome/Edge na računalu ili Firebase Cloud Sync za tablet).");
    }
    const handle = await window.showDirectoryPicker({ mode: "readwrite", id: "ritmo-shared-folder" });
    dirHandle = handle;
    await idbPut(STORE_HANDLES, "sharedDir", handle);
    notifySyncStatus();
    return handle.name;
  }

  async function tryRestoreSharedFolder() {
    if (!isFolderApiSupported()) return false;
    const saved = await idbGet(STORE_HANDLES, "sharedDir");
    if (!saved) return false;
    try {
      const perm = await saved.queryPermission({ mode: "readwrite" });
      if (perm === "granted") {
        dirHandle = saved;
        notifySyncStatus();
        return true;
      }
      return false;
    } catch (e) { return false; }
  }

  async function disconnectSharedFolder() {
    dirHandle = null;
    await idbPut(STORE_HANDLES, "sharedDir", null);
    notifySyncStatus();
  }

  async function ensureSubDir(parts) {
    let cur = dirHandle;
    for (const p of parts) cur = await cur.getDirectoryHandle(p, { create: true });
    return cur;
  }

  async function readFolderJson(pathParts) {
    if (!dirHandle) return null;
    try {
      let cur = dirHandle;
      for (let i = 0; i < pathParts.length - 1; i++) cur = await cur.getDirectoryHandle(pathParts[i], { create: false });
      const fh = await cur.getFileHandle(pathParts[pathParts.length - 1], { create: false });
      const file = await fh.getFile();
      return JSON.parse(await file.text());
    } catch (e) { return null; }
  }

  async function writeFolderJson(pathParts, obj) {
    if (!dirHandle) return false;
    try {
      const dir = pathParts.length > 1 ? await ensureSubDir(pathParts.slice(0, -1)) : dirHandle;
      const fh = await dir.getFileHandle(pathParts[pathParts.length - 1], { create: true });
      const writable = await fh.createWritable();
      await writable.write(JSON.stringify(obj, null, 2));
      await writable.close();
      return true;
    } catch (e) { return false; }
  }

  function setFirebaseUrl(url) {
    firebaseUrl = (url || "").trim().replace(/\/+$/, "");
    if (firebaseUrl) localStorage.setItem(FIREBASE_URL_KEY, firebaseUrl);
    else localStorage.removeItem(FIREBASE_URL_KEY);
    notifySyncStatus();
  }
  function getFirebaseUrl() { return firebaseUrl; }

  /* --- LIVE PRESENCE & BLOCK LOCKING --- */
  let myPresencePayload = null;

  async function publishPresence(info) {
    const user = getCurrentUser();
    if (!user) return;
    const payload = {
      userId: user.id,
      clientId,
      name: user.name,
      initials: user.initials,
      color: user.color,
      bg: user.bg,
      songId: info.songId || null,
      songTitle: info.songTitle || "",
      blockId: info.blockId || null,
      blockLabel: info.blockLabel || "",
      viewMode: info.viewMode || "edit",
      ts: Date.now()
    };
    myPresencePayload = payload;
    presenceMap.set(user.id + ":" + clientId, payload);

    broadcast({ type: "presence", payload });
    if (dirHandle) writeFolderJson(["presence", `presence_${user.id}.json`], payload).catch(() => {});
    if (firebaseUrl) {
      fetch(`${firebaseUrl}/presence/${user.id}.json`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).catch(() => {});
    }
    if (callbacks.onPresenceChange) callbacks.onPresenceChange(getActivePresenceList());
  }

  function clearMyPresence() {
    const user = getCurrentUser();
    if (!user) return;
    presenceMap.delete(user.id + ":" + clientId);
    broadcast({ type: "presence_leave", userId: user.id, clientId });
    if (dirHandle) writeFolderJson(["presence", `presence_${user.id}.json`], { userId: user.id, clientId, offline: true, ts: 0 }).catch(() => {});
    if (firebaseUrl) fetch(`${firebaseUrl}/presence/${user.id}.json`, { method: "DELETE" }).catch(() => {});
    myPresencePayload = null;
  }

  function prunePresence() {
    const now = Date.now();
    for (const [k, p] of presenceMap.entries()) {
      if (!p || p.offline || (now - (p.ts || 0)) > PRESENCE_TTL_MS) presenceMap.delete(k);
    }
  }

  function getActivePresenceList() {
    prunePresence();
    const byUser = new Map();
    for (const p of presenceMap.values()) {
      const prev = byUser.get(p.userId);
      if (!prev || (p.ts || 0) > (prev.ts || 0)) byUser.set(p.userId, p);
    }
    return [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name, "hr"));
  }

  function getBlockLocker(songId, blockId) {
    prunePresence();
    const now = Date.now();
    for (const p of presenceMap.values()) {
      if (!p || p.offline || (now - (p.ts || 0)) > LOCK_TTL_MS) continue;
      if (p.songId === songId && p.blockId === blockId && p.viewMode === "edit") {
        if (p.userId !== currentUserId || p.clientId !== clientId) return p;
      }
    }
    return null;
  }

  function getSongViewers(songId) {
    return getActivePresenceList().filter(p => p.songId === songId && p.userId !== currentUserId);
  }

  function broadcast(msg) { try { if (bc) bc.postMessage(msg); } catch (e) {} }

  async function pollRemoteSources() {
    let presenceChanged = false;
    const now = Date.now();

    if (dirHandle) {
      try {
        for (const m of members) {
          if (m.id === currentUserId) continue;
          const p = await readFolderJson(["presence", `presence_${m.id}.json`]);
          if (p && !p.offline && (now - (p.ts || 0)) < PRESENCE_TTL_MS) {
            presenceMap.set(p.userId + ":" + (p.clientId || "folder"), p);
            presenceChanged = true;
          }
        }
        const fh = await dirHandle.getFileHandle("ritmo-db.json", { create: false }).catch(() => null);
        if (fh) {
          const f = await fh.getFile();
          if (f.lastModified > lastFolderMtime) {
            lastFolderMtime = f.lastModified;
            const parsed = JSON.parse(await f.text());
            if (parsed && (parsed.rev || 0) > lastCloudRev) {
              lastCloudRev = parsed.rev;
              if (Array.isArray(parsed.members)) setMembers(parsed.members);
              await idbPut(STORE_DATA, "main", parsed);
              if (callbacks.onRemoteState) callbacks.onRemoteState(parsed);
            }
          }
        }
      } catch (e) {}
    }

    if (firebaseUrl) {
      try {
        const pr = await fetch(`${firebaseUrl}/presence.json`);
        if (pr.ok) {
          const pObj = await pr.json();
          if (pObj && typeof pObj === "object") {
            Object.values(pObj).forEach(p => {
              if (p && p.userId && p.userId !== currentUserId && (now - (p.ts || 0)) < PRESENCE_TTL_MS) {
                presenceMap.set(p.userId + ":" + (p.clientId || "fb"), p);
                presenceChanged = true;
              }
            });
          }
        }
        const rv = await fetch(`${firebaseUrl}/sharedState/rev.json`);
        if (rv.ok) {
          const remoteRev = await rv.json();
          if (typeof remoteRev === "number" && remoteRev > lastCloudRev) {
            const sr = await fetch(`${firebaseUrl}/sharedState.json`);
            if (sr.ok) {
              const full = await sr.json();
              if (full && (Array.isArray(full.songs) || Array.isArray(full.members))) {
                lastCloudRev = full.rev || remoteRev;
                if (Array.isArray(full.members)) setMembers(full.members);
                await idbPut(STORE_DATA, "main", full);
                if (callbacks.onRemoteState) callbacks.onRemoteState(full);
              }
            }
          }
        }
      } catch (e) {}
    }

    prunePresence();
    if (presenceChanged && callbacks.onPresenceChange) callbacks.onPresenceChange(getActivePresenceList());
  }

  function getSyncStatus() {
    if (firebaseUrl) return { mode: "firebase", label: "☁ Live Cloud (Firebase)", detail: firebaseUrl };
    if (dirHandle)   return { mode: "folder",   label: `📁 Mapa: ${dirHandle.name}`, detail: "Sinkronizirana lokalna mapa" };
    return { mode: "local", label: "💻 Lokalno + više kartica", detail: "IndexedDB + BroadcastChannel" };
  }

  function notifySyncStatus() { if (callbacks.onSyncStatus) callbacks.onSyncStatus(getSyncStatus()); }

  function init(cbs) {
    callbacks = { ...callbacks, ...cbs };
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("ritmo_collab_v4");
      bc.onmessage = async (ev) => {
        const msg = ev.data || {};
        if (msg.clientId === clientId) return;
        if (msg.type === "presence" && msg.payload) {
          presenceMap.set(msg.payload.userId + ":" + msg.payload.clientId, msg.payload);
          if (callbacks.onPresenceChange) callbacks.onPresenceChange(getActivePresenceList());
        } else if (msg.type === "presence_leave") {
          presenceMap.delete(msg.userId + ":" + msg.clientId);
          if (callbacks.onPresenceChange) callbacks.onPresenceChange(getActivePresenceList());
        } else if (msg.type === "presence_ping") {
          if (myPresencePayload) broadcast({ type: "presence", payload: { ...myPresencePayload, ts: Date.now() } });
        } else if (msg.type === "state_updated") {
          const latest = await idbGet(STORE_DATA, "main");
          if (latest && callbacks.onRemoteState) callbacks.onRemoteState(latest);
        }
      };
      broadcast({ type: "presence_ping", clientId });
    }

    clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
      if (myPresencePayload && currentUserId) publishPresence(myPresencePayload);
    }, 4500);

    clearInterval(pollTimer);
    pollTimer = setInterval(pollRemoteSources, 3000);

    window.addEventListener("beforeunload", clearMyPresence);
  }

  return {
    getMembers,
    setMembers,
    createMemberObj,
    PALETTES,
    getMember,
    getCurrentUser,
    setCurrentUser,
    getDefaultPrefs,
    loadUserPrefs,
    saveUserPrefs,
    loadSharedState,
    saveSharedState,
    mergeSharedStates,
    isFolderApiSupported,
    connectSharedFolder,
    tryRestoreSharedFolder,
    disconnectSharedFolder,
    setFirebaseUrl,
    getFirebaseUrl,
    publishPresence,
    clearMyPresence,
    getActivePresenceList,
    getBlockLocker,
    getSongViewers,
    getSyncStatus,
    init
  };
})();
