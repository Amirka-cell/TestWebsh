// ====================================
// КОНФИГУРАЦИЯ — ЗАМЕНИТЕ НА СВОИ ДАННЫЕ
// ====================================
const CONFIG = {
    API_ID: 12345678,           // ← Ваш api_id с my.telegram.org
    API_HASH: 'your_api_hash',  // ← Ваш api_hash с my.telegram.org
};

// ====================================
// ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ
// ====================================
const { TelegramClient } = telegram;
const { StringSession } = telegram.sessions;
const { Api } = telegram;

let client = null;
let currentUser = null;
let allDialogs = [];
let filteredDialogs = [];
let currentChat = null;
let currentEntity = null;
let currentFilter = 'all';
let searchTimeout = null;
let isLoadingMessages = false;

// ====================================
// ИНИЦИАЛИЗАЦИЯ
// ====================================
async function init() {
    const savedSession = localStorage.getItem('tg_session') || '';
    const stringSession = new StringSession(savedSession);

    client = new TelegramClient(stringSession, CONFIG.API_ID, CONFIG.API_HASH, {
        connectionRetries: 5,
    });

    try {
        await client.connect();

        if (await client.isUserAuthorized()) {
            await onAuthorized();
        } else {
            showScreen('auth');
        }
    } catch (error) {
        console.error('Connection error:', error);
        showScreen('auth');
    }
}

function showScreen(screen) {
    document.getElementById('splashScreen').classList.add('hidden');
    document.getElementById('authScreen').classList.toggle('hidden', screen !== 'auth');
    document.getElementById('mainApp').classList.toggle('hidden', screen !== 'main');
}

// ====================================
// АВТОРИЗАЦИЯ
// ====================================
let phoneNumber = '';
let phoneCodeHash = '';

async function requestCode() {
    const code = document.getElementById('countryCode').value;
    const phone = document.getElementById('phoneInput').value.replace(/\s/g, '');
    phoneNumber = code + phone;

    if (!phone) {
        showAuthError('Введите номер телефона');
        return;
    }

    toggleAuthLoading('phone', true);
    hideAuthError();

    try {
        const result = await client.invoke(
            new Api.auth.SendCode({
                phoneNumber: phoneNumber,
                apiId: CONFIG.API_ID,
                apiHash: CONFIG.API_HASH,
                settings: new Api.CodeSettings({}),
            })
        );

        phoneCodeHash = result.phoneCodeHash;

        document.getElementById('stepPhone').classList.add('hidden');
        document.getElementById('stepCode').classList.remove('hidden');

        // Автофокус на поле кода
        setTimeout(() => document.getElementById('codeInput').focus(), 100);
    } catch (error) {
        showAuthError(getErrorMessage(error));
    } finally {
        toggleAuthLoading('phone', false);
    }
}

async function submitCode() {
    const code = document.getElementById('codeInput').value.trim();

    if (!code) {
        showAuthError('Введите код');
        return;
    }

    toggleAuthLoading('code', true);
    hideAuthError();

    try {
        const result = await client.invoke(
            new Api.auth.SignIn({
                phoneNumber: phoneNumber,
                phoneCodeHash: phoneCodeHash,
                phoneCode: code,
            })
        );

        await saveSession();
        await onAuthorized();
    } catch (error) {
        if (error.errorMessage === 'SESSION_PASSWORD_NEEDED') {
            document.getElementById('stepCode').classList.add('hidden');
            document.getElementById('stepPassword').classList.remove('hidden');
            setTimeout(() => document.getElementById('passwordInput').focus(), 100);
        } else {
            showAuthError(getErrorMessage(error));
        }
    } finally {
        toggleAuthLoading('code', false);
    }
}

