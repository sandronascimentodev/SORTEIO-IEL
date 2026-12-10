/**
 * ==============================================================================
 * SORTEIO AO VIVO IEL RONDÔNIA — MOTOR DO SORTEIO & INTERAÇÕES (VANILLA JS)
 * Aleatoriedade criptográfica (Web Crypto API - CSPRNG), Roleta Cinemática,
 * Roda da Fortuna em Canvas HD, Efeitos Sonoros (Web Audio API), Confetes,
 * Histórico de Ganhadores com Persistência Local, Exportação CSV e Tema Claro/Escuro
 * ==============================================================================
 */

const STORAGE_KEYS = {
    THEME: 'iel_sorteio_theme',
    PARTICIPANTS: 'iel_sorteio_participants_v2',
    WINNERS: 'iel_sorteio_winners_v2',
    PREFS: 'iel_sorteio_prefs_v1'
};

const LOGO_PATHS = {
    DARK_FULL: './ASSETS/SVG/IEL_com_assinatura_negativa.svg',
    LIGHT_FULL: './ASSETS/SVG/IEL_com_assinatura_cor.svg',
    DARK_MARK: './ASSETS/SVG/IEL_sem_assinatura_negativa.svg',
    LIGHT_MARK: './ASSETS/SVG/IEL_sem_assinatura_cor.svg'
};

// Estado global da aplicação
const state = {
    participants: [],   // Array<{ id: number, name: string }>
    winners: [],        // Array<{ order: number, participantId: number, name: string, date: string, time: string, code: string }>
    mode: 'slot',       // 'slot' | 'wheel'
    isDrawing: false,
    filterStatus: 'all', // 'all' | 'eligible' | 'drawn'
    searchQuery: '',
    wheelAngle: 0,
    prefs: {
        noRepeat: true,
        sound: true,
        countdown: true,
        drawCount: 1
    }
};

// AudioContext compartilhado (criado sob interação do usuário)
let audioCtx = null;

// ==============================================================================
// INICIALIZAÇÃO
// ==============================================================================
document.addEventListener('DOMContentLoaded', () => {
    loadState();
    initThemeToggle();
    initMobileNav();
    initModals();
    initControls();
    initWinnersPanel();
    initKeyboardShortcuts();
    renderAll();
    drawWheelCanvas();

    window.addEventListener('resize', () => {
        if (state.mode === 'wheel') drawWheelCanvas();
    });
});

function loadState() {
    // Carregar preferências
    try {
        const savedPrefs = JSON.parse(localStorage.getItem(STORAGE_KEYS.PREFS) || 'null');
        if (savedPrefs && typeof savedPrefs === 'object') {
            state.prefs = { ...state.prefs, ...savedPrefs };
        }
    } catch (_) {}

    // Carregar participantes (ou inicializar com a lista oficial do Excel)
    try {
        const savedList = JSON.parse(localStorage.getItem(STORAGE_KEYS.PARTICIPANTS) || 'null');
        if (Array.isArray(savedList) && savedList.length > 0) {
            state.participants = savedList;
        } else {
            state.participants = buildParticipantsFromNames(window.IEL_OFFICIAL_PARTICIPANTS || []);
        }
    } catch (_) {
        state.participants = buildParticipantsFromNames(window.IEL_OFFICIAL_PARTICIPANTS || []);
    }

    // Carregar histórico de ganhadores
    try {
        const savedWinners = JSON.parse(localStorage.getItem(STORAGE_KEYS.WINNERS) || 'null');
        if (Array.isArray(savedWinners)) {
            state.winners = savedWinners;
        }
    } catch (_) {
        state.winners = [];
    }
}

function saveState() {
    try {
        localStorage.setItem(STORAGE_KEYS.PARTICIPANTS, JSON.stringify(state.participants));
        localStorage.setItem(STORAGE_KEYS.WINNERS, JSON.stringify(state.winners));
        localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify(state.prefs));
    } catch (e) {
        console.warn('Não foi possível salvar no localStorage:', e);
    }
}

function buildParticipantsFromNames(names) {
    return names
        .map(n => String(n || '').trim())
        .filter(Boolean)
        .map((name, idx) => ({ id: idx + 1, name }));
}

// ==============================================================================
// ALEATORIEDADE CRIPTOGRÁFICA (CSPRNG) & CÓDIGO DE AUDITORIA
// ==============================================================================
function cryptoRandomInt(maxExclusive) {
    if (maxExclusive <= 1) return 0;
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        const maxRange = 0xFFFFFFFF;
        const limit = maxRange - (maxRange % maxExclusive);
        const buf = new Uint32Array(1);
        let value;
        do {
            window.crypto.getRandomValues(buf);
            value = buf[0];
        } while (value >= limit);
        return value % maxExclusive;
    }
    return Math.floor(Math.random() * maxExclusive);
}

function generateAuditCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 6; i++) {
        suffix += chars[cryptoRandomInt(chars.length)];
    }
    return `IEL-${suffix}`;
}

function getEligibleParticipants() {
    if (!state.prefs.noRepeat) {
        return [...state.participants];
    }
    const drawnIds = new Set(state.winners.map(w => w.participantId));
    return state.participants.filter(p => !drawnIds.has(p.id));
}

