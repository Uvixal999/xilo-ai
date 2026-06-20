// Migrate legacy zyx localStorage keys to xilo
(function() {
  var map = { zyxChatHistory:'xiloChatHistory', zyxCurrentChatId:'xiloCurrentChatId', zyxCurrentMode:'xiloCurrentMode', zyxTheme:'xiloTheme', zyxLang:'xiloLang', zyxSystemPrompts:'xiloSystemPrompts', zyxSidebarWidth:'xiloSidebarWidth', zyxWebSearch:'xiloWebSearch', zyxChatFolders:'xiloChatFolders', zyxAccentColor:'xiloAccentColor' };
  for (var k in map) { var v = localStorage.getItem(k); if (v !== null && localStorage.getItem(map[k]) === null) localStorage.setItem(map[k], v); }
})();

let authToken = localStorage.getItem('xiloAuthToken');

function getAuthHeaders() {
  var h = { 'Content-Type': 'application/json' };
  if (authToken) h['x-session-token'] = authToken;
  return h;
}

function handleLogin(e) {
  e.preventDefault();
  var btn = document.getElementById('loginBtn');
  var err = document.getElementById('loginError');
  var pw = document.getElementById('loginPassword').value.trim();
  if (!pw) return false;
  btn.disabled = true;
  btn.textContent = 'Signing in...';
  err.textContent = '';
  fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pw })
  }).then(function(r) { return r.json().then(function(d) { return { status: r.status, body: d }; }); })
  .then(function(res) {
    if (res.status === 200 && res.body.token) {
      authToken = res.body.token;
      localStorage.setItem('xiloAuthToken', authToken);
      document.getElementById('loginOverlay').classList.add('hidden');
      document.getElementById('loginPassword').value = '';
      initApp();
    } else {
      err.textContent = res.body.error || 'Wrong password';
      btn.disabled = false;
      btn.textContent = 'Sign In';
      document.getElementById('loginPassword').focus();
    }
  }).catch(function() {
    err.textContent = 'Connection error. Try again.';
    btn.disabled = false;
    btn.textContent = 'Sign In';
  });
  return false;
}

let messages = [];
let chatHistory = JSON.parse(localStorage.getItem('xiloChatHistory') || '[]');
let currentChatId = localStorage.getItem('xiloCurrentChatId');
let currentMode = localStorage.getItem('xiloCurrentMode') || 'thinking';
let isProcessing = false;
let pendingDeletes = {};
let searchQuery = '';
let abortController = null;
let attachedFiles = [];
let currentLang = localStorage.getItem('xiloLang') || 'en';
let autoScroll = true;
let systemPrompts = JSON.parse(localStorage.getItem('xiloSystemPrompts') || '{}');
let webSearchEnabled = JSON.parse(localStorage.getItem('xiloWebSearch') || 'false');
let chatFolders = JSON.parse(localStorage.getItem('xiloChatFolders') || '[]');
let accentColor = localStorage.getItem('xiloAccentColor') || '';

function t(key, subs) {
  const val = TRANS[key];
  if (!val) return key;
  const str = val[currentLang] || val['en'] || key;
  if (subs) {
    return str.replace(/\{(\w+)\}/g, (m, k) => subs[k] != null ? subs[k] : m);
  }
  return str;
}

function setLang(code) {
  currentLang = code;
  localStorage.setItem('xiloLang', code);
  document.documentElement.lang = code;
  document.getElementById('langSelect').value = code;
  applyTranslations();
  renderSuggestions();
  setMode(currentMode);
}

function applyTranslations() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.title = t(el.dataset.i18nTitle);
  });
}

function renderSuggestions() {
  const container = document.getElementById('suggestionChips');
  if (!container) return;
  const chips = [
    { full: 'suggestion.1', short: 'suggestion.short.1' },
    { full: 'suggestion.2', short: 'suggestion.short.2' },
    { full: 'suggestion.3', short: 'suggestion.short.3' },
    { full: 'suggestion.4', short: 'suggestion.short.4' }
  ];
  const icons = [
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>',
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8h1a4 4 0 0 1 0 8h-1M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path><line x1="6" y1="1" x2="6" y2="4"></line><line x1="10" y1="1" x2="10" y2="4"></line><line x1="14" y1="1" x2="14" y2="4"></line></svg>',
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>'
  ];
  container.innerHTML = chips.map((c, i) =>
    `<button class="chip" onclick="sendSuggestion('${t(c.full).replace(/'/g, "\\'")}')">${icons[i]}${t(c.short)}</button>`
  ).join('');
}

function pickFiles() {
  document.getElementById('fileInput').click();
}

function handleFiles(files) {
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue;
    const reader = new FileReader();
    reader.onload = (e) => {
      compressImage(e.target.result, 1024, 0.8).then(compressed => {
        attachedFiles.push(compressed);
        updateAttachPreview();
      });
    };
    reader.readAsDataURL(file);
  }
  document.getElementById('fileInput').value = '';
}

function compressImage(dataUrl, maxDim, quality) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height;
      if (w > maxDim || h > maxDim) {
        const ratio = Math.min(maxDim / w, maxDim / h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.src = dataUrl;
  });
}

function removeAttachedFile(index) {
  attachedFiles.splice(index, 1);
  updateAttachPreview();
}

function updateAttachPreview() {
  const container = document.getElementById('attachPreview');
  container.classList.toggle('has-files', attachedFiles.length > 0);
  container.innerHTML = attachedFiles.map((src, i) => `
    <div class="attach-chip">
      <img class="attach-chip-img" src="${src}" alt="">
      <span class="attach-chip-name">${t('image.label', { n: i + 1 })}</span>
      <button class="attach-chip-remove" onclick="removeAttachedFile(${i})">&times;</button>
    </div>
  `).join('');
}

function openLightbox(src) {
  document.getElementById('lightboxImg').src = src;
  document.getElementById('lightbox').classList.add('show');
}

function closeLightbox() {
  document.getElementById('lightbox').classList.remove('show');
}

function initTheme() {
  const theme = localStorage.getItem('xiloTheme') || 'dark';
  if (theme === 'light') {
    document.documentElement.classList.add('light');
  }
  updateThemeIcon();
}