async function submitPassword() {
    const password = document.getElementById('passwordInput').value;

    if (!password) {
        showAuthError('Введите пароль');
        return;
    }

    toggleAuthLoading('pass', true);
    hideAuthError();

    try {
        const srpPassword = await client.invoke(new Api.account.GetPassword());
        
        const result = await client.invoke(
            new Api.auth.CheckPassword({
                password: await client.computeSrpPassword(srpPassword, password),
            })
        );

        await saveSession();
        await onAuthorized();
    } catch (error) {
        showAuthError(getErrorMessage(error));
    } finally {
        toggleAuthLoading('pass', false);
    }
}

async function saveSession() {
    const sessionString = client.session.save();
    localStorage.setItem('tg_session', sessionString);
}

async function onAuthorized() {
    showScreen('main');
    
    // Получаем информацию о текущем пользователе
    currentUser = await client.getMe();
    updateMenuUserInfo();
    
    // Загружаем чаты
    await loadDialogs();

    // Начинаем слушать обновления
    startUpdatesListener();
    
    // Инициализируем эмодзи
    initEmojiPanel();
    
    // Загружаем тему
    if (localStorage.getItem('darkMode') === 'true') {
        document.body.classList.add('dark-mode');
        document.getElementById('themeIcon').className = 'fa-solid fa-sun';
        document.getElementById('themeText').textContent = 'Светлая тема';
    }
}

function goBackToPhone() {
    document.getElementById('stepCode').classList.add('hidden');
    document.getElementById('stepPhone').classList.remove('hidden');
    hideAuthError();
}

function toggleAuthLoading(step, loading) {
    const map = { phone: 'phone', code: 'code', pass: 'pass' };
    const btnText = document.getElementById(`${map[step]}ButtonText`);
    const loader = document.getElementById(`${map[step]}Loader`);
    
    if (loading) {
        btnText.style.display = 'none';
        loader.classList.remove('hidden');
    } else {
        btnText.style.display = '';
        loader.classList.add('hidden');
    }
}

function showAuthError(message) {
    const el = document.getElementById('authError');
    el.textContent = message;
    el.classList.remove('hidden');
}

function hideAuthError() {
    document.getElementById('authError').classList.add('hidden');
}

function togglePassword() {
    const input = document.getElementById('passwordInput');
    const icon = document.querySelector('.toggle-password i');
    if (input.type === 'password') {
        input.type = 'text';
        icon.className = 'fa-solid fa-eye-slash';
    } else {
        input.type = 'password';
        icon.className = 'fa-solid fa-eye';
    }
}

function getErrorMessage(error) {
    const messages = {
        'PHONE_NUMBER_INVALID': 'Неверный номер телефона',
        'PHONE_CODE_INVALID': 'Неверный код',
        'PHONE_CODE_EXPIRED': 'Код истёк. Попробуйте снова',
        'PASSWORD_HASH_INVALID': 'Неверный пароль',
        'FLOOD_WAIT': 'Слишком много попыток. Подождите',
        'PHONE_NUMBER_FLOOD': 'Слишком много попыток. Подождите',
    };

    for (const [key, msg] of Object.entries(messages)) {
        if (error.errorMessage?.includes(key) || error.message?.includes(key)) {
            return msg;
        }
    }
    return error.message || 'Произошла ошибка';
}

// ====================================
// ЗАГРУЗКА ЧАТОВ
// ====================================
async function loadDialogs() {
    try {
        const dialogs = await client.getDialogs({ limit: 100 });
        allDialogs = dialogs;
        filteredDialogs = dialogs;
        renderChatList(dialogs);
    } catch (error) {
        console.error('Error loading dialogs:', error);
    }
}