// ==============================================================================
// TEMA CLARO / ESCURO & ALTERNÂNCIA DE LOGOS IEL
// ==============================================================================
function initThemeToggle() {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME) || 'dark';
    applyTheme(savedTheme);

    document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const current = document.documentElement.getAttribute('data-theme') || 'dark';
            const next = current === 'dark' ? 'light' : 'dark';
            applyTheme(next);
            localStorage.setItem(STORAGE_KEYS.THEME, next);
            showToast(next === 'light' ? 'Modo Claro ativado' : 'Modo Noturno ativado', 'info');
        });
    });
}

function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    document.body.classList.toggle('light-theme', theme === 'light');

    document.querySelectorAll('.theme-toggle-btn .material-symbols-outlined').forEach(icon => {
        icon.textContent = theme === 'light' ? 'dark_mode' : 'light_mode';
    });

    // Alternar logotipos oficiais IEL (negativa no modo escuro, colorida no modo claro)
    document.querySelectorAll('.brand-logo-img').forEach(img => {
        img.src = theme === 'light' ? LOGO_PATHS.LIGHT_FULL : LOGO_PATHS.DARK_FULL;
    });
    document.querySelectorAll('.brand-mark-img').forEach(img => {
        img.src = theme === 'light' ? LOGO_PATHS.LIGHT_MARK : LOGO_PATHS.DARK_MARK;
    });

    if (state.mode === 'wheel') drawWheelCanvas();
}

// ==============================================================================
// EFEITOS SONOROS VIA WEB AUDIO API (ZERO DEPENDÊNCIAS EXTERNAS)
// ==============================================================================
function ensureAudioContext() {
    if (!state.prefs.sound) return null;
    if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
            audioCtx = new AudioContextClass();
        }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
    }
    return audioCtx;
}

function playTickSound(pitch = 680, volume = 0.06) {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(pitch, now);
        osc.frequency.exponentialRampToValueAtTime(pitch * 0.55, now + 0.045);

        gain.gain.setValueAtTime(volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.055);
    } catch (_) {}
}

function playCountdownBeep(isFinal = false) {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isFinal ? 880 : 520, now);

        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (isFinal ? 0.24 : 0.14));

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + (isFinal ? 0.25 : 0.15));
    } catch (_) {}
}

function playFanfareSound() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
        const notes = [523.25, 659.25, 783.99, 1046.5]; // Dó5, Mi5, Sol5, Dó6
        notes.forEach((freq, i) => {
            const start = ctx.currentTime + i * 0.09;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, start);

            gain.gain.setValueAtTime(0.001, start);
            gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);

            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(start);
            osc.stop(start + 0.48);
        });
    } catch (_) {}
}

// ==============================================================================
// CONTROLES, EVENTOS E ATALHOS
// ==============================================================================
function initControls() {
    // Botão principal de sortear
    const btnDraw = document.getElementById('btn-sortear');
    if (btnDraw) btnDraw.addEventListener('click', startDrawFlow);

    // Alternar modo de exibição (Roleta Cinemática vs Roda da Fortuna)
    document.querySelectorAll('.mode-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (state.isDrawing) return;
            const mode = btn.getAttribute('data-mode');
            setStageMode(mode);
        });
    });

    // Checkboxes e select de opções
    const chkNoRepeat = document.getElementById('opt-no-repeat');
    const chkCountdown = document.getElementById('opt-countdown');
    const chkSound = document.getElementById('opt-sound');
    const selDrawCount = document.getElementById('opt-draw-count');

    if (chkNoRepeat) {
        chkNoRepeat.checked = state.prefs.noRepeat;
        chkNoRepeat.addEventListener('change', () => {
            state.prefs.noRepeat = chkNoRepeat.checked;
            saveState();
            renderAll();
            drawWheelCanvas();
        });
    }

    if (chkCountdown) {
        chkCountdown.checked = state.prefs.countdown;
        chkCountdown.addEventListener('change', () => {
            state.prefs.countdown = chkCountdown.checked;
            saveState();
        });
    }

    if (chkSound) {
        chkSound.checked = state.prefs.sound;
        chkSound.addEventListener('change', () => {
            state.prefs.sound = chkSound.checked;
            syncSoundButtons();
            saveState();
        });
    }

    if (selDrawCount) {
        selDrawCount.value = String(state.prefs.drawCount);
        selDrawCount.addEventListener('change', () => {
            state.prefs.drawCount = Math.max(1, parseInt(selDrawCount.value, 10) || 1);
            saveState();
        });
    }

    // Botão de som na navbar
    const navSoundBtn = document.getElementById('btn-nav-sound');
    if (navSoundBtn) {
        navSoundBtn.addEventListener('click', () => {
            state.prefs.sound = !state.prefs.sound;
            if (chkSound) chkSound.checked = state.prefs.sound;
            syncSoundButtons();
            saveState();
            showToast(state.prefs.sound ? 'Efeitos sonoros ativados' : 'Efeitos sonoros silenciados', 'info');
        });
    }
    syncSoundButtons();

    // Botão Modo Apresentação / Tela Cheia
    const btnPresent = document.getElementById('btn-presentation-mode');
    const btnExitPresent = document.getElementById('btn-exit-presentation');
    if (btnPresent) btnPresent.addEventListener('click', togglePresentationMode);
    if (btnExitPresent) btnExitPresent.addEventListener('click', togglePresentationMode);

    // Busca e filtros da lista de participantes
    const searchInput = document.getElementById('participants-search');
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            state.searchQuery = searchInput.value.trim().toLowerCase();
            renderParticipantsGrid();
        });
    }

    document.querySelectorAll('.filter-pill-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.filter-pill-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.filterStatus = btn.getAttribute('data-filter') || 'all';
            renderParticipantsGrid();
        });
    });

    // Botões de gestão de participantes (Modal)
    const btnSaveList = document.getElementById('btn-save-participants');
    const btnRestoreOfficial = document.getElementById('btn-restore-official');
    const fileImportInput = document.getElementById('file-import-list');

    if (btnSaveList) {
        btnSaveList.addEventListener('click', saveEditedParticipants);
    }
    if (btnRestoreOfficial) {
        btnRestoreOfficial.addEventListener('click', () => {
            const textarea = document.getElementById('participants-textarea');
            if (textarea) {
                textarea.value = (window.IEL_OFFICIAL_PARTICIPANTS || []).join('\n');
                updateEditorCount();
                const totalOfficial = (window.IEL_OFFICIAL_PARTICIPANTS || []).length;
                showToast(`Lista oficial de ${totalOfficial} participantes carregada no editor.`, 'info');
            }
        });
    }
    const textarea = document.getElementById('participants-textarea');
    if (textarea) {
        textarea.addEventListener('input', updateEditorCount);
    }
    if (fileImportInput) {
        fileImportInput.addEventListener('change', handleFileImport);
    }

    // Exportar ganhadores e resetar sorteio
    document.querySelectorAll('[data-action="export-winners"]').forEach(btn => {
        btn.addEventListener('click', exportWinnersCSV);
    });
    document.querySelectorAll('[data-action="confirm-reset"]').forEach(btn => {
        btn.addEventListener('click', () => openModal('modal-confirm-reset'));
    });
    const btnExecuteReset = document.getElementById('btn-execute-reset');
    if (btnExecuteReset) {
        btnExecuteReset.addEventListener('click', resetDrawHistory);
    }

    // Novo sorteio direto do modal de ganhador
    const btnDrawAgain = document.getElementById('btn-modal-draw-again');
    if (btnDrawAgain) {
        btnDrawAgain.addEventListener('click', () => {
            closeModal('modal-winner-reveal');
            setTimeout(() => startDrawFlow(), 260);
        });
    }
}