function toggleTheme() {
  const isLight = document.documentElement.classList.toggle('light');
  localStorage.setItem('xiloTheme', isLight ? 'light' : 'dark');
  updateThemeIcon();
}

function updateThemeIcon() {
  const btn = document.getElementById('themeToggle');
  if (!btn) return;
  const isLight = document.documentElement.classList.contains('light');
  btn.innerHTML = isLight
    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
  const link = document.getElementById('hljsTheme');
  if (link) {
    link.href = isLight
      ? 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/styles/github.min.css'
      : 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/styles/github-dark.min.css';
  }
}

function autoResize() {
  const textarea = document.getElementById('userInput');
  textarea.style.height = 'auto';
  textarea.style.height = Math.min(textarea.scrollHeight, 200) + 'px';
}

function handleKeyDown(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSendClick();
  }
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebarOverlay').classList.toggle('show');
}

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').classList.remove('show');
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function formatTime(ts) {
  const d = new Date(ts);
  const h = d.getHours();
  const m = d.getMinutes().toString().padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  return (h % 12 || 12) + ':' + m + ' ' + ampm;
}

function onChatScroll() {
  const container = document.getElementById('chatContainer');
  const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
  if (atBottom) {
    autoScroll = true;
    document.getElementById('scrollBottomBtn').classList.remove('show');
  } else {
    autoScroll = false;
    document.getElementById('scrollBottomBtn').classList.add('show');
  }
}

let msgSearchActive = false;

function toggleMessageSearch() {
  const bar = document.getElementById('msgSearchBar');
  const input = document.getElementById('msgSearchInput');
  msgSearchActive = !msgSearchActive;
  bar.classList.toggle('show', msgSearchActive);
  if (msgSearchActive) {
    input.focus();
  } else {
    input.value = '';
    clearMessageSearch();
  }
}

function onMessageSearch() {
  const query = document.getElementById('msgSearchInput').value.toLowerCase().trim();
  if (!query) { clearMessageSearch(); return; }
  const msgs = document.querySelectorAll('.message');
  let found = false;
  msgs.forEach(msg => {
    const text = msg.textContent.toLowerCase();
    const match = text.includes(query);
    msg.classList.toggle('msg-search-hidden', !match);
    if (match) {
      found = true;
      msg.classList.add('msg-search-match');
    } else {
      msg.classList.remove('msg-search-match');
    }
  });
  const container = document.getElementById('chatContainer');
  const firstMatch = document.querySelector('.message:not(.msg-search-hidden)');
  if (firstMatch) container.scrollTop = firstMatch.offsetTop - container.offsetTop - 10;
}

function clearMessageSearch() {
  document.querySelectorAll('.message').forEach(msg => {
    msg.classList.remove('msg-search-hidden', 'msg-search-match');
  });
}

function toggleVoiceInput() {
  const btn = document.getElementById('micBtn');
  if (btn.classList.contains('recording')) {
    stopVoiceInput(btn);
    return;
  }
  if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
    showToast(t('voice.not.supported'));
    return;
  }
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  window._recognition = new SpeechRecognition();
  window._recognition.lang = currentLang || 'en-US';
  window._recognition.interimResults = true;
  window._recognition.continuous = true;
  btn.classList.add('recording');
  btn.querySelector('.mic-icon').style.display = 'none';
  btn.querySelector('.mic-stop-icon').style.display = '';
  const input = document.getElementById('userInput');
  const originalPlaceholder = input.getAttribute('data-i18n-placeholder') || input.placeholder;
  input.placeholder = t('voice.listening');
  window._recognition.onresult = (e) => {
    let transcript = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      transcript += e.results[i][0].transcript;
    }
    input.value = transcript;
    autoResize();
  };
  window._recognition.onerror = () => stopVoiceInput(btn, originalPlaceholder);
  window._recognition.onend = () => stopVoiceInput(btn, originalPlaceholder);
  window._recognition.start();
}

function applyAccentColor(color) {
  accentColor = color;
  if (color) {
    localStorage.setItem('xiloAccentColor', color);
    document.documentElement.style.setProperty('--accent-blue', color);
    document.querySelectorAll('.color-swatch').forEach(s => s.classList.toggle('active', s.dataset.color === color));
  } else {
    localStorage.removeItem('xiloAccentColor');
    document.documentElement.style.removeProperty('--accent-blue');
    document.querySelectorAll('.color-swatch').forEach(s => s.classList.toggle('active', s.dataset.color === ''));
  }
}

function initColorPicker() {
  const presets = ['#4A90D9', '#E8833A', '#45B7A0', '#8B5CF6', '#EC4899', '#F59E0B', '#10B981', '#6366F1'];
  const container = document.getElementById('colorPicker');
  if (!container) return;
  container.innerHTML = presets.map(c =>
    '<div class="color-swatch' + (accentColor === c ? ' active' : '') + '" style="background:' + c + '" data-color="' + c + '" onclick="applyAccentColor(\'' + c + '\')" title="' + c + '"></div>'
  ).join('');
  container.innerHTML += '<div class="color-swatch color-swatch-reset' + (!accentColor ? ' active' : '') + '" style="background:var(--accent-blue);position:relative" data-color="" onclick="applyAccentColor(\'\')" title="Default"><span style="position:absolute;font-size:16px;opacity:0.5">&#x21bb;</span></div>';
}

function speakMessage(btn) {
  const body = btn.closest('.message-body');
  const text = body.querySelector('.message-content').textContent.trim();
  if (!text) return;
  if (window._speaking) {
    speechSynthesis.cancel();
    window._speaking = false;
    document.querySelectorAll('.action-btn.speaking').forEach(b => b.classList.remove('speaking'));
    return;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = currentLang === 'en' ? 'en-US' : currentLang + '-' + currentLang.toUpperCase();
  utterance.onend = () => {
    btn.classList.remove('speaking');
    window._speaking = false;
  };
  utterance.onerror = () => {
    btn.classList.remove('speaking');
    window._speaking = false;
  };
  window._speaking = true;
  btn.classList.add('speaking');
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance);
}

function togglePin(chatId) {
  const chat = chatHistory.find(c => c.id === chatId);
  if (!chat) return;
  chat.pinned = !chat.pinned;
  localStorage.setItem('xiloChatHistory', JSON.stringify(chatHistory));
  updateHistoryUI();
}