function renderChatList(dialogs) {
    const chatList = document.getElementById('chatList');

    if (!dialogs.length) {
        chatList.innerHTML = `
            <div style="text-align:center;padding:40px;color:var(--text-light)">
                <i class="fa-solid fa-inbox" style="font-size:40px;margin-bottom:10px"></i>
                <p>Нет чатов</p>
            </div>`;
        return;
    }

    chatList.innerHTML = dialogs.map((dialog, index) => {
        const entity = dialog.entity;
        const name = getEntityName(entity);
        const lastMsg = dialog.message?.message || getMediaType(dialog.message) || '';
        const time = dialog.message ? formatTime(dialog.message.date) : '';
        const unread = dialog.unreadCount || 0;
        const avatarColor = getAvatarColor(dialog.id || index);
        const initial = getInitial(name);
        const isChat = entity.className === 'Chat' || entity.className === 'Channel';
        const isChannel = entity.className === 'Channel' && !entity.megagroup;

        let typeIcon = '';
        if (isChannel) typeIcon = '<i class="fa-solid fa-bullhorn" style="font-size:10px;margin-right:4px;color:var(--text-light)"></i>';
        else if (isChat) typeIcon = '<i class="fa-solid fa-users" style="font-size:10px;margin-right:4px;color:var(--text-light)"></i>';

        let checkMark = '';
        if (dialog.message?.out) {
            checkMark = '<i class="fa-solid fa-check-double" style="color:var(--accent);font-size:12px;margin-right:4px"></i>';
        }

        return `
            <div class="chat-item ${currentChat && currentChat.id === dialog.id ? 'active' : ''}" 
                 onclick="openChat(${index})" data-index="${index}">
                <div class="chat-item-avatar avatar-color-${avatarColor}">
                    ${initial}
                </div>
                <div class="chat-item-content">
                    <div class="chat-item-top">
                        <span class="chat-item-name">${typeIcon}${escapeHtml(name)}</span>
                        <span class="chat-item-time">${time}</span>
                    </div>
                    <div class="chat-item-bottom">
                        <span class="chat-item-preview">${checkMark}${escapeHtml(lastMsg.substring(0, 60))}</span>
                        ${unread > 0 ? `<span class="chat-item-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

// ====================================
// ОТКРЫТИЕ ЧАТА И СООБЩЕНИЯ
// ====================================
async function openChat(index) {
    const dialogs = filteredDialogs;
    if (!dialogs[index]) return;

    const dialog = dialogs[index];
    currentChat = dialog;
    currentEntity = dialog.entity;

    const name = getEntityName(currentEntity);
    const avatarColor = getAvatarColor(dialog.id || index);
    const initial = getInitial(name);

    // Обновляем заголовок
    document.getElementById('chatTitle').textContent = name;
    document.getElementById('chatAvatarLetter').textContent = initial;
    document.getElementById('chatAvatar').className = `chat-avatar avatar-color-${avatarColor}`;

    // Статус
    updateChatStatus(currentEntity);

    // Показываем активный чат
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('activeChat').classList.remove('hidden');

    // Помечаем активный в списке
    document.querySelectorAll('.chat-item').forEach(el => el.classList.remove('active'));
    const chatItem = document.querySelector(`.chat-item[data-index="${index}"]`);
    if (chatItem) chatItem.classList.add('active');

    // Загружаем сообщения
    await loadMessages(currentEntity);

    // Читаем сообщения
    try {
        await client.markAsRead(currentEntity);
    } catch (e) {}

    // Мобильная адаптация
    if (window.innerWidth <= 768) {
        document.getElementById('sidebar').style.display = 'none';
    }
}

async function loadMessages(entity) {
    const container = document.getElementById('messagesContainer');
    container.innerHTML = '<div class="loading-chats"><div class="skeleton-chat"></div></div>';
    isLoadingMessages = true;

    try {
        const messages = await client.getMessages(entity, { limit: 80 });

        if (!messages.length) {
            container.innerHTML = `
                <div style="text-align:center;padding:40px;color:var(--text-light)">
                    <p>Нет сообщений. Начните общение!</p>
                </div>`;
            isLoadingMessages = false;
            return;
        }

        const sorted = [...messages].reverse();
        let html = '';
        let lastDate = '';

        for (const msg of sorted) {
            const msgDate = formatDate(msg.date);

            if (msgDate !== lastDate) {
                html += `<div class="message-date-divider"><span>${msgDate}</span></div>`;
                lastDate = msgDate;
            }

            html += renderMessage(msg, entity);
        }

        container.innerHTML = html;
        scrollToBottom();
    } catch (error) {
        console.error('Error loading messages:', error);
        container.innerHTML = `
            <div style="text-align:center;padding:40px;color:var(--text-light)">
                <p>Ошибка загрузки сообщений</p>
            </div>`;
    }

    isLoadingMessages = false;
}

function renderMessage(msg, entity) {
    const isOutgoing = msg.out;
    const time = formatTime(msg.date);
    let text = msg.message || '';
    
    // Медиа контент
    if (!text && msg.media) {
        text = getMediaType(msg) || '📎 Вложение';
    }

    // Форматируем ссылки
    text = linkify(escapeHtml(text));

    // Имя отправителя для групп
    let senderName = '';
    const isGroup = entity.className === 'Chat' || 
                    (entity.className === 'Channel' && entity.megagroup);

    if (isGroup && !isOutgoing && msg.sender) {
        senderName = `<div class="message-sender">${escapeHtml(getEntityName(msg.sender))}</div>`;
    }

    // Галочки
    let statusIcon = '';
    if (isOutgoing) {
        statusIcon = '<i class="fa-solid fa-check-double message-status"></i>';
    }

    return `
        <div class="message ${isOutgoing ? 'outgoing' : 'incoming'}">
            <div class="message-bubble">
                ${senderName}
                <div class="message-text">${text}</div>
                <div class="message-meta">
                    <span class="message-time">${time}</span>
                    ${statusIcon}
                </div>
            </div>
        </div>
    `;
}

function updateChatStatus(entity) {
    const statusEl = document.getElementById('chatStatus');

    if (entity.className === 'User') {
        if (entity.bot) {
            statusEl.textContent = 'бот';
        } else if (entity.status) {
            const statusName = entity.status.className;
            if (statusName === 'UserStatusOnline') {
                statusEl.textContent = 'в сети';
                statusEl.style.color = '#22c55e';
            } else if (statusName === 'UserStatusRecently') {
                statusEl.textContent = 'был(а) недавно';
                statusEl.style.color = '';
            } else if (statusName === 'UserStatusOffline') {
                const wasOnline = new Date(entity.status.wasOnline * 1000);
                statusEl.textContent = `был(а) ${formatLastSeen(wasOnline)}`;
                statusEl.style.color = '';
            } else {
                statusEl.textContent = 'был(а) давно';
                statusEl.style.color = '';
            }
        } else {
            statusEl.textContent = 'был(а) недавно';
        }
    } else if (entity.className === 'Channel') {
        if (entity.megagroup) {
            statusEl.textContent = `${entity.participantsCount || '?'} участников`;
        } else {
            statusEl.textContent = `${entity.participantsCount || '?'} подписчиков`;
        }
    } else if (entity.className === 'Chat') {
        statusEl.textContent = `${entity.participantsCount || '?'} участников`;
    }
}

// ====================================
// ОТПРАВКА СООБЩЕНИЙ
// ====================================
async function sendMessage() {
    const input = document.getElementById('messageInput');
    const text = input.value.trim();

    if (!text || !currentEntity) return;

    // Очищаем поле сразу
    input.value = '';
    autoResize(input);

    try {
        await client.sendMessage(currentEntity, { message: text });

        // Обновляем сообщения
        await loadMessages(currentEntity);
        
        // Обновляем список чатов
        await loadDialogs();
    } catch (error) {
        console.error('Send error:', error);
        showNotification('Ошибка отправки сообщения');
        input.value = text;
    }
}

function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendMessage();
    }
}

function autoResize(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight, 120) + 'px';
}