function syncSoundButtons() {
    const navSoundBtn = document.getElementById('btn-nav-sound');
    if (!navSoundBtn) return;
    const icon = navSoundBtn.querySelector('.material-symbols-outlined');
    if (icon) icon.textContent = state.prefs.sound ? 'volume_up' : 'volume_off';
    navSoundBtn.classList.toggle('muted', !state.prefs.sound);
    navSoundBtn.title = state.prefs.sound ? 'Silenciar Efeitos Sonoros' : 'Ativar Efeitos Sonoros';
}

function setStageMode(mode) {
    state.mode = mode === 'wheel' ? 'wheel' : 'slot';
    document.querySelectorAll('.mode-tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-mode') === state.mode);
    });

    const slotWrap = document.getElementById('slot-stage-wrapper');
    const wheelWrap = document.getElementById('wheel-stage-wrapper');
    if (slotWrap) slotWrap.style.display = state.mode === 'slot' ? 'block' : 'none';
    if (wheelWrap) wheelWrap.classList.toggle('active', state.mode === 'wheel');

    if (state.mode === 'wheel') {
        drawWheelCanvas();
    }
}

function togglePresentationMode() {
    const isEntering = !document.body.classList.contains('presentation-mode');
    document.body.classList.toggle('presentation-mode', isEntering);

    if (isEntering) {
        if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {});
        }
        showToast('Modo Apresentação ativado (pressione ESC ou clique em Sair)', 'info');
    } else {
        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
        }
    }
    if (state.mode === 'wheel') setTimeout(drawWheelCanvas, 120);
}

document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && document.body.classList.contains('presentation-mode')) {
        document.body.classList.remove('presentation-mode');
    }
});

function initKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
        // Ignorar se estiver digitando em input/textarea ou com modal aberto
        const tag = (e.target && e.target.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

        if (e.key === 'Escape') {
            document.querySelectorAll('.modal-overlay.active').forEach(m => closeModal(m.id));
            return;
        }

        const anyModalOpen = document.querySelector('.modal-overlay.active');
        if (anyModalOpen) return;

        if (e.code === 'Space' && !state.isDrawing) {
            e.preventDefault();
            startDrawFlow();
        }
    });
}

