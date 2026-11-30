'use strict';

(() => {
  const t = (key, params) => (window.I18N ? window.I18N.t(key, params) : key);
  const env = window.SAMEHZ || { native: false, apiBase: '', publicOrigin: location.origin };
  const api = (path) => `${env.apiBase}${path}`;
  // 原生 App 内没有服务端路由，改用 hash 形式进入房间
  const roomPath = (roomId) => (env.native ? `/room.html#${roomId}` : `/room/${roomId}`);

  const form = document.getElementById('start-form');
  const nicknameInput = document.getElementById('nickname');
  const roomField = document.getElementById('room-field');
  const roomInput = document.getElementById('room-code');
  const tabs = document.querySelector('.mode-tabs');
  const tabButtons = [...document.querySelectorAll('.mode-tab')];
  const submitButton = document.getElementById('submit-button');
  const submitLabel = document.getElementById('submit-label');
  const errorEl = document.getElementById('form-error');
  const ticketNumber = document.getElementById('ticket-number');

  let mode = 'create';
  let submitting = false;

  const NAME_KEY = 'tp:name';
  const SOURCE_KEY = 'tp:source';

  /*
   * 来源归因：回答「这些房间从哪来」。
   * utm_source 优先（每次带参数都会覆盖），否则用首次的 referrer 域名，都没有记为 direct。
   */
  function readSource() {
    const params = new URLSearchParams(location.search);
    const utm = String(params.get('utm_source') || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40).toLowerCase();
    try {
      if (utm) {
        localStorage.setItem(SOURCE_KEY, utm);
        return utm;
      }
      const stored = localStorage.getItem(SOURCE_KEY);
      if (stored) return stored;
      let host = '';
      if (document.referrer) {
        try {
          host = new URL(document.referrer).hostname.replace(/^www\./, '');
        } catch { host = ''; }
      }
      const source = host ? (host.split('.')[0].replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'direct') : 'direct';
      localStorage.setItem(SOURCE_KEY, source);
      return source;
    } catch {
      return 'direct';
    }
  }

  const trafficSource = readSource();

  // 落地事件：每会话只报一次
  try {
    if (!sessionStorage.getItem('tp:landed')) {
      sessionStorage.setItem('tp:landed', '1');
      fetch(api('/api/track'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'landing_view', source: trafficSource }),
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // 存储不可用时跳过
  }

  const CODE_ALPHABET = /[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g;

  try {
    const savedName = localStorage.getItem(NAME_KEY);
    if (savedName) nicknameInput.value = savedName;
  } catch {
    // Storage may be unavailable in private mode.
  }

  const now = new Date();
  ticketNumber.textContent = `${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;

  const params = new URLSearchParams(location.search);
  if (params.get('join')) {
    setMode('join');
    roomInput.value = params.get('join').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    nicknameInput.focus();
  }

  function setMode(nextMode) {
    if (nextMode !== 'create' && nextMode !== 'join') return;
    mode = nextMode;
    tabs.dataset.mode = mode;
    tabButtons.forEach((button) => {
      const isActive = button.dataset.mode === mode;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-selected', String(isActive));
    });
    roomField.classList.toggle('is-hidden', mode !== 'join');
    roomInput.required = mode === 'join';
    submitLabel.textContent = mode === 'create' ? t('创建今晚的放映室') : t('进入放映室');
    if (mode === 'join') {
      window.setTimeout(() => roomInput.focus(), 50);
    }
    clearError();
  }

  function showError(message) {
    errorEl.textContent = message;
    errorEl.classList.add('is-visible');
  }

  function clearError() {
    errorEl.textContent = '';
    errorEl.classList.remove('is-visible');
  }

  function setLoading(loading) {
    submitting = loading;
    submitButton.disabled = loading;
    submitButton.classList.toggle('is-loading', loading);
    if (loading) {
      submitLabel.textContent = mode === 'create' ? t('正在点亮放映室…') : t('正在寻找放映室…');
    } else {
      submitLabel.textContent = mode === 'create' ? t('创建今晚的放映室') : t('进入放映室');
    }
  }

  function saveName(name) {
    try {
      localStorage.setItem(NAME_KEY, name);
      sessionStorage.setItem(NAME_KEY, name);
    } catch {
      // Ignore storage errors.
    }
  }

  tabButtons.forEach((button) => {
    button.addEventListener('click', () => setMode(button.dataset.mode));
  });

  roomInput.addEventListener('input', () => {
    roomInput.value = roomInput.value
      .toUpperCase()
      .replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g, '')
      .slice(0, 6);
    clearError();
  });

  nicknameInput.addEventListener('input', () => {
    if (nicknameInput.value.length > 20) nicknameInput.value = nicknameInput.value.slice(0, 20);
    clearError();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    clearError();

    const name = nicknameInput.value.trim();
    if (!name) {
      showError(t('先告诉 TA，该怎么称呼你。'));
      nicknameInput.focus();
      return;
    }

    let roomCode = '';
    if (mode === 'join') {
      roomCode = roomInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (roomCode.length !== 6) {
        showError(t('房间码是 6 位字符，再检查一下邀请信息。'));
        roomInput.focus();
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'create') {
        const response = await fetch(api('/api/rooms'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, source: trafficSource }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || t('放映室没有创建成功，请稍后再试。'));
        saveName(name);
        location.href = roomPath(data.roomId);
        return;
      }

      const response = await fetch(api(`/api/rooms/${roomCode}`), { headers: { Accept: 'application/json' } });
      const data = await response.json().catch(() => ({}));
      if (response.status === 404) throw new Error(t('没有找到这间放映室，房间码可能过期了。'));
      if (!response.ok) throw new Error(data.error || t('暂时无法加入，请稍后再试。'));
      if (data.participants >= data.capacity) throw new Error(t('放映室已经满员了，只容得下两个人。'));
      saveName(name);
      location.href = roomPath(data.roomId);
    } catch (error) {
      setLoading(false);
      showError(error.message || t('网络似乎走神了，请再试一次。'));
      submitButton.disabled = false;
    }
  });

  if (window.I18N) {
    window.I18N.onChange(() => {
      setMode(mode);
      clearError();
    });
  }

  /* FAQ 折叠：手机与原生壳默认收起，桌面保持展开（内容始终在 DOM 中，利于收录） */
  const disclosure = document.getElementById('faq-disclosure');
  if (disclosure) {
    const compact = window.matchMedia('(max-width: 720px)').matches
      || Boolean(window.SAMEHZ && window.SAMEHZ.native);
    if (compact) disclosure.open = false;
  }

  /*
   * 移动端 App 下载入口
   * 只在手机浏览器显示：iOS 没有做客户端，App 内也无需下载，桌面已有顶栏入口。
   */
  const appCta = document.getElementById('app-download-cta');
  if (appCta) {
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/i.test(ua)
      // iPadOS 13+ 伪装成 Mac，用触点数区分
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isPhone = window.matchMedia('(max-width: 720px)').matches;
    const inApp = Boolean(window.SAMEHZ && window.SAMEHZ.native);

    if (!isIOS && !inApp && isPhone && isAndroid) appCta.classList.remove('is-hidden');
  }

  /* 用户群：一键复制群号，方便在 QQ 里搜索加入 */
  const qqButton = document.getElementById('qq-copy');
  if (qqButton) {
    qqButton.addEventListener('click', async () => {
      const group = qqButton.dataset.qq || '';
      const label = qqButton.lastChild;
      let ok = false;
      try {
        await navigator.clipboard.writeText(group);
        ok = true;
      } catch {
        try {
          const area = document.createElement('textarea');
          area.value = group;
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.select();
          ok = document.execCommand('copy');
          area.remove();
        } catch {
          ok = false;
        }
      }
      if (label && label.nodeType === 3) {
        const original = label.nodeValue;
        label.nodeValue = ok ? ' 群号已复制，去 QQ 搜索 ' : ` ${group} `;
        window.setTimeout(() => { label.nodeValue = original; }, 2400);
      }
    });
  }
})();
