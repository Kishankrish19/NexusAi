// ==========================================
// CONFIGURATION: MARKED & HIGHLIGHT.JS
// ==========================================
if (typeof marked !== 'undefined') {
    marked.setOptions({
        highlight: function(code, lang) {
            if (lang && hljs.getLanguage(lang)) {
                return hljs.highlight(code, { language: lang }).value;
            }
            return hljs.highlightAuto(code).value;
        },
        breaks: true
    });
}

// ==========================================
// PART 1: GLOBAL AUTHENTICATION
// ==========================================
window.switchTab = function(tabName) {
    const loginForm = document.getElementById('login-form');
    const signupForm = document.getElementById('signup-form');
    if (!loginForm || !signupForm) return;

    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.form-section').forEach(f => f.classList.remove('active'));
    
    if (tabName === 'login') {
        document.querySelector('.tab:nth-child(1)').classList.add('active');
        loginForm.classList.add('active');
    } else {
        document.querySelector('.tab:nth-child(2)').classList.add('active');
        signupForm.classList.add('active');
    }
};

window.performLogin = async function() {
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;
    if (!email || !password) { showToast("Enter credentials."); return; }
    showToast("Verifying...", false);

    try {
        const res = await fetch("/api/login", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (res.ok) window.location.href = "/chat-interface";
        else showToast("Error: " + (data.error || "Login Failed"));
    } catch (e) { showToast("Connection Error"); }
};

window.performSignup = async function() {
    const fullname = document.getElementById('reg-fullname').value;
    const email = document.getElementById('reg-email').value;
    const password = document.getElementById('reg-password').value;
    if (!fullname || !email || !password) { showToast("All fields required."); return; }
    showToast("Transmitting...", false);

    try {
        const res = await fetch("/api/signup", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password, full_name: fullname })
        });
        const data = await res.json();
        if (res.ok) {
            showToast("Success! Check email.");
            setTimeout(() => window.switchTab('login'), 2000);
        } else showToast("Error: " + data.error);
    } catch (e) { showToast("Connection Error"); }
};

document.addEventListener('DOMContentLoaded', () => {
    const loginInputs = document.querySelectorAll('#login-form input');
    if (loginInputs) loginInputs.forEach(i => i.addEventListener('keypress', (e) => { if(e.key==='Enter') window.performLogin() }));
});


// ==========================================
// PART 2: CHAT LOGIC
// ==========================================
const chatBox = document.getElementById("chat-box");
const convList = document.getElementById("conversation-list");
const loadingSpinner = document.getElementById("loading-spinner");
let currentChatId = null;