// ==============================================================================
// FLUXO DO SORTEIO (CONTAGEM REGRESSIVA + ANIMAÇÃO SLOT/RODA + REVELAÇÃO)
// ==============================================================================
async function startDrawFlow() {
    if (state.isDrawing) return;

    const eligible = getEligibleParticipants();
    if (eligible.length === 0) {
        showToast('Todos os participantes já foram sorteados! Reinicie o sorteio ou desmarque "Não repetir".', 'warning');
        return;
    }

    const quantity = Math.min(state.prefs.drawCount, eligible.length);
    ensureAudioContext();

    state.isDrawing = true;
    updateDrawButtonState(true);

    // Seleciona os ganhadores de forma criptograficamente justa (CSPRNG) antes da animação
    const pool = [...eligible];
    const selectedWinners = [];
    for (let i = 0; i < quantity; i++) {
        const idx = cryptoRandomInt(pool.length);
        selectedWinners.push(pool[idx]);
        if (state.prefs.noRepeat) {
            pool.splice(idx, 1);
        }
    }

    // Contagem regressiva opcional (3... 2... 1...)
    if (state.prefs.countdown) {
        await runCountdownOverlay();
    }

    // Executa animação conforme o modo selecionado
    const primaryWinner = selectedWinners[0];
    if (state.mode === 'wheel') {
        await animateWheelToWinner(eligible, primaryWinner);
    } else {
        await animateSlotToWinner(eligible, primaryWinner);
    }

    // Registra todos os ganhadores com data/hora e código de auditoria
    const now = new Date();
    const dateStr = now.toLocaleDateString('pt-BR');
    const timeStr = now.toLocaleTimeString('pt-BR');

    const newRecords = selectedWinners.map(p => {
        const record = {
            order: state.winners.length + 1,
            participantId: p.id,
            name: p.name,
            date: dateStr,
            time: timeStr,
            code: generateAuditCode()
        };
        state.winners.push(record);
        return record;
    });

    saveState();
    state.isDrawing = false;
    updateDrawButtonState(false);

    // Celebração: confetes + fanfarra + atualização de UI + modal de revelação
    playFanfareSound();
    dispararConfetesIEL();
    renderAll();
    if (state.mode === 'wheel') drawWheelCanvas();
    showWinnerRevealModal(newRecords);
}

function updateDrawButtonState(drawing) {
    const btn = document.getElementById('btn-sortear');
    if (!btn) return;
    btn.disabled = drawing;
    const label = btn.querySelector('.btn-draw-label');
    const icon = btn.querySelector('.material-symbols-outlined');
    if (drawing) {
        if (label) label.textContent = 'SORTEANDO...';
        if (icon) icon.textContent = 'autorenew';
    } else {
        if (label) label.textContent = 'REALIZAR SORTEIO';
        if (icon) icon.textContent = 'casino';
    }
}

function runCountdownOverlay() {
    return new Promise((resolve) => {
        const overlay = document.getElementById('countdown-overlay');
        const numEl = document.getElementById('countdown-number');
        if (!overlay || !numEl) {
            resolve();
            return;
        }

        const steps = ['3', '2', '1'];
        let i = 0;
        overlay.classList.add('active');

        function tick() {
            if (i >= steps.length) {
                overlay.classList.remove('active');
                resolve();
                return;
            }
            numEl.textContent = steps[i];
            // Reinicia a animação CSS a cada número
            numEl.style.animation = 'none';
            void numEl.offsetWidth;
            numEl.style.animation = 'countPop 0.72s ease-out';
            playCountdownBeep(i === steps.length - 1);
            i++;
            setTimeout(tick, 740);
        }
        tick();
    });
}

// ==============================================================================
// ANIMAÇÃO 1: ROLETA / SLOT CINEMÁTICO (3 LINHAS COM DESACELERAÇÃO NATURAL)
// ==============================================================================
function animateSlotToWinner(pool, winner) {
    return new Promise((resolve) => {
        const viewport = document.getElementById('slot-viewport');
        const prevEl = document.getElementById('slot-line-prev');
        const currEl = document.getElementById('slot-line-current');
        const nextEl = document.getElementById('slot-line-next');

        if (!viewport || !currEl) {
            resolve();
            return;
        }

        viewport.classList.remove('is-winner');
        viewport.classList.add('is-rolling');

        // Monta uma fila embaralhada terminando exatamente no ganhador
        const totalSteps = 34;
        const sequence = [];
        for (let i = 0; i < totalSteps - 1; i++) {
            sequence.push(pool[cryptoRandomInt(pool.length)]);
        }
        // Garante que o penúltimo não seja idêntico ao ganhador quando houver >1 participante
        if (pool.length > 1 && sequence[sequence.length - 1].id === winner.id) {
            const alt = pool.find(p => p.id !== winner.id) || pool[0];
            sequence[sequence.length - 1] = alt;
        }
        sequence.push(winner);

        let step = 0;

        function nextTick() {
            const current = sequence[step];
            const prev = step > 0 ? sequence[step - 1] : pool[cryptoRandomInt(pool.length)];
            const next = step < sequence.length - 1 ? sequence[step + 1] : pool[cryptoRandomInt(pool.length)];

            if (prevEl) prevEl.textContent = prev ? prev.name : '';
            currEl.textContent = current.name;
            if (nextEl) nextEl.textContent = next ? next.name : '';

            // Efeito sonoro acompanhando a desaceleração
            const progress = step / (totalSteps - 1);
            playTickSound(540 + progress * 320, 0.055);

            step++;
            if (step < sequence.length) {
                // Curva cúbica suave: começa rápido (~52ms) e desacelera dramaticamente até ~380ms
                const delay = Math.round(52 + Math.pow(progress, 3) * 340);
                setTimeout(nextTick, delay);
            } else {
                viewport.classList.remove('is-rolling');
                viewport.classList.add('is-winner');
                setTimeout(resolve, 420);
            }
        }

        nextTick();
    });
}

