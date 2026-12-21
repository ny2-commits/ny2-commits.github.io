// Record 동기화 — Supabase에 기록을 올리고 다른 기기의 변경을 받아와요.
// 기록은 지금처럼 기기(IndexedDB)에 먼저 저장되고, 로그인해 있으면 뒤에서 조용히 맞춰요.
// 인터넷이 끊겨도 앱은 그대로 쓰이고, 다시 연결되면 합쳐서 올려요.

const SUPABASE_URL = 'https://mzatnumlkzgzkvmogoun.supabase.co';
const SUPABASE_KEY = 'sb_publishable_GhCkfq0SlyWqIOWXsZ2d0g_kNNo-U_J'; // 공개용 키 (브라우저에 넣어도 안전)
const SUPABASE_LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';

const Sync = (() => {
  let sb = null, user = null, channel = null, hooks = null, state = 'off', lastError = '';
  let pushT = null, pushing = false, again = false, ready = false;

  // 이 기기의 동기화 상태 (사이트와 위젯이 함께 써요)
  const meta = {
    get() { try { return JSON.parse(localStorage.getItem('syncMeta')) || {}; } catch (e) { return {}; } },
    set(m) { try { localStorage.setItem('syncMeta', JSON.stringify({ ...meta.get(), ...m })); } catch (e) {} }
  };
  const setStatus = (s, err) => { state = s; lastError = err || ''; if (hooks && hooks.onStatus) hooks.onStatus(s, lastError); };

  // ---------- 두 기록 합치기: 같은 항목은 이 기기(local) 쪽을 우선, 한쪽에만 있는 항목은 모두 살려요 ----------
  const byId = (a = [], b = []) => { const m = new Map(); a.forEach(x => x && m.set(x.id, x)); b.forEach(x => x && m.set(x.id, x)); return [...m.values()]; };
  function merge(server, local) {
    const a = server || {}, b = local || {}, out = { ...a, ...b };
    ['schedules', 'cultures', 'jobs', 'files', 'watch', 'sites'].forEach(k => out[k] = byId(a[k], b[k]));
    out.days = { ...(a.days || {}) };
    Object.entries(b.days || {}).forEach(([d, r]) => {
      const s = out.days[d];
      out.days[d] = !s ? r : { ...s, ...r, am: byId(s.am, r.am), pm: byId(s.pm, r.pm), diary: r.diary || s.diary || '', mood: r.mood || s.mood || 0 };
    });
    out.monthTodos = { ...(a.monthTodos || {}) };
    Object.entries(b.monthTodos || {}).forEach(([k, list]) => out.monthTodos[k] = byId(out.monthTodos[k], list));
    out.plans = { ...(a.plans || {}) };
    Object.entries(b.plans || {}).forEach(([k, p]) => {
      const s = out.plans[k] || {};
      out.plans[k] = { ...s, ...p, goals: byId(s.goals, p.goals), weeks: { ...(s.weeks || {}), ...(p.weeks || {}) }, memo: p.memo || s.memo || '' };
    });
    return out;
  }
  const hasContent = d => !!d && ((d.schedules || []).length || (d.cultures || []).length || (d.jobs || []).length ||
    Object.keys(d.days || {}).length || Object.keys(d.monthTodos || {}).length || Object.keys(d.plans || {}).length);

  // ---------- 서버 ----------
  async function fetchRow() {
    const { data, error } = await sb.from('records').select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    return data ? { data: data.data, t: Date.parse(data.updated_at) } : null;
  }
  async function apply(d) { await hooks.setData(d); }

  // 로그인 직후, 다시 접속했을 때: 서버와 이 기기를 비교해서 맞춰요
  async function reconcile() {
    if (!user) return;
    setStatus('syncing');
    try {
      const row = await fetchRow(), m = meta.get();
      const same = m.uid === user.id, last = same ? m.lastSyncedAt || 0 : 0, dirty = same ? !!m.dirty : hasContent(hooks.getData());
      if (!row) return push(true);                                   // 서버에 아직 없으면: 이 기기 기록을 처음으로 올려요
      if (row.t > last) {                                            // 다른 기기에서 바뀐 게 있으면
        if (dirty || (!last && hasContent(hooks.getData()))) { await apply(merge(row.data, hooks.getData())); return push(true); }
        await apply(row.data); meta.set({ uid: user.id, lastSyncedAt: row.t, dirty: false }); return setStatus('synced');
      }
      if (dirty) return push(true);
      setStatus('synced');
    } catch (e) { setStatus('error', e.message || String(e)); }
  }

  // 이 기기의 변경을 올려요 (올리기 직전에 서버가 더 새로우면 먼저 합쳐요)
  async function push(skipCheck) {
    if (!user) return;
    if (pushing) { again = true; return; }
    pushing = true; setStatus('syncing');
    try {
      if (!skipCheck) {
        const row = await fetchRow(), m = meta.get();
        if (row && row.t > (m.uid === user.id ? m.lastSyncedAt || 0 : 0)) await apply(merge(row.data, hooks.getData()));
      }
      const now = new Date().toISOString();
      const { error } = await sb.from('records').upsert({ user_id: user.id, data: hooks.getData(), updated_at: now });
      if (error) throw error;
      meta.set({ uid: user.id, lastSyncedAt: Date.parse(now), dirty: false });
      setStatus('synced');
    } catch (e) { setStatus('error', e.message || String(e)); }
    pushing = false;
    if (again) { again = false; push(); }
  }

  // 실시간: 다른 기기에서 저장하면 바로 받아와요
  function subscribe() {
    if (channel) { sb.removeChannel(channel); channel = null; }
    channel = sb.channel('records-' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: `user_id=eq.${user.id}` }, async () => {
        try {
          const row = await fetchRow(), m = meta.get();
          if (!row || row.t <= (m.lastSyncedAt || 0)) return;        // 내가 방금 올린 것
          if (m.dirty) return push();
          await apply(row.data); meta.set({ uid: user.id, lastSyncedAt: row.t }); setStatus('synced');
        } catch (e) { setStatus('error', e.message || String(e)); }
      })
      .subscribe();
  }

  function loadLib() {
    if (window.supabase) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = SUPABASE_LIB; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }

  async function init(h) {
    hooks = h;
    try { await loadLib(); } catch (e) { return setStatus('offline'); }
    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
    sb.auth.onAuthStateChange((ev, session) => {
      const u = session ? session.user : null;
      if ((u && u.id) === (user && user.id)) return;
      user = u;
      if (user) { reconcile(); subscribe(); }
      else { if (channel) { sb.removeChannel(channel); channel = null; } setStatus('signedout'); }
    });
    const { data } = await sb.auth.getSession();
    if (!user && data.session) { user = data.session.user; reconcile(); subscribe(); }
    else if (!user) setStatus('signedout');
    ready = true;
    // 다시 화면으로 돌아오거나 인터넷이 돌아오면 한 번 더 맞춰요
    window.addEventListener('online', () => user && reconcile());
    document.addEventListener('visibilitychange', () => { if (!document.hidden && user) reconcile(); });
  }

  return {
    init,
    markDirty() { meta.set({ dirty: true }); if (!user) return; clearTimeout(pushT); pushT = setTimeout(() => push(), 1200); },
    syncNow() { return user ? reconcile() : null; },
    async signIn(email) {
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
    },
    async signInPassword(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async setPassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw error;
    },
    async signOut() { await sb.auth.signOut(); },
    get user() { return user; }, get state() { return state; }, get error() { return lastError; }, get ready() { return ready && !!sb; },
    lastSyncedAt() { return meta.get().lastSyncedAt || 0; },
    _merge: merge
  };
})();