// ====================================
// ПОИСК
// ====================================
async function handleSearch(query) {
    const clearBtn = document.getElementById('clearSearch');
    const chatListEl = document.getElementById('chatList');
    const searchResultsEl = document.getElementById('searchResults');

    if (!query.trim()) {
        clearBtn.classList.add('hidden');
        searchResultsEl.classList.add('hidden');
        chatListEl.classList.remove('hidden');
        filteredDialogs = allDialogs;
        renderChatList(allDialogs);
        return;
    }

    clearBtn.classList.remove('hidden');

    // Локальный поиск по существующим чатам
    const q = query.toLowerCase();
    const localResults = allDialogs.filter(d => {
        const name = getEntityName(d.entity).toLowerCase();
        const username = (d.entity.username || '').toLowerCase();
        return name.includes(q) || username.includes(q);
    });

    filteredDialogs = localResults;
    renderChatList(localResults);

    // Глобальный поиск (с задержкой)
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(async () => {
        await globalSearch(query);
    }, 500);
}

async function globalSearch(query) {
    const searchResultsEl = document.getElementById('searchResults');
    const globalResultsEl = document.getElementById('globalSearchResults');

    try {
        const result = await client.invoke(
            new Api.contacts.Search({
                q: query,
                limit: 20,
            })
        );

        if (result.users.length === 0 && result.chats.length === 0) {
            searchResultsEl.classList.add('hidden');
            return;
        }

        searchResultsEl.classList.remove('hidden');

        let html = '';

        // Пользователи
        for (const user of result.users) {
            const name = `${user.firstName || ''} ${user.lastName || ''}`.trim();
            const username = user.username ? `@${user.username}` : '';
            const avatarColor = getAvatarColor(user.id);
            const initial = getInitial(name);

            html += `
                <div class="chat-item" onclick="openChatByEntity('user', '${user.id}')">
                    <div class="chat-item-avatar avatar-color-${avatarColor}">
                        ${initial}
                    </div>
                    <div class="chat-item-content">
                        <div class="chat-item-top">
                            <span class="chat-item-name">${escapeHtml(name)}</span>
                        </div>
                        <div class="chat-item-bottom">
                            <span class="chat-item-preview">${escapeHtml(username)}</span>
                        </div>
                    </div>
                </div>
            `;
        }

        // Чаты/Каналы
        for (const chat of result.chats) {
            const name = chat.title || '';
            const avatarColor = getAvatarColor(chat.id);
            const initial = getInitial(name);
            const isChannel = chat.className === 'Channel' && !chat.megagroup;
            const icon = isChannel ? '📢' : '👥';

            html += `
                <div class="chat-item" onclick="openChatByEntity('chat', '${chat.id}')">
                    <div class="chat-item-avatar avatar-color-${avatarColor}">
                        ${initial}
                    </div>
                    <div class="chat-item-content">
                        <div class="chat-item-top">
                            <span class="chat-item-name">${icon} ${escapeHtml(name)}</span>
                        </div>
                        <div class="chat-item-bottom">
                            <span class="chat-item-preview">${isChannel ? 'Канал' : 'Группа'}</span>
                        </div>
                    </div>
                </div>
            `;
        }

        globalResultsEl.innerHTML = html;
    } catch (error) {
        console.error('Search error:', error);
    }
}