// ==============================================================================
// ANIMAÇÃO 2: RODA DA FORTUNA (HTML5 CANVAS RETINA COM FÍSICA DE GIRO)
// ==============================================================================
function drawWheelCanvas(customPool = null) {
    const canvas = document.getElementById('raffle-wheel-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const pool = customPool || getEligibleParticipants();
    const items = pool.length > 0 ? pool : [{ id: 0, name: 'Sem elegíveis' }];

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.min(440, Math.floor(window.innerWidth * 0.84));
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const radius = cx - 8;
    const count = items.length;
    const arc = (Math.PI * 2) / count;

    // Paleta oficial IEL para as fatias
    const sliceColors = ['#164194', '#009E8C', '#0C2350', '#0091D6', '#007A6E', '#1A4B9F'];

    ctx.clearRect(0, 0, size, size);

    // Anel externo luminoso
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(79, 216, 196, 0.6)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < count; i++) {
        const startAngle = state.wheelAngle + i * arc;
        const endAngle = startAngle + arc;

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, startAngle, endAngle);
        ctx.closePath();
        ctx.fillStyle = sliceColors[i % sliceColors.length];
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Texto radial (primeiro nome + inicial para leitura nítida com 39 fatias)
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(startAngle + arc / 2);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#FFFFFF';
        const fontSize = count > 28 ? 9.5 : count > 16 ? 11 : 13;
        ctx.font = `700 ${fontSize}px Inter, sans-serif`;
        const shortLabel = formatWheelLabel(items[i].name, count > 25 ? 16 : 22);
        ctx.fillText(shortLabel, radius - 14, fontSize * 0.35);
        ctx.restore();
    }
}

function formatWheelLabel(fullName, maxLen) {
    if (fullName.length <= maxLen) return fullName;
    const parts = fullName.split(' ');
    if (parts.length >= 2) {
        const compact = `${parts[0]} ${parts[1][0]}.`;
        if (compact.length <= maxLen) return compact;
    }
    return fullName.slice(0, maxLen - 1) + '…';
}

