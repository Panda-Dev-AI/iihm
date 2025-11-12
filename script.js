(function() {
  'use strict';
 
  function cleanHtmlText(htmlText) {
    if (!htmlText) return htmlText;
    let text = htmlText;
    text = text.replace(/<p>/g, '\n');
    text = text.replace(/<\/p>/g, '\n');
    text = text.replace(/<ul>/g, '\n');
    text = text.replace(/<\/ul>/g, '\n');
    text = text.replace(/<li>/g, '. ');
    text = text.replace(/<\/li>/g, '\n');
    text = text.replace(/<strong>/g, '**');
    text = text.replace(/<\/strong>/g, '**');
    text = text.replace(/<br\s*\/?>/gi, '\n');
    text = text.replace(/<[^>]+>/g, '');
    text = text.replace(/\n\s*\n/g, '\n\n');
    return text.trim();
  }
 
  function sanitizeAllowedHtml(html) {
    if (!html || typeof html !== 'string') return '';
    const template = document.createElement('template');
    template.innerHTML = html;
    const allowed = new Set(['A', 'BR', 'B', 'STRONG', 'I', 'EM', 'P', 'UL', 'OL', 'LI']);
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_ELEMENT, null);
    const toRemove = [];
    while (walker.nextNode()) {
      const el = walker.currentNode;
      if (!allowed.has(el.tagName)) {
        toRemove.push(el);
        continue;
      }
      if (el.tagName === 'A') {
        const href = el.getAttribute('href') || '';
        if (!/^https?:\/\//i.test(href) && !/^mailto:/i.test(href)) {
          el.removeAttribute('href');
        }
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
        // strip all other attributes
        [...el.attributes].forEach(attr => {
          if (!['href', 'target', 'rel'].includes(attr.name.toLowerCase())) el.removeAttribute(attr.name);
        });
      } else {
        // remove all attributes from non-anchor nodes
        [...el.attributes].forEach(attr => el.removeAttribute(attr.name));
      }
    }
    toRemove.forEach(n => n.replaceWith(...n.childNodes));
    return template.innerHTML;
  }
 
  const ChatbotWidget = {
    isMinimized: false,
    messageCount: 0,
    botResponses: [],
    storageKey: 'baumalightsessionid',
    storageMessagesKey: 'chatbot_messages_v1',
    hasRestoredHistory: false,
    isThinking: false, // Track if bot is processing a message
 
    init: function() {
      this.bindEvents();
      const overlay = document.getElementById('chatOverlay');
      const overlayBtn = document.getElementById('chatOverlayBtn');
      setTimeout(() => { if (overlay) overlay.classList.add('show'); }, 1000);
      if (overlayBtn) overlayBtn.addEventListener('click', () => overlay.classList.remove('show'));
      setTimeout(() => { if (overlay) overlay.classList.remove('show'); }, 8000);
 
      // If the page load is due to a browser reload, clear chat history
      try {
        const nav = performance.getEntriesByType && performance.getEntriesByType('navigation');
        const navType = nav && nav[0] && nav[0].type ? nav[0].type : (performance.navigation ? (performance.navigation.type === 1 ? 'reload' : 'navigate') : 'navigate');
        if (navType === 'reload') {
          this.clearStoredMessages();
        }
      } catch (_) {}
    },
 
    bindEvents: function() {
      const icon = document.getElementById('chatbotIcon');
      const closeBtn = document.getElementById('closeBtn');
      const minimizeBtn = document.getElementById('minimizeBtn');
      const sendBtn = document.getElementById('chatbotSend');
      const input = document.getElementById('chatbotInput');
      const modalCancel = document.getElementById('modalCancel');
      const modalConfirm = document.getElementById('modalConfirm');
      if (icon) icon.addEventListener('click', () => this.toggleChat());
      if (closeBtn) closeBtn.addEventListener('click', () => this.showCloseConfirmation());
      if (minimizeBtn) minimizeBtn.addEventListener('click', () => this.minimizeChat());
      if (sendBtn) sendBtn.addEventListener('click', () => this.sendMessage());
      if (modalCancel) modalCancel.addEventListener('click', () => this.hideCloseConfirmation());
      if (modalConfirm) modalConfirm.addEventListener('click', () => this.confirmCloseChat());
      if (input) {
        input.addEventListener('keydown', (e) => this.handleInputKey(e));
        input.addEventListener('input', () => this.autoGrow());
      }
    },
 
   
 
    toggleChat: function() {
      const container = document.getElementById('chatbotContainer');
      if (container && container.classList.contains('chatbot-widget__container--show')) this.closeChat();
      else this.openChat();
    },
 
    openChat: function() {
      const container = document.getElementById('chatbotContainer');
      const icon = document.getElementById('chatbotIcon');
      if (container) container.classList.add('chatbot-widget__container--show');
      if (icon) icon.classList.add('chat-btn--hidden');
      this.isMinimized = false;
      const input = document.getElementById('chatbotInput');
      const inputArea = document.getElementById('chatbotInputArea');
      const messagesContainer = document.getElementById('chatbotMessages');
      const closeBtn = document.getElementById('closeBtn');
      if (inputArea) inputArea.style.display = 'block';
      if (messagesContainer) {
        messagesContainer.style.display = 'flex';
        messagesContainer.style.flexDirection = 'column';
        // Count actual messages (exclude welcome banner)
        const messageCount = Array.from(messagesContainer.children).filter(child => 
          child.classList.contains('chatbot-widget__message')
        ).length;
        // Restore history only if not already present
        if (!this.hasRestoredHistory && messageCount === 0) {
          this.renderStoredMessages();
          this.hasRestoredHistory = true;
        }
        // Show initial welcome if no messages at all
        if (messageCount === 0) {
          this.showInitialWelcome();
        }
      }
      if (closeBtn) closeBtn.style.display = 'flex';
      if (input) setTimeout(() => input.focus(), 100);
    },
 
    closeChat: function() {
      const container = document.getElementById('chatbotContainer');
      const icon = document.getElementById('chatbotIcon');
      if (container) container.classList.remove('chatbot-widget__container--show');
      if (icon) icon.classList.remove('chat-btn--hidden');
      this.isMinimized = false;
    },
 
    minimizeChat: function() {
      const container = document.getElementById('chatbotContainer');
      const icon = document.getElementById('chatbotIcon');
      if (container) container.classList.remove('chatbot-widget__container--show');
      if (icon) icon.classList.remove('chat-btn--hidden');
      this.isMinimized = true;
    },
 
    showCloseConfirmation: function() {
      const modal = document.getElementById('confirmModal');
      if (modal) modal.classList.add('chatbot-widget__modal-overlay--show');
    },
 
    hideCloseConfirmation: function() {
      const modal = document.getElementById('confirmModal');
      if (modal) modal.classList.remove('chatbot-widget__modal-overlay--show');
    },
 
    confirmCloseChat: function() {
      this.hideCloseConfirmation();
      this.clearAllMessages();
      this.closeChat();
    },
 
    clearAllMessages: function() {
      const messagesContainer = document.getElementById('chatbotMessages');
      if (messagesContainer) {
        messagesContainer.innerHTML = '';
      }
      this.messageCount = 0;
      this.clearStoredMessages();
      this.hasRestoredHistory = false;
    },
 
 
 
    generateSessionId: function() {
      return Date.now().toString(36) + Math.random().toString(36).substr(2);
    },
 
    getActiveSessionId: function() {
      let sessionId = localStorage.getItem(this.storageKey);
      if (!sessionId) {
        sessionId = this.generateSessionId();
        localStorage.setItem(this.storageKey, sessionId);
      }
      return sessionId;
    },
 
    sendMessage: async function() {
      const input = document.getElementById('chatbotInput');
      if (!input) return;
      const message = input.value.trim();
      if (!message) return;
      
      // Prevent sending if already thinking
      if (this.isThinking) return;
      
      this.isThinking = true;
      this.addMessage(message, 'user');
      input.value = '';
      const sendBtn = document.getElementById('chatbotSend');
      if (sendBtn) sendBtn.disabled = true;
      if (input) input.disabled = true;
      this.showTypingIndicator();
 
      try {
        const sessionid = this.getActiveSessionId();
 
        console.log(sessionid);
        const payload = {
          prompt: message,
          sessionid: sessionid,
          maxresults: 3,
          includesources: true
        };
        const res = await fetch('http://localhost:8001/ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
 
        if (!res.ok) throw new Error('HTTP ' + res.status);
 
        const data = await res.json();
        let botMessage = '';
        if (data.response !== undefined && data.response !== null) {
          let parsed = null;
          if (typeof data.response === 'string' && /^[\[{]/.test(data.response.trim())) {
            try { parsed = JSON.parse(data.response); } catch (_) {}
          } else if (typeof data.response === 'object') {
            parsed = data.response;
          }
          if (parsed) {
            botMessage = parsed.Description || parsed.answer || parsed.message || '';
            if (parsed.Links && parsed.Links.length > 0) {
              botMessage += '\n\nRelated links:\n' + parsed.Links.join('\n');
            }
          } else {
            botMessage = String(data.response);
          }
        } else {
          botMessage = data.answer || data.message || 'No response received.';
        }
        const hasHtml = /<a\s|<br\b|<p\b|<ul\b|<ol\b|<li\b|<b\b|<strong\b|<em\b|<i\b/i.test(botMessage || '');
        if (hasHtml) {
          const safeHtml = sanitizeAllowedHtml(botMessage);
          this.hideTypingIndicator();
          this.addHtmlMessage(safeHtml, 'bot');
        } else {
          // Preserve bold formatting when API returns simple HTML-like emphasis
          botMessage = botMessage.replace(/<b>/g, '**').replace(/<\/b>/g, '**');
          const cleanedText = cleanHtmlText(botMessage);
          this.hideTypingIndicator();
          this.addMessage(cleanedText, 'bot');
        }
      } catch (err) {
        this.hideTypingIndicator();
        this.addMessage('Sorry, there was an error processing the request. Please try again.', 'bot');
      } finally {
        this.isThinking = false;
        if (sendBtn) sendBtn.disabled = false;
        if (input) {
          input.disabled = false;
          input.style.height = 'auto';
        }
        this.updateSendButton();
      }
    },
 
   
 
    addMessage: function(text, sender) {
      const messagesContainer = document.getElementById('chatbotMessages');
      if (!messagesContainer) return;
      const messageDiv = document.createElement('div');
      messageDiv.className = `chatbot-widget__message chatbot-widget__message--${sender}`;
      const avatar = document.createElement('div');
      avatar.className = `chatbot-widget__avatar chatbot-widget__avatar--${sender}`;
      avatar.innerHTML = sender === 'bot'
        ? '<svg viewBox="0 0 24 24" class="chatbot-widget__avatar-icon" xmlns="http://www.w3.org/2000/svg"><path d="M12 2a1 1 0 0 1 1 1v1.06a7.002 7.002 0 0 1 5 6.74V14a3 3 0 0 0 3 3v2h-2a3 3 0 0 1-3-3v-2H8v2a3 3 0 0 1-3 3H3v-2a3 3 0 0 0 3-3V10.8a7.002 7.002 0 0 1 5-6.74V3a1 1 0 0 1 1-1Zm-3 8a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm6 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" fill="#20c997"/></svg>'
        : '<svg viewBox="0 0 24 24" class="chatbot-widget__avatar-icon" xmlns="http://www.w3.org/2000/svg"><path d="M12 12c2.761 0 5-2.239 5-5S14.761 2 12 2 7 4.239 7 7s2.239 5 5 5Zm0 2c-3.866 0-7 2.239-7 5v1h14v-1c0-2.761-3.134-5-7-5Z" fill="#20c997"/></svg>';
      const messageContent = document.createElement('div');
      messageContent.className = 'chatbot-widget__message-content';
      if (sender === 'bot') {
        messageContent.textContent = '';
        messageDiv.appendChild(avatar);
        messageDiv.appendChild(messageContent);
        messagesContainer.appendChild(messageDiv);
        this.typeMessage(messageContent, text);
        setTimeout(() => {
          const userMessages = messagesContainer.querySelectorAll('.chatbot-widget__message--user');
          if (userMessages.length > 0) {
            const lastUserMessage = userMessages[userMessages.length - 1];
            lastUserMessage.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 1000);
      } else {
        messageContent.innerHTML = text;
        messageDiv.appendChild(avatar);
        messageDiv.appendChild(messageContent);
        messagesContainer.appendChild(messageDiv);
        setTimeout(() => {
          messageDiv.scrollIntoView({ behavior: 'smooth', block: 'end' });
        }, 100);
      }
      this.messageCount++;
      // Persist message
      this.saveMessage({ type: sender, content: text, isHtml: false });
    },
 
    addHtmlMessage: function(html, sender) {
      const messagesContainer = document.getElementById('chatbotMessages');
      if (!messagesContainer) return;
      const messageDiv = document.createElement('div');
      messageDiv.className = `chatbot-widget__message chatbot-widget__message--${sender}`;
      const avatar = document.createElement('div');
      avatar.className = `chatbot-widget__avatar chatbot-widget__avatar--${sender}`;
      avatar.innerHTML = sender === 'bot'
        ? '<svg viewBox="0 0 24 24" class="chatbot-widget__avatar-icon" xmlns="http://www.w3.org/2000/svg"><path d="M12 2a1 1 0 0 1 1 1v1.06a7.002 7.002 0 0 1 5 6.74V14a3 3 0 0 0 3 3v2h-2a3 3 0 0 1-3-3v-2H8v2a3 3 0 0 1-3 3H3v-2a3 3 0 0 0 3-3V10.8a7.002 7.002 0 0 1 5-6.74V3a1 1 0 0 1 1-1Zm-3 8a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm6 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" fill="#20c997"/></svg>'
        : '<svg viewBox="0 0 24 24" class="chatbot-widget__avatar-icon" xmlns="http://www.w3.org/2000/svg"><path d="M12 12c2.761 0 5-2.239 5-5S14.761 2 12 2 7 4.239 7 7s2.239 5 5 5Zm0 2c-3.866 0-7 2.239-7 5v1h14v-1c0-2.761-3.134-5-7-5Z" fill="#20c997"/></svg>';
      const messageContent = document.createElement('div');
      messageContent.className = 'chatbot-widget__message-content';
      messageContent.innerHTML = html;
      messageDiv.appendChild(avatar);
      messageDiv.appendChild(messageContent);
      messagesContainer.appendChild(messageDiv);
      setTimeout(() => {
        messageDiv.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 100);
      this.messageCount++;
      // Persist HTML message
      this.saveMessage({ type: sender, content: html, isHtml: true });
    },
 
    typeMessage: function(element, text, index = 0) {
      if (index < text.length) {
        element.textContent += text.charAt(index);
        setTimeout(() => this.typeMessage(element, text, index + 1), 30);
      }
    },
 
    showTypingIndicator: function() {
      const indicator = document.getElementById('chatbotTyping');
      if (indicator) indicator.classList.add('chatbot-widget__typing--show');
    },
 
    hideTypingIndicator: function() {
      const indicator = document.getElementById('chatbotTyping');
      if (indicator) indicator.classList.remove('chatbot-widget__typing--show');
    },
 
    autoGrow: function() {
      const ta = document.getElementById('chatbotInput');
      if (!ta) return;
      ta.style.height = 'auto';
      const newHeight = Math.min(ta.scrollHeight, 112);
      ta.style.height = newHeight + 'px';
      this.updateSendButton();
    },
 
    updateSendButton: function() {
      const ta = document.getElementById('chatbotInput');
      const sendBtn = document.getElementById('chatbotSend');
      if (!ta || !sendBtn) return;
      const currentHeight = parseInt(ta.offsetHeight);
      const minHeight = 48;
      if (currentHeight > minHeight + 5) {
        sendBtn.classList.add('circular');
      } else {
        sendBtn.classList.remove('circular');
      }
    },
 
    // ===== Persistence Methods =====
    getStoredMessages: function() {
      try {
        const raw = sessionStorage.getItem(this.storageMessagesKey);
        return raw ? JSON.parse(raw) : [];
      } catch (_) {
        return [];
      }
    },
 
    setStoredMessages: function(messages) {
      try {
        sessionStorage.setItem(this.storageMessagesKey, JSON.stringify(messages || []));
      } catch (_) {}
    },
 
    saveMessage: function(message) {
      const msgs = this.getStoredMessages();
      msgs.push(message);
      this.setStoredMessages(msgs);
    },
 
    clearStoredMessages: function() {
      try { sessionStorage.removeItem(this.storageMessagesKey); } catch (_) {}
    },

    showInitialWelcome: function() {
      const text = 'Hi, Welcome to International Institute of Hotel Management (IIHM)! How can I assist you today?';
      this.addMessage(text, 'bot');
    },
 
    renderStoredMessages: function() {
      const messages = this.getStoredMessages();
      if (!messages || messages.length === 0) return;
      const container = document.getElementById('chatbotMessages');
      if (!container) return;
      messages.forEach(m => {
        const messageDiv = document.createElement('div');
        messageDiv.className = `chatbot-widget__message chatbot-widget__message--${m.type}`;
        const avatar = document.createElement('div');
        avatar.className = `chatbot-widget__avatar chatbot-widget__avatar--${m.type}`;
        avatar.innerHTML = m.type === 'bot'
          ? '<svg viewBox="0 0 24 24" class="chatbot-widget__avatar-icon" xmlns="http://www.w3.org/2000/svg"><path d="M12 2a1 1 0 0 1 1 1v1.06a7.002 7.002 0 0 1 5 6.74V14a3 3 0 0 0 3 3v2h-2a3 3 0 0 1-3-3v-2H8v2a3 3 0 0 1-3 3H3v-2a3 3 0 0 0 3-3V10.8a7.002 7.002 0 0 1 5-6.74V3a1 1 0 0 1 1-1Zm-3 8a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm6 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" fill="#20c997"/></svg>'
          : '<svg viewBox="0 0 24 24" class="chatbot-widget__avatar-icon" xmlns="http://www.w3.org/2000/svg"><path d="M12 12c2.761 0 5-2.239 5-5S14.761 2 12 2 7 4.239 7 7s2.239 5 5 5Zm0 2c-3.866 0-7 2.239-7 5v1h14v-1c0-2.761-3.134-5-7-5Z" fill="#20c997"/></svg>';
        const messageContent = document.createElement('div');
        messageContent.className = 'chatbot-widget__message-content';
        if (m.isHtml) {
          messageContent.innerHTML = m.content;
        } else {
          messageContent.innerHTML = m.content;
        }
        messageDiv.appendChild(avatar);
        messageDiv.appendChild(messageContent);
        container.appendChild(messageDiv);
      });
      setTimeout(() => {
        container.lastElementChild && container.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 50);
      this.messageCount = messages.length;
    },
 
    handleInputKey: function(e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        // Don't send if bot is thinking
        if (!this.isThinking) {
          this.sendMessage();
        }
        return;
      }
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        const ta = e.target;
        const [start, end] = [ta.selectionStart, ta.selectionEnd];
        ta.value = ta.value.slice(0, start) + '\n' + ta.value.slice(end);
        ta.selectionStart = ta.selectionEnd = start + 1;
        this.autoGrow();
        return;
      }
      setTimeout(() => this.autoGrow(), 0);
    }
  };
 
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ChatbotWidget.init());
  } else {
    ChatbotWidget.init();
  }
})();