async function openChatByEntity(type, id) {
    try {
        let entity;
        if (type === 'user') {
            entity = await client.getEntity(BigInt(id));
        } else {
            entity = await client.getEntity(BigInt(id));
        }

        currentEntity = entity;
        currentChat = { id: id, entity: entity };

        const name = getEntityName(entity);
        const avatarColor = getAvatarColor(id);
        const initial = getInitial(name);

        document.getElementById('chatTitle').textContent = name;
        document.getElementById('chatAvatarLetter').textContent = initial;
        document.getElementById('chatAvatar').className = `chat-avatar avatar-color-${avatarColor}`;
        updateChatStatus(entity);

        document.getElementById('emptyState').classList.add('hidden');
        document.getElementById('activeChat').classList.remove('hidden');

        await loadMessages(entity);

        // Очищаем поиск
        clearSearch();
    } catch (error) {
        console.error('Error opening entity:', error);
        showNotification('Не удалось открыть чат');
    }
}

function clearSearch() {
    document.getElementById('searchInput').value = '';
    document.getElementById('clearSearch').classList.add('hidden');
    document.getElementById('searchResults').classList.add('hidden');
    document.getElementById('chatList').classList.remove('hidden');
    filteredDialogs = allDialogs;
    renderChatList(allDialogs);
}