function animateWheelToWinner(pool, winner) {
    return new Promise((resolve) => {
        const count = pool.length;
        const winnerIndex = Math.max(0, pool.findIndex(p => p.id === winner.id));
        const arc = (Math.PI * 2) / count;

        // O ponteiro fica no topo (-PI/2). Queremos que o centro da fatia do vencedor pare exatamente em -PI/2.
        const sliceCenter = winnerIndex * arc + arc / 2;
        const targetMod = ((-Math.PI / 2) - sliceCenter) % (Math.PI * 2);
        const normalizedTarget = (targetMod + Math.PI * 2) % (Math.PI * 2);
        const currentMod = ((state.wheelAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        let delta = normalizedTarget - currentMod;
        if (delta < 0) delta += Math.PI * 2;

        // Adiciona 6 a 8 voltas completas para emoção ao vivo
        const extraSpins = (6 + cryptoRandomInt(3)) * Math.PI * 2;
        const startAngle = state.wheelAngle;
        const totalRotation = extraSpins + delta;
        const duration = 5200; // 5.2 segundos
        const startTime = performance.now();
        let lastSlicePassed = -1;

        function frame(now) {
            const elapsed = now - startTime;
            const t = Math.min(1, elapsed / duration);
            // Ease-out quintic para desaceleração ultra suave
            const eased = 1 - Math.pow(1 - t, 4.2);

            state.wheelAngle = startAngle + totalRotation * eased;
            drawWheelCanvas(pool);

            // Som de clique a cada fatia que passa pelo ponteiro
            const pointerSlice = Math.floor((((-Math.PI / 2 - state.wheelAngle) % (Math.PI * 2)) + Math.PI * 2) / arc) % count;
            if (pointerSlice !== lastSlicePassed) {
                lastSlicePassed = pointerSlice;
                playTickSound(580 + t * 240, 0.045);
            }

            if (t < 1) {
                requestAnimationFrame(frame);
            } else {
                setTimeout(resolve, 380);
            }
        }

        requestAnimationFrame(frame);
    });
}

// ==============================================================================
// RENDERIZAÇÃO DE INTERFACE (KPIs, PARTICIPANTES, HISTÓRICO DE GANHADORES)
// ==============================================================================
function renderAll() {
    renderKPIs();
    renderLastWinnerBanner();
    renderParticipantsGrid();
    renderWinnersHistory();
    renderIdleSlotIfEmpty();
}

function renderKPIs() {
    const total = state.participants.length;
    const drawnCount = state.winners.length;
    const eligibleCount = getEligibleParticipants().length;
    const uniqueDrawnIds = new Set(state.winners.map(w => w.participantId)).size;
    const pct = total > 0 ? Math.min(100, Math.round((uniqueDrawnIds / total) * 100)) : 0;

    setText('kpi-total', String(total).padStart(2, '0'));
    setText('kpi-drawn', String(drawnCount).padStart(2, '0'));
    setText('kpi-remaining', String(eligibleCount).padStart(2, '0'));
    setText('progress-label-right', `${drawnCount} ${drawnCount === 1 ? 'sorteado' : 'sorteados'} • ${eligibleCount} ${eligibleCount === 1 ? 'elegível' : 'elegíveis'}`);

    const fill = document.getElementById('progress-fill-bar');
    if (fill) {
        fill.style.width = `${pct}%`;
        fill.classList.toggle('complete', eligibleCount === 0 && total > 0);
    }

    // Atualizar contadores nos filtros
    setText('count-filter-all', total);
    setText('count-filter-eligible', eligibleCount);
    setText('count-filter-drawn', uniqueDrawnIds);
}

function renderIdleSlotIfEmpty() {
    if (state.isDrawing) return;
    const currEl = document.getElementById('slot-line-current');
    const prevEl = document.getElementById('slot-line-prev');
    const nextEl = document.getElementById('slot-line-next');
    const viewport = document.getElementById('slot-viewport');
    if (!currEl) return;

    if (state.winners.length === 0) {
        viewport && viewport.classList.remove('is-winner');
        const first = state.participants[0]?.name || 'Lista vazia';
        const second = state.participants[1]?.name || '';
        const last = state.participants[state.participants.length - 1]?.name || '';
        if (prevEl) prevEl.textContent = last;
        currEl.textContent = 'Pronto para o Sorteio Ao Vivo!';
        if (nextEl) nextEl.textContent = first !== 'Lista vazia' ? `${first} • ${second}` : '';
    } else {
        const latest = state.winners[state.winners.length - 1];
        currEl.textContent = latest.name;
        viewport && viewport.classList.add('is-winner');
    }
}

function renderLastWinnerBanner() {
    const banner = document.getElementById('last-winner-banner');
    if (!banner) return;

    if (state.winners.length === 0) {
        banner.classList.remove('visible');
        return;
    }

    const latest = state.winners[state.winners.length - 1];
    banner.classList.add('visible');
    setText('last-winner-name', latest.name);
    setText('last-winner-meta', `${latest.order}º sorteado • ${latest.date} às ${latest.time} • Cód. ${latest.code}`);
}

function renderParticipantsGrid() {
    const container = document.getElementById('participants-grid');
    if (!container) return;

    // Mapeia ordem em que cada participante foi sorteado
    const winnerOrderMap = new Map();
    state.winners.forEach(w => {
        if (!winnerOrderMap.has(w.participantId)) {
            winnerOrderMap.set(w.participantId, []);
        }
        winnerOrderMap.get(w.participantId).push(w.order);
    });

    const filtered = state.participants.filter(p => {
        const isDrawn = winnerOrderMap.has(p.id);
        if (state.filterStatus === 'eligible' && isDrawn && state.prefs.noRepeat) return false;
        if (state.filterStatus === 'drawn' && !isDrawn) return false;
        if (state.searchQuery && !p.name.toLowerCase().includes(state.searchQuery)) return false;
        return true;
    });

    if (filtered.length === 0) {
        container.innerHTML = `
            <div style="grid-column: 1 / -1; text-align: center; padding: 32px 16px; color: var(--text-muted);">
                <span class="material-symbols-outlined" style="font-size: 36px; opacity: 0.5; margin-bottom: 8px;">search_off</span>
                <p>Nenhum participante encontrado para o filtro atual.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = filtered.map(p => {
        const orders = winnerOrderMap.get(p.id);
        const isDrawn = Boolean(orders && orders.length > 0);
        const badgeText = isDrawn
            ? `<span class="material-symbols-outlined" style="font-size: 14px;">emoji_events</span> Sorteado (${orders.map(o => `${o}º`).join(', ')})`
            : `<span class="material-symbols-outlined" style="font-size: 14px; color: var(--iel-teal-bright);">verified</span> Elegível ao sorteio`;

        return `
            <div class="participant-card ${isDrawn ? 'is-drawn' : ''}">
                <div class="participant-num">${String(p.id).padStart(2, '0')}</div>
                <div class="participant-meta">
                    <div class="participant-name">${escapeHtml(p.name)}</div>
                    <div class="participant-status">${badgeText}</div>
                </div>
            </div>
        `;
    }).join('');
}

function renderWinnersHistory() {
    const listEl = document.getElementById('winners-list-content');
    const totalBadge = document.getElementById('winners-total-badge');
    const launcherCounter = document.getElementById('winners-launcher-counter');
    const total = state.winners.length;

    if (totalBadge) {
        totalBadge.textContent = `${total} ${total === 1 ? 'Sorteado' : 'Sorteados'}`;
    }
    if (launcherCounter) {
        launcherCounter.textContent = String(total);
    }

    if (!listEl) return;

    if (total === 0) {
        listEl.innerHTML = `
            <div class="winners-empty-state">
                <span class="material-symbols-outlined" style="font-size: 38px; color: var(--accent-gold); opacity: 0.7; margin-bottom: 8px;">emoji_events</span>
                <strong style="display: block; color: var(--text-pure); font-size: 0.92rem; margin-bottom: 4px;">Aguardando o 1º Sorteio</strong>
                <p style="font-size: 0.8rem; line-height: 1.45;">
                    Clique em <strong>Realizar Sorteio</strong> para revelar os ganhadores do Kit de Brindes IEL ao vivo.
                </p>
            </div>
        `;
        return;
    }

    // Exibe na ordem cronológica de sorteio (1º, 2º, 3º...)
    listEl.innerHTML = state.winners.map((w, idx) => {
        const posClass = w.order === 1 ? 'pos-1' : w.order === 2 ? 'pos-2' : w.order === 3 ? 'pos-3' : 'pos-other';
        return `
            <div class="winner-history-card ${posClass}">
                <div class="winner-pos-badge" title="${w.order}º Sorteado">${w.order}º</div>
                <div class="winner-history-info">
                    <div class="winner-history-name" title="${escapeHtml(w.name)}">${escapeHtml(w.name)}</div>
                    <div class="winner-history-meta">
                        <span>${w.time}</span>
                        <span class="winner-code-pill">${w.code}</span>
                    </div>
                </div>
                <button class="winner-undo-btn" onclick="removeWinnerAt(${idx})" title="Remover este sorteio" aria-label="Remover sorteado">
                    <span class="material-symbols-outlined" style="font-size: 16px;">close</span>
                </button>
            </div>
        `;
    }).join('');
}

window.removeWinnerAt = function(index) {
    if (state.isDrawing) return;
    const removed = state.winners.splice(index, 1)[0];
    // Reordena os índices
    state.winners.forEach((w, i) => { w.order = i + 1; });
    saveState();
    renderAll();
    if (state.mode === 'wheel') drawWheelCanvas();
    if (removed) {
        showToast(`"${removed.name}" retornou para a lista de elegíveis.`, 'info');
    }
};

// ==============================================================================
// MODAL COMEMORATIVO DE REVELAÇÃO DO GANHADOR
// ==============================================================================
function showWinnerRevealModal(records) {
    const namesBox = document.getElementById('modal-winner-names');
    const titleEl = document.getElementById('modal-winner-title');
    const auditEl = document.getElementById('modal-winner-audit');

    if (titleEl) {
        titleEl.textContent = records.length > 1
            ? `Parabéns aos ${records.length} Sorteados!`
            : 'Temos um(a) Ganhador(a)!';
    }

    if (namesBox) {
        namesBox.innerHTML = records.map(r => `
            <div class="winner-name-highlight">
                <div class="winner-highlight-sub">
                    ${r.order}º Sorteado • Participante #${String(r.participantId).padStart(2, '0')}
                </div>
                ${escapeHtml(r.name)}
            </div>
        `).join('');
    }

    if (auditEl) {
        const first = records[0];
        auditEl.innerHTML = `
            <span>Data: ${first.date}</span>
            <span>Hora: ${first.time}</span>
            <span>Auditoria: ${records.map(r => r.code).join(', ')}</span>
        `;
    }

    openModal('modal-winner-reveal');
}

// ==============================================================================
// GESTÃO DA LISTA DE PARTICIPANTES (EDITOR + IMPORTAÇÃO + RESTAURAÇÃO)
// ==============================================================================
function openParticipantsEditor() {
    const textarea = document.getElementById('participants-textarea');
    if (textarea) {
        textarea.value = state.participants.map(p => p.name).join('\n');
        updateEditorCount();
    }
    openModal('modal-manage-list');
}
window.openParticipantsEditor = openParticipantsEditor;

function updateEditorCount() {
    const textarea = document.getElementById('participants-textarea');
    const countEl = document.getElementById('editor-names-count');
    if (!textarea || !countEl) return;
    const lines = textarea.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    countEl.textContent = `${lines.length} ${lines.length === 1 ? 'participante' : 'participantes'}`;
}

function saveEditedParticipants() {
    const textarea = document.getElementById('participants-textarea');
    if (!textarea) return;

    const names = textarea.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (names.length === 0) {
        showToast('Adicione pelo menos 1 nome na lista de participantes.', 'error');
        return;
    }

    state.participants = buildParticipantsFromNames(names);
    // Remove do histórico de ganhadores apenas IDs que deixaram de existir ou mudaram de nome
    const validMap = new Map(state.participants.map(p => [p.name.toLowerCase(), p.id]));
    state.winners = state.winners
        .filter(w => validMap.has(w.name.toLowerCase()))
        .map((w, idx) => ({ ...w, order: idx + 1, participantId: validMap.get(w.name.toLowerCase()) }));

    saveState();
    renderAll();
    if (state.mode === 'wheel') drawWheelCanvas();
    closeModal('modal-manage-list');
    showToast(`Lista atualizada com ${state.participants.length} participantes!`, 'success');
}

function handleFileImport(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
        const text = String(reader.result || '');
        // Suporta .txt ou .csv (pega a primeira coluna de cada linha)
        const lines = text
            .split(/\r?\n/)
            .map(line => line.split(/[;,]/)[0].replace(/^["']|["']$/g, '').trim())
            .filter(Boolean);

        const textarea = document.getElementById('participants-textarea');
        if (textarea && lines.length > 0) {
            textarea.value = lines.join('\n');
            updateEditorCount();
            showToast(`${lines.length} nomes importados do arquivo "${file.name}". Clique em Salvar Lista.`, 'success');
        } else {
            showToast('Nenhum nome válido encontrado no arquivo.', 'warning');
        }
        event.target.value = '';
    };
    reader.readAsText(file, 'UTF-8');
}

// ==============================================================================
// EXPORTAÇÃO CSV & RESET DO SORTEIO
// ==============================================================================
function exportWinnersCSV() {
    if (state.winners.length === 0) {
        showToast('Ainda não há ganhadores para exportar.', 'warning');
        return;
    }

    const header = ['Ordem', 'Participante_ID', 'Nome_Completo', 'Data', 'Horario', 'Codigo_Auditoria'];
    const rows = state.winners.map(w => [
        `${w.order}º`,
        String(w.participantId).padStart(2, '0'),
        `"${w.name.replace(/"/g, '""')}"`,
        w.date,
        w.time,
        w.code
    ].join(';'));

    const csvContent = '\uFEFF' + [header.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sorteio_iel_rondonia_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Relatório de ganhadores exportado em CSV!', 'success');
}