function stopVoiceInput(btn, placeholder) {
  if (window._recognition) {
    try { window._recognition.stop(); } catch(e) {}
    window._recognition = null;
  }
  btn.classList.remove('recording');
  btn.querySelector('.mic-icon').style.display = '';
  btn.querySelector('.mic-stop-icon').style.display = 'none';
  if (placeholder) {
    document.getElementById('userInput').placeholder = placeholder;
  }
}

function toggleWebSearch() {
  webSearchEnabled = !webSearchEnabled;
  localStorage.setItem('xiloWebSearch', JSON.stringify(webSearchEnabled));
  document.getElementById('webSearchBtn').classList.toggle('active', webSearchEnabled);
}

function saveFolders() {
  localStorage.setItem('xiloChatFolders', JSON.stringify(chatFolders));
}

function showNewFolderDialog() {
  document.getElementById('folderModal').classList.add('show');
  document.getElementById('folderNameInput').value = '';
  setTimeout(() => document.getElementById('folderNameInput').focus(), 100);
}

function hideNewFolderDialog() {
  document.getElementById('folderModal').classList.remove('show');
}

function confirmNewFolder() {
  const name = document.getElementById('folderNameInput').value.trim();
  if (!name) return;
  chatFolders.push({ id: generateId(), name, chatIds: [] });
  saveFolders();
  hideNewFolderDialog();
  updateHistoryUI();
}

function deleteFolder(id) {
  chatFolders = chatFolders.filter(f => f.id !== id);
  saveFolders();
  updateHistoryUI();
}

let _folderPopupChatId = null;

function showFolderPopup(btn, chatId) {
  const existing = document.getElementById('folderPopup');
  _folderPopupChatId = chatId;
  const rect = btn.getBoundingClientRect();
  existing.style.top = rect.bottom + 4 + 'px';
  existing.style.left = Math.min(rect.left, window.innerWidth - 200) + 'px';
  const list = document.getElementById('folderPopupList');
  const currentFolder = chatFolders.find(f => f.chatIds.includes(chatId));
  list.innerHTML = '<div class="folder-popup-item' + (!currentFolder ? ' active' : '') + '" onclick="moveChatToFolder(\'' + chatId + '\', null)">' + t('no.folder') + '</div>';
  chatFolders.forEach(f => {
    list.innerHTML += '<div class="folder-popup-item' + (currentFolder && currentFolder.id === f.id ? ' active' : '') + '" onclick="moveChatToFolder(\'' + chatId + '\', \'' + f.id + '\')">' + escapeHtml(f.name) + '</div>';
  });
  existing.classList.add('show');
  setTimeout(() => document.addEventListener('click', hideFolderPopup, { once: true }), 10);
}

function hideFolderPopup() {
  document.getElementById('folderPopup').classList.remove('show');
}

function moveChatToFolder(chatId, folderId) {
  chatFolders.forEach(f => {
    f.chatIds = f.chatIds.filter(id => id !== chatId);
  });
  if (folderId) {
    const folder = chatFolders.find(f => f.id === folderId);
    if (folder) folder.chatIds.push(chatId);
  }
  saveFolders();
  updateHistoryUI();
  hideFolderPopup();
}

function getChatTitle(message) {
  const cleaned = message.replace(/[^\w\s]/g, '').trim();
  return cleaned.length > 40 ? cleaned.slice(0, 40) + '...' : cleaned;
}

function onUnauthorized() {
  authToken = null;
  localStorage.removeItem('xiloAuthToken');
  document.getElementById('loginOverlay').classList.remove('hidden');
  document.getElementById('loginPassword').value = '';
  document.getElementById('loginPassword').focus();
}

async function generateAutoTitle(chatId, content) {
  try {
    const resp = await fetch('/api/title', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ content })
    });
    if (resp.status === 401) { onUnauthorized(); return; }
    const data = await resp.json();
    if (data.title && data.title !== 'New Chat') {
      const chat = chatHistory.find(c => c.id === chatId);
      if (chat) {
        chat.title = data.title;
        chat.generatedTitle = true;
        localStorage.setItem('xiloChatHistory', JSON.stringify(chatHistory));
        updateHistoryUI();
      }
    }
  } catch (e) {
    // silent
  }
}

function loadChat(chatId) {
  closeSidebar();
  const chat = chatHistory.find(c => c.id === chatId);
  if (!chat) return;

  currentChatId = chatId;
  localStorage.setItem('xiloCurrentChatId', chatId);

  messages = chat.messages.map(m => ({
    role: m.role,
    content: m.content,
    images: m.images || undefined,
    timestamp: m.timestamp || undefined
  }));

  const messagesDiv = document.getElementById('messages');
  const welcomeScreen = document.getElementById('welcomeScreen');

  messagesDiv.innerHTML = '';
  messages.forEach((msg, idx) => {
    appendMessage(msg.role, msg.content, false, idx, msg.images || null, msg.timestamp);
  });
  loadSystemPrompt();

  if (messages.length > 0) {
    welcomeScreen.style.display = 'none';
    messagesDiv.style.display = 'flex';
  } else {
    welcomeScreen.style.display = 'flex';
    messagesDiv.style.display = 'none';
  }

  updateHistoryUI();
  scrollToBottom();
}

function newChat() {
  closeSidebar();
  currentChatId = generateId();
  localStorage.setItem('xiloCurrentChatId', currentChatId);
  messages = [];

  document.getElementById('messages').innerHTML = '';
  document.getElementById('messages').style.display = 'none';
  document.getElementById('welcomeScreen').style.display = 'flex';
  document.getElementById('userInput').value = '';
  document.getElementById('sendBtn').disabled = false;

  updateHistoryUI();
  loadSystemPrompt();
}

function loadSystemPrompt() {
  const input = document.getElementById('systemPromptInput');
  if (!input) return;
  input.value = systemPrompts[currentChatId] || '';
}

function onSystemPromptChange() {
  const input = document.getElementById('systemPromptInput');
  if (!input) return;
  const val = input.value.trim();
  if (val) {
    systemPrompts[currentChatId] = val;
  } else {
    delete systemPrompts[currentChatId];
  }
  localStorage.setItem('xiloSystemPrompts', JSON.stringify(systemPrompts));
}

