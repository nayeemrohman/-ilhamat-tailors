/* Ilhamat Tailors & Fabrics — Vanilla JS client
 * Supabase Auth + RLS, server-side pagination, Cloudinary signed upload,
 * IndexedDB cache/queue. Single-admin mode: no public signup or staff accounts.
 */
(() => {
  'use strict';

  const PAGE_SIZE = 30;
  const DB_NAME = 'IlhamatTailorsDB'; // Fresh local cache for the Supabase-backed app.
  const STORE_NAME = 'customers';
  const SYNC_STORE = 'pendingSync';
  const FONT_CLASSES = ['poppins','roboto','montserrat','opensans','lato','playfair','inter','raleway','oswald','ubuntu'];
  const THEME_CLASSES = ['primary','classic-blue','classic-red','classic-green'];
  const I18N = {
    bn: {
      dashboard:'ড্যাশবোর্ড', customers:'কাস্টমার', customerManagement:'কাস্টমার ব্যবস্থাপনা', backup:'ব্যাকআপ', settings:'সেটিংস',
      add:'নতুন কাস্টমার', save:'সংরক্ষণ', cancel:'বাতিল', edit:'সম্পাদনা', delete:'মুছুন', searchPlaceholder:'নাম, ফোন বা সিরিয়াল দিয়ে খুঁজুন…',
      total:'মোট কাস্টমার', today:'আজ যোগ হয়েছে', last7days:'গত ৭ দিন', last30days:'গত ৩০ দিন', recentCustomers:'সাম্প্রতিক কাস্টমার',
      backupTitle:'ব্যাকআপ ও Export', jsonBackup:'JSON Backup', pdfReport:'PDF Report', selectSerial:'Serial দিয়ে কাস্টমার বাছাই',
      shopInformation:'প্রতিষ্ঠানের তথ্য', shopName:'প্রতিষ্ঠানের নাম', theme:'থিম', language:'ভাষা', font:'ফন্ট',
      name:'কাস্টমারের নাম', phone:'মোবাইল নম্বর', address:'ঠিকানা', note:'নোট', photo:'কাস্টমারের ছবি', customFields:'কাস্টম ফিল্ডস',
      fieldName:'ফিল্ডের নাম', fieldValue:'মাপ / মান', addField:'ফিল্ড যোগ', addSubField:'সাবফিল্ড যোগ',
      saved:'সফলভাবে সংরক্ষিত হয়েছে', deleted:'কাস্টমার মুছে ফেলা হয়েছে', error:'সমস্যা হয়েছে', noData:'কোনো কাস্টমার পাওয়া যায়নি',
      authWelcome:'স্বাগতম', authLoginSub:'শুধু পূর্বে তৈরি করা Admin অ্যাকাউন্ট দিয়ে লগইন করুন।',
      login:'লগইন', logout:'লগআউট', uploadPhoto:'ছবি Upload', loadMore:'স্ক্রল করলে আরও কাস্টমার লোড হবে'
    },
    en: {
      dashboard:'Dashboard', customers:'Customers', customerManagement:'Customer Management', backup:'Backup', settings:'Settings',
      add:'Add Customer', save:'Save', cancel:'Cancel', edit:'Edit', delete:'Delete', searchPlaceholder:'Search by name, phone or serial…',
      total:'Total customers', today:'Added today', last7days:'Last 7 days', last30days:'Last 30 days', recentCustomers:'Recent customers',
      backupTitle:'Backup & Export', jsonBackup:'JSON Backup', pdfReport:'PDF Report', selectSerial:'Select customers by serial',
      shopInformation:'Business information', shopName:'Business name', theme:'Theme', language:'Language', font:'Font',
      name:'Customer name', phone:'Mobile number', address:'Address', note:'Note', photo:'Customer photo', customFields:'Custom fields',
      fieldName:'Field name', fieldValue:'Measurement / value', addField:'Add field', addSubField:'Add subfield',
      saved:'Saved successfully', deleted:'Customer deleted', error:'Something went wrong', noData:'No customers found',
      authWelcome:'Welcome', authLoginSub:'Only the provisioned administrator can sign in.',
      login:'Login', logout:'Log out', uploadPhoto:'Upload photo', loadMore:'Scroll to load more customers'
    }
  };

  let supabaseClient = null;
  let currentUser = null;
  let currentProfile = null;
  let shopSettings = null;
  let dbPromise = null;
  let customerPageInitialized = false;
  let homeEventsBound = false;
  let activePage = location.hash === '#customers' ? 'customers' : (['#dashboard','#backup','#settings'].includes(location.hash) ? 'home' : (document.body.dataset.page === 'customers' ? 'customers' : 'home'));
  let pageRows = [];
  let pageOffset = 0;
  let pageRequestId = 0;
  let pageHasMore = true;
  let pageLoading = false;
  let pageSearchTimer = null;
  let observer = null;
  let selectedCustomers = [];
  let stagedPhotoFile = null;
  let stagedPhotoUploaded = false;
  let editingCustomer = null;
  let fieldOptions = { garment: [], measurement: [] };
  let authBootstrapComplete = false;
  let authTransitionId = 0;
  let cloudinaryCredentialsVerified = false;
  let photoPreviewObjectUrl = null;
  let photoUploadPromise = null;
  let appLang = localStorage.getItem('lang') || 'bn';
  let appTheme = localStorage.getItem('theme') || 'primary';
  let appFont = localStorage.getItem('font') || 'poppins';

  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const isCustomerPage = () => activePage === 'customers';
  const isOnline = () => navigator.onLine;
  const tr = (key) => (I18N[appLang] && I18N[appLang][key]) || I18N.bn[key] || key;

  function setMessage(message, success = false) {
    const el = $('authMessage');
    if (!el) return;
    el.textContent = message || '';
    el.classList.toggle('success', Boolean(success));
  }

  function toast(message) {
    const el = $('successToast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function busy(show, message = 'প্রসেস হচ্ছে…') {
    const el = $('busyOverlay');
    if (!el) return;
    $('busyText').textContent = message;
    el.classList.toggle('hidden', !show);
  }

  async function loadPublicConfig() {
    const response = await fetch('/api/config', { cache: 'no-store', credentials: 'same-origin' });
    const config = await response.json().catch(() => ({}));
    if (!response.ok || !config.supabaseUrl || !config.supabasePublishableKey) {
      throw new Error(config.error || 'Supabase configuration is not available. Check Vercel Environment Variables.');
    }
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      throw new Error('Supabase JS client could not be loaded. Refresh and try again.');
    }
    return window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }

  function bindAppEvents() { applyBasicLanguage(); }

  function showBootScreen() {
    $('bootScreen')?.classList.remove('hidden');
    $('authGate')?.classList.add('hidden');
    $('appShell')?.classList.add('hidden');
  }

  function showAuthGate(message = '') {
    $('bootScreen')?.classList.add('hidden');
    $('appShell')?.classList.add('hidden');
    $('authGate')?.classList.remove('hidden');
    if (message) setMessage(message);
  }

  function showApp() {
    $('bootScreen')?.classList.add('hidden');
    $('authGate')?.classList.add('hidden');
    $('appShell')?.classList.remove('hidden');
  }

  function friendlyAuthError(error) {
    const message = String(error?.message || error || 'Unknown authentication error');
    const lower = message.toLowerCase();
    if (lower.includes('invalid login credentials')) return 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। আবার পরীক্ষা করে লিখুন।';
    if (lower.includes('email not confirmed')) return 'এই ইমেইলটি এখনো Verify করা হয়নি। Supabase Auth থেকে Email Confirmation সম্পন্ন করুন।';
    if (lower.includes('too many requests')) return 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।';
    if (lower.includes('failed to fetch') || lower.includes('networkerror')) return 'ইন্টারনেট সংযোগ বা Supabase সার্ভারে সমস্যা হয়েছে। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।';
    if (lower.includes('public registration is disabled')) return 'এই অ্যাপের Public Registration বন্ধ। শুধু আগে থেকে তৈরি Admin Account দিয়ে Login করুন।';
    return message;
  }

  function bindAuth() {
    const loginForm = $('loginForm');
    const loginButton = $('loginSubmitBtn');
    const passwordInput = $('loginPassword');
    const passwordToggle = $('togglePassword');

    passwordToggle?.addEventListener('click', () => {
      if (!passwordInput) return;
      const shouldShow = passwordInput.type === 'password';
      passwordInput.type = shouldShow ? 'text' : 'password';
      passwordToggle.setAttribute('aria-pressed', String(shouldShow));
      passwordToggle.setAttribute('aria-label', shouldShow ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখান');
      passwordToggle.title = shouldShow ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখান';
      const icon = $('passwordToggleIcon');
      icon?.classList.toggle('fa-eye', !shouldShow);
      icon?.classList.toggle('fa-eye-slash', shouldShow);
    });

    loginForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (loginForm.dataset.submitting === 'true') return;
      if (!supabaseClient) {
        setMessage('Supabase সংযোগ প্রস্তুত হয়নি। পেজ Refresh করে আবার চেষ্টা করুন।');
        return;
      }

      const email = $('loginEmail')?.value.trim();
      const password = passwordInput?.value || '';
      if (!email || !password) {
        setMessage('ইমেইল ও পাসওয়ার্ড দুটিই লিখুন।');
        return;
      }

      loginForm.dataset.submitting = 'true';
      if (loginButton) {
        loginButton.disabled = true;
        loginButton.dataset.originalHtml = loginButton.innerHTML;
        loginButton.innerHTML = '<span class="spinner spinner-small"></span> লগইন হচ্ছে…';
      }
      setMessage('Supabase-এর সাথে নিরাপদে Login করা হচ্ছে…');

      try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (!data?.session || !data?.user) {
          setMessage('Login অনুরোধ সম্পন্ন হয়েছে, কিন্তু Session পাওয়া যায়নি। Email verification ও Supabase Auth Settings পরীক্ষা করুন।');
          return;
        }

        await handleAuthenticatedSession(data.session);
        if (currentProfile?.role === 'owner' && currentProfile?.status === 'active' && !$('appShell')?.classList.contains('hidden')) {
          setMessage('লগইন সফল হয়েছে।', true);
        } else if ($('authGate') && !$('authGate').classList.contains('hidden')) {
          setMessage('লগইন হয়েছে, কিন্তু Admin Profile যাচাই সম্পন্ন হয়নি। উপরের বার্তাটি দেখুন।');
        }
      } catch (error) {
        console.error('Ilhamat Tailors & Fabrics login failed:', error);
        setMessage(friendlyAuthError(error));
      } finally {
        loginForm.dataset.submitting = 'false';
        if (loginButton) {
          loginButton.disabled = false;
          loginButton.innerHTML = loginButton.dataset.originalHtml || '<i class="fa-solid fa-right-to-bracket"></i> লগইন';
        }
      }
    });

    $('logoutBtn')?.addEventListener('click', async () => {
      try {
        const { error } = await supabaseClient.auth.signOut();
        if (error) throw error;
        currentUser = null;
        currentProfile = null;
        showAuthGate('আপনি সফলভাবে লগআউট করেছেন।');
      } catch (error) {
        console.error('Ilhamat Tailors & Fabrics logout failed:', error);
        toast(friendlyAuthError(error));
      }
    });
  }

  async function loadProfile(user) {
    const { data, error } = await supabaseClient.from('profiles')
      .select('id,full_name,role,status,shop_id')
      .eq('id', user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('আপনার Profile তৈরি হয়নি। Supabase Auth Trigger যাচাই করতে হবে।');
    return data;
  }

  async function handleAuthenticatedSession(session) {
    const nextUserId = session?.user?.id || null;
    if (nextUserId && currentUser?.id === nextUserId && currentProfile?.status === 'active' && !$('appShell')?.classList.contains('hidden')) return;

    const transitionId = ++authTransitionId;
    if (!session?.user) {
      currentUser = null;
      currentProfile = null;
      showAuthGate();
      return;
    }

    currentUser = session.user;
    try {
      const profile = await loadProfile(currentUser);
      if (transitionId !== authTransitionId) return;
      currentProfile = profile;
      if (currentProfile.status !== 'active' || currentProfile.role !== 'owner' || !currentProfile.shop_id) {
        await supabaseClient.auth.signOut();
        if (transitionId !== authTransitionId) return;
        showAuthGate('এই অ্যাকাউন্টটি Ilhamat Tailors & Fabrics-এর অনুমোদিত Admin নয়। প্রবেশাধিকার নেই।');
        return;
      }

      await openDB();
      await loadPreferences();
      await loadFieldOptions();
      if (transitionId !== authTransitionId) return;
      updateAccountUI();
      bindAppEvents();
      showApp();
      await syncPendingQueue();
      if (transitionId !== authTransitionId) return;
      if (isCustomerPage()) {
        if (document.body.dataset.page === 'customers') {
          await initCustomerDirectory();
        } else {
          showCustomerView(false);
        }
      } else {
        await initHomePage();
        routeFromLocation();
      }
    } catch (error) {
      console.error('Session setup:', error);
      if (transitionId === authTransitionId) showAuthGate(error.message || 'অ্যাকাউন্ট যাচাই করা যায়নি।');
    }
  }

  // IndexedDB is a local cache and offline mutation queue for this Ilhamat Tailors & Fabrics app.
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('serialNumber', 'serialNumber', { unique: false });
          store.createIndex('addedDateTime', 'addedDateTime', { unique: false });
          store.createIndex('synced', 'synced', { unique: false });
        }
        if (!db.objectStoreNames.contains(SYNC_STORE)) {
          const queue = db.createObjectStore(SYNC_STORE, { keyPath: 'id', autoIncrement: true });
          queue.createIndex('operation', 'operation', { unique: false });
          queue.createIndex('timestamp', 'timestamp', { unique: false });
          queue.createIndex('customerId', 'customerId', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  }

  function idbRequest(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function cacheRows(rows) {
    if (!rows?.length || !currentUser) return;
    const database = await openDB();
    const tx = database.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    rows.forEach(row => store.put({ ...row, ownerId: currentUser.id, synced: true }));
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  }

  async function getOwnerCache() {
    const database = await openDB();
    const tx = database.transaction(STORE_NAME, 'readonly');
    const all = await idbRequest(tx.objectStore(STORE_NAME).getAll());
    return all.filter(row => row.ownerId === currentUser?.id)
      .sort((a,b) => new Date(b.created_at || b.addedDateTime || 0) - new Date(a.created_at || a.addedDateTime || 0));
  }

  async function putCache(row) {
    const database = await openDB();
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ ...row, ownerId: currentUser.id, synced: row.synced === false ? false : true });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  }

  async function deleteCache(id) {
    const database = await openDB();
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  }

  async function queueMutation(operation, row) {
    const database = await openDB();
    const tx = database.transaction([STORE_NAME, SYNC_STORE], 'readwrite');
    const cached = { ...row, ownerId: currentUser.id, synced: false };
    if (operation === 'DELETE') tx.objectStore(STORE_NAME).delete(row.id);
    else tx.objectStore(STORE_NAME).put(cached);
    tx.objectStore(SYNC_STORE).add({ ownerId: currentUser.id, customerId: row.id, operation, data: row, timestamp: new Date().toISOString(), synced: false });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  }

  async function removeQueueItem(id) {
    const database = await openDB();
    const tx = database.transaction(SYNC_STORE, 'readwrite');
    tx.objectStore(SYNC_STORE).delete(id);
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  }

  async function syncPendingQueue() {
    if (!isOnline() || !currentUser || !supabaseClient) return;
    const database = await openDB();
    const tx = database.transaction(SYNC_STORE, 'readonly');
    const items = await idbRequest(tx.objectStore(SYNC_STORE).getAll());
    const ownItems = items.filter(item => item.ownerId === currentUser.id).sort((a,b) => new Date(a.timestamp) - new Date(b.timestamp));
    if (!ownItems.length) return;
    for (const item of ownItems) {
      try {
        if (item.operation === 'ADD') {
          const payload = { id: item.customerId, ...mapCustomerToPayload(item.data) };
          const existing = await supabaseClient.from('customers').select('*').eq('id', item.customerId).maybeSingle();
          if (existing.error) throw existing.error;
          if (existing.data) await putCache(existing.data);
          else {
            const { data, error } = await supabaseClient.from('customers').insert(payload).select().single();
            if (error) throw error;
            await putCache(data);
          }
        } else if (item.operation === 'UPDATE') {
          const payload = mapCustomerToPayload(item.data);
          const { data, error } = await supabaseClient.from('customers').update(payload).eq('id', item.customerId).select().maybeSingle();
          if (error) throw error;
          if (data) await putCache(data);
        } else if (item.operation === 'DELETE') {
          const { error } = await supabaseClient.from('customers').delete().eq('id', item.customerId);
          if (error) throw error;
          await deleteCache(item.customerId);
        }
        await removeQueueItem(item.id);
      } catch (error) {
        console.warn('Pending sync stopped; item retained:', error.message);
        break;
      }
    }
  }

  function updateConnectionUI() {
    const el = $('connectionState');
    if (!el) return;
    el.classList.toggle('offline', !isOnline());
    el.innerHTML = `<i class="fa-solid fa-circle"></i> ${isOnline() ? 'Online' : 'Offline · Cached data'}`;
  }

  function updateAccountUI() {
    const name = currentProfile?.full_name || currentUser?.email || 'Owner';
    if ($('userBadge')) $('userBadge').innerHTML = `<i class="fa-solid fa-user"></i><span>${esc(name)}</span>`;
    if ($('accountName')) $('accountName').textContent = name;
    if ($('accountEmail')) $('accountEmail').textContent = currentUser?.email || '—';
    if ($('accountRole')) $('accountRole').textContent = currentProfile?.role || '—';
  }

  async function loadPreferences() {
    const { data, error } = await supabaseClient.from('shop_settings')
      .select('shop_id,shop_name,theme,language,font').eq('shop_id', currentProfile.shop_id).maybeSingle();
    if (error) throw error;
    shopSettings = data || { shop_name: 'Ilhamat Tailors & Fabrics', theme: 'primary', language: 'bn', font: 'poppins' };
    appTheme = shopSettings.theme || localStorage.getItem('theme') || 'primary';
    appLang = shopSettings.language || localStorage.getItem('lang') || 'bn';
    appFont = shopSettings.font || localStorage.getItem('font') || 'poppins';
    applyAppearance();
    if ($('shopNameInput')) $('shopNameInput').value = shopSettings.shop_name || 'Ilhamat Tailors & Fabrics';
    if ($('fontSelector')) $('fontSelector').value = appFont;
    document.querySelectorAll('input[name="language"]').forEach(el => { el.checked = el.value === appLang; });
    document.querySelectorAll('.theme-option').forEach(el => el.classList.toggle('active', el.dataset.theme === appTheme));
    const ownerCanEdit = currentProfile.role === 'owner';
    if ($('saveShopSettings')) $('saveShopSettings').disabled = !ownerCanEdit;
    document.querySelectorAll('.theme-option').forEach(el => { el.disabled = !ownerCanEdit; });
    if ($('fontSelector')) $('fontSelector').disabled = !ownerCanEdit;
    document.querySelectorAll('input[name="language"]').forEach(el => { el.disabled = !ownerCanEdit; });
  }

  function applyAppearance() {
    const app = $('appShell');
    if (app) {
      app.classList.remove(...THEME_CLASSES.map(t => `theme-${t}`), ...FONT_CLASSES.map(f => `font-${f}`));
      app.classList.add(`theme-${THEME_CLASSES.includes(appTheme) ? appTheme : 'primary'}`, `font-${FONT_CLASSES.includes(appFont) ? appFont : 'poppins'}`);
    }
    localStorage.setItem('theme', appTheme);
    localStorage.setItem('lang', appLang);
    localStorage.setItem('font', appFont);
    applyBasicLanguage();
  }

  async function initHomePage() {
    await Promise.all([loadDashboardStats(), loadRecentCustomers()]);
    bindHomeEvents();
  }

  async function countCustomers(filters = {}) {
    let query = supabaseClient.from('customers').select('id', { count: 'exact', head: true });
    if (filters.from) query = query.gte('created_at', filters.from);
    if (filters.to) query = query.lte('created_at', filters.to);
    const { count, error } = await query;
    if (error) throw error;
    return count || 0;
  }

  function dayStartIso(daysAgo = 0) {
    const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() - daysAgo); return d.toISOString();
  }

  async function loadDashboardStats() {
    if (!isOnline()) {
      const cached = await getOwnerCache();
      const today = new Date(); today.setHours(0,0,0,0);
      const week = new Date(); week.setDate(week.getDate()-7);
      const month = new Date(); month.setDate(month.getDate()-30);
      $('statTotal').textContent = cached.length;
      $('statToday').textContent = cached.filter(r => new Date(r.created_at || r.addedDateTime) >= today).length;
      $('stat7d').textContent = cached.filter(r => new Date(r.created_at || r.addedDateTime) >= week).length;
      $('stat30d').textContent = cached.filter(r => new Date(r.created_at || r.addedDateTime) >= month).length;
      return;
    }
    try {
      const [total,today,week,month] = await Promise.all([
        countCustomers(), countCustomers({from:dayStartIso(0)}), countCustomers({from:dayStartIso(7)}), countCustomers({from:dayStartIso(30)})
      ]);
      $('statTotal').textContent = total;
      $('statToday').textContent = today;
      $('stat7d').textContent = week;
      $('stat30d').textContent = month;
    } catch (error) { console.error('Dashboard counts:', error); toast('Dashboard statistics লোড করা যায়নি।'); }
  }

  async function loadRecentCustomers() {
    const box = $('recentCustomers');
    if (!box) return;
    let rows = [];
    if (isOnline()) {
      const { data, error } = await supabaseClient.from('customers').select('id,name,serial_number,phone,photo_url,created_at')
        .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(5);
      if (error) { console.warn(error); rows = (await getOwnerCache()).slice(0,5); }
      else { rows = data || []; await cacheRows(rows); }
    } else rows = (await getOwnerCache()).slice(0,5);
    if (!rows.length) { box.innerHTML = `<div class="empty-state">${tr('noData')}</div>`; return; }
    box.innerHTML = rows.map(row => `<article class="recent-card"><div class="recent-avatar">${row.photo_url ? `<img src="${esc(row.photo_url)}" alt="">` : `<i class="fa-solid fa-user"></i>`}</div><div class="recent-info"><strong>${esc(row.name)}</strong><small>#${esc(row.serial_number || '—')} · ${esc(formatDate(row.created_at || row.addedDateTime))}</small></div></article>`).join('');
  }

  function bindHomeEvents() {
    if (homeEventsBound) return;
    homeEventsBound = true;
    document.querySelectorAll('[data-view]').forEach(button => {
      if (button.dataset.bound) return;
      button.dataset.bound = '1';
      button.addEventListener('click', (event) => { event.preventDefault(); showHomeView(button.dataset.view); });
    });
    $('saveShopSettings')?.addEventListener('click', saveSettings);
    $('garmentOptionForm')?.addEventListener('submit', (event) => {
      event.preventDefault();
      addFieldOption('garment', 'newGarmentOption');
    });
    $('measurementOptionForm')?.addEventListener('submit', (event) => {
      event.preventDefault();
      addFieldOption('measurement', 'newMeasurementOption');
    });
    $('garmentOptionsList')?.addEventListener('click', handleFieldOptionRemove);
    $('measurementOptionsList')?.addEventListener('click', handleFieldOptionRemove);
    document.querySelectorAll('.theme-option').forEach(button => button.addEventListener('click', async () => {
      appTheme = button.dataset.theme; applyAppearance();
      document.querySelectorAll('.theme-option').forEach(el => el.classList.toggle('active', el === button));
      await savePreferencePatch({ theme: appTheme });
    }));
    $('fontSelector')?.addEventListener('change', async (event) => { appFont = event.target.value; applyAppearance(); await savePreferencePatch({font:appFont}); });
    document.querySelectorAll('input[name="language"]').forEach(input => input.addEventListener('change', async () => { appLang = input.value; applyAppearance(); await savePreferencePatch({language:appLang}); }));
    $('exportJsonBtn')?.addEventListener('click', exportJsonBackup);
    $('exportPdfBtn')?.addEventListener('click', exportPdfBackup);
    $('backupSerialSearch')?.addEventListener('input', debounce(handleBackupSerialSearch, 280));
    $('backupStart')?.addEventListener('change', renderBackupSelection);
    $('backupEnd')?.addEventListener('change', renderBackupSelection);
    window.addEventListener('hashchange', routeFromLocation);
  }

  async function loadFieldOptions() {
    if (!currentProfile?.shop_id) return;
    const { data, error } = await supabaseClient.from('shop_field_options')
      .select('id,kind,label,sort_order,active')
      .eq('shop_id', currentProfile.shop_id)
      .eq('active', true)
      .order('sort_order', { ascending: true })
      .order('label', { ascending: true });
    if (error) throw error;
    fieldOptions = { garment: [], measurement: [] };
    (data || []).forEach(option => {
      if (fieldOptions[option.kind]) fieldOptions[option.kind].push(option);
    });
    renderFieldOptionLists();
  }

  function renderFieldOptionLists() {
    const render = (kind, targetId) => {
      const target = $(targetId);
      if (!target) return;
      const rows = fieldOptions[kind] || [];
      target.innerHTML = rows.length ? rows.map(option => `<span class="field-option-chip">${esc(option.label)}<button type="button" data-remove-field-option="${esc(option.id)}" aria-label="${esc(option.label)} সরান" title="সরান"><i class="fa-solid fa-xmark"></i></button></span>`).join('') : '<span class="subtle">এখনো কোনো অপশন যোগ করা হয়নি।</span>';
    };
    render('garment', 'garmentOptionsList');
    render('measurement', 'measurementOptionsList');
  }

  async function addFieldOption(kind, inputId) {
    if (currentProfile?.role !== 'owner') return toast('শুধু Admin Dropdown অপশন পরিবর্তন করতে পারবেন।');
    const input = $(inputId);
    const label = input?.value.trim();
    if (!label) return;
    if ((fieldOptions[kind] || []).some(option => option.label.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      input.value = '';
      return toast('এই অপশনটি আগে থেকেই আছে।');
    }
    const rows = fieldOptions[kind] || [];
    const { data, error } = await supabaseClient.from('shop_field_options')
      .insert({ shop_id: currentProfile.shop_id, kind, label, sort_order: (rows.length + 1) * 10, active: true })
      .select('id,kind,label,sort_order,active').single();
    if (error) return toast(error.message || 'Dropdown অপশন যোগ করা যায়নি।');
    fieldOptions[kind].push(data);
    fieldOptions[kind].sort((a,b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label));
    input.value = '';
    renderFieldOptionLists();
    toast('Dropdown অপশন যোগ হয়েছে।');
  }

  async function handleFieldOptionRemove(event) {
    const button = event.target.closest('[data-remove-field-option]');
    if (!button) return;
    if (currentProfile?.role !== 'owner') return toast('শুধু Admin Dropdown অপশন পরিবর্তন করতে পারবেন।');
    const id = button.dataset.removeFieldOption;
    const { error } = await supabaseClient.from('shop_field_options')
      .update({ active: false }).eq('id', id).eq('shop_id', currentProfile.shop_id);
    if (error) return toast(error.message || 'Dropdown অপশন সরানো যায়নি।');
    fieldOptions.garment = fieldOptions.garment.filter(option => option.id !== id);
    fieldOptions.measurement = fieldOptions.measurement.filter(option => option.id !== id);
    renderFieldOptionLists();
    toast('Dropdown থেকে অপশন সরানো হয়েছে। পুরোনো Customer Record অপরিবর্তিত আছে।');
  }

  function updateNavigationActive(view) {
    document.querySelectorAll('.main-nav .nav-link').forEach(link => link.classList.toggle('active', (link.dataset.view || 'dashboard') === view));
    document.querySelectorAll('.mobile-nav a,.mobile-nav button').forEach(el => {
      const target = el.dataset.view || (el.getAttribute('href') === 'index.html' ? 'dashboard' : '');
      el.classList.toggle('active', target === view);
    });
  }

  function showCustomerView(updateUrl = true) {
    if (document.body.dataset.page !== 'customers') bindHomeEvents();
    activePage = 'customers';
    ['dashboardSection','backupSection','settingsSection'].forEach(id => $(id)?.classList.add('hidden'));
    $('customerSection')?.classList.remove('hidden');
    updateNavigationActive('customers');
    if (updateUrl && location.hash !== '#customers') history.replaceState(null, '', '#customers');
    if (currentUser && currentProfile?.status === 'active') initCustomerDirectory().catch(error => { console.error(error); toast(error.message || 'Customer পেজ লোড করা যায়নি।'); });
  }

  function showHomeView(view, updateUrl = true) {
    if (view === 'customers') return showCustomerView(updateUrl);
    activePage = 'home';
    const map = { dashboard:'dashboardSection', backup:'backupSection', settings:'settingsSection' };
    Object.entries(map).forEach(([key,id]) => $(id)?.classList.toggle('hidden', key !== view));
    $('customerSection')?.classList.add('hidden');
    updateNavigationActive(view);
    if (view === 'backup') renderBackupSelection();
    if (view === 'settings') {
      Promise.all([loadPreferences(), loadFieldOptions()]).catch(error => { console.error(error); toast('সেটিংসের অপশন লোড করা যায়নি।'); });
    }
    if (updateUrl) history.replaceState(null, '', `#${view}`);
  }

  function routeFromLocation() {
    if (location.hash === '#customers') return showCustomerView(false);
    if (location.hash === '#backup') return showHomeView('backup', false);
    if (location.hash === '#settings') return showHomeView('settings', false);
    return showHomeView('dashboard', false);
  }

  async function saveSettings() {
    if (currentProfile.role !== 'owner') return toast('শুধু Owner প্রতিষ্ঠানের নাম পরিবর্তন করতে পারবেন।');
    const name = $('shopNameInput').value.trim();
    if (!name) return toast('প্রতিষ্ঠানের নাম লিখুন।');
    await savePreferencePatch({shop_name:name});
    if (shopSettings) shopSettings.shop_name = name;
    toast('প্রতিষ্ঠানের নাম সংরক্ষিত হয়েছে।');
  }

  async function savePreferencePatch(patch) {
    if (!currentProfile?.shop_id || currentProfile.role !== 'owner') return;
    const { error } = await supabaseClient.from('shop_settings').update(patch).eq('shop_id',currentProfile.shop_id);
    if (error) { console.error(error); toast(error.message); }
    else shopSettings = { ...shopSettings, ...patch };
  }

  async function initCustomerDirectory() {
    if ($('dashboardSection')) bindHomeEvents();
    updateConnectionUI();
    if (isOnline()) await loadCustomerPage(true);
    else await renderOfflineDirectory();
    const sentinel = $('loadMoreSentinel');
    if (sentinel && 'IntersectionObserver' in window) {
      observer?.disconnect();
      observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) loadCustomerPage(false); }, { rootMargin:'320px 0px' });
      observer.observe(sentinel);
    }
    if (!customerPageInitialized) {
      $('addCustomerBtn')?.addEventListener('click', () => openCustomerModal());
      $('searchCustomer')?.addEventListener('input', () => { clearTimeout(pageSearchTimer); pageSearchTimer = setTimeout(() => loadCustomerPage(true), 320); });
      $('filterStart')?.addEventListener('change', () => loadCustomerPage(true));
      $('filterEnd')?.addEventListener('change', () => loadCustomerPage(true));
      $('clearSearch')?.addEventListener('click', () => { $('searchCustomer').value=''; loadCustomerPage(true); });
      $('clearDateFilter')?.addEventListener('click', () => { $('filterStart').value=''; $('filterEnd').value=''; loadCustomerPage(true); });
      bindCustomerModalEvents();
      document.addEventListener('click', handleCustomerGridClick);
      customerPageInitialized = true;
    }
  }

  function buildCustomerQuery() {
    let query = supabaseClient.from('customers').select('*',{count:'exact'}).order('created_at',{ascending:false}).order('id',{ascending:false});
    const term = $('searchCustomer')?.value.trim().replace(/[\\%_(),.'":]/g,' ').replace(/\s+/g,' ');
    const start = $('filterStart')?.value;
    const end = $('filterEnd')?.value;
    if (term) query = query.or(`name.ilike.%${term}%,phone.ilike.%${term}%,serial_number.ilike.%${term}%`);
    if (start) query = query.gte('created_at', new Date(`${start}T00:00:00`).toISOString());
    if (end) query = query.lte('created_at', new Date(`${end}T23:59:59.999`).toISOString());
    return query;
  }

  async function loadCustomerPage(reset) {
    if (!isCustomerPage() || (!reset && (pageLoading || !pageHasMore)) || !isOnline()) return;
    const requestId = reset ? ++pageRequestId : pageRequestId;
    if (reset) {
      pageOffset = 0; pageHasMore = true; pageRows = [];
      $('customerGrid').innerHTML = `<div class="empty-state"><span class="spinner"></span><p>${appLang === 'en' ? 'Loading customers…' : 'কাস্টমার লোড হচ্ছে…'}</p></div>`;
    }
    pageLoading = true;
    $('loadMoreText').textContent = appLang === 'en' ? 'Loading…' : 'লোড হচ্ছে…';
    try {
      const {data,error,count} = await buildCustomerQuery().range(pageOffset,pageOffset+PAGE_SIZE-1);
      if (requestId !== pageRequestId) return;
      if (error) throw error;
      const rows = data || [];
      pageRows = reset ? rows : pageRows.concat(rows);
      pageOffset += rows.length;
      pageHasMore = rows.length === PAGE_SIZE;
      $('totalCustomers').textContent = count ?? pageRows.length;
      $('loadedCustomers').textContent = pageRows.length;
      renderCustomerCards(pageRows);
      await cacheRows(rows);
      $('loadMoreText').textContent = pageHasMore ? tr('loadMore') : (pageRows.length ? (appLang === 'en' ? 'All records loaded' : 'সব রেকর্ড দেখানো হয়েছে') : tr('noData'));
    } catch (error) {
      if (requestId !== pageRequestId) return;
      console.error('Customer page load:', error);
      if (reset) await renderOfflineDirectory(error.message);
      else $('loadMoreText').textContent = appLang === 'en' ? 'Could not load more. Try again.' : 'আরও লোড করা যায়নি। আবার চেষ্টা করুন।';
    } finally {
      if (requestId === pageRequestId) pageLoading = false;
    }
  }

  async function renderOfflineDirectory(errorMessage = '') {
    updateConnectionUI();
    const all = await getOwnerCache();
    const term = ($('searchCustomer')?.value || '').trim().toLowerCase();
    const start = $('filterStart')?.value ? new Date(`${$('filterStart').value}T00:00:00`) : null;
    const end = $('filterEnd')?.value ? new Date(`${$('filterEnd').value}T23:59:59.999`) : null;
    const filtered = all.filter(row => {
      const created = new Date(row.created_at || row.addedDateTime || 0);
      const searchOk = !term || [row.name,row.phone,row.serial_number,row.serialNumber].some(v => String(v||'').toLowerCase().includes(term));
      return searchOk && (!start || created >= start) && (!end || created <= end);
    });
    pageRows = filtered; pageOffset = filtered.length; pageHasMore = false;
    $('totalCustomers').textContent = filtered.length; $('loadedCustomers').textContent = filtered.length;
    renderCustomerCards(filtered);
    $('loadMoreText').textContent = errorMessage ? `Offline cache দেখানো হচ্ছে। ${errorMessage}` : (filtered.length ? 'Offline cache-এর সব রেকর্ড দেখানো হয়েছে।' : 'এই ব্রাউজারে আগে ক্যাশ হওয়া কোনো কাস্টমার নেই।');
  }

  function renderCustomerCards(rows) {
    const grid = $('customerGrid');
    if (!grid) return;
    if (!rows.length) { grid.innerHTML = `<div class="empty-state">${tr('noData')}</div>`; return; }
    grid.innerHTML = rows.map(row => {
      const fields = Array.isArray(row.custom_fields) ? row.custom_fields : (row.customFields || []);
      const tags = fields.slice(0,4).map(field => `<span>${esc(field.key || 'Field')}</span>`).join('');
      const photo = row.photo_url || row.photoURL;
      return `<article class="customer-card" data-id="${esc(row.id)}">
        <div class="customer-card-head"><div class="customer-avatar">${photo ? `<img src="${esc(photo)}" alt="" loading="lazy">` : `<i class="fa-solid fa-user"></i>`}</div>
          <div class="customer-card-title"><strong>${esc(row.name)}</strong><small>${esc(formatDate(row.created_at || row.addedDateTime))}</small></div><span class="serial-tag">#${esc(row.serial_number || row.serialNumber || '—')}</span></div>
        <div class="customer-details">${row.phone ? `<span><i class="fa-solid fa-phone"></i>${esc(row.phone)}</span>`:''}${row.address ? `<span><i class="fa-solid fa-location-dot"></i>${esc(row.address)}</span>`:''}</div>
        ${row.note ? `<div class="customer-note">${esc(row.note)}</div>`:''}
        ${tags ? `<div class="custom-field-preview">${tags}</div>`:''}
        <div class="customer-card-actions"><button type="button" class="mini-action" data-action="view-photo" ${photo?'':'disabled'}><i class="fa-regular fa-image"></i> ছবি</button><button type="button" class="mini-action" data-action="edit"><i class="fa-solid fa-pen"></i> Edit</button>${['owner','admin','manager'].includes(currentProfile?.role) ? '<button type="button" class="mini-action" data-action="delete"><i class="fa-solid fa-trash"></i> Delete</button>' : ''}</div>
      </article>`;
    }).join('');
  }

  function handleCustomerGridClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) {
      const photo = event.target.closest('.customer-avatar img');
      if (photo) openPhoto(photo.src);
      return;
    }
    const card = button.closest('[data-id]');
    const row = pageRows.find(item => item.id === card?.dataset.id);
    if (!row) return;
    if (button.dataset.action === 'edit') openCustomerModal(row);
    if (button.dataset.action === 'delete') deleteCustomer(row);
    if (button.dataset.action === 'view-photo') {
      const src = row.photo_url || row.photoURL;
      if (src) openPhoto(src);
    }
  }

  function bindCustomerModalEvents() {
    $('customerForm')?.addEventListener('submit', saveCustomer);
    $('cancelModalBtn')?.addEventListener('click', closeModals);
    document.querySelectorAll('.close-modal').forEach(button => button.addEventListener('click', closeModals));
    $('addRootFieldBtn')?.addEventListener('click', () => addMainField());
    $('customerPhotoFile')?.addEventListener('change', previewSelectedPhoto);
    $('removePhotoBtn')?.addEventListener('click', () => {
      stagedPhotoFile = null;
      stagedPhotoUploaded = false;
      $('customerPhotoFile').value = '';
      $('customerPhotoUrl').value = '';
      $('customerPhotoPublicId').value = '';
      resetPhotoPicker();
    });
    document.addEventListener('click', event => { if (event.target.classList.contains('modal')) closeModals(); });
  }

  function openCustomerModal(row = null) {
    editingCustomer = row;
    stagedPhotoFile = null; stagedPhotoUploaded = false;
    $('customerForm').reset();
    $('customerId').value = row?.id || '';
    $('customerName').value = row?.name || '';
    $('customerPhone').value = row?.phone || '';
    $('customerAddress').value = row?.address || '';
    $('customerNote').value = row?.note || '';
    $('customerSerial').value = row?.serial_number || row?.serialNumber || '';
    $('customerPhotoUrl').value = row?.photo_url || row?.photoURL || '';
    $('customerPhotoPublicId').value = row?.photo_public_id || '';
    $('nestedFieldsContainer').innerHTML = '';
    const customFields = row?.custom_fields || row?.customFields || [];
    customFields.forEach(field => addMainField(field));
    if (row?.photo_url || row?.photoURL) {
      showPhotoPickerImage(row.photo_url || row.photoURL, 'বর্তমান ছবি');
      $('removePhotoBtn')?.classList.remove('hidden');
    } else {
      resetPhotoPicker();
    }
    $('modalTitle').textContent = row ? 'কাস্টমার সম্পাদনা' : 'নতুন কাস্টমার';
    $('customerModal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModals() {
    $('customerModal')?.classList.add('hidden');
    $('photoModal')?.classList.add('hidden');
    document.body.style.overflow = '';
    editingCustomer = null;
  }

  function buildOptionSelect(kind, selectedValue, className, placeholder) {
    const options = [...(fieldOptions[kind] || [])];
    const selected = String(selectedValue || '');
    if (selected && !options.some(option => option.label === selected)) {
      options.unshift({ id: `legacy-${kind}`, label: selected, sort_order: -1 });
    }
    return `<select class="${className}" aria-label="${esc(placeholder)}"><option value="">${esc(placeholder)}</option>${options.map(option => `<option value="${esc(option.label)}" ${option.label === selected ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select>`;
  }

  function addMainField(data = null) {
    const container = $('nestedFieldsContainer');
    const item = document.createElement('div');
    item.className = 'main-field-item';
    item.innerHTML = `<div class="main-field-header">${buildOptionSelect('garment', data?.key, 'main-field-key', 'পোশাক নির্বাচন করুন')}<div class="field-tools"><button type="button" data-field-action="sub" title="মাপ যোগ করুন"><i class="fa-solid fa-plus"></i></button><button type="button" data-field-action="remove" title="মুছুন"><i class="fa-solid fa-trash"></i></button></div></div><div class="subfields-container"></div>`;
    container.appendChild(item);
    item.querySelector('[data-field-action="sub"]').addEventListener('click', () => addSubField(item.querySelector('.subfields-container')));
    item.querySelector('[data-field-action="remove"]').addEventListener('click', () => item.remove());
    (data?.subFields || data?.sub_fields || []).forEach(sub => addSubField(item.querySelector('.subfields-container'), sub));
  }

  function addSubField(container, data = null) {
    const item = document.createElement('div'); item.className = 'sub-field-item';
    item.innerHTML = `${buildOptionSelect('measurement', data?.key, 'sub-field-key', 'মাপ নির্বাচন করুন')}<input class="sub-field-value" type="text" maxlength="160" placeholder="মাপ / মান (যেমন: ১৫.৫)" value="${esc(data?.value || '')}"><button class="sub-field-remove" type="button" aria-label="মাপ সরান"><i class="fa-solid fa-xmark"></i></button>`;
    container.appendChild(item);
    item.querySelector('.sub-field-remove').addEventListener('click', () => item.remove());
  }

  function gatherNestedFields() {
    return Array.from(document.querySelectorAll('#nestedFieldsContainer > .main-field-item')).map(main => {
      const key = main.querySelector('.main-field-key').value.trim();
      const subFields = Array.from(main.querySelectorAll('.sub-field-item')).map(sub => ({key:sub.querySelector('.sub-field-key').value.trim(),value:sub.querySelector('.sub-field-value').value.trim()})).filter(sub => sub.key);
      return {key,subFields};
    }).filter(field => field.key);
  }

  function showPhotoPickerImage(src, statusText) {
    const image = $('photoPreviewImg');
    if (!image) return;
    image.src = src;
    image.classList.remove('hidden');
    $('photoPickerPlaceholder')?.classList.add('hidden');
    if ($('photoUploadStatus')) $('photoUploadStatus').textContent = statusText;
    $('removePhotoBtn')?.classList.remove('hidden');
  }

  function resetPhotoPicker() {
    if (photoPreviewObjectUrl) {
      URL.revokeObjectURL(photoPreviewObjectUrl);
      photoPreviewObjectUrl = null;
    }
    const image = $('photoPreviewImg');
    if (image) { image.src = ''; image.classList.add('hidden'); }
    $('photoPickerPlaceholder')?.classList.remove('hidden');
    if ($('photoUploadStatus')) $('photoUploadStatus').textContent = 'ছবি নির্বাচন করুন';
    $('removePhotoBtn')?.classList.add('hidden');
  }

  function previewSelectedPhoto() {
    const input = $('customerPhotoFile');
    const file = input?.files?.[0];
    if (!file) return;
    // Reset the file input so the same image can be selected again after a failed upload.
    input.value = '';
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) { toast('শুধু JPG, PNG বা WebP ছবি ব্যবহার করুন।'); return; }
    if (file.size > 8 * 1024 * 1024) { toast('ছবির সাইজ সর্বোচ্চ ৮ MB হতে পারবে।'); return; }
    stagedPhotoFile = file;
    stagedPhotoUploaded = false;
    if (photoPreviewObjectUrl) URL.revokeObjectURL(photoPreviewObjectUrl);
    photoPreviewObjectUrl = URL.createObjectURL(file);
    showPhotoPickerImage(photoPreviewObjectUrl, 'ছবি Cloudinary-তে Upload হচ্ছে…');
    photoUploadPromise = uploadStagedPhoto();
  }

  async function uploadStagedPhoto() {
    const uploadFile = stagedPhotoFile;
    if (!uploadFile) return;
    if (!isOnline()) {
      if ($('photoUploadStatus')) $('photoUploadStatus').textContent = 'ইন্টারনেট সংযোগ প্রয়োজন';
      return toast('ছবি Upload করতে ইন্টারনেট প্রয়োজন।');
    }
    busy(true,'Cloudinary-তে ছবি Upload হচ্ছে…');
    try {
      const { data: sessionData } = await supabaseClient.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) throw new Error('ছবি Upload করার আগে আবার লগইন করুন।');

      if (!cloudinaryCredentialsVerified) {
        const checkResponse = await fetch('/api/cloudinary-check', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        const check = await checkResponse.json().catch(() => ({}));
        if (!checkResponse.ok) throw new Error(check.error || 'Cloudinary API Key ও Secret যাচাই করা যায়নি।');
        cloudinaryCredentialsVerified = true;
      }

      const signResponse = await fetch('/api/cloudinary-sign', {
        method:'POST',
        headers:{'Content-Type':'application/json','Authorization':`Bearer ${accessToken}`},
        body:JSON.stringify({ resourceType:'image' })
      });
      const sign = await signResponse.json().catch(() => ({}));
      if (!signResponse.ok) throw new Error(sign.error || 'Cloudinary signature পাওয়া যায়নি।');

      const form = new FormData();
      form.append('file', uploadFile);
      form.append('api_key', sign.apiKey);
      form.append('timestamp', String(sign.timestamp));
      form.append('folder', sign.folder);
      form.append('signature', sign.signature);
      const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(sign.cloudName)}/image/upload`, { method:'POST', body:form });
      const uploaded = await response.json().catch(() => ({}));
      if (!response.ok) {
        const details = uploaded.error?.message || 'Cloudinary upload failed.';
        if (/invalid signature|authorization required/i.test(details)) {
          cloudinaryCredentialsVerified = false;
          throw new Error('Cloudinary Signature মেলেনি। Vercel-এর CLOUDINARY_API_KEY ও CLOUDINARY_API_SECRET একই Cloudinary API Keys entry থেকে আবার বসিয়ে Save করুন।');
        }
        throw new Error(details);
      }
      if (stagedPhotoFile === uploadFile) {
        $('customerPhotoUrl').value = uploaded.secure_url;
        $('customerPhotoPublicId').value = uploaded.public_id;
        stagedPhotoUploaded = true;
        showPhotoPickerImage(uploaded.secure_url, 'ছবি Upload সম্পন্ন হয়েছে');
        toast('ছবি সফলভাবে Upload হয়েছে।');
      }
    } catch (error) {
      console.error('Cloudinary upload:', error);
      if (stagedPhotoFile === uploadFile && $('photoUploadStatus')) $('photoUploadStatus').textContent = 'Upload হয়নি — আবার ছবি নির্বাচন করুন';
      toast(error.message || 'ছবি Upload করা যায়নি।');
    } finally {
      busy(false);
      photoUploadPromise = null;
    }
  }

  function mapCustomerToPayload(row) {
    const payload = {
      name: String(row.name || row.fullName || 'Unnamed customer').slice(0,160),
      phone: row.phone || null,
      address: row.address || null,
      note: row.note || null,
      photo_url: row.photo_url || row.photoURL || null,
      photo_public_id: row.photo_public_id || null,
      custom_fields: Array.isArray(row.custom_fields) ? row.custom_fields : (Array.isArray(row.customFields) ? row.customFields : []),
      serial_number: row.serial_number || row.serialNumber || null
    };
    return payload;
  }

  async function saveCustomer(event) {
    event.preventDefault();
    const id = $('customerId').value || crypto.randomUUID();
    if (photoUploadPromise) await photoUploadPromise;
    if (stagedPhotoFile && !stagedPhotoUploaded) return toast('ছবি Upload সম্পন্ন হয়নি। ছবির ঘরে আবার ক্লিক করে ছবি নির্বাচন করুন।');
    const payload = {
      id,
      name:$('customerName').value.trim(), phone:$('customerPhone').value.trim() || null,
      address:$('customerAddress').value.trim() || null, note:$('customerNote').value.trim() || null,
      photo_url:$('customerPhotoUrl').value || null, photo_public_id:$('customerPhotoPublicId').value || null,
      custom_fields:gatherNestedFields(), serial_number:$('customerSerial').value || null,
      created_by:currentUser.id, created_at:editingCustomer?.created_at || new Date().toISOString()
    };
    if (!payload.name) return toast('কাস্টমারের নাম লিখুন।');
    busy(true,'কাস্টমার সংরক্ষণ হচ্ছে…');
    try {
      if (isOnline()) {
        let result;
        if (editingCustomer) {
          const {data,error} = await supabaseClient.from('customers').update(mapCustomerToPayload(payload)).eq('id',id).select().single();
          if (error) throw error; result=data;
        } else {
          const insertPayload = { id: payload.id, ...mapCustomerToPayload(payload) };
          const {data,error} = await supabaseClient.from('customers').insert(insertPayload).select().single();
          if (error) throw error; result=data;
        }
        await putCache(result);
        toast(tr('saved'));
      } else {
        if (!payload.serial_number) payload.serial_number = null;
        await queueMutation(editingCustomer ? 'UPDATE' : 'ADD',payload);
        toast('Offline-এ সংরক্ষিত। ইন্টারনেট এলে Sync হবে।');
      }
      closeModals();
      if (isCustomerPage()) await loadCustomerPage(true);
      else await Promise.all([loadDashboardStats(),loadRecentCustomers()]);
    } catch (error) {
      console.error('Save customer:',error);
      if (!isOnline() || /fetch|network|connection/i.test(error.message || '')) {
        if (!payload.serial_number) payload.serial_number=null;
        await queueMutation(editingCustomer ? 'UPDATE' : 'ADD',payload);
        closeModals(); toast('Local cache-এ রাখা হয়েছে; অনলাইনে Sync হবে।');
        if (isCustomerPage()) await renderOfflineDirectory();
      } else toast(error.message || tr('error'));
    } finally { busy(false); }
  }

  async function deleteCustomer(row) {
    if (!confirm(`“${row.name}” কাস্টমার রেকর্ডটি মুছে ফেলবেন?`)) return;
    busy(true,'কাস্টমার মুছে ফেলা হচ্ছে…');
    try {
      if (isOnline()) {
        const {error} = await supabaseClient.from('customers').delete().eq('id',row.id);
        if (error) throw error;
        await deleteCache(row.id);
      } else {
        await queueMutation('DELETE',{id:row.id,created_by:currentUser.id,created_at:row.created_at || new Date().toISOString()});
      }
      toast(isOnline() ? tr('deleted') : 'Delete request Offline queue-তে রাখা হয়েছে।');
      if (isCustomerPage()) await loadCustomerPage(true);
      else await Promise.all([loadDashboardStats(),loadRecentCustomers()]);
    } catch (error) { toast(error.message || tr('error')); }
    finally { busy(false); }
  }

  function openPhoto(src) { $('fullPhoto').src=src; $('photoModal').classList.remove('hidden'); document.body.style.overflow='hidden'; }

  async function fetchAllCustomersForExport() {
    const all=[]; let from=0;
    while (true) {
      const {data,error}=await supabaseClient.from('customers').select('*').order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,from+499);
      if (error) throw error;
      all.push(...(data||[]));
      if (!data || data.length<500) break;
      from+=500;
    }
    await cacheRows(all);
    return all;
  }

  async function exportJsonBackup() {
    busy(true,'সম্পূর্ণ কাস্টমার Backup তৈরি হচ্ছে…');
    try {
      const rows=isOnline()?await fetchAllCustomersForExport():await getOwnerCache();
      const blob=new Blob([JSON.stringify({app:'Ilhamat Tailors & Fabrics',exportedAt:new Date().toISOString(),customers:rows},null,2)],{type:'application/json'});
      downloadBlob(blob,`ilhamat-tailors-backup-${new Date().toISOString().slice(0,10)}.json`);
      toast(`${rows.length}টি কাস্টমার JSON Export হয়েছে।`);
    } catch(error){toast(error.message||tr('error'));}
    finally{busy(false);}
  }

  function downloadBlob(blob,filename){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}

  async function exportPdfBackup() {
    if (!window.html2pdf) return toast('PDF Library লোড হয়নি।');
    busy(true,'PDF Report তৈরি হচ্ছে…');
    try {
      let rows=selectedCustomers.length?selectedCustomers:(isOnline()?await fetchAllCustomersForExport():await getOwnerCache());
      const start=$('backupStart')?.value, end=$('backupEnd')?.value;
      if(start) rows=rows.filter(r=>new Date(r.created_at||r.addedDateTime)>=new Date(`${start}T00:00:00`));
      if(end) rows=rows.filter(r=>new Date(r.created_at||r.addedDateTime)<=new Date(`${end}T23:59:59.999`));
      if(!rows.length) throw new Error('Export করার মতো কোনো কাস্টমার নেই।');
      const container=$('pdfExportContainer');
      container.innerHTML=`<div style="font-family:Arial,sans-serif;color:#102744"><div style="display:flex;align-items:center;gap:14px;margin-bottom:20px"><img src="${location.origin}/logo.svg" style="width:70px;height:70px;object-fit:cover;border-radius:10px"><div><h1 style="margin:0">Ilhamat Tailors & Fabrics</h1><p style="margin:3px 0;color:#c6283d">TAILORS &amp; FABRICS · Customer Report</p></div></div><p>Export date: ${esc(new Date().toLocaleString())} · Total: ${rows.length}</p>${rows.map(r=>`<section class="pdf-page"><h2>${esc(r.name)} · #${esc(r.serial_number||r.serialNumber||'—')}</h2><table><tbody><tr><th>Phone</th><td>${esc(r.phone||'—')}</td></tr><tr><th>Address</th><td>${esc(r.address||'—')}</td></tr><tr><th>Date</th><td>${esc(formatDate(r.created_at||r.addedDateTime))}</td></tr><tr><th>Note</th><td>${esc(r.note||'—')}</td></tr>${(r.custom_fields||r.customFields||[]).map(f=>`<tr><th>${esc(f.key)}</th><td>${(f.subFields||[]).map(s=>`${esc(s.key)}: ${esc(s.value)}`).join(' · ')}</td></tr>`).join('')}</tbody></table></section>`).join('')}</div>`;
      await window.html2pdf().set({margin:.35,filename:`ilhamat-tailors-customers-${new Date().toISOString().slice(0,10)}.pdf`,image:{type:'jpeg',quality:.95},html2canvas:{scale:1.5,useCORS:true},jsPDF:{unit:'in',format:'a4',orientation:'portrait'}}).from(container).save();
      toast('PDF Export সম্পন্ন।');
    } catch(error){toast(error.message||tr('error'));}
    finally{$('pdfExportContainer').innerHTML='';busy(false);}
  }

  async function handleBackupSerialSearch(event) {
    const term=event.target.value.trim(); if(!term) return;
    if(!isOnline()) return toast('Serial দিয়ে সার্চ করতে Online হতে হবে।');
    const {data,error}=await supabaseClient.from('customers').select('*').eq('serial_number',term).limit(1);
    if(error) return toast(error.message);
    if(data?.[0]&&!selectedCustomers.some(row=>row.id===data[0].id)){selectedCustomers.push(data[0]);renderBackupSelection();}
    event.target.value='';
  }

  function renderBackupSelection() {
    const holder=$('backupSelectedList'); if(!holder) return;
    holder.innerHTML=selectedCustomers.length?selectedCustomers.map(row=>`<span class="selected-backup-chip">#${esc(row.serial_number)} ${esc(row.name)} <button type="button" data-remove-selected="${esc(row.id)}" aria-label="Remove">×</button></span>`).join(''):'<span class="subtle">কাস্টমার নির্বাচন করলে এখানে দেখা যাবে। ফাঁকা রাখলে সব রেকর্ড Export হবে।</span>';
    holder.querySelectorAll('[data-remove-selected]').forEach(button=>button.addEventListener('click',()=>{selectedCustomers=selectedCustomers.filter(r=>r.id!==button.dataset.removeSelected);renderBackupSelection();}));
  }

  function dateInRange(dateValue,start,end){const d=new Date(dateValue||0);if(start&&d<new Date(`${start}T00:00:00`))return false;if(end&&d>new Date(`${end}T23:59:59.999`))return false;return true;}
  function formatDate(value){if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleDateString(appLang==='bn'?'bn-BD':'en-US',{year:'numeric',month:'short',day:'numeric'});}
  function debounce(fn,delay){let timer;return(...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),delay);};}

  function applyBasicLanguage() {
    document.documentElement.lang = appLang;
    document.querySelectorAll('[data-i18n]').forEach(el => { const key = el.dataset.i18n; if (I18N[appLang]?.[key]) el.textContent = I18N[appLang][key]; });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => { const key = el.dataset.i18nPlaceholder; if (I18N[appLang]?.[key]) el.placeholder = I18N[appLang][key]; });
    document.querySelectorAll('[data-i18n-title]').forEach(el => { const key = el.dataset.i18nTitle; if (I18N[appLang]?.[key]) el.title = I18N[appLang][key]; });
    if ($('authHeading')) $('authSubheading').textContent = tr('authLoginSub');
  }

  function setupGlobalNetworkEvents() {
    window.addEventListener('online', async()=>{
      updateConnectionUI();
      if(currentUser){await syncPendingQueue();if(isCustomerPage())await loadCustomerPage(true);else await Promise.all([loadDashboardStats(),loadRecentCustomers()]);}
    });
    window.addEventListener('offline', async()=>{
      updateConnectionUI();
      if(currentUser&&isCustomerPage())await renderOfflineDirectory();
    });
  }

  async function start() {
    showBootScreen();
    bindAuth();
    setupGlobalNetworkEvents();
    try {
      supabaseClient = await loadPublicConfig();
      // Listen before reading the persisted session. INITIAL_SESSION is handled by getSession;
      // subsequent sign-in/sign-out events update the UI without showing the login form in between.
      supabaseClient.auth.onAuthStateChange((event, newSession) => {
        if (!authBootstrapComplete || event === 'INITIAL_SESSION') return;
        if (event === 'TOKEN_REFRESHED') {
          if (newSession?.user && newSession.user.id === currentUser?.id) currentUser = newSession.user;
          return;
        }
        if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) {
          setTimeout(() => handleAuthenticatedSession(newSession), 0);
        }
      });
      const { data: { session }, error } = await supabaseClient.auth.getSession();
      if (error) throw error;
      await handleAuthenticatedSession(session);
      authBootstrapComplete = true;
    } catch(error) {
      console.error('Ilhamat Tailors & Fabrics startup:',error);
      showAuthGate(`Configuration Error: ${error.message}`);
      authBootstrapComplete = true;
    }
  }

  document.addEventListener('DOMContentLoaded',start);
})();