// ====================================
// ФИЛЬТРАЦИЯ ЧАТОВ
// ====================================
function filterChats(filter, btn) {
    currentFilter = filter;

    // Обновляем кнопки
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    let filtered;
    switch (filter) {
        case 'private':
            filtered = allDialogs.filter(d => d.entity.className === 'User');
            break;
        case 'groups':
            filtered = allDialogs.filter(d => 
                d.entity.className === 'Chat' || 
                (d.entity.className === 'Channel' && d.entity.megagroup)
            );
            break;
        case 'channels':
            filtered = allDialogs.filter(d => 
                d.entity.className === 'Channel' && !d.entity.megagroup
            );
            break;
        default:
            filtered = allDialogs;
    }

    filteredDialogs = filtered;
    renderChatList(filtered);
}

// ====================================
// ОБНОВЛЕНИЯ В РЕАЛЬНОМ ВРЕМЕНИ
// ====================================
function startUpdatesListener() {
    client.addEventHandler(async (update) => {
        if (update.className === 'UpdateShortMessage' || 
            update.className === 'UpdateNewMessage' ||
            update.className === 'UpdateNewChannelMessage') {
            
            // Обновляем список чатов
            await loadDialogs();

            // Если открыт чат с этим пользователем — обновляем сообщения
            if (currentEntity) {
                const msg = update.message || update;
                const peerId = msg.peerId || msg.userId;
                
                // Простая перезагрузка текущего чата
                if (currentEntity) {
                    await loadMessages(currentEntity);
                }
            }
        }
    });
}

// ====================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ====================================
function getEntityName(entity) {
    if (!entity) return 'Неизвестно';
    if (entity.title) return entity.title;
    return `${entity.firstName || ''} ${entity.lastName || ''}`.trim() || 'Удалённый аккаунт';
}

