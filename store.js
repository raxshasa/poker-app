/* Storage adapter. One interface, three back ends, picked in this order:
   - Claude artifact: shared `db` capability, everyone reads, owner writes.
   - Vercel: /api/data (see api/data.js), everyone reads, writes need the organiser PIN.
   - Local (opened from a file, or a server with no /api/data): localStorage, seeded from seed.json.
   To move to another host later, write a third adapter with the same methods.

   Interface: load() -> {settings, players, nights}; subscribe(fn); canEdit;
   saveNight(night); deleteNight(id); savePlayer(p); saveSettings(s); replaceAll(data) */
(function () {
  const LS = 'poker-bank-v1';

  async function localStore() {
    let data;
    try { data = JSON.parse(localStorage.getItem(LS)); } catch (e) { data = null; }
    if (!data) {
      try { data = await (await fetch('seed.json')).json(); }
      catch (e) { data = { settings: { chipsPerPound: 100, currency: '£', nextGame: null }, players: [], nights: [] }; }
    }
    const subs = [];
    const persist = () => { try { localStorage.setItem(LS, JSON.stringify(data)); } catch (e) {} subs.forEach(f => f(data)); };
    return {
      mode: 'local', canEdit: true,
      load: async () => data,
      subscribe: fn => { subs.push(fn); fn(data); },
      saveNight: async n => { data.nights = data.nights.filter(x => x.id !== n.id).concat([n]); persist(); },
      deleteNight: async id => { data.nights = data.nights.filter(x => x.id !== id); persist(); },
      savePlayer: async p => { data.players = data.players.filter(x => x.id !== p.id).concat([p]); persist(); },
      saveSettings: async s => { data.settings = s; persist(); },
      replaceAll: async d => { data = d; persist(); }
    };
  }

  async function hostedStore() {
    const db = await window.claude.use('db');
    if (!db) return null;
    const user = await window.claude.use('user');
    let canEdit = false;
    try { canEdit = user ? !!(await user.isOwner()) : false; } catch (e) {}
    const state = { settings: null, players: [], nights: [], ready: { s: false, p: false, n: false } };
    const subs = [];
    const emit = () => {
      if (!(state.ready.s && state.ready.p && state.ready.n)) return;
      const d = {
        settings: state.settings || { chipsPerPound: 100, currency: '£', nextGame: null },
        players: state.players, nights: state.nights
      };
      subs.forEach(f => f(d));
    };
    let onErr = () => {};
    const listen = () => {
      db.doc('config/settings').onSnapshot(s => { state.settings = s.exists ? s.data() : null; state.ready.s = true; emit(); }, e => onErr(e));
      db.collection('players').onSnapshot(q => { state.players = q.docs.map(d => d.data()); state.ready.p = true; emit(); }, e => onErr(e));
      db.collection('nights').onSnapshot(q => { state.nights = q.docs.map(d => d.data()); state.ready.n = true; emit(); }, e => onErr(e));
    };
    const clone = o => JSON.parse(JSON.stringify(o));
    return {
      mode: 'hosted', canEdit,
      onError: fn => { onErr = fn; },
      subscribe: fn => { subs.push(fn); if (subs.length === 1) listen(); },
      saveNight: n => db.doc('nights/' + n.id).set(clone(n)),
      deleteNight: id => db.doc('nights/' + id).delete(),
      savePlayer: p => db.doc('players/' + p.id).set(clone(p)),
      saveSettings: s => db.doc('config/settings').set(clone(s)),
      replaceAll: async d => {
        for (const n of state.nights) if (!d.nights.some(x => x.id === n.id)) await db.doc('nights/' + n.id).delete();
        for (const p of d.players) await db.doc('players/' + p.id).set(clone(p));
        for (const n of d.nights) await db.doc('nights/' + n.id).set(clone(n));
        await db.doc('config/settings').set(clone(d.settings));
      }
    };
  }

  /* Vercel (or any host with /api/data): everyone reads; writes need the organiser PIN. */
  async function apiStore() {
    const SAVED = 'poker-last-copy';
    const remember = st => { try { localStorage.setItem(SAVED, JSON.stringify({ at: new Date().toISOString(), st })); } catch (e) {} };
    let r, first, offlineAt = null;
    try { r = await fetch('/api/data', { cache: 'no-store' }); }
    catch (e) {
      // no signal: show the last results this device saw, read-only
      let saved = null; try { saved = JSON.parse(localStorage.getItem(SAVED)); } catch (er) {}
      if (!saved) throw new Error("You're offline and this device hasn't loaded the results before.");
      first = saved.st; offlineAt = saved.at;
    }
    if (!offlineAt) {
      if (!(r.headers.get('content-type') || '').includes('json')) return null; // no API here: fall back to local
      first = await r.json();
      if (!r.ok) throw new Error(first.error || 'The results could not be loaded');
      remember(first);
    }
    const PIN = 'poker-admin-pin';
    const EMPTY = { settings: { chipsPerPound: 100, currency: '£', nextGame: null }, players: [], nights: [] };
    let state = first, pin = null;
    try { pin = localStorage.getItem(PIN); } catch (e) {}
    const subs = [];
    const current = () => state.data || EMPTY;
    const emit = () => subs.forEach(f => f(current()));
    const clone = o => JSON.parse(JSON.stringify(o));
    const check = async p => {
      const res = await fetch('/api/data', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-pin': p }, body: '{"action":"check"}' });
      if (res.ok) return true;
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || 'Wrong PIN');
    };
    const refresh = async () => {
      try {
        const res = await fetch('/api/data', { cache: 'no-store' });
        if (!res.ok) return;
        const next = await res.json();
        remember(next);
        if (api.offlineAt) { api.offlineAt = null; if (api.onOnline) api.onOnline(); }
        if (next.rev !== state.rev) { state = next; emit(); }
      } catch (e) {}
    };
    const put = async data => {
      const res = await fetch('/api/data', {
        method: 'PUT', headers: { 'content-type': 'application/json', 'x-admin-pin': pin || '' },
        body: JSON.stringify({ rev: state.rev, data })
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 409) { await refresh(); throw new Error('Someone saved changes elsewhere. The page has reloaded them; check and try again.'); }
      if (res.status === 401) { api.lock(); throw new Error('PIN no longer accepted. Unlock again.'); }
      if (!res.ok) throw new Error(j.error || 'Save failed');
      state = { rev: j.rev, data }; remember(state); emit();
    };
    const mutate = fn => { const d = clone(current()); fn(d); return put(d); };
    const api = {
      mode: 'api', canEdit: false, offlineAt,
      subscribe: fn => { subs.push(fn); fn(current()); },
      unlock: async p => { await check(p); pin = p; try { localStorage.setItem(PIN, p); } catch (e) {} api.canEdit = true; },
      lock: () => { pin = null; try { localStorage.removeItem(PIN); } catch (e) {} api.canEdit = false; },
      saveNight: n => mutate(d => { d.nights = d.nights.filter(x => x.id !== n.id).concat([clone(n)]); }),
      deleteNight: id => mutate(d => { d.nights = d.nights.filter(x => x.id !== id); }),
      savePlayer: p => mutate(d => { d.players = d.players.filter(x => x.id !== p.id).concat([clone(p)]); }),
      saveSettings: s => mutate(d => { d.settings = clone(s); }),
      replaceAll: d => put(clone(d))
    };
    if (pin && !offlineAt) { try { await check(pin); api.canEdit = true; } catch (e) { api.lock(); } }
    addEventListener('online', refresh);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
    setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
    return api;
  }

  async function downloads() {
    if (window.claude) {
      try {
        const dl = await window.claude.use('downloads');
        if (dl) return (filename, data) => dl.save({ filename, data });
      } catch (e) {}
      return null;
    }
    return async (filename, data) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data]));
      a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }

  window.Store = {
    open: async () => {
      if (window.claude) return hostedStore();
      if (/^https?:$/.test(location.protocol)) { const s = await apiStore(); if (s) return s; }
      return localStore();
    },
    downloads
  };
})();
