// Modular Interactive AI Trip Builder Chatbox + Admin System Prompt Modal
export function initAiChat({ getCurrentJourneySummary, applyAiPlan, toast, isAdminFn, closeNavDrawer }) {
  const $ = (id) => document.getElementById(id);
  const logEl = $('ai-chat-log');
  const inpEl = $('ai-chat-input');
  const sendBtn = $('btn-ai-send');
  const resetBtn = $('btn-ai-reset');
  const micBtn = $('btn-ai-mic');
  const gearBtn = $('btn-ai-prompt-gear');
  const drawerPromptBtn = $('btn-drawer-ai-prompt');

  const modalEl = $('ai-prompt-modal');
  const modelInpEl = $('inp-ai-model');
  const promptTxtEl = $('inp-ai-sys-prompt');
  const promptStatusEl = $('lbl-ai-prompt-status');
  const savePromptBtn = $('btn-ai-prompt-save');
  const resetPromptBtn = $('btn-ai-prompt-reset');
  const closePromptBtn = $('btn-ai-prompt-close');

  let chatHistory = [];
  let busy = false;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function formatPlanSummary(plan, operation) {
    if (!plan || !Array.isArray(plan.stages) || !plan.stages.length) return '';
    const n = plan.stages.length;
    const s0 = plan.stages[0] || {};
    const parts = [
      `${n} Stage${n > 1 ? 's' : ''}${operation === 'append_stages' ? ' (+Add)' : ''}`,
      plan.startTime || '06:30'
    ];
    if (s0.roadLightsOn) parts.push('Lights ON');
    if (Number(s0.convoyCount) > 1) parts.push(`${s0.convoyCount} Cars`);
    return parts.join(' • ');
  }

  function renderChat() {
    if (!logEl) return;
    if (!chatHistory.length) {
      logEl.innerHTML = '<div class="ai-chat-empty">Paste a Google Maps link, coords, or describe your route in Hindi/English…</div>';
      return;
    }
    logEl.innerHTML = '';
    chatHistory.forEach((msg, idx) => {
      const row = document.createElement('div');
      row.className = `ai-msg ai-msg-${msg.role}`;
      const bubble = document.createElement('div');
      bubble.className = 'ai-bubble';
      bubble.innerHTML = escapeHtml(msg.text).replace(/\n/g, '<br>');
      row.appendChild(bubble);

      if (msg.role === 'assistant' && msg.ready && msg.plan) {
        const actWrap = document.createElement('div');
        actWrap.className = 'ai-apply-wrap';
        const sum = formatPlanSummary(msg.plan, msg.operation);
        actWrap.innerHTML = `
          <div class="ai-plan-summary">${escapeHtml(sum)}</div>
          <button type="button" class="btn-primary ai-apply-btn" data-idx="${idx}">✓ Apply to Studio</button>
        `;
        actWrap.querySelector('.ai-apply-btn')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = '⏳ Applying...';
          try {
            await applyAiPlan(msg.plan, msg.operation || 'replace');
            btn.textContent = '✓ Applied';
            setTimeout(() => { btn.disabled = false; btn.textContent = '✓ Apply to Studio'; }, 1200);
          } catch (err) {
            btn.disabled = false;
            btn.textContent = '✓ Apply to Studio';
            toast(`⚠️ ${err?.message || 'Could not apply plan'}`);
          }
        });
        row.appendChild(actWrap);
      }
      logEl.appendChild(row);
    });
    logEl.scrollTop = logEl.scrollHeight;
  }

  function autoResizeInput() {
    if (!inpEl) return;
    inpEl.style.height = 'auto';
    inpEl.style.height = `${Math.min(84, Math.max(34, inpEl.scrollHeight))}px`;
  }

  async function sendMessage() {
    if (busy || !inpEl) return;
    const text = inpEl.value.trim();
    if (!text) return;

    chatHistory.push({ role: 'user', text });
    inpEl.value = '';
    autoResizeInput();
    busy = true;
    renderChat();

    // Show thinking indicator
    const thinkRow = document.createElement('div');
    thinkRow.className = 'ai-msg ai-msg-assistant ai-thinking-row';
    thinkRow.innerHTML = '<div class="ai-bubble"><span class="glb-spinner" style="width:11px;height:11px;margin-right:6px;vertical-align:middle;"></span>Thinking...</div>';
    logEl?.appendChild(thinkRow);
    if (logEl) logEl.scrollTop = logEl.scrollHeight;

    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.innerHTML = '<span class="glb-spinner" style="width:12px;height:12px;"></span>';
    }

    try {
      const apiMsgs = chatHistory.map((m) => ({ role: m.role, text: m.text }));
      const currentJourney = typeof getCurrentJourneySummary === 'function' ? getCurrentJourneySummary() : null;
      const r = await fetch('/api/ai-trip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ messages: apiMsgs, currentJourney })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) {
        throw new Error(d.error || `AI error (${r.status})`);
      }
      chatHistory.push({
        role: 'assistant',
        text: d.reply || 'Done!',
        ready: Boolean(d.ready && d.plan),
        operation: d.operation || 'replace',
        plan: d.plan || null
      });
    } catch (err) {
      chatHistory.push({
        role: 'assistant',
        text: `⚠️ ${err?.message || 'AI reply failed. Please try again.'}`,
        ready: false,
        plan: null
      });
    } finally {
      busy = false;
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = '<span class="ms-ico" style="font-size:16px;">send</span>';
      }
      renderChat();
    }
  }

  // Input listeners
  inpEl?.addEventListener('input', autoResizeInput);
  inpEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  sendBtn?.addEventListener('click', sendMessage);
  resetBtn?.addEventListener('click', () => {
    chatHistory = [];
    renderChat();
    toast('✓ AI Chat cleared');
  });

  // Hindi / Hinglish Voice Mic
  micBtn?.addEventListener('click', () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast('Voice Mic requires Chrome/Edge browser.'); return; }
    const rec = new SR();
    rec.lang = 'hi-IN';
    rec.interimResults = false;
    micBtn.classList.add('mic-live');
    rec.onresult = (e) => {
      const txt = e.results?.[0]?.[0]?.transcript || '';
      if (txt && inpEl) {
        inpEl.value = (inpEl.value ? `${inpEl.value} ` : '') + txt;
        autoResizeInput();
        inpEl.focus();
      }
    };
    rec.onerror = () => { micBtn.classList.remove('mic-live'); };
    rec.onend = () => { micBtn.classList.remove('mic-live'); };
    rec.start();
  });

  // Admin AI Prompt Settings Modal
  async function openPromptModal() {
    if (typeof isAdminFn === 'function' && !isAdminFn()) {
      toast('Admin access required');
      return;
    }
    if (!modalEl) return;
    modalEl.classList.remove('hidden');
    if (promptStatusEl) promptStatusEl.textContent = 'Loading prompt from Supabase...';
    if (promptTxtEl) { promptTxtEl.value = ''; promptTxtEl.disabled = true; }
    if (modelInpEl) { modelInpEl.value = ''; modelInpEl.disabled = true; }
    try {
      const r = await fetch('/api/ai-trip?prompt=1', { credentials: 'include' });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Failed to load prompt');
      const activeM = d.model || d.defaultModel || 'gemini-3.5-flash-lite';
      if (modelInpEl) { modelInpEl.value = activeM; modelInpEl.disabled = false; }
      if (promptTxtEl) { promptTxtEl.value = d.prompt || ''; promptTxtEl.disabled = false; }
      if (promptStatusEl) {
        promptStatusEl.textContent = `${d.isCustom ? '✅ Custom Admin Settings' : 'ℹ️ Default Settings'} • Active Model: ${activeM}`;
      }
    } catch (err) {
      if (promptStatusEl) promptStatusEl.textContent = `⚠️ ${err?.message || 'Error loading prompt'}`;
      if (promptTxtEl) promptTxtEl.disabled = false;
      if (modelInpEl) modelInpEl.disabled = false;
    }
  }

  function closePromptModal() {
    modalEl?.classList.add('hidden');
  }

  gearBtn?.addEventListener('click', openPromptModal);
  drawerPromptBtn?.addEventListener('click', () => {
    if (typeof closeNavDrawer === 'function') closeNavDrawer();
    openPromptModal();
  });
  closePromptBtn?.addEventListener('click', closePromptModal);
  modalEl?.addEventListener('click', (e) => { if (e.target === modalEl) closePromptModal(); });

  savePromptBtn?.addEventListener('click', async () => {
    const val = (promptTxtEl?.value || '').trim();
    const modelVal = (modelInpEl?.value || '').trim();
    if (!val) { toast('Prompt cannot be empty — use Reset Default instead.'); return; }
    savePromptBtn.disabled = true;
    savePromptBtn.textContent = '⏳ Saving...';
    try {
      const r = await fetch('/api/ai-trip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'save_prompt', prompt: val, model: modelVal })
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Save failed');
      const activeM = d.model || d.defaultModel || 'gemini-3.5-flash-lite';
      if (modelInpEl) modelInpEl.value = activeM;
      if (promptStatusEl) promptStatusEl.textContent = `✅ Saved in Supabase • Active Model: ${activeM}`;
      toast(`✓ AI Settings saved (${activeM})!`);
    } catch (err) {
      toast(`⚠️ ${err?.message || 'Could not save prompt'}`);
    } finally {
      savePromptBtn.disabled = false;
      savePromptBtn.textContent = '💾 Save Prompt';
    }
  });

  resetPromptBtn?.addEventListener('click', async () => {
    if (!window.confirm('Reset AI System Prompt back to default?')) return;
    resetPromptBtn.disabled = true;
    resetPromptBtn.textContent = '⏳ Resetting...';
    try {
      const r = await fetch('/api/ai-trip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'reset_prompt' })
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Reset failed');
      const defM = d.model || d.defaultModel || 'gemini-3.5-flash-lite';
      if (modelInpEl) modelInpEl.value = defM;
      if (promptTxtEl) promptTxtEl.value = d.prompt || d.defaultPrompt || '';
      if (promptStatusEl) promptStatusEl.textContent = `ℹ️ Default Settings restored • Active Model: ${defM}`;
      toast('✓ AI System Prompt reset to default');
    } catch (err) {
      toast(`⚠️ ${err?.message || 'Could not reset prompt'}`);
    } finally {
      resetPromptBtn.disabled = false;
      resetPromptBtn.textContent = '↺ Reset Default';
    }
  });

  function syncAdminVisibility(isAdmin) {
    gearBtn?.classList.toggle('hidden', !isAdmin);
    drawerPromptBtn?.classList.toggle('hidden', !isAdmin);
  }

  renderChat();
  return { syncAdminVisibility, openPromptModal };
}