function getInitial(name) {
    if (!name) return '?';
    const parts = name.split(' ');
    if (parts.length >= 2) {
        return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name[0].toUpperCase();
}

function getAvatarColor(id) {
    return Math.abs(Number(BigInt(id)) % 7);
}

function formatTime(timestamp) {
    const date = new Date(timestamp * 1000);
    const now = new Date();
    const diff = now - date;

    if (diff < 86400000 && date.getDate() === now.getDate()) {
        return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    }

    if (diff < 604800000) {
        return date.toLocaleDateString('ru-RU', { weekday: 'short' });
    }

    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

function formatDate(timestamp) {
    const date = new Date(timestamp * 1000);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const msgDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const diff = today - msgDay;

    if (diff === 0) return 'Сегодня';
    if (diff === 86400000) return 'Вчера';
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

function formatLastSeen(date) {
    const now = new Date();
    const diff = now - date;

    if (diff < 60000) return 'только что';
    if (diff < 3600000) return `${Math.floor(diff / 60000)} мин. назад`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)} ч. назад`;
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

function getMediaType(msg) {
    if (!msg || !msg.media) return '';
    const className = msg.media.className;
    const types = {
        'MessageMediaPhoto': '📷 Фото',
        'MessageMediaDocument': '📄 Документ',
        'MessageMediaGeo': '📍 Геолокация',
        'MessageMediaContact': '👤 Контакт',
        'MessageMediaPoll': '📊 Опрос',
        'MessageMediaWebPage': '🔗 Ссылка',
        'MessageMediaGame': '🎮 Игра',
        'MessageMediaInvoice': '💰 Счёт',
        'MessageMediaDice': '🎲 Кубик',
    };

    // Проверяем на стикер, голосовое, видео
    if (className === 'MessageMediaDocument' && msg.media.document) {
        const attrs = msg.media.document.attributes || [];
        for (const attr of attrs) {
            if (attr.className === 'DocumentAttributeSticker') return '🏷 Стикер';
            if (attr.className === 'DocumentAttributeAudio') {
                return attr.voice ? '🎤 Голосовое сообщение' : '🎵 Аудио';
            }
            if (attr.className === 'DocumentAttributeVideo') {
                return attr.roundMessage ? '📹 Видеосообщение' : '🎬 Видео';
            }
            if (attr.className === 'DocumentAttributeAnimated') return 'GIF';
        }
    }

    return types[className] || '📎 Вложение';
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function linkify(text) {
    const urlRegex = /(https?:\/\/[^\s<]+)/g;
    return text.replace(urlRegex, '<a href="$1" target="_blank" style="color:var(--accent)">$1</a>');
}

function scrollToBottom() {
    const container = document.getElementById('messagesContainer');
    setTimeout(() => {
        container.scrollTop = container.scrollHeight;
    }, 100);
}

// ====================================
// МЕНЮ И НАСТРОЙКИ
// ====================================
function toggleMenu() {
    const menu = document.getElementById('sideMenu');
    const overlay = document.getElementById('menuOverlay');
    menu.classList.toggle('hidden');
    overlay.classList.toggle('hidden');
}

function updateMenuUserInfo() {
    const el = document.getElementById('menuUserInfo');
    const name = `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim();
    const phone = currentUser.phone ? `+${currentUser.phone}` : '';

    el.innerHTML = `
        <h3>${escapeHtml(name)}</h3>
        <p>${phone}</p>
        ${currentUser.username ? `<p>@${currentUser.username}</p>` : ''}
    `;
}

async function showSavedMessages() {
    toggleMenu();
    try {
        const me = await client.getMe();
        currentEntity = me;
        currentChat = { id: me.id, entity: me };

        document.getElementById('chatTitle').textContent = 'Избранное';
        document.getElementById('chatAvatarLetter').textContent = '⭐';
        document.getElementById('chatAvatar').className = 'chat-avatar avatar-color-4';
        document.getElementById('chatStatus').textContent = 'сохранённые сообщения';

        document.getElementById('emptyState').classList.add('hidden');
        document.getElementById('activeChat').classList.remove('hidden');

        await loadMessages(me);
    } catch (error) {
        console.error('Error:', error);
    }
}

function toggleDarkMode() {
    document.body.classList.toggle('dark-mode');
    const isDark = document.body.classList.contains('dark-mode');
    localStorage.setItem('darkMode', isDark);

    document.getElementById('themeIcon').className = isDark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
    document.getElementById('themeText').textContent = isDark ? 'Светлая тема' : 'Тёмная тема';
}

function closeChat() {
    document.getElementById('sidebar').style.display = '';
    document.getElementById('emptyState').classList.remove('hidden');
    document.getElementById('activeChat').classList.add('hidden');
    currentChat = null;
    currentEntity = null;
}

async function logout() {
    if (confirm('Вы уверены, что хотите выйти?')) {
        try {
            await client.invoke(new Api.auth.LogOut());
        } catch (e) {}
        localStorage.removeItem('tg_session');
        location.reload();
    }
}

function showChatInfo() {
    if (!currentEntity) return;

    const modal = document.getElementById('infoModal');
    const title = document.getElementById('modalTitle');
    const body = document.getElementById('modalBody');

    const entity = currentEntity;
    const name = getEntityName(entity);
    title.textContent = name;

    let html = '';

    if (entity.username) {
        html += `<div class="info-row"><div class="info-label">Имя пользователя</div><div class="info-value">@${entity.username}</div></div>`;
    }
    if (entity.phone) {
        html += `<div class="info-row"><div class="info-label">Телефон</div><div class="info-value">+${entity.phone}</div></div>`;
    }
    if (entity.about) {
        html += `<div class="info-row"><div class="info-label">О себе</div><div class="info-value">${escapeHtml(entity.about)}</div></div>`;
    }
    if (entity.className) {
        html += `<div class="info-row"><div class="info-label">Тип</div><div class="info-value">${entity.className}</div></div>`;
    }
    if (entity.participantsCount) {
        html += `<div class="info-row"><div class="info-label">Участников</div><div class="info-value">${entity.participantsCount}</div></div>`;
    }

    body.innerHTML = html || '<p>Нет информации</p>';
    modal.classList.remove('hidden');
}

function closeModal() {
    document.getElementById('infoModal').classList.add('hidden');
}

function showNotification(text) {
    const notif = document.getElementById('notification');
    document.getElementById('notificationText').textContent = text;
    notif.classList.remove('hidden');
    setTimeout(() => notif.classList.add('hidden'), 3000);
}

// ====================================
// ЭМОДЗИ
// ====================================
function initEmojiPanel() {
    const emojis = ['😀','😂','🥹','😍','🤩','😎','🥺','😭','🤔','😏',
                    '😤','🤯','🥳','😈','💀','👻','❤️','🔥','⭐','💯',
                    '👍','👎','👋','🤝','🙏','💪','✌️','🤞','👀','🧠',
                    '💬','💭','🎉','🎊','🎁','🏆','🌟','⚡','💎','🌈',
                    '🍕','🍔','☕','🍺','🎵','🎸','⚽','🏀','🎮','🚀',
                    '✅','❌','⚠️','💡','📌','🔑','💰','📱','💻','🌍'];

    const grid = document.getElementById('emojiGrid');
    grid.innerHTML = emojis.map(e => 
        `<button onclick="insertEmoji('${e}')">${e}</button>`
    ).join('');
}

function toggleEmoji() {
    document.getElementById('emojiPanel').classList.toggle('hidden');
}

function insertEmoji(emoji) {
    const input = document.getElementById('messageInput');
    const start = input.selectionStart;
    const end = input.selectionEnd;
    input.value = input.value.substring(0, start) + emoji + input.value.substring(end);
    input.focus();
    input.selectionStart = input.selectionEnd = start + emoji.length;
}

function handleAttachment() {
    showNotification('Вложения будут добавлены в следующей версии');
}

function searchInChat() {
    showNotification('Поиск в чате будет добавлен в следующей версии');
}

function createNewChat() {
    toggleMenu();
    document.getElementById('searchInput').focus();
    showNotification('Найдите пользователя через поиск');
}

// ====================================
// ЗАПУСК
// ====================================
document.addEventListener('DOMContentLoaded', () => {
    setTimeout(init, 1500); // Показываем splash screen
});

// Закрытие модалок по клику вне
document.addEventListener('click', (e) => {
    const emojiPanel = document.getElementById('emojiPanel');
    if (!emojiPanel.classList.contains('hidden')) {
        if (!e.target.closest('.emoji-panel') && !e.target.closest('.emoji-btn')) {
            emojiPanel.classList.add('hidden');
        }
    }
});

// Сохраняем скролл позицию
document.getElementById('messagesContainer')?.addEventListener('scroll', function() {
    const btn = document.getElementById('scrollDownBtn');
    if (this.scrollHeight - this.scrollTop - this.clientHeight > 200) {
        btn.classList.remove('hidden');
    } else {
        btn.classList.add('hidden');
    }
});