function initSidebarResize() {
  const handle = document.getElementById('sidebarResizeHandle');
  if (!handle) return;
  let startX, startWidth;

  function onMouseDown(e) {
    startX = e.clientX;
    const sidebar = document.getElementById('sidebar');
    startWidth = sidebar.offsetWidth;
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }

  function onMouseMove(e) {
    const sidebar = document.getElementById('sidebar');
    let w = startWidth + (e.clientX - startX);
    w = Math.max(200, Math.min(500, w));
    sidebar.style.width = w + 'px';
    sidebar.style.flex = 'none';
  }

  function onMouseUp() {
    const sidebar = document.getElementById('sidebar');
    localStorage.setItem('xiloSidebarWidth', sidebar.style.width);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
  }

  handle.addEventListener('mousedown', onMouseDown);

  const saved = localStorage.getItem('xiloSidebarWidth');
  if (saved) {
    document.getElementById('sidebar').style.width = saved;
    document.getElementById('sidebar').style.flex = 'none';
  }
}

function setMode(mode) {
  currentMode = mode;
  localStorage.setItem('xiloCurrentMode', mode);

  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  const dot = document.getElementById('modeDot');
  const label = document.getElementById('modeLabel');
  const names = { fast: t('mode.fast'), thinking: t('mode.thinking'), deep: t('mode.deep.full') };
  dot.className = 'mode-dot ' + mode;
  label.textContent = names[mode] || t('mode.thinking');
}

function getPreview(msg) {
  const preview = msg.replace(/<[^>]*>/g, '').trim();
  return preview.length > 60 ? preview.slice(0, 60) + '...' : preview;
}