function resetDrawHistory() {
    state.winners = [];
    saveState();
    renderAll();
    if (state.mode === 'wheel') drawWheelCanvas();
    closeModal('modal-confirm-reset');
    showToast('Histórico zerado! Todos os participantes estão elegíveis novamente.', 'success');
}

// ==============================================================================
// PAINEL FLUTUANTE DE GANHADORES (MINIMIZAR / EXPANDIR / MOBILE)
// ==============================================================================
function initWinnersPanel() {
    const panel = document.getElementById('winners-panel-widget');
    const launcher = document.getElementById('winners-toggle-btn');
    const btnMinimize = document.getElementById('btn-minimize-winners');

    if (!panel || !launcher) return;

    // Em telas entre 1181px e 1680px, inicia minimizado para não sobrepor o palco central
    if (window.innerWidth > 1180 && window.innerWidth < 1680) {
        panel.classList.add('minimized');
        launcher.style.display = 'flex';
    }

    if (btnMinimize) {
        btnMinimize.addEventListener('click', () => {
            panel.classList.add('minimized');
            panel.classList.remove('active-mobile');
            launcher.style.display = 'flex';
        });
    }

    launcher.addEventListener('click', () => {
        if (window.innerWidth <= 1180) {
            panel.classList.toggle('active-mobile');
        } else {
            panel.classList.remove('minimized');
            launcher.style.display = 'none';
        }
    });
}