if (chatBox) {
    document.addEventListener('DOMContentLoaded', async () => await loadConversations());

    document.getElementById('send-btn').addEventListener('click', sendMessage);
    document.getElementById('user-input').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendMessage();
    });

    // LOAD SIDEBAR
    async function loadConversations() {
        try {
            const res = await fetch('/api/conversations');
            if (res.status === 401) { window.location.href = "/"; return; }
            const data = await res.json();
            
            convList.innerHTML = '';
            if (Array.isArray(data)) {
                data.forEach(chat => {
                    const div = document.createElement('div');
                    div.className = 'conv-item';
                    if (currentChatId === chat.id) div.classList.add('active');
                    
                    const titleSpan = document.createElement('span');
                    titleSpan.textContent = chat.title || "Untitled Stream";
                    titleSpan.style.pointerEvents = "none";
                    
                    const deleteBtn = document.createElement('button');
                    deleteBtn.className = 'delete-btn';
                    deleteBtn.innerHTML = '&times;';
                    deleteBtn.onclick = (e) => { e.stopPropagation(); deleteChat(chat.id); };

                    div.appendChild(titleSpan);
                    div.appendChild(deleteBtn);
                    div.onclick = () => loadChat(chat.id);
                    convList.appendChild(div);
                });
            }
        } catch (e) { console.error(e); }
    }

    // DELETE CHAT
    async function deleteChat(chatId) {
        if (!confirm("Delete this chat permanently?")) return;
        try {
            const res = await fetch(`/api/conversations/${chatId}`, { method: 'DELETE' });
            if (res.ok) {
                if (currentChatId === chatId) {
                   window.startNewChat(); // Reset view if we deleted active chat
                }
                await loadConversations();
            }
        } catch (e) { showToast("Delete failed"); }
    }

    // FIX: LAZY CREATION (Client-side only reset)
    window.startNewChat = function() {
        currentChatId = null; // Detach from ID
        document.getElementById("current-chat-id").innerText = "New Stream";
        
        // Reset Chat UI
        chatBox.innerHTML = `
            <div class="message bot-message">
                <div class="avatar">AI</div>
                <div class="content markdown-content">System Ready. Awaiting Input.</div>
            </div>`;
            
        // Remove active highlight from sidebar
        document.querySelectorAll('.conv-item').forEach(el => el.classList.remove('active'));
    }

    // LOAD EXISTING CHAT
    async function loadChat(chatId) {
        currentChatId = chatId;
        document.getElementById("current-chat-id").innerText = "ID: " + chatId.substring(0,8);
        loadConversations();
        
        const res = await fetch(`/api/conversations/${chatId}/messages`);
        const messages = await res.json();
        
        chatBox.innerHTML = '';
        if (Array.isArray(messages)) {
            messages.forEach(msg => appendMessage(msg.role, msg.content));
        }
    }

    // SEND MESSAGE (Handles Creation)
    async function sendMessage() {
        const input = document.getElementById('user-input');
        const text = input.value.trim();
        if (!text) return;
        
        // FIX: Only create DB row NOW if it doesn't exist
        if (!currentChatId) {
            try {
                const res = await fetch('/api/conversations', { method: 'POST' });
                const chat = await res.json();
                currentChatId = chat.id;
            } catch(e) {
                showToast("Failed to start stream");
                return;
            }
        }

        appendMessage('user', text);
        input.value = '';
        loadingSpinner.classList.remove('hidden');

        try {
            const response = await fetch('/api/chat/stream', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ chat_id: currentChatId, message: text })
            });

            loadingSpinner.classList.add('hidden');

            const botMsgDiv = appendMessage('assistant', ''); 
            const contentDiv = botMsgDiv.querySelector('.content');
            let fullText = "";

            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                fullText += decoder.decode(value);
                contentDiv.innerHTML = marked.parse(fullText);
                addCopyButtons(contentDiv);
                chatBox.scrollTop = chatBox.scrollHeight;
            }
            loadConversations(); // Update sidebar (title/new item)
        } catch (e) {
            loadingSpinner.classList.add('hidden');
        }
    }

    // UI HELPERS
    function appendMessage(role, text) {
        const msgDiv = document.createElement("div");
        msgDiv.className = `message ${role === 'user' ? 'user-message' : 'bot-message'}`;
        const contentHtml = (role === 'assistant' && text) ? marked.parse(text) : text;
        msgDiv.innerHTML = `<div class="avatar">${role === 'user' ? 'YOU' : 'AI'}</div><div class="content markdown-content">${contentHtml}</div>`;
        chatBox.appendChild(msgDiv);
        if (role === 'assistant') addCopyButtons(msgDiv);
        chatBox.scrollTop = chatBox.scrollHeight;
        return msgDiv;
    }

    function addCopyButtons(element) {
        element.querySelectorAll('pre code').forEach((block) => {
            if (block.parentNode.querySelector('.copy-btn')) return;
            const button = document.createElement('button');
            button.className = 'copy-btn';
            button.innerText = 'Copy';
            button.onclick = () => {
                navigator.clipboard.writeText(block.innerText);
                button.innerText = 'Copied!';
                button.style.color = '#00f3ff';
                setTimeout(() => { button.innerText = 'Copy'; button.style.color = ''; }, 2000);
            };
            block.parentNode.style.position = 'relative'; 
            block.parentNode.appendChild(button);
        });
    }
}

function showToast(message, autoHide = true) {
    let toast = document.getElementById('toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toast';
        toast.className = 'toast hidden';
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.remove('hidden');
    if (autoHide) setTimeout(() => toast.classList.add('hidden'), 3000);
}