function saveChat() {
  if (messages.length === 0) return;

  const existing = chatHistory.find(c => c.id === currentChatId);
  const title = getChatTitle(messages[0]?.content || t('new.chat.title'));
  const lastMsg = messages[messages.length - 1]?.content || '';
  const preview = getPreview(lastMsg);

  if (existing) {
    existing.title = title;
    existing.preview = preview;
    existing.messages = messages.map(m => {
      const base = { role: m.role, content: m.content };
      if (m.images) base.images = m.images;
      if (m.timestamp) base.timestamp = m.timestamp;
      return base;
    });
    existing.updatedAt = Date.now();
    if (existing.pinned === undefined) existing.pinned = false;
  } else {
    chatHistory.push({
      id: currentChatId,
      title: title,
      preview: preview,
      messages: messages.map(m => {
        const base = { role: m.role, content: m.content };
        if (m.images) base.images = m.images;
        if (m.timestamp) base.timestamp = m.timestamp;
        return base;
      }),
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
  }

  localStorage.setItem('xiloChatHistory', JSON.stringify(chatHistory));
  updateHistoryUI();
}

function deleteChat(e, chatId) {
  e.stopPropagation();

  if (pendingDeletes[chatId]) {
    clearTimeout(pendingDeletes[chatId].timer);
    delete pendingDeletes[chatId];
  }

  const chat = chatHistory.find(c => c.id === chatId);
  if (!chat) return;

  const wasActive = chatId === currentChatId;

  chatHistory = chatHistory.filter(c => c.id !== chatId);
  localStorage.setItem('xiloChatHistory', JSON.stringify(chatHistory));

  if (wasActive) {
    if (chatHistory.length > 0) {
      loadChat(chatHistory[0].id);
    } else {
      newChat();
    }
  } else {
    updateHistoryUI();
  }

  const timer = setTimeout(() => {
    delete pendingDeletes[chatId];
  }, 6000);

  pendingDeletes[chatId] = { chat, wasActive, timer };

  showUndoToast(chat.title, () => {
    clearTimeout(timer);
    delete pendingDeletes[chatId];
    chatHistory.push(chat);
    chatHistory.sort((a, b) => b.updatedAt - a.updatedAt);
    localStorage.setItem('xiloChatHistory', JSON.stringify(chatHistory));
    if (wasActive) {
      loadChat(chat.id);
    } else {
      updateHistoryUI();
    }
  });
}

function filterHistory() {
  searchQuery = document.getElementById('searchInput').value.toLowerCase().trim();
  updateHistoryUI();
}

function updateHistoryUI() {
  const container = document.getElementById('chatHistory');
  const sorted = [...chatHistory].sort((a, b) => b.updatedAt - a.updatedAt);

  const filtered = searchQuery
    ? sorted.filter(chat => {
        const titleMatch = chat.title.toLowerCase().includes(searchQuery);
        const contentMatch = chat.messages && chat.messages.some(m =>
          m.content.toLowerCase().includes(searchQuery)
        );
        return titleMatch || contentMatch;
      })
    : sorted;

  if (filtered.length === 0 && searchQuery) {
    container.innerHTML = '<div class="history-empty">' + t('no.chats') + '</div>';
    return;
  }

  const renderChat = (chat) => {
    const isPinned = chat.pinned;
    return `
    <div class="history-item ${chat.id === currentChatId ? 'active' : ''}"
         onclick="loadChat('${chat.id}')">
      <div class="history-text">
        <span class="history-title">${isPinned ? '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" style="vertical-align:-1px;margin-right:3px"><path d="M16 12v4l2 4v1H6v-1l2-4v-4l-3-3V5h6V2h2v3h6v4l-3 3z"></path></svg>' : ''}${escapeHtml(chat.title)}</span>
        <span class="history-preview">${escapeHtml(chat.preview || '')}</span>
      </div>
      <button class="history-pin-btn ${isPinned ? 'pinned' : ''}" onclick="event.stopPropagation();togglePin('${chat.id}')" title="${isPinned ? t('unpin.chat') : t('pin.chat')}">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M16 12v4l2 4v1H6v-1l2-4v-4l-3-3V5h6V2h2v3h6v4l-3 3z"></path>
        </svg>
      </button>
      <button class="history-folder-btn" onclick="event.stopPropagation();showFolderPopup(this,'${chat.id}')" title="${t('move.to.folder')}">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
        </svg>
      </button>
      <button class="history-delete" onclick="deleteChat(event, '${chat.id}')" title="${t('delete.chat')}">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="3 6 5 6 21 6"></polyline>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
        </svg>
      </button>
    </div>
  `;};

  if (searchQuery) {
    container.innerHTML = filtered.map(renderChat).join('');
    return;
  }

  const pinned = filtered.filter(c => c.pinned);
  const unpinned = filtered.filter(c => !c.pinned);

  let html = '';
  if (pinned.length > 0) {
    html += '<div class="folder-section-header">' + t('pinned') + ' <span style="font-weight:400;text-transform:none">(' + pinned.length + ')</span></div>';
    html += pinned.map(renderChat).join('');
  }

  const uncategorized = unpinned.filter(chat =>
    !chatFolders.some(f => f.chatIds.includes(chat.id))
  );

  if (uncategorized.length > 0) {
    html += '<div class="folder-section-header">' + t('uncategorized') + ' <span style="font-weight:400;text-transform:none">(' + uncategorized.length + ')</span></div>';
    html += uncategorized.map(renderChat).join('');
  }

  chatFolders.forEach(folder => {
    const chats = unpinned.filter(c => folder.chatIds.includes(c.id));
    if (chats.length === 0) return;
    html += '<div class="folder-section-header">';
    html += '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>';
    html += escapeHtml(folder.name) + ' <span style="font-weight:400;text-transform:none">(' + chats.length + ')</span>';
    html += '<button class="folder-del-btn" onclick="event.stopPropagation();deleteFolder(\'' + folder.id + '\')" title="' + t('delete.folder') + '">&times;</button>';
    html += '</div>';
    html += chats.map(renderChat).join('');
  });

  container.innerHTML = html;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function appendMessage(role, content, save = true, index = -1, images = null, timestamp) {
  const messagesDiv = document.getElementById('messages');
  const welcomeScreen = document.getElementById('welcomeScreen');

  welcomeScreen.style.display = 'none';
  messagesDiv.style.display = 'flex';

  const div = document.createElement('div');
  div.className = `message ${role}`;
  div.dataset.index = index >= 0 ? index : (save ? messages.length : -1);

  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = role === 'assistant' ? 'X' : 'U';

  const body = document.createElement('div');
  body.className = 'message-body';

  const contentDiv = document.createElement('div');
  contentDiv.className = 'message-content';

  const formatted = formatMessage(content);
  contentDiv.innerHTML = formatted;

  if (typeof hljs !== 'undefined') {
    contentDiv.querySelectorAll('pre code').forEach(el => hljs.highlightElement(el));
  }

  if (images && images.length > 0) {
    const imagesDiv = document.createElement('div');
    imagesDiv.className = 'message-images';
    images.forEach(src => {
      const wrapper = document.createElement('div');
      wrapper.className = 'message-image';
      wrapper.onclick = () => openLightbox(src);
      const img = document.createElement('img');
      img.src = src;
      img.alt = 'Attached image';
      wrapper.appendChild(img);
      imagesDiv.appendChild(wrapper);
    });
    contentDiv.appendChild(imagesDiv);
  }

  body.appendChild(contentDiv);

  const actions = document.createElement('div');
  actions.className = 'message-actions';

  if (role === 'assistant') {
    const copyBtn = document.createElement('button');
    copyBtn.className = 'action-btn';
    copyBtn.title = t('copy.message');
    copyBtn.onclick = function(e) { e.stopPropagation(); copyMessage(this); };
    copyBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
    actions.appendChild(copyBtn);

    const speakBtn = document.createElement('button');
    speakBtn.className = 'action-btn';
    speakBtn.title = t('speak');
    speakBtn.onclick = function(e) { e.stopPropagation(); speakMessage(this); };
    speakBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>';
    actions.appendChild(speakBtn);
  }

  if (role === 'user' && save) {
    const editBtn = document.createElement('button');
    editBtn.className = 'action-btn';
    editBtn.title = t('edit.message');
    editBtn.onclick = function(e) { e.stopPropagation(); editMessage(this); };
    editBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>';
    actions.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.className = 'action-btn';
    delBtn.title = t('delete.message');
    delBtn.onclick = function(e) { e.stopPropagation(); deleteMessage(this); };
    delBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>';
    actions.appendChild(delBtn);
  }

  const ts = timestamp || Date.now();
  const timeEl = document.createElement('span');
  timeEl.className = 'message-time';
  timeEl.textContent = formatTime(ts);
  body.appendChild(timeEl);

  body.appendChild(actions);
  div.appendChild(avatar);
  div.appendChild(body);
  messagesDiv.appendChild(div);

  if (save) {
    const msg = { role, content, timestamp: ts };
    if (images && images.length > 0) msg.images = images;
    messages.push(msg);
    saveChat();
  }

  updateActionVisibility();
  if (autoScroll) {
    const container = document.getElementById('chatContainer');
    container.scrollTop = container.scrollHeight;
  }
  return div;
}

function formatMessage(text) {
  const escaped = escapeHtml(text);

  const codeBlocks = [];
  let formatted = escaped.replace(/```(\w*)\n([\s\S]*?)```/g, (match, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang, code: code.trim() });
    return `\x00CODEBLOCK${idx}\x00`;
  });

  formatted = formatted.replace(/`([^`]+)`/g, '<code>$1</code>');

  formatted = formatted.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  formatted = formatted.replace(/\*(.+?)\*/g, '<em>$1</em>');
  formatted = formatted.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  formatted = formatted.replace(/(?<!=")(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

  formatted = formatted.replace(/^\|(.+)\|[\s\S]*?(?=\n\n|\n*$)/gm, (match) => {
    const rows = match.trim().split('\n');
    if (rows.length < 2) return match;
    const headerCells = rows[0].split('|').filter(c => c.trim()).map(c => c.trim());
    const sepRow = rows[1].split('|').filter(c => c.trim());
    const isSep = sepRow.every(c => /^:?-+:?$/.test(c.trim()));
    if (!isSep) return match;
    let html = '<table>\n<thead>\n<tr>';
    headerCells.forEach(c => { html += `<th>${c}</th>`; });
    html += '</tr>\n</thead>\n<tbody>\n';
    for (let i = 2; i < rows.length; i++) {
      const cells = rows[i].split('|').filter(c => c.trim()).map(c => c.trim());
      html += '<tr>';
      cells.forEach(c => { html += `<td>${c}</td>`; });
      html += '</tr>\n';
    }
    html += '</tbody>\n</table>';
    return html;
  });

  const lines = formatted.split('\n');
  const processed = [];
  for (const line of lines) {
    if (line.includes('\x00CODEBLOCK')) {
      processed.push(line);
    } else if (line.trim()) {
      processed.push(`<p>${line}</p>`);
    }
  }
  formatted = processed.join('');

  formatted = formatted.replace(/\x00CODEBLOCK(\d+)\x00/g, (match, idx) => {
    const block = codeBlocks[parseInt(idx)];
    const encoded = encodeURIComponent(block.code);
    const langClass = block.lang ? ` class="language-${block.lang}"` : '';
    return `<div class="code-block-wrapper">
      <div class="code-block-header">
        <span class="code-lang">${block.lang || t('code')}</span>
        <button class="copy-code-btn" onclick="copyCodeBlock(this)" data-code="${encoded}" title="${t('copy.code')}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
          ${t('copy')}
        </button>
      </div>
      <pre><code${langClass}>${block.code}</code></pre>
    </div>`;
  });

  return formatted;
}

function showTyping() {
  const messagesDiv = document.getElementById('messages');
  const typingDiv = document.createElement('div');
  typingDiv.className = 'message assistant';
  typingDiv.id = 'typingIndicator';

  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = 'X';

  const contentDiv = document.createElement('div');
  contentDiv.className = 'message-content';
  contentDiv.innerHTML = '<div class="typing-indicator"><span></span><span></span><span></span></div>';

  typingDiv.appendChild(avatar);
  typingDiv.appendChild(contentDiv);
  messagesDiv.appendChild(typingDiv);
  scrollToBottom();
}

function hideTyping() {
  const typing = document.getElementById('typingIndicator');
  if (typing) typing.remove();
}

function scrollToBottom() {
  const container = document.getElementById('chatContainer');
  setTimeout(() => {
    container.scrollTop = container.scrollHeight;
  }, 50);
}

function updateSendButton() {
  const btn = document.getElementById('sendBtn');
  btn.classList.toggle('stop', isProcessing);
  btn.disabled = false;
}

function stopStream() {
  if (abortController) {
    abortController.abort();
  }
}

async function handleSendClick() {
  if (isProcessing) {
    stopStream();
  } else {
    await sendMessage();
  }
}

async function sendMessageStream(assistantDiv, msgs, mode, systemPrompt, searchEnabled) {
  abortController = new AbortController();
  const contentDiv = assistantDiv.querySelector('.message-content');
  let fullContent = '';

  try {
    const response = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ messages: msgs, mode, systemPrompt, searchEnabled }),
      signal: abortController.signal
    });
    if (response.status === 401) { onUnauthorized(); throw new Error('UNAUTHORIZED'); }

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || 'Request failed');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n');
      buffer = parts.pop();

      for (const line of parts) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;

          try {
            const parsed = JSON.parse(data);
            if (parsed.error) throw new Error(parsed.error);
            const delta = parsed.content || '';
            fullContent += delta;
            contentDiv.innerHTML = formatMessage(fullContent);
            scrollToBottom();
          } catch (e) {
            if (e.message !== 'Request failed') throw e;
          }
        }
      }
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      // user stopped
    } else {
      throw err;
    }
  } finally {
    abortController = null;
  }

  return fullContent;
}

async function sendMessage() {
  const input = document.getElementById('userInput');
  const text = input.value.trim();

  if ((!text || isProcessing) && attachedFiles.length === 0) return;

  const images = [...attachedFiles];
  attachedFiles = [];
  updateAttachPreview();

  input.value = '';
  autoResize();

  if (!currentChatId) {
    currentChatId = generateId();
    localStorage.setItem('xiloCurrentChatId', currentChatId);
  }

  appendMessage('user', text, true, -1, images.length > 0 ? images : null);

  isProcessing = true;
  updateSendButton();

  const assistantDiv = appendMessage('assistant', '', false);

  try {
    const systemPrompt = systemPrompts[currentChatId] || '';
    const streamMsgs = messages.map(m => ({ role: m.role, content: m.content, images: m.images }));
    const fullContent = await sendMessageStream(assistantDiv, streamMsgs, currentMode, systemPrompt, webSearchEnabled);
    const ts = Date.now();
    messages.push({ role: 'assistant', content: fullContent, timestamp: ts });
    const tsEl = assistantDiv.querySelector('.message-time');
    if (tsEl) tsEl.textContent = formatTime(ts);
    saveChat();
    updateActionVisibility();
    if (autoScroll) {
      const container = document.getElementById('chatContainer');
      container.scrollTop = container.scrollHeight;
    }
    if (messages.length === 2 && !chatHistory.find(c => c.id === currentChatId)?.generatedTitle) {
      generateAutoTitle(currentChatId, messages[0].content);
    }
  } catch (err) {
    if (err.message === 'UNAUTHORIZED') {
      assistantDiv.remove();
      messages.pop();
      saveChat();
      return;
    }
    const contentDiv = assistantDiv.querySelector('.message-content');
    const displayError = err.message && err.message.length < 100 ? err.message : t('error.message');
    contentDiv.innerHTML = displayError;
    const ts = Date.now();
    messages.push({ role: 'assistant', content: displayError, timestamp: ts });
    saveChat();
  }

  isProcessing = false;
  updateSendButton();
}

function sendSuggestion(text) {
  document.getElementById('userInput').value = text;
  autoResize();
  sendMessage();
}

function copyMessage(btn) {
  const body = btn.closest('.message-body');
  const content = body.querySelector('.message-content');
  const text = content.textContent.trim();
  navigator.clipboard.writeText(text).then(() => {
    showToast(t('copied.clipboard'));
  });
}

function copyCodeBlock(btn) {
  const code = decodeURIComponent(btn.dataset.code);
  navigator.clipboard.writeText(code).then(() => {
    btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg> ' + t('copied');
    setTimeout(() => {
      btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg> ' + t('copy');
    }, 2000);
  });
}

function editMessage(btn) {
  const body = btn.closest('.message-body');
  const contentDiv = body.querySelector('.message-content');
  const index = parseInt(btn.closest('.message').dataset.index);
  const originalText = messages[index].content;

  const textarea = document.createElement('textarea');
  textarea.className = 'edit-textarea';
  textarea.value = originalText;
  contentDiv.replaceWith(textarea);
  textarea.focus();
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);

  const saveEdit = () => {
    const newText = textarea.value.trim();
    if (newText && newText !== originalText) {
      messages[index].content = newText;
      messages.splice(index + 1);
      saveChat();
      reloadMessages();
      sendMessage();
    } else if (!newText) {
      reloadMessages();
    } else {
      reloadMessages();
    }
  };

  textarea.addEventListener('blur', saveEdit);
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      textarea.blur();
    }
    if (e.key === 'Escape') {
      reloadMessages();
    }
  });
}

function deleteMessage(btn) {
  const msgDiv = btn.closest('.message');
  const index = parseInt(msgDiv.dataset.index);
  messages.splice(index);
  saveChat();
  reloadMessages();
}

function reloadMessages() {
  const messagesDiv = document.getElementById('messages');
  messagesDiv.innerHTML = '';
  messages.forEach((msg, idx) => {
    appendMessage(msg.role, msg.content, false, idx, msg.images || null);
  });
  if (messages.length === 0) {
    document.getElementById('welcomeScreen').style.display = 'flex';
    messagesDiv.style.display = 'none';
  }
  updateActionVisibility();
}

function updateActionVisibility() {
  document.querySelectorAll('.message').forEach(msg => {
    const actions = msg.querySelector('.message-actions');
    if (!actions) return;
    const regenerateBtn = actions.querySelector('.regenerate-btn');
    if (regenerateBtn) regenerateBtn.remove();
  });

  if (messages.length === 0) return;
  const lastMsg = document.querySelector('.messages .message:last-child');
  if (lastMsg && lastMsg.classList.contains('assistant')) {
    const actions = lastMsg.querySelector('.message-actions');
    if (actions) {
      const regBtn = document.createElement('button');
      regBtn.className = 'action-btn regenerate-btn';
      regBtn.title = t('regenerate');
      regBtn.onclick = function(e) { e.stopPropagation(); regenerateResponse(this); };
      regBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>';
      actions.appendChild(regBtn);
    }
  }
}

function regenerateResponse(btn) {
  if (isProcessing) return;
  const lastAssistantIndex = messages.length - 1;
  if (lastAssistantIndex < 0 || messages[lastAssistantIndex].role !== 'assistant') return;

  messages.pop();
  saveChat();

  const messagesDiv = document.getElementById('messages');
  messagesDiv.removeChild(messagesDiv.lastChild);

  isProcessing = true;
  updateSendButton();

  const assistantDiv = appendMessage('assistant', '', false);

  const mode = currentMode;
  (async () => {
    try {
      const streamMsgs = messages.map(m => ({ role: m.role, content: m.content, images: m.images }));
      const sysPrompt = systemPrompts[currentChatId] || '';
      const fullContent = await sendMessageStream(assistantDiv, streamMsgs, mode, sysPrompt, webSearchEnabled);
      messages.push({ role: 'assistant', content: fullContent });
      saveChat();
      updateActionVisibility();
      scrollToBottom();
    } catch (err) {
      if (err.message === 'UNAUTHORIZED') { assistantDiv.remove(); return; }
      const contentDiv = assistantDiv.querySelector('.message-content');
      const displayError = err.message && err.message.length < 100 ? err.message : t('error.message');
      contentDiv.innerHTML = displayError;
      messages.push({ role: 'assistant', content: displayError });
      saveChat();
    }
    isProcessing = false;
    updateSendButton();
  })();
}

function showToast(msg) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => toast.classList.add('show'), 10);
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 2000);
}

function showUndoToast(chatTitle, onUndo) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast toast-undo';

  const text = document.createElement('span');
  text.textContent = t('chat.deleted');

  const undoBtn = document.createElement('button');
  undoBtn.className = 'toast-undo-btn';
  undoBtn.textContent = t('undo');
  undoBtn.onclick = (e) => {
    e.stopPropagation();
    onUndo();
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  };

  toast.appendChild(text);
  toast.appendChild(undoBtn);
  document.body.appendChild(toast);
  setTimeout(() => toast.classList.add('show'), 10);

  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 5000);
}

let _benchmarkDataset = "gsm8k";

function showBenchmarkModal() {
  document.getElementById("benchmarkModal").classList.add("show");
  document.getElementById("benchmarkResults").style.display = "none";
  document.getElementById("benchmarkResults").innerHTML = "";
  document.getElementById("runBenchmarkBtn").disabled = false;
  document.getElementById("runBenchmarkBtn").textContent = "Run Benchmark";
}

function hideBenchmarkModal() {
  document.getElementById("benchmarkModal").classList.remove("show");
}

function selectBenchmarkDataset(ds) {
  _benchmarkDataset = ds;
  document.querySelectorAll(".benchmark-dataset-btn").forEach(function(b) {
    b.classList.toggle("active", b.dataset.dataset === ds);
  });
}

function runBenchmark() {
  var count = parseInt(document.getElementById("benchmarkCount").value) || 5;
  if (count < 1) count = 1;
  if (count > 5000) count = 5000;
  
  var btn = document.getElementById("runBenchmarkBtn");
  btn.disabled = true;
  btn.textContent = "Running...";
  
  var resultsDiv = document.getElementById("benchmarkResults");
  resultsDiv.style.display = "block";
  resultsDiv.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-muted)">Running ' + count + ' questions...</div>';
  
  fetch("/api/benchmark", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ dataset: _benchmarkDataset, count: count })
  }).then(function(r) {
    if (r.status === 401) { onUnauthorized(); throw new Error("UNAUTHORIZED"); }
    return r.json();
  }).then(function(data) {
    btn.disabled = false;
    btn.textContent = "Run Benchmark";
    
    if (data.error) {
      resultsDiv.innerHTML = '<div style="color:var(--accent-orange);padding:8px">Error: ' + data.error + '</div>';
      return;
    }
    
    var html = '<div style="margin-bottom:12px;padding:12px;background:var(--bg-input);border-radius:8px;text-align:center">';
    html += '<div style="font-size:28px;font-weight:700;color:' + (parseFloat(data.accuracy) >= 60 ? 'var(--accent-teal)' : 'var(--accent-orange)') + '">' + data.accuracy + '</div>';
    html += '<div style="font-size:13px;color:var(--text-muted)">' + data.correct + '/' + data.total + ' correct</div>';
    html += '</div>';
    
    if (data.results) {
      html += '<div style="max-height:300px;overflow-y:auto;font-size:12px">';
      data.results.forEach(function(r, i) {
        html += '<div style="padding:8px;margin-bottom:4px;border-radius:6px;background:' + (r.correct ? 'rgba(69,183,160,0.1)' : 'rgba(232,131,58,0.1)') + '">';
        html += '<div style="display:flex;justify-content:space-between;margin-bottom:2px">';
        html += '<span style="font-weight:600;font-size:11px">#' + (i+1) + ' ' + (r.correct ? '\u2713' : '\u2717') + '</span>';
        html += '<span style="color:var(--text-muted)">Expected: ' + escapeHtml(r.expected.slice(0, 60)) + '</span>';
        html += '</div>';
        html += '<div style="color:var(--text-secondary)">' + escapeHtml(r.question.slice(0, 120)) + '</div>';
        html += '<div style="margin-top:2px;color:' + (r.correct ? 'var(--accent-teal)' : 'var(--accent-orange)') + '">Got: ' + escapeHtml((r.predicted || "").slice(0, 60)) + '</div>';
        html += '</div>';
      });
      html += '</div>';
    }
    
    resultsDiv.innerHTML = html;
  }).catch(function(e) {
    btn.disabled = false;
    btn.textContent = "Run Benchmark";
    if (e.message === "UNAUTHORIZED") return;
    resultsDiv.innerHTML = '<div style="color:var(--accent-orange);padding:8px">Connection error</div>';
  });
}

function showExportModal() {
  const chat = chatHistory.find(c => c.id === currentChatId);
  if (!chat || !chat.messages || chat.messages.length === 0) {
    showToast(t('no.export'));
    return;
  }
  document.getElementById('exportModal').classList.add('show');
}

function hideExportModal() {
  document.getElementById('exportModal').classList.remove('show');
}

function showSettings() {
  document.getElementById('settingsModal').classList.add('show');
}

function hideSettings() {
  document.getElementById('settingsModal').classList.remove('show');
}

function exportChat(format) {
  const chat = chatHistory.find(c => c.id === currentChatId);
  if (!chat || !chat.messages || chat.messages.length === 0) return;

  hideExportModal();

  let content = '';
  const title = chat.title || 'XILO Chat';

  if (format === 'txt') {
    content = title + '\n' + '='.repeat(title.length) + '\n\n';
    chat.messages.forEach(m => {
      const label = m.role === 'user' ? t('export.you') : t('export.zyx');
      content += label + ':\n' + m.content + '\n\n';
    });
  } else if (format === 'json') {
    content = JSON.stringify({
      title: title,
      exportedAt: new Date().toISOString(),
      messages: chat.messages
    }, null, 2);
  } else if (format === 'markdown') {
    content = '# ' + title + '\n\n';
    chat.messages.forEach(m => {
      const label = m.role === 'user' ? '**' + t('export.you') + '**' : '**' + t('export.zyx') + '**';
      content += label + '\n\n' + m.content + '\n\n---\n\n';
    });
  }

  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const ext = format === 'markdown' ? 'md' : format;
  a.download = title.slice(0, 40) + '.' + ext;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showToast(t('chat.exported'));
}

function initLang() {
  currentLang = localStorage.getItem('xiloLang') || 'en';
  document.documentElement.lang = currentLang;
  const sel = document.getElementById('langSelect');
  LANGUAGES.forEach(l => {
    const opt = document.createElement('option');
    opt.value = l.code;
    opt.textContent = l.native;
    if (l.code === currentLang) opt.selected = true;
    sel.appendChild(opt);
  });
  applyTranslations();
  renderSuggestions();
}

function initApp() {
  ['zyxChatHistory','zyxCurrentChatId','zyxCurrentMode','zyxTheme','zyxLang','zyxSystemPrompts','zyxSidebarWidth','zyxWebSearch','zyxChatFolders','zyxAccentColor'].forEach(k => localStorage.removeItem(k));
  initTheme();
  initLang();
  if (currentChatId && chatHistory.find(c => c.id === currentChatId)) {
    loadChat(currentChatId);
  } else {
    currentChatId = generateId();
    localStorage.setItem('xiloCurrentChatId', currentChatId);
  }
  setMode(currentMode);
  updateHistoryUI();
  document.getElementById('chatContainer').addEventListener('scroll', onChatScroll);
  initSidebarResize();
  loadSystemPrompt();
  document.getElementById('webSearchBtn')?.classList.toggle('active', webSearchEnabled);
  if (accentColor) {
    document.documentElement.style.setProperty('--accent-blue', accentColor);
  }
  initColorPicker();
}

document.addEventListener('DOMContentLoaded', () => {
  if (authToken) {
    fetch("/api/auth/verify", { headers: getAuthHeaders() })
      .then(function(r) {
        if (r.ok) {
          document.getElementById('loginOverlay').classList.add('hidden');
          initApp();
        } else {
          authToken = null;
          localStorage.removeItem('xiloAuthToken');
          document.getElementById('loginPassword').focus();
        }
      }).catch(function() {
        document.getElementById('loginOverlay').classList.add('hidden');
        initApp();
      });
  } else {
    document.getElementById('loginPassword').focus();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const modals = document.querySelectorAll('.modal-overlay.show');
    if (modals.length) {
      modals.forEach(m => m.classList.remove('show'));
      return;
    }
    closeLightbox();
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
    e.preventDefault();
    document.getElementById('searchInput').focus();
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
    e.preventDefault();
    toggleMessageSearch();
  }
  if (e.key === '/' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'INPUT') {
    e.preventDefault();
    document.getElementById('userInput').focus();
  }
});