// ==============================================================================
// MODAIS, MENU MOBILE & TOASTS (PADRÃO MUNDO SENAI)
// ==============================================================================
function initModals() {
    document.querySelectorAll('[data-modal-target]').forEach(trigger => {
        trigger.addEventListener('click', (e) => {
            e.preventDefault();
            const target = trigger.getAttribute('data-modal-target');
            if (target === 'modal-manage-list') {
                openParticipantsEditor();
            } else {
                openModal(target);
            }
        });
    });

    document.querySelectorAll('.modal-close, [data-modal-close]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const modal = btn.closest('.modal-overlay');
            if (modal) closeModal(modal.id);
        });
    });

    document.querySelectorAll('.modal-overlay').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal(modal.id);
        });
    });
}

function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.remove('active');
    if (!document.querySelector('.modal-overlay.active')) {
        document.body.style.overflow = '';
    }
}

function initMobileNav() {
    const toggle = document.querySelector('.nav-toggle');
    const links = document.querySelector('.nav-links');
    if (!toggle || !links) return;

    toggle.addEventListener('click', () => {
        links.classList.toggle('active');
    });

    links.querySelectorAll('.nav-link').forEach(link => {
        link.addEventListener('click', () => {
            links.classList.remove('active');
        });
    });
}

function showToast(mensagem, tipo = 'success') {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${tipo}`;

    const icons = {
        success: 'check_circle',
        error: 'error',
        warning: 'warning',
        info: 'info'
    };

    toast.innerHTML = `
        <span class="material-symbols-outlined" style="font-size: 20px;">${icons[tipo] || 'info'}</span>
        <div style="flex: 1;">${escapeHtml(mensagem)}</div>
    `;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 3800);
}

// ==============================================================================
// CONFETES EM CANVAS PURO (PALETA OFICIAL IEL + OURO)
// ==============================================================================
function dispararConfetesIEL() {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:3000;';
    document.body.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const cores = ['#009E8C', '#4FD8C4', '#164194', '#38B6F0', '#FCBB00', '#FFFFFF'];
    const particulas = [];

    for (let i = 0; i < 130; i++) {
        const fromLeft = i % 2 === 0;
        particulas.push({
            x: fromLeft ? canvas.width * 0.25 : canvas.width * 0.75,
            y: canvas.height * 0.45,
            w: Math.random() * 9 + 5,
            h: Math.random() * 6 + 4,
            vx: (Math.random() - 0.5) * 18,
            vy: (Math.random() - 0.85) * 19,
            cor: cores[Math.floor(Math.random() * cores.length)],
            rotacao: Math.random() * 360,
            vRot: (Math.random() - 0.5) * 12,
            opacidade: 1
        });
    }

    let frames = 0;
    function animar() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        frames++;

        particulas.forEach(p => {
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.36;
            p.vx *= 0.992;
            p.rotacao += p.vRot;
            if (frames > 65) p.opacidade -= 0.018;

            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate((p.rotacao * Math.PI) / 180);
            ctx.globalAlpha = Math.max(0, p.opacidade);
            ctx.fillStyle = p.cor;
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
            ctx.restore();
        });

        if (frames < 130) {
            requestAnimationFrame(animar);
        } else {
            canvas.remove();
        }
    }
    requestAnimationFrame(animar);
}

// ==============================================================================
// UTILITÁRIOS
// ==============================================================================
function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
