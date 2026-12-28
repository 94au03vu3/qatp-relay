// ==UserScript==
// @name         QA 切片接力器
// @namespace    http://tampermonkey.net/
// @version      1.0.0.4
// @description  DeepSeek 與 Xiaomi MiMo 雙站省記憶體惰性切片與多檔接力送審工具
// @match        https://chat.deepseek.com/*
// @match        https://mimo.mi.com/*
// @match        https://aistudio.xiaomimimo.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @run-at       document-idle
// ==/UserScript==


(function () {
    'use strict';


    // ==================== 常數與預設設定 ====================
    const SCRIPT_VERSION = '1.0.0.4';
    const ROOT_ID = 'qatp-relay-root';
    const CHUNK_SIZE_BYTES = 262144; // 256 KB
    const QA_PREFIX_HARD_CAP_BYTES = 262144; // 256 KB
    const PREFIX_LINE_PEEK_BYTES = 512;
    const UPLOAD_PILL_TIMEOUT_MS = 10000;
    const SEND_BTN_READY_TIMEOUT_MS = 3000;
    const LOCK1_START_TIMEOUT_MS = 10000;
    const NORMAL_SETTLE_DELAY_MS = 300;
    const PREFIX_SETTLE_DELAY_MS = 700;
    const INTER_PACKET_DELAY_MS = 800;
    const POLL_INTERVAL_MS = 220;
    const SOFT_EXTEND_STEP_MS = 30000;


    const STORAGE_KEYS = {
        CONFIG: 'qatp_relay_config_v1',
        POS: 'qatp_relay_pos_v1',
        COLLAPSED: 'qatp_relay_collapsed_v1',
    };


    const EXCLUDE_SELECTORS = [
        '#qatp-relay-root',
        '[id^="qatp-relay-"]',
        '#ai-universal-copy-container',
        '#ai-copy-floating-orb',
    ];
    const EXCLUDE_COMBINED = EXCLUDE_SELECTORS.join(', ');


    const PART_NUM_RE = /(?:part|chunk)[-_]?(\d+)/i;
    const MIMO_THINK_DONE_RE = /共用时/;
    const MIMO_SESSION_HASH_RE = /^#\/(?:chat|c)\/[a-zA-Z0-9_-]{6,}/;
    const MIMO_UNHYDRATED_RE = /登录/;
    const MIMO_SEND_ICON_TOKEN = 'M.244 7.921';
    const MIMO_STOP_LABEL_RE = /停止|stop|cancel|abort/i;
    const MIMO_SEND_LABEL_RE = /发送|send/i;
    const MIMO_STOPPED_TEXT_RE = /已停止/;
    const MIMO_STOPPED_BODY_RE = /已停止本次回答/;
    const QA_PREFIX_START_RE = /^[ \t]*#{1,4}[ \t]*【?[ \t]*QA[ \t]*獨立覆核任務前綴[^\r\n]*/im;
    const QA_PREFIX_END_RE = /^[ \t]*#{1,4}[ \t]*【?[ \t]*貳(?:[、]|[^\S\r\n])+QA[^\S\r\n]*測試驗證任務書[^\r\n]*/im;
    const USERSCRIPT_GUARD_TOKEN = '// ==UserScript==';


    const DEFAULT_CONFIG = Object.freeze({
        autoSliceEnabled: true,
        linesPerChunk: 1000,
        largeFileWarnMB: 10,
        pauseBeforeFinal: true,
        firstPrompt: '我會將幾個檔案分別給你，因為平台有單次收取上限的限制，收到後無需多餘思考，告訴我你收到了即可，直至收齊之後，在你那裡重組成完整文件。並請你依照內容做QATPlist',
        middlePromptDeepSeek: '',
        middlePromptMimo: '{i}',
        finalPrompt: '請依照QATP，給予最終結論',
        extractQaPrefixEnabled: true,
        qaPrefixTarget: 'final',
        qaPrefixWarnKB: 40,
        qaPrefixSplitKB: 30,
    });


    const STATUS_META = {
        idle: { icon: '⏳', label: '待命' },
        sending: { icon: '🚀', label: '注入／送出中' },
        waiting: { icon: '👀', label: '等待 AI 回覆' },
        done: { icon: '✅', label: '已完成' },
        warning: { icon: '⚠️', label: '逾時／錯誤／待確認' },
    };


    const STATE = {
        IDLE: 'IDLE',
        RUNNING: 'RUNNING',
        WAITING_AI: 'WAITING_AI',
        PAUSED: 'PAUSED',
    };


    // ==================== 儲存層（GM_* 降級 localStorage） ====================
    let gmFallbackWarned = false;


    function warnFallbackOnce(err) {
        if (gmFallbackWarned) return;
        gmFallbackWarned = true;
        console.warn('[QA 切片接力器] GM_getValue/GM_setValue 不可用，已降級使用 localStorage：', err);
    }


    function storageGet(key, fallback) {
        try {
            if (typeof GM_getValue === 'function') {
                const val = GM_getValue(key, undefined);
                return val === undefined ? fallback : val;
            }
            warnFallbackOnce('GM_getValue 未定義');
        } catch (err) {
            warnFallbackOnce(err);
        }
        try {
            const raw = window.localStorage.getItem(key);
            if (raw === null) return fallback;
            return JSON.parse(raw);
        } catch (_err) {
            return fallback;
        }
    }


    function storageSet(key, value) {
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(key, value);
                return;
            }
            warnFallbackOnce('GM_setValue 未定義');
        } catch (err) {
            warnFallbackOnce(err);
        }
        try {
            window.localStorage.setItem(key, JSON.stringify(value));
        } catch (err) {
            console.warn('[QA 切片接力器] localStorage 寫入失敗：', err);
        }
    }


    function sanitizeConfig(raw) {
        let obj = raw;
        if (typeof obj === 'string') {
            try {
                obj = JSON.parse(obj);
            } catch (_err) {
                obj = {};
            }
        }
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
            obj = {};
        }


        const parsedLines = Number(obj.linesPerChunk);
        const validLines =
            Number.isInteger(parsedLines) && parsedLines >= 1
                ? parsedLines
                : DEFAULT_CONFIG.linesPerChunk;


        const parsedWarnMB = Number(obj.largeFileWarnMB);
        const validWarnMB =
            Number.isFinite(parsedWarnMB) && parsedWarnMB > 0
                ? parsedWarnMB
                : DEFAULT_CONFIG.largeFileWarnMB;


        const parsedPrefixWarnKB = Number(obj.qaPrefixWarnKB);
        const validPrefixWarnKB =
            Number.isFinite(parsedPrefixWarnKB) && parsedPrefixWarnKB > 0
                ? parsedPrefixWarnKB
                : DEFAULT_CONFIG.qaPrefixWarnKB;


        const parsedPrefixSplitKB = Number(obj.qaPrefixSplitKB);
        const validPrefixSplitKB =
            Number.isFinite(parsedPrefixSplitKB) && parsedPrefixSplitKB > 0
                ? parsedPrefixSplitKB
                : DEFAULT_CONFIG.qaPrefixSplitKB;


        const validPrefixTarget =
            obj.qaPrefixTarget === 'final' || obj.qaPrefixTarget === 'first'
                ? obj.qaPrefixTarget
                : DEFAULT_CONFIG.qaPrefixTarget;


        return {
            autoSliceEnabled:
                typeof obj.autoSliceEnabled === 'boolean'
                    ? obj.autoSliceEnabled
                    : DEFAULT_CONFIG.autoSliceEnabled,
            linesPerChunk: validLines,
            largeFileWarnMB: validWarnMB,
            pauseBeforeFinal:
                typeof obj.pauseBeforeFinal === 'boolean'
                    ? obj.pauseBeforeFinal
                    : DEFAULT_CONFIG.pauseBeforeFinal,
            firstPrompt:
                typeof obj.firstPrompt === 'string'
                    ? obj.firstPrompt
                    : DEFAULT_CONFIG.firstPrompt,
            middlePromptDeepSeek:
                typeof obj.middlePromptDeepSeek === 'string'
                    ? obj.middlePromptDeepSeek
                    : DEFAULT_CONFIG.middlePromptDeepSeek,
            middlePromptMimo:
                typeof obj.middlePromptMimo === 'string'
                    ? obj.middlePromptMimo
                    : DEFAULT_CONFIG.middlePromptMimo,
            finalPrompt:
                typeof obj.finalPrompt === 'string'
                    ? obj.finalPrompt
                    : DEFAULT_CONFIG.finalPrompt,
            extractQaPrefixEnabled:
                typeof obj.extractQaPrefixEnabled === 'boolean'
                    ? obj.extractQaPrefixEnabled
                    : DEFAULT_CONFIG.extractQaPrefixEnabled,
            qaPrefixTarget: validPrefixTarget,
            qaPrefixWarnKB: validPrefixWarnKB,
            qaPrefixSplitKB: validPrefixSplitKB,
        };
    }


    function loadConfig() {
        return sanitizeConfig(storageGet(STORAGE_KEYS.CONFIG, null));
    }


    function saveConfig(cfg) {
        const clean = sanitizeConfig(cfg);
        storageSet(STORAGE_KEYS.CONFIG, clean);
        return clean;
    }


    function loadCollapsed() {
        const raw = storageGet(STORAGE_KEYS.COLLAPSED, false);
        return typeof raw === 'boolean' ? raw : false;
    }


    function saveCollapsed(collapsed) {
        storageSet(STORAGE_KEYS.COLLAPSED, Boolean(collapsed));
    }


    function loadPos() {
        const raw = storageGet(STORAGE_KEYS.POS, null);
        let obj = raw;
        if (typeof obj === 'string') {
            try {
                obj = JSON.parse(obj);
            } catch (_err) {
                return null;
            }
        }
        if (!obj || typeof obj !== 'object') return null;
        if (
            typeof obj.left === 'number' && Number.isFinite(obj.left) &&
            typeof obj.top === 'number' && Number.isFinite(obj.top)
        ) {
            return { left: obj.left, top: obj.top };
        }
        if (
            typeof obj.right === 'number' && Number.isFinite(obj.right) &&
            typeof obj.top === 'number' && Number.isFinite(obj.top)
        ) {
            return { right: obj.right, top: obj.top };
        }
        return null;
    }


    function savePos(pos) {
        storageSet(STORAGE_KEYS.POS, pos);
    }


    // ==================== 通用工具函式 ====================
    function isExcludedElement(el) {
        if (!el || typeof el.closest !== 'function') return true;
        return Boolean(el.closest(EXCLUDE_COMBINED));
    }


    function createEl(tag, attrs, text) {
        const el = document.createElement(tag);
        if (attrs && typeof attrs === 'object') {
            const keys = Object.keys(attrs);
            for (let i = 0; i < keys.length; i += 1) {
                const k = keys[i];
                const v = attrs[k];
                if (v === undefined || v === null || v === false) continue;
                if (k === 'className') {
                    el.className = String(v);
                } else if (k === 'style' && typeof v === 'object') {
                    const sk = Object.keys(v);
                    for (let j = 0; j < sk.length; j += 1) {
                        el.style[sk[j]] = v[sk[j]];
                    }
                } else if (v === true) {
                    el.setAttribute(k, '');
                } else {
                    el.setAttribute(k, String(v));
                }
            }
        }
        if (text !== undefined && text !== null) {
            el.textContent = String(text);
        }
        return el;
    }


    function clearChildren(el) {
        while (el.firstChild) {
            el.removeChild(el.firstChild);
        }
    }


    function formatBytes(bytes) {
        if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    }


    function getUtf8ByteLength(str) {
        if (!str) return 0;
        if (typeof TextEncoder === 'function') {
            return new TextEncoder().encode(str).length;
        }
        return str.length;
    }


    function normalizeNewlinesForCompare(s) {
        return String(s || '').replace(/\r\n?/g, '\n');
    }


    function isFenceToggleLine(lineSlice) {
        let idx = 0;
        while (idx < lineSlice.length && (lineSlice[idx] === ' ' || lineSlice[idx] === '\t')) {
            idx += 1;
        }
        return lineSlice.slice(idx, idx + 3) === '```';
    }


    function splitPrefixIntoTwoParts(text) {
        if (!text || text.length < 2) return [text];
        const len = text.length;
        const mid = Math.floor(len / 2);


        let firstNonWsIdx = -1;
        let lastNonWsIdx = -1;
        for (let i = 0; i < len; i += 1) {
            const c = text.charCodeAt(i);
            const isWs = c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0x0c || c === 0x0b;
            if (!isWs) {
                if (firstNonWsIdx === -1) firstNonWsIdx = i;
                lastNonWsIdx = i;
            }
        }
        if (firstNonWsIdx === -1 || firstNonWsIdx >= lastNonWsIdx) {
            return [text];
        }


        const w25 = 0.25 * len;
        const w75 = 0.75 * len;
        const w15 = 0.15 * len;
        const w85 = 0.85 * len;


        let bestTier1 = -1;
        let bestTier1Dist = Infinity;
        let bestTier2 = -1;
        let bestTier2Dist = Infinity;
        let bestTier3 = -1;
        let bestTier3Dist = Infinity;
        let bestTier4 = -1;
        let bestTier4Dist = Infinity;


        let lineStart = 0;
        let inFence = false;


        for (let i = 0; i < len; i += 1) {
            if (text.charCodeAt(i) === 0x0a) {
                const lineEnd = i + 1;
                const lineContentEnd = i > lineStart && text.charCodeAt(i - 1) === 0x0d ? i - 1 : i;
                if (isFenceToggleLine(text.slice(lineStart, lineContentEnd))) {
                    inFence = !inFence;
                }


                const splitIdx = lineEnd;
                if (splitIdx > firstNonWsIdx && splitIdx <= lastNonWsIdx) {
                    const dist = Math.abs(splitIdx - mid);
                    const isBlankPara =
                        lineStart > 0 &&
                        text.charCodeAt(lineStart - 1) === 0x0a &&
                        lineContentEnd === lineStart;


                    if (!inFence) {
                        if (isBlankPara && splitIdx >= w25 && splitIdx <= w75 && dist < bestTier1Dist) {
                            bestTier1 = splitIdx;
                            bestTier1Dist = dist;
                        }
                        if (splitIdx >= w25 && splitIdx <= w75 && dist < bestTier2Dist) {
                            bestTier2 = splitIdx;
                            bestTier2Dist = dist;
                        }
                        if (splitIdx >= w15 && splitIdx <= w85 && dist < bestTier3Dist) {
                            bestTier3 = splitIdx;
                            bestTier3Dist = dist;
                        }
                    }
                    if (dist < bestTier4Dist) {
                        bestTier4 = splitIdx;
                        bestTier4Dist = dist;
                    }
                }
                lineStart = lineEnd;
            }
        }


        let chosen = -1;
        if (bestTier1 !== -1) chosen = bestTier1;
        else if (bestTier2 !== -1) chosen = bestTier2;
        else if (bestTier3 !== -1) chosen = bestTier3;
        else if (bestTier4 !== -1) chosen = bestTier4;
        else {
            chosen = mid;
            if (chosen > 0 && chosen < len) {
                const prevCode = text.charCodeAt(chosen - 1);
                if (prevCode >= 0xd800 && prevCode <= 0xdbff) {
                    if (chosen + 1 < len) chosen += 1;
                    else chosen -= 1;
                }
            }
        }


        if (chosen <= 0 || chosen >= len) return [text];
        const part1 = text.slice(0, chosen);
        const part2 = text.slice(chosen);
        if (part1.trim().length === 0 || part2.trim().length === 0) {
            return [text];
        }
        return [part1, part2];
    }


    function splitFileName(fileName) {
        const dotIdx = fileName.lastIndexOf('.');
        if (dotIdx > 0 && dotIdx < fileName.length - 1) {
            return {
                nameNoExt: fileName.slice(0, dotIdx),
                ext: fileName.slice(dotIdx + 1),
            };
        }
        return { nameNoExt: fileName, ext: '' };
    }


    function buildPartFileName(originalName, partIndex1Based, totalParts) {
        const parts = splitFileName(originalName);
        const padWidth = totalParts < 100 ? 2 : 3;
        const idxStr = String(partIndex1Based).padStart(padWidth, '0');
        if (parts.ext) {
            return parts.nameNoExt + '_part' + idxStr + '.' + parts.ext;
        }
        return parts.nameNoExt + '_part' + idxStr;
    }


    function replaceTemplateVars(template, i, total) {
        return String(template)
            .split('{i}').join(String(i))
            .split('{total}').join(String(total));
    }


    function countSubstring(haystack, needle) {
        if (!haystack || !needle) return 0;
        let count = 0;
        let pos = 0;
        while (true) {
            const idx = haystack.indexOf(needle, pos);
            if (idx === -1) break;
            count += 1;
            pos = idx + needle.length;
        }
        return count;
    }


    function dedupeOutermost(nodes) {
        const set = new Set(nodes);
        const result = [];
        for (let i = 0; i < nodes.length; i += 1) {
            const node = nodes[i];
            let p = node.parentElement;
            let hasMatchedAncestor = false;
            while (p) {
                if (set.has(p)) {
                    hasMatchedAncestor = true;
                    break;
                }
                p = p.parentElement;
            }
            if (!hasMatchedAncestor) {
                result.push(node);
            }
        }
        return result;
    }


    function hasNewAiBubble(curBubbles, prevAiCount, prevBubbleSet, prevLastBubble) {
        if (!curBubbles || curBubbles.length === 0) return false;
        if (curBubbles.length > prevAiCount) return true;
        const latest = curBubbles[curBubbles.length - 1];
        if (latest !== prevLastBubble && !prevBubbleSet.has(latest)) return true;
        return false;
    }


    function findIsolatedTurnContainer(bubble, allBubbles, maxLevels) {
        const others = new Set();
        for (let i = 0; i < allBubbles.length; i += 1) {
            if (allBubbles[i] !== bubble) others.add(allBubbles[i]);
        }
        let best = bubble.parentElement || bubble;
        let cur = bubble.parentElement;
        let depth = 0;
        while (cur && cur !== document.body && depth < maxLevels) {
            let containsOther = false;
            for (const other of others) {
                if (cur.contains(other)) {
                    containsOther = true;
                    break;
                }
            }
            if (containsOther) break;
            best = cur;
            cur = cur.parentElement;
            depth += 1;
        }
        return best;
    }


    function findDeepSeekTurnContainer(bubble, allBubbles) {
        const candidate = bubble.closest('.ds-virtual-list-visible-items > div');
        if (
            candidate &&
            !isExcludedElement(candidate) &&
            candidate.querySelectorAll('.ds-message').length <= 1
        ) {
            return candidate;
        }
        return findIsolatedTurnContainer(bubble, allBubbles, 6);
    }


    function findMimoTurnContainer(bubble, allBubbles) {
        // 零矩形鐵律：嚴禁對氣泡或回合容器呼叫 getClientRects / offsetParent / 寬高檢查
        const others = new Set();
        for (let i = 0; i < allBubbles.length; i += 1) {
            if (allBubbles[i] !== bubble) others.add(allBubbles[i]);
        }
        let best = bubble.parentElement || bubble;
        let cur = bubble.parentElement;
        let depth = 0;
        while (cur && cur !== document.body && depth < 8) {
            if (isExcludedElement(cur)) break;
            if (
                cur.matches('.flex.w-full.flex-row-reverse, [class*="bg-mimo-bg-message"]') ||
                cur.querySelector('.flex.w-full.flex-row-reverse, [class*="bg-mimo-bg-message"]')
            ) {
                break;
            }
            let containsOther = false;
            for (const other of others) {
                if (cur.contains(other)) {
                    containsOther = true;
                    break;
                }
            }
            if (containsOther) break;
            best = cur;
            cur = cur.parentElement;
            depth += 1;
        }
        return best;
    }


    function queryMimoInTurn(turnContainer, selector) {
        if (!turnContainer) return null;
        const list = turnContainer.querySelectorAll(selector);
        for (let i = 0; i < list.length; i += 1) {
            const el = list[i];
            if (isExcludedElement(el)) continue;
            if (el.closest('.flex.w-full.flex-row-reverse')) continue;
            if (el.closest('[class*="bg-mimo-bg-message"]')) continue;
            return el;
        }
        return null;
    }


    function setNativeTextareaValue(textarea, value) {
        const desc = Object.getOwnPropertyDescriptor(
            window.HTMLTextAreaElement.prototype,
            'value'
        );
        if (desc && typeof desc.set === 'function') {
            desc.set.call(textarea, value);
        } else {
            textarea.value = value;
        }
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }


    function compareNaturalFiles(a, b) {
        const ma = PART_NUM_RE.exec(a.name);
        const mb = PART_NUM_RE.exec(b.name);
        if (ma && mb) {
            const na = parseInt(ma[1], 10);
            const nb = parseInt(mb[1], 10);
            if (na !== nb) return na - nb;
        }
        return a.name.localeCompare(b.name, undefined, {
            numeric: true,
            sensitivity: 'base',
        });
    }


    function getComposerContainer(textarea, sendBtn, fileInput) {
        if (!textarea) return document.body;
        let cur = textarea.parentElement;
        let best = cur || document.body;
        let depth = 0;
        while (cur && cur !== document.body && depth < 8) {
            if (isExcludedElement(cur)) break;
            const hasSend = sendBtn ? cur.contains(sendBtn) : false;
            const hasFile = fileInput ? cur.contains(fileInput) : false;
            best = cur;
            if (hasSend && hasFile) return cur;
            if (hasSend && !fileInput) return cur;
            cur = cur.parentElement;
            depth += 1;
        }
        return best;
    }


    function pickBestSiteElement(selector, preferredContainer) {
        const list = document.querySelectorAll(selector);
        let fallback = null;
        for (let i = 0; i < list.length; i += 1) {
            const el = list[i];
            if (isExcludedElement(el)) continue;
            if (preferredContainer && preferredContainer.contains(el)) {
                return el;
            }
            if (!fallback) fallback = el;
        }
        return fallback;
    }


    function findSiteFileInput(textarea) {
        const list = document.querySelectorAll('input[type="file"]');
        const candidates = [];
        for (let i = 0; i < list.length; i += 1) {
            const el = list[i];
            if (isExcludedElement(el)) continue;
            candidates.push(el);
        }
        if (candidates.length === 0) return null;
        if (candidates.length === 1 || !textarea) return candidates[0];


        let cur = textarea.parentElement;
        let depth = 0;
        while (cur && cur !== document.body && depth < 8) {
            for (let i = 0; i < candidates.length; i += 1) {
                if (cur.contains(candidates[i])) return candidates[i];
            }
            cur = cur.parentElement;
            depth += 1;
        }
        return candidates[0];
    }


    function findSiteTextarea() {
        const list = document.querySelectorAll('textarea');
        for (let i = 0; i < list.length; i += 1) {
            const el = list[i];
            if (isExcludedElement(el)) continue;
            return el;
        }
        return null;
    }


    function hasSvgPathToken(el, token) {
        if (!el) return false;
        const paths = el.querySelectorAll('svg path');
        for (let i = 0; i < paths.length; i += 1) {
            const d = paths[i].getAttribute('d') || '';
            if (d.indexOf(token) !== -1) return true;
        }
        return false;
    }


    // ==================== 站點適配層 ====================
    function detectAdapter() {
        const host = location.hostname;


        if (host === 'chat.deepseek.com') {
            return {
                id: 'deepseek',
                label: 'DeepSeek',
                lock1TimeoutMs: 10000,
                watchdogMs: 120000,
                watchdogHardCapMs: 360000,
                silenceMs: 2000,
                requiresNonEmptyPrompt: false,
                getTextarea: findSiteTextarea,
                getFileInput: function (ta) {
                    return findSiteFileInput(ta);
                },
                getSendButton: function (ta) {
                    const container = ta ? getComposerContainer(ta, null, null) : null;
                    return pickBestSiteElement(
                        'div[role="button"].ds-button--primary.ds-button--filled',
                        container
                    );
                },
                isSendButtonReady: function (btn) {
                    if (!btn) return false;
                    if (btn.getAttribute('aria-disabled') === 'true') return false;
                    if (btn.hasAttribute('disabled')) return false;
                    if (btn.classList.contains('ds-button--disabled')) return false;
                    const cls = typeof btn.className === 'string' ? btn.className : '';
                    if (/disabled/i.test(cls)) return false;
                    return hasSvgPathToken(btn, 'M8.3125');
                },
                isGenerating: function (btn) {
                    if (!btn) return false;
                    return !hasSvgPathToken(btn, 'M8.3125');
                },
                getStartSignalCount: function () {
                    return 0;
                },
                getAiBubbles: function () {
                    const raw = document.querySelectorAll(
                        '.ds-markdown, .ds-assistant-message-main-content'
                    );
                    const filtered = [];
                    for (let i = 0; i < raw.length; i += 1) {
                        const node = raw[i];
                        if (isExcludedElement(node)) continue;
                        if (node.closest('.ds-greeting')) continue;
                        filtered.push(node);
                    }
                    return dedupeOutermost(filtered);
                },
                getBubbleText: function (bubble) {
                    return bubble ? (bubble.textContent || '') : '';
                },
                getBubbleActivitySig: function (bubble, allBubbles) {
                    if (!bubble) return '';
                    const turnContainer = findDeepSeekTurnContainer(bubble, allBubbles);
                    const turnLen = turnContainer ? (turnContainer.textContent || '').length : 0;
                    return String(turnLen) + ':' + String(this.getBubbleText(bubble).length);
                },
                checkBubbleAborted: function () {
                    return '';
                },
                getBubbleCompleteDiag: function (bubble, allBubbles, _silenceElapsedMs) {
                    if (!bubble) return 'bubble=none';
                    const turnContainer = findDeepSeekTurnContainer(bubble, allBubbles);
                    const actionBtns = turnContainer.querySelectorAll(
                        'div[role="button"].ds-button--iconLabelTertiary, div[role="button"].ds-button--borderlessNeutral'
                    );
                    let validActCount = 0;
                    for (let i = 0; i < actionBtns.length; i += 1) {
                        const btn = actionBtns[i];
                        if (!btn.closest('.ds-greeting') && !isExcludedElement(btn)) {
                            validActCount += 1;
                        }
                    }
                    const ta = findSiteTextarea();
                    const sendBtn = this.getSendButton(ta);
                    const arrowRestored = sendBtn ? hasSvgPathToken(sendBtn, 'M8.3125') : false;
                    return 'act=' + validActCount + ',arrow=' + arrowRestored;
                },
                checkBubbleComplete: function (bubble, allBubbles, silenceElapsedMs) {
                    if (!bubble) return false;
                    const turnContainer = findDeepSeekTurnContainer(bubble, allBubbles);


                    const actionBtns = turnContainer.querySelectorAll(
                        'div[role="button"].ds-button--iconLabelTertiary, div[role="button"].ds-button--borderlessNeutral'
                    );
                    let hasValidActionBtn = false;
                    for (let i = 0; i < actionBtns.length; i += 1) {
                        const btn = actionBtns[i];
                        if (!btn.closest('.ds-greeting') && !isExcludedElement(btn)) {
                            hasValidActionBtn = true;
                            break;
                        }
                    }
                    if (!hasValidActionBtn) {
                        return false;
                    }
                    const ta = findSiteTextarea();
                    const sendBtn = this.getSendButton(ta);
                    const arrowRestored = sendBtn ? hasSvgPathToken(sendBtn, 'M8.3125') : false;
                    return arrowRestored || silenceElapsedMs >= this.silenceMs;
                },
            };
        }


        if (host === 'mimo.mi.com' || host === 'aistudio.xiaomimimo.com') {
            return {
                id: 'mimo',
                label: 'MiMo',
                lock1TimeoutMs: 25000,
                watchdogMs: 180000,
                watchdogHardCapMs: 180000,
                silenceMs: 3000,
                requiresNonEmptyPrompt: true,
                getTextarea: findSiteTextarea,
                getFileInput: function (ta) {
                    return findSiteFileInput(ta);
                },
                getSendButton: function (ta) {
                    const container = ta ? getComposerContainer(ta, null, null) : null;
                    return pickBestSiteElement(
                        'button[data-track-id="home_send_btn"]',
                        container
                    );
                },
                isSendButtonReady: function (btn) {
                    if (!btn) return false;
                    if (btn.disabled) return false;
                    if (btn.getAttribute('aria-disabled') === 'true') return false;
                    const aria = (btn.getAttribute('aria-label') || '').trim();
                    if (MIMO_STOP_LABEL_RE.test(aria) || btn.querySelector('svg rect')) {
                        return false;
                    }
                    return hasSvgPathToken(btn, MIMO_SEND_ICON_TOKEN) || MIMO_SEND_LABEL_RE.test(aria);
                },
                isGenerating: function (btn) {
                    if (!btn) return false;
                    const aria = (btn.getAttribute('aria-label') || '').trim();
                    if (btn.querySelector('svg rect')) return true;
                    if (aria && MIMO_STOP_LABEL_RE.test(aria)) return true;
                    if (
                        aria &&
                        !MIMO_SEND_LABEL_RE.test(aria) &&
                        !hasSvgPathToken(btn, MIMO_SEND_ICON_TOKEN)
                    ) {
                        return true;
                    }
                    return false;
                },
                getStartSignalCount: function () {
                    const list = document.querySelectorAll('[data-track-id="chat_react_status_toggle"]');
                    let count = 0;
                    for (let i = 0; i < list.length; i += 1) {
                        const el = list[i];
                        if (isExcludedElement(el)) continue;
                        if (el.closest('.flex.w-full.flex-row-reverse')) continue;
                        if (el.closest('[class*="bg-mimo-bg-message"]')) continue;
                        count += 1;
                    }
                    return count;
                },
                getAiBubbles: function () {
                    // 零矩形鐵律：嚴禁對 .markdown-blocks 呼叫 getClientRects / offsetParent / 寬高檢查
                    const raw = document.querySelectorAll('.flex.w-full.flex-row .markdown-blocks');
                    const filtered = [];
                    for (let i = 0; i < raw.length; i += 1) {
                        const node = raw[i];
                        if (isExcludedElement(node)) continue;
                        if (node.closest('.flex.w-full.flex-row-reverse')) continue;
                        if (node.closest('[class*="bg-mimo-bg-message"]')) continue;
                        filtered.push(node);
                    }
                    return dedupeOutermost(filtered);
                },
                getBubbleText: function (bubble) {
                    if (!bubble) return '';
                    const prose = bubble.querySelector('.markdown-prose');
                    return (prose ? prose.textContent : bubble.textContent) || '';
                },
                getBubbleActivitySig: function (bubble, allBubbles) {
                    if (!bubble) return '';
                    const turnContainer = findMimoTurnContainer(bubble, allBubbles);
                    return String(turnContainer ? (turnContainer.textContent || '').length : 0);
                },
                checkBubbleAborted: function (bubble, allBubbles) {
                    if (!bubble) return '';
                    const turnContainer = findMimoTurnContainer(bubble, allBubbles);
                    const thinkToggle = queryMimoInTurn(
                        turnContainer,
                        '[data-track-id="chat_react_status_toggle"]'
                    );
                    if (thinkToggle) {
                        const thinkText = (thinkToggle.textContent || '').trim();
                        if (MIMO_STOPPED_TEXT_RE.test(thinkText)) {
                            return '思考條顯示：' + thinkText.slice(0, 24);
                        }
                    }


                    if (turnContainer) {
                        const walker = document.createTreeWalker(
                            turnContainer,
                            NodeFilter.SHOW_TEXT,
                            {
                                acceptNode: function (node) {
                                    const parent = node.parentElement;
                                    if (!parent) return NodeFilter.FILTER_REJECT;
                                    if (isExcludedElement(parent)) return NodeFilter.FILTER_REJECT;
                                    if (
                                        parent.closest(
                                            '.markdown-prose, pre, code, .flex.w-full.flex-row-reverse, [class*="bg-mimo-bg-message"]'
                                        )
                                    ) {
                                        return NodeFilter.FILTER_REJECT;
                                    }
                                    return NodeFilter.FILTER_ACCEPT;
                                },
                            }
                        );
                        let tNode = walker.nextNode();
                        while (tNode) {
                            const txt = tNode.nodeValue || '';
                            if (MIMO_STOPPED_BODY_RE.test(txt)) {
                                return '系統提示：已停止本次回答';
                            }
                            tNode = walker.nextNode();
                        }
                    }
                    return '';
                },
                getBubbleCompleteDiag: function (bubble, allBubbles, _silenceElapsedMs) {
                    if (!bubble) return 'bubble=none';
                    const turnContainer = findMimoTurnContainer(bubble, allBubbles);
                    const thinkToggle = queryMimoInTurn(
                        turnContainer,
                        '[data-track-id="chat_react_status_toggle"]'
                    );
                    let thinkState = 'none';
                    if (thinkToggle) {
                        const thinkText = thinkToggle.textContent || '';
                        if (MIMO_STOPPED_TEXT_RE.test(thinkText)) thinkState = 'stopped';
                        else if (MIMO_THINK_DONE_RE.test(thinkText)) thinkState = 'done';
                        else thinkState = 'pending';
                    }
                    const copyBtn = queryMimoInTurn(
                        turnContainer,
                        'button[data-track-id="msg_copy_btn"]'
                    );
                    const ta = findSiteTextarea();
                    const sendBtn = this.getSendButton(ta);
                    const sendReady = Boolean(sendBtn && this.isSendButtonReady(sendBtn));
                    return (
                        'think=' +
                        thinkState +
                        ',copy=' +
                        Boolean(copyBtn) +
                        ',sendReady=' +
                        sendReady
                    );
                },
                checkBubbleComplete: function (bubble, allBubbles, silenceElapsedMs) {
                    if (!bubble) return false;
                    const turnContainer = findMimoTurnContainer(bubble, allBubbles);


                    // 思考錨點：有則須完成（含「共用时」）；無則直接略過（防短回覆卡死 180s）
                    const thinkToggle = queryMimoInTurn(
                        turnContainer,
                        '[data-track-id="chat_react_status_toggle"]'
                    );
                    if (thinkToggle) {
                        const thinkText = thinkToggle.textContent || '';
                        if (!MIMO_THINK_DONE_RE.test(thinkText)) {
                            return false;
                        }
                    }


                    const copyBtn = queryMimoInTurn(
                        turnContainer,
                        'button[data-track-id="msg_copy_btn"]'
                    );
                    const textLen = this.getBubbleText(bubble).trim().length;
                    const ta = findSiteTextarea();
                    const sendBtn = this.getSendButton(ta);
                    const sendRestored = Boolean(sendBtn && this.isSendButtonReady(sendBtn));
                    const hasCompletionAnchor = Boolean(copyBtn) || (textLen > 0 && sendRestored);


                    return hasCompletionAnchor && silenceElapsedMs >= this.silenceMs;
                },
            };
        }


        return null;
    }


    // ==================== 膠囊出現判定（絕不檢查 input.files.length） ====================
    function collectScopeTextAndPillStats(targetFileName, composerContainer) {
        const parts = splitFileName(targetFileName);
        const partTokenMatch = /(?:_part\d+)/i.exec(parts.nameNoExt);
        const partToken = partTokenMatch ? partTokenMatch[0].toLowerCase() : '';
        const extToken = parts.ext ? ('.' + parts.ext.toLowerCase()) : '';
        const prefixToken =
            parts.nameNoExt.length >= 6
                ? parts.nameNoExt.slice(0, Math.min(10, parts.nameNoExt.length)).toLowerCase()
                : '';


        let exactTextCount = 0;
        let attrOrChipMatches = 0;


        // 計算非歷史區（或輸入區外框）可見文字出現次數
        const textScope = composerContainer || document.body;
        if (textScope && !isExcludedElement(textScope)) {
            const walker = document.createTreeWalker(
                textScope,
                NodeFilter.SHOW_TEXT,
                {
                    acceptNode: function (node) {
                        const parent = node.parentElement;
                        if (!parent) return NodeFilter.FILTER_REJECT;
                        if (parent.tagName === 'TEXTAREA' || parent.tagName === 'INPUT') {
                            return NodeFilter.FILTER_REJECT;
                        }
                        if (isExcludedElement(parent)) return NodeFilter.FILTER_REJECT;
                        return NodeFilter.FILTER_ACCEPT;
                    },
                }
            );
            let tNode = walker.nextNode();
            while (tNode) {
                const txt = tNode.nodeValue || '';
                if (txt.indexOf(targetFileName) !== -1) {
                    exactTextCount += countSubstring(txt, targetFileName);
                }
                tNode = walker.nextNode();
            }


            // 檢查 title / aria-label / 截斷特徵膠囊
            const els = textScope.querySelectorAll('*');
            for (let i = 0; i < els.length; i += 1) {
                const el = els[i];
                if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') continue;
                if (isExcludedElement(el)) continue;


                const title = (el.getAttribute('title') || '').trim();
                const aria = (el.getAttribute('aria-label') || '').trim();
                if (title && (title.indexOf(targetFileName) !== -1 || (partToken && title.toLowerCase().indexOf(partToken) !== -1))) {
                    attrOrChipMatches += 1;
                    continue;
                }
                if (aria && (aria.indexOf(targetFileName) !== -1 || (partToken && aria.toLowerCase().indexOf(partToken) !== -1))) {
                    attrOrChipMatches += 1;
                    continue;
                }
                if (el.children.length === 0) {
                    const leafText = (el.textContent || '').trim().toLowerCase();
                    if (!leafText || leafText.length > 260) continue;
                    const matchFull = leafText.indexOf(targetFileName.toLowerCase()) !== -1;
                    const matchPart = Boolean(partToken && leafText.indexOf(partToken) !== -1 && (!extToken || leafText.indexOf(extToken) !== -1));
                    const matchTrunc = Boolean(
                        prefixToken &&
                        extToken &&
                        leafText.indexOf(prefixToken) !== -1 &&
                        leafText.indexOf(extToken) !== -1 &&
                        (leafText.indexOf('…') !== -1 || leafText.indexOf('...') !== -1)
                    );
                    if (matchFull || matchPart || matchTrunc) {
                        attrOrChipMatches += 1;
                    }
                }
            }
        }


        // 若輸入區本身未包到外部附件列，補充掃描整頁（排除歷史 AI／使用者氣泡與面板／複製器）
        let pageExactCount = 0;
        if (document.body) {
            const pWalker = document.createTreeWalker(
                document.body,
                NodeFilter.SHOW_TEXT,
                {
                    acceptNode: function (node) {
                        const parent = node.parentElement;
                        if (!parent) return NodeFilter.FILTER_REJECT;
                        if (parent.tagName === 'TEXTAREA' || parent.tagName === 'INPUT' || parent.tagName === 'SCRIPT' || parent.tagName === 'STYLE') {
                            return NodeFilter.FILTER_REJECT;
                        }
                        if (isExcludedElement(parent)) return NodeFilter.FILTER_REJECT;
                        if (parent.closest('.ds-markdown, .ds-assistant-message-main-content, .markdown-blocks')) {
                            return NodeFilter.FILTER_REJECT;
                        }
                        return NodeFilter.FILTER_ACCEPT;
                    },
                }
            );
            let pn = pWalker.nextNode();
            while (pn) {
                const txt = pn.nodeValue || '';
                if (txt.indexOf(targetFileName) !== -1) {
                    pageExactCount += countSubstring(txt, targetFileName);
                }
                pn = pWalker.nextNode();
            }
        }


        return {
            exactTextCount: exactTextCount,
            attrOrChipMatches: attrOrChipMatches,
            pageExactCount: pageExactCount,
        };
    }


    // ==================== 省記憶體惰性切片引擎（256 KB ArrayBuffer） ====================
    function readChunkAsArrayBuffer(blob) {
        return new Promise(function (resolve, reject) {
            const reader = new FileReader();
            reader.onload = function () {
                resolve(reader.result);
            };
            reader.onerror = function () {
                reject(reader.error || new Error('讀取檔案分塊失敗'));
            };
            reader.readAsArrayBuffer(blob);
        });
    }


    async function detectQaPrefixRange(file, isCancelled) {
        const totalSize = file.size;
        if (totalSize === 0) return { prefixInfo: null, cancelled: false };


        const utf8Decoder = new TextDecoder('utf-8');
        let bomOffset = 0;
        let offset = 0;
        let lineStartByte = 0;
        let inLeadingWs = true;
        let lineCandidate = false;
        let lineEvaluated = false;
        const lineBuf = new Uint8Array(PREFIX_LINE_PEEK_BYTES);
        let lineBufLen = 0;


        let prefixStartFound = false;
        let prefixStart = 0;
        let prefixEndFound = false;
        let prefixEnd = 0;
        let capExceeded = false;


        function evaluateCandidateLine() {
            if (!lineCandidate || lineEvaluated || lineBufLen <= 0) return false;
            lineEvaluated = true;
            const text = utf8Decoder.decode(lineBuf.subarray(0, lineBufLen));
            if (!prefixStartFound) {
                if (QA_PREFIX_START_RE.test(text)) {
                    prefixStart = lineStartByte;
                    prefixStartFound = true;
                }
                return false;
            }
            if (lineStartByte - prefixStart > QA_PREFIX_HARD_CAP_BYTES) {
                capExceeded = true;
                return true;
            }
            if (QA_PREFIX_END_RE.test(text)) {
                prefixEnd = lineStartByte;
                prefixEndFound = true;
                return true;
            }
            return false;
        }


        while (offset < totalSize) {
            if (isCancelled && isCancelled()) {
                return { prefixInfo: null, cancelled: true };
            }
            const endOffset = Math.min(offset + CHUNK_SIZE_BYTES, totalSize);
            let buf = await readChunkAsArrayBuffer(file.slice(offset, endOffset));
            let view = new Uint8Array(buf);
            let scanStart = 0;


            if (
                offset === 0 &&
                view.length >= 3 &&
                view[0] === 0xef &&
                view[1] === 0xbb &&
                view[2] === 0xbf
            ) {
                bomOffset = 3;
                lineStartByte = 3;
                scanStart = 3;
            }


            let stopScan = false;
            for (let i = scanStart; i < view.length; i += 1) {
                const absPos = offset + i;
                const byte = view[i];


                if (byte === 0x0a) {
                    if (evaluateCandidateLine()) {
                        stopScan = true;
                        break;
                    }
                    if (prefixStartFound && absPos - prefixStart > QA_PREFIX_HARD_CAP_BYTES) {
                        capExceeded = true;
                        stopScan = true;
                        break;
                    }
                    lineStartByte = absPos + 1;
                    inLeadingWs = true;
                    lineCandidate = false;
                    lineEvaluated = false;
                    lineBufLen = 0;
                } else if (byte === 0x0d) {
                    if (evaluateCandidateLine()) {
                        stopScan = true;
                        break;
                    }
                    if (prefixStartFound && absPos - prefixStart > QA_PREFIX_HARD_CAP_BYTES) {
                        capExceeded = true;
                        stopScan = true;
                        break;
                    }
                } else if (inLeadingWs) {
                    if (byte !== 0x20 && byte !== 0x09) {
                        inLeadingWs = false;
                        if (byte === 0x23) {
                            lineCandidate = true;
                            lineBuf[0] = byte;
                            lineBufLen = 1;
                        } else if (prefixStartFound && absPos - prefixStart > QA_PREFIX_HARD_CAP_BYTES) {
                            capExceeded = true;
                            stopScan = true;
                            break;
                        }
                    }
                } else if (lineCandidate && !lineEvaluated) {
                    if (lineBufLen < PREFIX_LINE_PEEK_BYTES) {
                        lineBuf[lineBufLen] = byte;
                        lineBufLen += 1;
                    } else {
                        if (evaluateCandidateLine()) {
                            stopScan = true;
                            break;
                        }
                        if (prefixStartFound && absPos - prefixStart > QA_PREFIX_HARD_CAP_BYTES) {
                            capExceeded = true;
                            stopScan = true;
                            break;
                        }
                    }
                } else if (prefixStartFound && absPos - prefixStart > QA_PREFIX_HARD_CAP_BYTES) {
                    capExceeded = true;
                    stopScan = true;
                    break;
                }
            }


            view = null;
            buf = null;
            offset = endOffset;


            if (stopScan || capExceeded || prefixEndFound) break;
        }


        if (!prefixEndFound && !capExceeded && lineCandidate && !lineEvaluated) {
            evaluateCandidateLine();
        }


        if (isCancelled && isCancelled()) {
            return { prefixInfo: null, cancelled: true };
        }


        if (!prefixStartFound || !prefixEndFound || capExceeded || prefixStart >= prefixEnd) {
            return { prefixInfo: null, cancelled: false };
        }


        const prefixSize = prefixEnd - prefixStart;
        if (prefixSize <= 0 || prefixSize > QA_PREFIX_HARD_CAP_BYTES) {
            return { prefixInfo: null, cancelled: false };
        }


        const remainingBytes = (totalSize - bomOffset) - prefixSize;
        if (remainingBytes <= 0) {
            return { prefixInfo: null, cancelled: false };
        }


        let prefixBuf = await readChunkAsArrayBuffer(file.slice(prefixStart, prefixEnd));
        if (isCancelled && isCancelled()) {
            prefixBuf = null;
            return { prefixInfo: null, cancelled: true };
        }


        const candidateText = utf8Decoder.decode(prefixBuf);
        prefixBuf = null;


        if (
            candidateText.indexOf(USERSCRIPT_GUARD_TOKEN) !== -1 ||
            candidateText.trim().length === 0
        ) {
            return { prefixInfo: null, cancelled: false };
        }


        return {
            prefixInfo: {
                start: prefixStart,
                end: prefixEnd,
                size: prefixSize,
                text: candidateText,
            },
            cancelled: false,
        };
    }


    function appendByteRange(ranges, start, end) {
        if (end <= start) return;
        if (ranges.length > 0 && ranges[ranges.length - 1].end === start) {
            ranges[ranges.length - 1].end = end;
        } else {
            ranges.push({ start: start, end: end });
        }
    }


    function pushSegment(segments, ranges, lineCount) {
        if (!ranges || ranges.length === 0) return;
        let totalBytes = 0;
        for (let i = 0; i < ranges.length; i += 1) {
            totalBytes += ranges[i].end - ranges[i].start;
        }
        if (totalBytes <= 0) return;
        segments.push({
            kind: 'file',
            prefixRole: '',
            isPrePrefixLastFile: false,
            prePrefixCount: 0,
            textPayload: '',
            rawPrefixPart: '',
            attachedPrefix: null,
            start: ranges[0].start,
            end: ranges[ranges.length - 1].end,
            byteRanges: ranges,
            lines: Math.max(1, lineCount),
            size: totalBytes,
            name: '',
            status: 'idle',
            sent: false,
            fileRef: null,
            fileIndex: 0,
            fileTotal: 0,
        });
    }


    async function indexFileByLineBytes(file, linesPerChunk, skipRange, onProgress, isCancelled) {
        const totalSize = file.size;
        if (totalSize === 0) {
            return { segments: [], empty: true };
        }


        const segments = [];
        let offset = 0;
        let currentRanges = [];
        let lineCountInSeg = 0;
        let lastByteWasLF = false;


        function processSubInterval(view, chunkOffset, subAbsStart, subAbsEnd) {
            if (subAbsEnd <= subAbsStart) return;
            const relStart = subAbsStart - chunkOffset;
            const relEnd = subAbsEnd - chunkOffset;
            let segRunStart = subAbsStart;


            for (let i = relStart; i < relEnd; i += 1) {
                const absPos = chunkOffset + i;
                if (view[i] === 0x0a) {
                    lineCountInSeg += 1;
                    lastByteWasLF = true;
                    if (lineCountInSeg === linesPerChunk) {
                        appendByteRange(currentRanges, segRunStart, absPos + 1);
                        pushSegment(segments, currentRanges, lineCountInSeg);
                        currentRanges = [];
                        segRunStart = absPos + 1;
                        lineCountInSeg = 0;
                    }
                } else {
                    lastByteWasLF = false;
                }
            }


            if (segRunStart < subAbsEnd) {
                appendByteRange(currentRanges, segRunStart, subAbsEnd);
            }
        }


        while (offset < totalSize) {
            if (isCancelled && isCancelled()) {
                return { segments: [], cancelled: true };
            }
            const endOffset = Math.min(offset + CHUNK_SIZE_BYTES, totalSize);
            let buf = await readChunkAsArrayBuffer(file.slice(offset, endOffset));
            let view = new Uint8Array(buf);
            let scanStart = 0;


            // 首塊檢查 UTF-8 BOM (0xEF 0xBB 0xBF)
            if (
                offset === 0 &&
                view.length >= 3 &&
                view[0] === 0xef &&
                view[1] === 0xbb &&
                view[2] === 0xbf
            ) {
                scanStart = 3;
            }


            const chunkAbsStart = offset + scanStart;
            const chunkAbsEnd = endOffset;


            if (skipRange && skipRange.end > skipRange.start) {
                const leftEnd = Math.min(chunkAbsEnd, skipRange.start);
                if (leftEnd > chunkAbsStart) {
                    processSubInterval(view, offset, chunkAbsStart, leftEnd);
                }
                const rightStart = Math.max(chunkAbsStart, skipRange.end);
                if (chunkAbsEnd > rightStart) {
                    processSubInterval(view, offset, rightStart, chunkAbsEnd);
                }
            } else {
                processSubInterval(view, offset, chunkAbsStart, chunkAbsEnd);
            }


            // 主動釋放分塊緩衝區引用，保護 Sleipnir 4 記憶體
            view = null;
            buf = null;
            offset = endOffset;


            if (onProgress) {
                onProgress(Math.min(100, Math.round((offset / totalSize) * 100)));
            }
        }


        // 檔尾收尾：僅當尚有未結段時補最後一段，杜絕 0 byte 空包
        if (currentRanges.length > 0) {
            const finalLines = lastByteWasLF ? lineCountInSeg : lineCountInSeg + 1;
            pushSegment(segments, currentRanges, Math.max(1, finalLines));
        }


        if (segments.length === 0) {
            return { segments: [], empty: true };
        }


        const totalParts = segments.length;
        for (let k = 0; k < totalParts; k += 1) {
            segments[k].name = buildPartFileName(file.name, k + 1, totalParts);
            segments[k].fileIndex = k + 1;
            segments[k].fileTotal = totalParts;
        }


        return { segments: segments, empty: false };
    }


    function materializeFileForItem(item, sourceFile) {
        if (item.fileRef) {
            return item.fileRef;
        }
        const ext = splitFileName(item.name).ext.toLowerCase();
        const bareMime = ext === 'md' || ext === 'markdown' ? 'text/markdown' : 'text/plain';
        const ranges =
            Array.isArray(item.byteRanges) && item.byteRanges.length > 0
                ? item.byteRanges
                : [{ start: item.start, end: item.end }];
        const parts = [];
        for (let i = 0; i < ranges.length; i += 1) {
            const r = ranges[i];
            if (r.end > r.start) {
                parts.push(sourceFile.slice(r.start, r.end, bareMime));
            }
        }
        const blob =
            parts.length === 1
                ? parts[0]
                : new Blob(parts, { type: bareMime });
        return new File([blob], item.name, {
            type: bareMime,
            lastModified: sourceFile.lastModified || Date.now(),
        });
    }


    // ==================== 資料夾拖曳遞迴收集 ====================
    function readEntryFilesRecursive(entry) {
        return new Promise(function (resolve) {
            if (!entry) {
                resolve([]);
                return;
            }
            if (entry.isFile) {
                entry.file(
                    function (file) {
                        resolve(file ? [file] : []);
                    },
                    function () {
                        resolve([]);
                    }
                );
                return;
            }
            if (entry.isDirectory) {
                const reader = entry.createReader();
                const allEntries = [];
                const readBatch = function () {
                    reader.readEntries(
                        function (batch) {
                            if (!batch || batch.length === 0) {
                                Promise.all(allEntries.map(readEntryFilesRecursive)).then(
                                    function (nested) {
                                        const flat = [];
                                        for (let i = 0; i < nested.length; i += 1) {
                                            for (let j = 0; j < nested[i].length; j += 1) {
                                                flat.push(nested[i][j]);
                                            }
                                        }
                                        resolve(flat);
                                    }
                                );
                                return;
                            }
                            for (let i = 0; i < batch.length; i += 1) {
                                allEntries.push(batch[i]);
                            }
                            readBatch();
                        },
                        function () {
                            resolve([]);
                        }
                    );
                };
                readBatch();
                return;
            }
            resolve([]);
        });
    }


    async function extractDroppedFiles(dataTransfer) {
        if (!dataTransfer) return [];
        const items = dataTransfer.items;
        if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === 'function') {
            const entries = [];
            for (let i = 0; i < items.length; i += 1) {
                if (items[i].kind === 'file') {
                    const entry = items[i].webkitGetAsEntry();
                    if (entry) entries.push(entry);
                }
            }
            if (entries.length > 0) {
                const nested = await Promise.all(entries.map(readEntryFilesRecursive));
                const files = [];
                for (let i = 0; i < nested.length; i += 1) {
                    for (let j = 0; j < nested[i].length; j += 1) {
                        files.push(nested[i][j]);
                    }
                }
                return files;
            }
        }
        return dataTransfer.files ? Array.prototype.slice.call(dataTransfer.files) : [];
    }


    // ==================== 樣式注入（絕不對動態座標/顯隱施加 !important） ====================
    const CSS_TEXT = `
#qatp-relay-root {
    position: fixed;
    z-index: 99990;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft JhengHei", "PingFang TC", sans-serif;
    font-size: 12px;
    line-height: 1.4;
    color: #e6edf3;
    box-sizing: border-box;
    user-select: none;
}
#qatp-relay-root *, #qatp-relay-root *::before, #qatp-relay-root *::after {
    box-sizing: border-box;
}
#qatp-relay-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    background: rgba(18, 24, 34, 0.92);
    border: 1px solid rgba(88, 166, 255, 0.55);
    border-radius: 999px;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.42);
    color: #e6edf3;
    cursor: grab;
    font-size: 12px;
    font-weight: 600;
    backdrop-filter: blur(8px);
}
#qatp-relay-pill:hover {
    border-color: #79c0ff;
    background: rgba(24, 34, 48, 0.96);
}
#qatp-relay-panel {
    width: 298px;
    max-height: calc(100vh - 28px);
    display: flex;
    flex-direction: column;
    background: rgba(16, 21, 30, 0.94);
    border: 1px solid rgba(99, 132, 179, 0.45);
    border-radius: 12px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.52);
    overflow: hidden;
    backdrop-filter: blur(10px);
}
#qatp-relay-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    background: linear-gradient(180deg, rgba(35, 48, 68, 0.92), rgba(22, 30, 42, 0.92));
    border-bottom: 1px solid rgba(99, 132, 179, 0.3);
    cursor: grab;
    gap: 6px;
}
#qatp-relay-header.qatp-dragging, #qatp-relay-pill.qatp-dragging {
    cursor: grabbing;
}
.qatp-title-group {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    flex: 1;
}
.qatp-title-text {
    font-size: 12.5px;
    font-weight: 700;
    color: #f0f6fc;
    white-space: nowrap;
}
.qatp-badge {
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 4px;
    background: rgba(56, 139, 253, 0.24);
    color: #8cc4ff;
    border: 1px solid rgba(56, 139, 253, 0.4);
    white-space: nowrap;
}
.qatp-ver {
    font-size: 10px;
    color: #8b949e;
    white-space: nowrap;
}
.qatp-header-btns {
    display: flex;
    align-items: center;
    gap: 4px;
}
.qatp-icon-btn {
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(139, 148, 158, 0.32);
    color: #c9d1d9;
    border-radius: 6px;
    width: 24px;
    height: 22px;
    padding: 0;
    cursor: pointer;
    font-size: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.qatp-icon-btn:hover:not(:disabled) {
    background: rgba(88, 166, 255, 0.2);
    color: #fff;
}
.qatp-icon-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}
#qatp-relay-view-main, #qatp-relay-view-settings {
    padding: 8px 10px 10px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    overflow-y: auto;
    user-select: text;
}
.qatp-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}
.qatp-check-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    color: #dbe6f2;
    font-size: 11.5px;
    user-select: none;
}
.qatp-check-label input[type="checkbox"] {
    margin: 0;
    accent-color: #388bfd;
}
.qatp-num-input {
    width: 58px;
    padding: 2px 5px;
    background: #0d1117;
    color: #e6edf3;
    border: 1px solid #3d4d63;
    border-radius: 5px;
    font-size: 11.5px;
    text-align: center;
}
.qatp-num-input:disabled {
    opacity: 0.5;
}
.qatp-select {
    padding: 2px 6px;
    background: #0d1117;
    color: #e6edf3;
    border: 1px solid #3d4d63;
    border-radius: 5px;
    font-size: 11.5px;
}
.qatp-select:disabled {
    opacity: 0.5;
}
#qatp-relay-warning {
    padding: 6px 8px;
    border-radius: 7px;
    background: rgba(210, 153, 34, 0.16);
    border: 1px solid rgba(210, 153, 34, 0.6);
    color: #f2cc60;
    font-size: 11px;
    line-height: 1.4;
    word-break: break-word;
    white-space: pre-line;
}
#qatp-relay-prefix-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 7px;
    border-radius: 7px;
    background: rgba(56, 139, 253, 0.14);
    border: 1px solid rgba(88, 166, 255, 0.45);
    color: #a5d6ff;
    font-size: 10.5px;
    line-height: 1.35;
}
.qatp-prefix-text {
    flex: 1;
    min-width: 0;
    word-break: break-word;
}
#qatp-relay-btn-toggle-prefix {
    flex: 0 0 auto;
    padding: 3px 6px;
    font-size: 10.5px;
}
#qatp-relay-dropzone {
    border: 1.5px dashed rgba(88, 166, 255, 0.45);
    border-radius: 8px;
    padding: 10px 8px;
    text-align: center;
    background: rgba(13, 17, 23, 0.55);
    color: #9fb3c8;
    font-size: 11.5px;
    transition: border-color 0.15s, background 0.15s;
    user-select: none;
}
#qatp-relay-dropzone.qatp-dragover {
    border-color: #58a6ff;
    background: rgba(56, 139, 253, 0.18);
    color: #e6f1ff;
}
#qatp-relay-dropzone.qatp-disabled {
    opacity: 0.5;
}
.qatp-btn-row {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
}
.qatp-btn {
    flex: 1;
    min-width: 0;
    padding: 5px 7px;
    border-radius: 6px;
    border: 1px solid rgba(139, 148, 158, 0.35);
    background: rgba(38, 49, 66, 0.88);
    color: #e6edf3;
    font-size: 11.5px;
    cursor: pointer;
    white-space: nowrap;
    text-align: center;
}
.qatp-btn:hover:not(:disabled) {
    background: rgba(56, 75, 102, 0.96);
    border-color: rgba(121, 192, 255, 0.65);
}
.qatp-btn:disabled {
    opacity: 0.42;
    cursor: not-allowed;
}
.qatp-btn-primary {
    background: rgba(35, 134, 54, 0.85);
    border-color: rgba(63, 185, 80, 0.65);
    color: #ffffff;
    font-weight: 600;
}
.qatp-btn-primary:hover:not(:disabled) {
    background: rgba(46, 160, 67, 0.95);
}
.qatp-btn-warn {
    background: rgba(158, 106, 3, 0.72);
    border-color: rgba(210, 153, 34, 0.65);
}
.qatp-btn-danger {
    background: rgba(182, 35, 36, 0.65);
    border-color: rgba(248, 81, 73, 0.55);
}
.qatp-summary {
    font-size: 11px;
    color: #9fb3c8;
    padding: 2px 2px;
    display: flex;
    justify-content: space-between;
    gap: 6px;
}
.qatp-summary-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
}
#qatp-relay-queue {
    max-height: 196px;
    overflow-y: auto;
    border: 1px solid rgba(99, 132, 179, 0.28);
    border-radius: 7px;
    background: rgba(10, 14, 20, 0.65);
    padding: 3px;
    display: flex;
    flex-direction: column;
    gap: 3px;
}
.qatp-queue-empty {
    padding: 12px 6px;
    text-align: center;
    color: #6e7f91;
    font-size: 11px;
}
.qatp-q-item {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 5px;
    border-radius: 5px;
    background: rgba(27, 35, 48, 0.72);
    border: 1px solid transparent;
    font-size: 11px;
}
.qatp-q-item.qatp-q-active {
    border-color: rgba(88, 166, 255, 0.7);
    background: rgba(31, 51, 78, 0.85);
}
.qatp-q-item.qatp-q-done {
    opacity: 0.75;
}
.qatp-q-item.qatp-q-warn {
    border-color: rgba(248, 81, 73, 0.75);
    background: rgba(78, 28, 30, 0.65);
}
.qatp-q-idx {
    color: #79c0ff;
    font-weight: 600;
    min-width: 18px;
    text-align: right;
}
.qatp-q-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}
.qatp-q-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #e6edf3;
}
.qatp-q-meta {
    font-size: 10px;
    color: #8b949e;
}
.qatp-q-role {
    font-size: 10px;
    padding: 1px 4px;
    border-radius: 4px;
    background: rgba(110, 118, 129, 0.25);
    color: #c9d1d9;
    white-space: nowrap;
}
.qatp-q-role-first {
    background: rgba(56, 139, 253, 0.28);
    color: #79c0ff;
}
.qatp-q-role-last {
    background: rgba(210, 153, 34, 0.28);
    color: #f2cc60;
}
.qatp-q-role-prefix {
    background: rgba(137, 87, 229, 0.28);
    color: #d2a8ff;
}
.qatp-q-status {
    font-size: 13px;
    line-height: 1;
    width: 18px;
    text-align: center;
}
.qatp-q-ops {
    display: flex;
    gap: 2px;
}
.qatp-mini-btn {
    padding: 1px 4px;
    font-size: 10px;
    border-radius: 4px;
    border: 1px solid rgba(139, 148, 158, 0.3);
    background: rgba(48, 60, 78, 0.8);
    color: #dbe6f2;
    cursor: pointer;
}
.qatp-mini-btn:hover:not(:disabled) {
    background: rgba(88, 166, 255, 0.35);
}
.qatp-mini-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}
#qatp-relay-status {
    padding: 6px 8px;
    border-radius: 6px;
    background: rgba(13, 17, 23, 0.78);
    border: 1px solid rgba(99, 132, 179, 0.28);
    color: #b7c8da;
    font-size: 11px;
    line-height: 1.4;
    word-break: break-word;
    min-height: 30px;
}
#qatp-relay-status.qatp-status-error {
    color: #ff9492;
    border-color: rgba(248, 81, 73, 0.72);
    background: rgba(74, 22, 24, 0.7);
}
#qatp-relay-status.qatp-status-ok {
    color: #7ee787;
    border-color: rgba(63, 185, 80, 0.6);
    background: rgba(20, 52, 28, 0.65);
}
#qatp-relay-status.qatp-status-warn {
    color: #f2cc60;
    border-color: rgba(210, 153, 34, 0.65);
    background: rgba(66, 48, 14, 0.68);
}
.qatp-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
}
.qatp-field-label {
    font-size: 11px;
    color: #9fb3c8;
    font-weight: 600;
}
.qatp-field-hint {
    font-size: 10px;
    color: #7c8ea2;
}
.qatp-textarea {
    width: 100%;
    min-height: 54px;
    resize: vertical;
    padding: 5px 6px;
    background: #0d1117;
    color: #e6edf3;
    border: 1px solid #3d4d63;
    border-radius: 6px;
    font-family: inherit;
    font-size: 11.5px;
    line-height: 1.4;
}
.qatp-textarea-sm {
    min-height: 36px;
}
.qatp-textarea:disabled, .qatp-num-input:disabled {
    opacity: 0.5;
}
.qatp-hidden-input {
    position: fixed;
    left: -9999px;
    top: -9999px;
    width: 1px;
    height: 1px;
    opacity: 0;
}
`;


    // ==================== 主控制器與 UI 建置 ====================
    function initRelayTool() {
        if (document.getElementById(ROOT_ID)) return;
        const adapter = detectAdapter();
        if (!adapter) return;
        if (!document.body) return;


        // 注入樣式
        const styleEl = createEl('style', { id: 'qatp-relay-style' }, CSS_TEXT);
        (document.head || document.documentElement).appendChild(styleEl);


        // 狀態變數
        let config = loadConfig();
        let collapsed = loadCollapsed();
        let inSettingsView = false;


        let machineState = STATE.IDLE;
        let currentRunId = 0;
        let startHref = '';
        let startOrigin = '';
        let allowInitialRouteUpgrade = false;
        let activeTimerId = null;
        let activeSleepResolve = null;
        let inInterPacketGap = false;
        let isDispatchingSyntheticDragLeave = false;


        let sourceFile = null; // 自動切片模式下單一原始 File（僅用於 slice()）
        let prefixInfo = null; // null 或 { start, end, size, text }
        let prefixMeta = null; // null 或 { split, part1Bytes, part2Bytes }
        let prefixBypassed = false;
        let queue = []; // { kind, prefixRole, isPrePrefixLastFile, prePrefixCount, textPayload, rawPrefixPart, attachedPrefix, start, end, byteRanges, lines, size, name, status, sent, fileRef, fileIndex, fileTotal }
        let currentIndex = 0;
        let pausedAtFinalConfirm = false;
        let finalPauseConfirmed = false;
        let completedAll = false;
        let loadToken = 0;
        let isScanning = false;


        let warningText = '';
        let statusText = '待命：請拖曳檔案或點擊「選檔案／選資料夾」。';
        let statusKind = 'normal'; // normal | warn | error | ok


        // 建立隱藏檔案輸入節點（不設嚴格 accept，以免擋掉 .ahk2/.js/.py/.log/.csv/無副檔名檔）
        const filePicker = createEl('input', {
            type: 'file',
            id: 'qatp-relay-file-input',
            className: 'qatp-hidden-input',
        });
        const folderPicker = createEl('input', {
            type: 'file',
            id: 'qatp-relay-folder-input',
            className: 'qatp-hidden-input',
            multiple: true,
            webkitdirectory: true,
        });


        // 建立根容器與收合膠囊態
        const root = createEl('div', { id: ROOT_ID });


        const pill = createEl('div', {
            id: 'qatp-relay-pill',
            title: '點擊展開 QA 切片接力器（可拖曳移動位置）',
        });
        const pillIcon = createEl('span', {}, '⏳');
        const pillText = createEl('span', {}, 'QA接力 · 空');
        pill.appendChild(pillIcon);
        pill.appendChild(pillText);


        // 主面板
        const panel = createEl('div', { id: 'qatp-relay-panel' });


        // 標題列
        const header = createEl('div', { id: 'qatp-relay-header' });
        const titleGroup = createEl('div', { className: 'qatp-title-group' });
        titleGroup.appendChild(createEl('span', { className: 'qatp-title-text' }, 'QA 切片接力器'));
        titleGroup.appendChild(createEl('span', { className: 'qatp-badge' }, adapter.label));
        titleGroup.appendChild(createEl('span', { className: 'qatp-ver' }, 'v' + SCRIPT_VERSION));


        const headerBtns = createEl('div', { className: 'qatp-header-btns' });
        const btnSettings = createEl('button', {
            type: 'button',
            className: 'qatp-icon-btn',
            title: '設定提示詞與切片參數',
        }, '⚙');
        const btnCollapse = createEl('button', {
            type: 'button',
            className: 'qatp-icon-btn',
            title: '收合為浮動膠囊',
        }, '─');
        headerBtns.appendChild(btnSettings);
        headerBtns.appendChild(btnCollapse);
        header.appendChild(titleGroup);
        header.appendChild(headerBtns);


        // ===== 主視圖 =====
        const viewMain = createEl('div', { id: 'qatp-relay-view-main' });


        // 模式控制列
        const modeRow = createEl('div', { className: 'qatp-row' });
        const autoLabel = createEl('label', {
            className: 'qatp-check-label',
            title: '開啟後以 256 KB 分塊掃描換行並惰性切片（省記憶體）',
        });
        const chkAutoSlice = createEl('input', {
            type: 'checkbox',
            id: 'qatp-relay-chk-auto',
        });
        autoLabel.appendChild(chkAutoSlice);
        autoLabel.appendChild(createEl('span', {}, '自動切片上傳'));


        const linesWrap = createEl('span', {
            className: 'qatp-check-label',
            style: { marginLeft: 'auto' },
        });
        linesWrap.appendChild(createEl('span', {}, '每'));
        const inpLinesQuick = createEl('input', {
            type: 'number',
            min: '1',
            step: '1',
            className: 'qatp-num-input',
            id: 'qatp-relay-lines-quick',
            title: '每包行數（與設定頁同步）',
        });
        linesWrap.appendChild(inpLinesQuick);
        linesWrap.appendChild(createEl('span', {}, '行'));


        modeRow.appendChild(autoLabel);
        modeRow.appendChild(linesWrap);


        // 大檔／長前綴黃警區
        const warningBox = createEl('div', { id: 'qatp-relay-warning' });


        // 拖曳區 + 選檔按鈕
        const dropzone = createEl('div', {
            id: 'qatp-relay-dropzone',
            title: '拖曳單一原檔（自動切片）或多檔／資料夾（手動模式）；Sleipnir 150% 縮放建議優先點「選檔案」',
        }, '拖曳檔案到此處（Sleipnir 150% 縮放建議優先點「選檔案」）');


        const pickRow = createEl('div', { className: 'qatp-btn-row' });
        const btnPickFile = createEl('button', {
            type: 'button',
            className: 'qatp-btn',
            title: '選擇單檔或多檔（不限制 .ahk2 等純文字副檔名）',
        }, '選檔案');
        const btnPickFolder = createEl('button', {
            type: 'button',
            className: 'qatp-btn',
            title: '選擇資料夾（關閉自動切片後可批次載入）',
        }, '選資料夾');
        pickRow.appendChild(btnPickFile);
        pickRow.appendChild(btnPickFolder);


        // 佇列摘要
        const summaryRow = createEl('div', { className: 'qatp-summary' });
        const summaryName = createEl('span', { className: 'qatp-summary-name' }, '尚未載入檔案');
        const summaryStat = createEl('span', {}, '0/0 包');
        summaryRow.appendChild(summaryName);
        summaryRow.appendChild(summaryStat);


        // 前綴資訊條（置於 summaryRow 下方、#qatp-relay-queue 上方）
        const prefixBar = createEl('div', { id: 'qatp-relay-prefix-bar' });
        const prefixBarText = createEl('span', { className: 'qatp-prefix-text' });
        const btnTogglePrefix = createEl('button', {
            type: 'button',
            id: 'qatp-relay-btn-toggle-prefix',
            className: 'qatp-btn',
            title: '於剝離改獨立純文字送出與還原整檔直切間切換',
        }, '還原整檔直切');
        prefixBar.appendChild(prefixBarText);
        prefixBar.appendChild(btnTogglePrefix);


        // 佇列清單
        const queueListEl = createEl('div', { id: 'qatp-relay-queue' });


        // 末包暫停開關
        const guardRow = createEl('div', { className: 'qatp-row' });
        const pauseFinalLabel = createEl('label', {
            className: 'qatp-check-label',
            title: '總包數 ≥ 2 時，於送出最後一包前先暫停供人工確認',
        });
        const chkPauseFinal = createEl('input', {
            type: 'checkbox',
            id: 'qatp-relay-chk-pause-final',
        });
        pauseFinalLabel.appendChild(chkPauseFinal);
        pauseFinalLabel.appendChild(createEl('span', {}, '末包前暫停人工確認'));
        guardRow.appendChild(pauseFinalLabel);


        // 操作按鈕列
        const actionRow1 = createEl('div', { className: 'qatp-btn-row' });
        const btnStart = createEl('button', {
            type: 'button',
            className: 'qatp-btn qatp-btn-primary',
            title: '開始或繼續接力送出',
        }, '▶ 開始');
        const btnPause = createEl('button', {
            type: 'button',
            className: 'qatp-btn qatp-btn-warn',
            title: '立即暫停並作廢當前輪詢',
        }, '⏸ 暫停');
        const btnNext = createEl('button', {
            type: 'button',
            className: 'qatp-btn',
            title: '逃生門：將目前等待項視為完成並立即推進下一包（或確認送出末包）',
        }, '⏭ 手動下一包');
        actionRow1.appendChild(btnStart);
        actionRow1.appendChild(btnPause);
        actionRow1.appendChild(btnNext);


        const actionRow2 = createEl('div', { className: 'qatp-btn-row' });
        const btnReset = createEl('button', {
            type: 'button',
            className: 'qatp-btn',
            title: '重置接力進度回待命狀態',
        }, '↺ 重置');
        const btnClear = createEl('button', {
            type: 'button',
            className: 'qatp-btn qatp-btn-danger',
            title: '清空目前佇列與檔案引用',
        }, '清空');
        actionRow2.appendChild(btnReset);
        actionRow2.appendChild(btnClear);


        // 狀態訊息列
        const statusBar = createEl('div', { id: 'qatp-relay-status' });


        viewMain.appendChild(modeRow);
        viewMain.appendChild(warningBox);
        viewMain.appendChild(dropzone);
        viewMain.appendChild(pickRow);
        viewMain.appendChild(summaryRow);
        viewMain.appendChild(prefixBar);
        viewMain.appendChild(queueListEl);
        viewMain.appendChild(guardRow);
        viewMain.appendChild(actionRow1);
        viewMain.appendChild(actionRow2);
        viewMain.appendChild(statusBar);


        // ===== 設定視圖 =====
        const viewSettings = createEl('div', { id: 'qatp-relay-view-settings' });


        const fFirst = createEl('div', { className: 'qatp-field' });
        fFirst.appendChild(createEl('label', { className: 'qatp-field-label' }, '首包提示詞（Option C）'));
        const txtFirst = createEl('textarea', { className: 'qatp-textarea', id: 'qatp-set-first' });
        fFirst.appendChild(txtFirst);
        fFirst.appendChild(
            createEl(
                'span',
                { className: 'qatp-field-hint' },
                '啟動時若網站輸入框已有字，會保留原字不覆蓋。MiMo 若回覆過長，可改填「收到後只回覆 OK 二字，禁止分析與展開思考」。'
            )
        );


        const fMidDS = createEl('div', { className: 'qatp-field' });
        fMidDS.appendChild(createEl('label', { className: 'qatp-field-label' }, '中間包提示詞 — DeepSeek'));
        const txtMidDS = createEl('textarea', { className: 'qatp-textarea qatp-textarea-sm', id: 'qatp-set-mid-ds' });
        fMidDS.appendChild(txtMidDS);
        fMidDS.appendChild(createEl('span', { className: 'qatp-field-hint' }, '支援 {i}、{total}；預設空白純附檔送出。'));


        const fMidMimo = createEl('div', { className: 'qatp-field' });
        fMidMimo.appendChild(createEl('label', { className: 'qatp-field-label' }, '中間包提示詞 — MiMo'));
        const txtMidMimo = createEl('textarea', { className: 'qatp-textarea qatp-textarea-sm', id: 'qatp-set-mid-mimo' });
        fMidMimo.appendChild(txtMidMimo);
        fMidMimo.appendChild(createEl('span', { className: 'qatp-field-hint' }, '支援 {i}、{total}；預設 {i}（若清空，第 1 輪墊 "1"，後續墊包序或 "2"）。'));


        const fFinal = createEl('div', { className: 'qatp-field' });
        fFinal.appendChild(createEl('label', { className: 'qatp-field-label' }, '末包提示詞'));
        const txtFinal = createEl('textarea', { className: 'qatp-textarea qatp-textarea-sm', id: 'qatp-set-final' });
        fFinal.appendChild(txtFinal);
        fFinal.appendChild(createEl('span', { className: 'qatp-field-hint' }, '支援 {i}、{total}；MiMo 若為空會強制墊包序。'));


        const fParams = createEl('div', { className: 'qatp-row' });
        const pLinesWrap = createEl('label', { className: 'qatp-check-label' });
        pLinesWrap.appendChild(createEl('span', {}, '每包行數'));
        const inpSetLines = createEl('input', {
            type: 'number',
            min: '1',
            step: '1',
            className: 'qatp-num-input',
            id: 'qatp-set-lines',
        });
        pLinesWrap.appendChild(inpSetLines);


        const pWarnWrap = createEl('label', { className: 'qatp-check-label', style: { marginLeft: 'auto' } });
        pWarnWrap.appendChild(createEl('span', {}, '黃警 MB'));
        const inpSetWarnMB = createEl('input', {
            type: 'number',
            min: '0.1',
            step: '0.5',
            className: 'qatp-num-input',
            id: 'qatp-set-warnmb',
        });
        pWarnWrap.appendChild(inpSetWarnMB);
        fParams.appendChild(pLinesWrap);
        fParams.appendChild(pWarnWrap);


        // QA 前綴設定區
        const fPrefix = createEl('div', { className: 'qatp-field' });
        const prefixEnableLabel = createEl('label', { className: 'qatp-check-label' });
        const chkSetPrefixEnable = createEl('input', {
            type: 'checkbox',
            id: 'qatp-set-prefix-enable',
        });
        prefixEnableLabel.appendChild(chkSetPrefixEnable);
        prefixEnableLabel.appendChild(createEl('span', {}, '自動偵測並剝離 QA 前綴'));
        fPrefix.appendChild(prefixEnableLabel);


        const prefixTargetRow = createEl('div', { className: 'qatp-row' });
        const prefixTargetLabel = createEl('label', { className: 'qatp-check-label' });
        prefixTargetLabel.appendChild(createEl('span', {}, '前綴送出時序'));
        const selSetPrefixTarget = createEl('select', {
            className: 'qatp-select',
            id: 'qatp-set-prefix-target',
        });
        selSetPrefixTarget.appendChild(createEl('option', { value: 'final' }, '全檔傳完後純文字送出（預設）'));
        selSetPrefixTarget.appendChild(createEl('option', { value: 'first' }, '全檔傳送前純文字送出'));
        prefixTargetLabel.appendChild(selSetPrefixTarget);
        prefixTargetRow.appendChild(prefixTargetLabel);
        fPrefix.appendChild(prefixTargetRow);


        const prefixThresholdRow = createEl('div', { className: 'qatp-row' });
        const prefixSplitLabel = createEl('label', { className: 'qatp-check-label' });
        prefixSplitLabel.appendChild(createEl('span', {}, '前綴雙段拆分 KB'));
        const inpSetPrefixSplitKB = createEl('input', {
            type: 'number',
            min: '1',
            step: '1',
            className: 'qatp-num-input',
            id: 'qatp-set-prefix-splitkb',
        });
        prefixSplitLabel.appendChild(inpSetPrefixSplitKB);


        const prefixWarnLabel = createEl('label', { className: 'qatp-check-label', style: { marginLeft: 'auto' } });
        prefixWarnLabel.appendChild(createEl('span', {}, '長前綴黃警 KB'));
        const inpSetPrefixWarnKB = createEl('input', {
            type: 'number',
            min: '1',
            step: '1',
            className: 'qatp-num-input',
            id: 'qatp-set-prefix-warnkb',
        });
        prefixWarnLabel.appendChild(inpSetPrefixWarnKB);
        prefixThresholdRow.appendChild(prefixSplitLabel);
        prefixThresholdRow.appendChild(prefixWarnLabel);
        fPrefix.appendChild(prefixThresholdRow);


        const setLockNote = createEl('div', {
            className: 'qatp-field-hint',
            style: { color: '#f2cc60' },
        }, '執行／等待回覆中已鎖定設定編輯，請先暫停或重置。');


        const setBtnRow = createEl('div', { className: 'qatp-btn-row' });
        const btnSaveSet = createEl('button', {
            type: 'button',
            className: 'qatp-btn qatp-btn-primary',
            title: '儲存設定到擴充套件儲存區',
        }, '儲存設定');
        const btnDefaultSet = createEl('button', {
            type: 'button',
            className: 'qatp-btn',
            title: '恢復全部預設設定值',
        }, '恢復預設值');
        const btnBackSet = createEl('button', {
            type: 'button',
            className: 'qatp-btn',
            title: '返回主面板',
        }, '← 返回');
        setBtnRow.appendChild(btnSaveSet);
        setBtnRow.appendChild(btnDefaultSet);
        setBtnRow.appendChild(btnBackSet);


        viewSettings.appendChild(fFirst);
        viewSettings.appendChild(fMidDS);
        viewSettings.appendChild(fMidMimo);
        viewSettings.appendChild(fFinal);
        viewSettings.appendChild(fParams);
        viewSettings.appendChild(fPrefix);
        viewSettings.appendChild(setLockNote);
        viewSettings.appendChild(setBtnRow);


        panel.appendChild(header);
        panel.appendChild(viewMain);
        panel.appendChild(viewSettings);
        root.appendChild(pill);
        root.appendChild(panel);
        root.appendChild(filePicker);
        root.appendChild(folderPicker);
        document.body.appendChild(root);


        // ==================== 定位、視窗邊界鉗制與拖曳 ====================
        function applyInitialPosition() {
            const saved = loadPos();
            if (saved && typeof saved.left === 'number') {
                root.style.left = saved.left + 'px';
                root.style.top = saved.top + 'px';
                root.style.right = 'auto';
                clampToViewport(false);
            } else if (saved && typeof saved.right === 'number') {
                root.style.right = saved.right + 'px';
                root.style.top = saved.top + 'px';
                root.style.left = 'auto';
                clampToViewport(false);
            } else {
                // 預設停靠右上中段綠區，避開左紅球與右下複製器／藍球
                root.style.top = '120px';
                root.style.right = '20px';
                root.style.left = 'auto';
            }
        }


        function clampToViewport(persist) {
            const rect = root.getBoundingClientRect();
            const maxLeft = Math.max(0, window.innerWidth - Math.max(rect.width, 60));
            const maxTop = Math.max(0, window.innerHeight - Math.max(rect.height, 36));
            const nextLeft = Math.min(Math.max(0, rect.left), maxLeft);
            const nextTop = Math.min(Math.max(0, rect.top), maxTop);
            if (root.style.left !== 'auto' || nextLeft !== rect.left || nextTop !== rect.top) {
                root.style.left = Math.round(nextLeft) + 'px';
                root.style.top = Math.round(nextTop) + 'px';
                root.style.right = 'auto';
                if (persist) {
                    savePos({ left: Math.round(nextLeft), top: Math.round(nextTop) });
                }
            }
        }


        function bindDrag(handle, onClickIfNoDrag) {
            let dragging = false;
            let moved = false;
            let startX = 0;
            let startY = 0;
            let originLeft = 0;
            let originTop = 0;


            handle.addEventListener('mousedown', function (e) {
                if (e.button !== 0) return;
                if (e.target && e.target.closest('button')) return;
                const rect = root.getBoundingClientRect();
                dragging = true;
                moved = false;
                startX = e.clientX;
                startY = e.clientY;
                originLeft = rect.left;
                originTop = rect.top;
                handle.classList.add('qatp-dragging');
                e.preventDefault();
            });


            window.addEventListener('mousemove', function (e) {
                if (!dragging) return;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
                    moved = true;
                }
                const rect = root.getBoundingClientRect();
                const maxLeft = Math.max(0, window.innerWidth - Math.max(rect.width, 60));
                const maxTop = Math.max(0, window.innerHeight - Math.max(rect.height, 36));
                const nextLeft = Math.min(Math.max(0, originLeft + dx), maxLeft);
                const nextTop = Math.min(Math.max(0, originTop + dy), maxTop);
                root.style.left = Math.round(nextLeft) + 'px';
                root.style.top = Math.round(nextTop) + 'px';
                root.style.right = 'auto';
            });


            window.addEventListener('mouseup', function () {
                if (!dragging) return;
                dragging = false;
                handle.classList.remove('qatp-dragging');
                if (moved) {
                    const rect = root.getBoundingClientRect();
                    savePos({ left: Math.round(rect.left), top: Math.round(rect.top) });
                } else if (typeof onClickIfNoDrag === 'function') {
                    onClickIfNoDrag();
                }
            });
        }


        bindDrag(header, null);
        bindDrag(pill, function () {
            collapsed = false;
            saveCollapsed(false);
            render();
            clampToViewport(false);
        });


        window.addEventListener('resize', function () {
            clampToViewport(false);
        });


        // ==================== UI 渲染函式 ====================
        function isBusy() {
            return machineState === STATE.RUNNING || machineState === STATE.WAITING_AI;
        }


        function setStatus(text, kind) {
            statusText = text;
            statusKind = kind || 'normal';
            statusBar.textContent = statusText;
            statusBar.className = '';
            if (statusKind === 'error') statusBar.classList.add('qatp-status-error');
            else if (statusKind === 'ok') statusBar.classList.add('qatp-status-ok');
            else if (statusKind === 'warn') statusBar.classList.add('qatp-status-warn');
            renderPillSummary();
        }


        function setWarning(text) {
            warningText = text || '';
            if (warningText) {
                warningBox.textContent = warningText;
                warningBox.style.display = 'block';
            } else {
                warningBox.textContent = '';
                warningBox.style.display = 'none';
            }
        }


        function buildAutoSliceWarnings(file, activePrefixInfo, bypassed, activePrefixMeta, extraWarning) {
            const warns = [];
            if (extraWarning) {
                warns.push(extraWarning);
            }
            if (file && file.size > config.largeFileWarnMB * 1024 * 1024) {
                warns.push(
                    '⚠️ 檔案超過 ' +
                        config.largeFileWarnMB +
                        ' MB（' +
                        formatBytes(file.size) +
                        '），建議關閉自動切片並改由 檔案分拆.ahk2 離線切分後，以資料夾模式分批上傳。'
                );
            }
            if (activePrefixInfo && !bypassed) {
                const warnLimit = config.qaPrefixWarnKB * 1024;
                const isSplit = Boolean(activePrefixMeta && activePrefixMeta.split);
                const maxPartBytes = isSplit
                    ? Math.max(activePrefixMeta.part1Bytes, activePrefixMeta.part2Bytes)
                    : activePrefixInfo.size;
                if (maxPartBytes > warnLimit) {
                    const kbStr = (maxPartBytes / 1024).toFixed(1);
                    const segDesc = isSplit ? '拆分後單段 QA 前綴仍達 ' : '偵測到 QA 前綴達 ';
                    warns.push(
                        '⚠️ ' +
                            segDesc +
                            kbStr +
                            ' KB，超過設定閾值 ' +
                            config.qaPrefixWarnKB +
                            ' KB，有遭平台對話框截斷或自動轉附件之風險，建議評估實機行為，必要時改點「還原整檔直切」或以短指令授權配合純附檔。'
                    );
                }
            }
            return warns.join('\n');
        }


        function renderPrefixBar() {
            const busy = isBusy();
            if (!sourceFile || !prefixInfo) {
                prefixBar.style.display = 'none';
                btnTogglePrefix.disabled = true;
                return;
            }
            const totalKb = (prefixInfo.size / 1024).toFixed(1);
            const isFirst = config.qaPrefixTarget === 'first';
            prefixBar.style.display = 'flex';
            if (prefixBypassed) {
                prefixBarText.textContent =
                    '已暫停剝離 QA 前綴（還原整檔直切，原偵測 ' + totalKb + ' KB）';
                btnTogglePrefix.textContent = '套用前綴剝離';
            } else if (prefixMeta && prefixMeta.split) {
                const p1Kb = (prefixMeta.part1Bytes / 1024).toFixed(1);
                const p2Kb = (prefixMeta.part2Bytes / 1024).toFixed(1);
                prefixBarText.textContent = isFirst
                    ? '已偵測 QA 前綴（' +
                      totalKb +
                      ' KB）→ 全檔前先拆 2 段純文字（' +
                      p1Kb +
                      '／' +
                      p2Kb +
                      ' KB）送出'
                    : '已偵測 QA 前綴（' +
                      totalKb +
                      ' KB）→ 全檔傳完後拆 2 段純文字（' +
                      p1Kb +
                      '／' +
                      p2Kb +
                      ' KB）送出';
                btnTogglePrefix.textContent = '還原整檔直切';
            } else {
                prefixBarText.textContent = isFirst
                    ? '已偵測 QA 前綴（' + totalKb + ' KB）→ 全檔前獨立純文字送出'
                    : '已偵測 QA 前綴（' + totalKb + ' KB）→ 全檔傳完後獨立純文字送出';
                btnTogglePrefix.textContent = '還原整檔直切';
            }
            btnTogglePrefix.disabled = busy || isScanning;
        }


        function renderPillSummary() {
            const total = queue.length;
            let doneCount = 0;
            let curStatus = 'idle';
            for (let i = 0; i < total; i += 1) {
                if (queue[i].status === 'done') doneCount += 1;
            }
            if (total > 0) {
                const idx = Math.min(currentIndex, total - 1);
                curStatus = queue[idx].status;
            }
            if (machineState === STATE.PAUSED) curStatus = 'warning';
            else if (completedAll && total > 0) curStatus = 'done';
            else if (machineState === STATE.WAITING_AI) curStatus = 'waiting';
            else if (machineState === STATE.RUNNING) curStatus = 'sending';


            const meta = STATUS_META[curStatus] || STATUS_META.idle;
            pillIcon.textContent = meta.icon;
            pillText.textContent =
                total > 0
                    ? 'QA接力 ' + doneCount + '/' + total
                    : 'QA接力 · 空';
        }


        function getRoleInfo(item) {
            if (item && item.prefixRole === 'part1') {
                return { text: '[前綴1/2]', cls: 'qatp-q-role qatp-q-role-prefix' };
            }
            if (
                item &&
                (item.prefixRole === 'part2_final' || item.prefixRole === 'part2_first')
            ) {
                return { text: '[前綴2/2]', cls: 'qatp-q-role qatp-q-role-prefix' };
            }
            if (
                item &&
                (item.prefixRole === 'single_final' || item.prefixRole === 'single_first')
            ) {
                return { text: '[前綴]', cls: 'qatp-q-role qatp-q-role-prefix' };
            }
            if (item && item.kind === 'prefix_text') {
                return { text: '[前綴]', cls: 'qatp-q-role qatp-q-role-prefix' };
            }
            const fIdx = item && item.fileIndex ? item.fileIndex : 1;
            const fTotal = item && item.fileTotal ? item.fileTotal : 1;
            if (fTotal === 1) {
                return { text: '[首/單]', cls: 'qatp-q-role qatp-q-role-first' };
            }
            if (fIdx === 1) {
                return { text: '[首]', cls: 'qatp-q-role qatp-q-role-first' };
            }
            if (fIdx === fTotal) {
                return item && item.isPrePrefixLastFile
                    ? { text: '[末檔]', cls: 'qatp-q-role qatp-q-role-last' }
                    : { text: '[末]', cls: 'qatp-q-role qatp-q-role-last' };
            }
            return { text: '[' + fIdx + ']', cls: 'qatp-q-role' };
        }


        function renderQueue() {
            clearChildren(queueListEl);
            const total = queue.length;
            if (total === 0) {
                queueListEl.appendChild(
                    createEl('div', { className: 'qatp-queue-empty' }, '佇列為空')
                );
                return;
            }
            const busy = isBusy();
            const showManualOps = !config.autoSliceEnabled;


            for (let i = 0; i < total; i += 1) {
                const item = queue[i];
                const isActive = i === currentIndex && !completedAll;
                const rowClasses = ['qatp-q-item'];
                if (isActive && (busy || machineState === STATE.PAUSED)) {
                    rowClasses.push('qatp-q-active');
                }
                if (item.status === 'done') rowClasses.push('qatp-q-done');
                if (item.status === 'warning') rowClasses.push('qatp-q-warn');


                const row = createEl('div', { className: rowClasses.join(' ') });
                row.appendChild(createEl('span', { className: 'qatp-q-idx' }, String(i + 1)));


                const info = createEl('div', { className: 'qatp-q-info' });
                info.appendChild(
                    createEl('span', { className: 'qatp-q-name', title: item.name }, item.name)
                );
                const metaParts = [];
                if (item.kind === 'prefix_text') {
                    metaParts.push('純文字');
                } else if (item.lines > 0) {
                    metaParts.push('~' + item.lines + ' 行');
                }
                metaParts.push(formatBytes(item.size));
                info.appendChild(createEl('span', { className: 'qatp-q-meta' }, metaParts.join(' · ')));
                row.appendChild(info);


                const role = getRoleInfo(item);
                row.appendChild(createEl('span', { className: role.cls }, role.text));


                const sMeta = STATUS_META[item.status] || STATUS_META.idle;
                row.appendChild(
                    createEl('span', { className: 'qatp-q-status', title: sMeta.label }, sMeta.icon)
                );


                if (showManualOps) {
                    const ops = createEl('div', { className: 'qatp-q-ops' });
                    const upBtn = createEl('button', {
                        type: 'button',
                        className: 'qatp-mini-btn',
                        title: '上移',
                        disabled: busy || i === 0,
                    }, '↑');
                    const downBtn = createEl('button', {
                        type: 'button',
                        className: 'qatp-mini-btn',
                        title: '下移',
                        disabled: busy || i === total - 1,
                    }, '↓');
                    const delBtn = createEl('button', {
                        type: 'button',
                        className: 'qatp-mini-btn',
                        title: '移除此檔',
                        disabled: busy,
                    }, '×');


                    upBtn.addEventListener('click', function () {
                        moveQueueItem(i, -1);
                    });
                    downBtn.addEventListener('click', function () {
                        moveQueueItem(i, 1);
                    });
                    delBtn.addEventListener('click', function () {
                        removeQueueItem(i);
                    });


                    ops.appendChild(upBtn);
                    ops.appendChild(downBtn);
                    ops.appendChild(delBtn);
                    row.appendChild(ops);
                }


                queueListEl.appendChild(row);
            }
        }


        function syncSettingsFormFromConfig() {
            txtFirst.value = config.firstPrompt;
            txtMidDS.value = config.middlePromptDeepSeek;
            txtMidMimo.value = config.middlePromptMimo;
            txtFinal.value = config.finalPrompt;
            inpSetLines.value = String(config.linesPerChunk);
            inpSetWarnMB.value = String(config.largeFileWarnMB);
            chkSetPrefixEnable.checked = config.extractQaPrefixEnabled;
            selSetPrefixTarget.value = config.qaPrefixTarget;
            inpSetPrefixSplitKB.value = String(config.qaPrefixSplitKB);
            inpSetPrefixWarnKB.value = String(config.qaPrefixWarnKB);
        }


        function render() {
            const busy = isBusy();


            // 收合態切換
            pill.style.display = collapsed ? 'inline-flex' : 'none';
            panel.style.display = collapsed ? 'none' : 'flex';


            // 主視圖 vs 設定視圖
            viewMain.style.display = inSettingsView ? 'none' : 'flex';
            viewSettings.style.display = inSettingsView ? 'flex' : 'none';
            btnSettings.title = inSettingsView ? '返回主面板' : '設定提示詞與切片參數';


            // 控制項同步
            chkAutoSlice.checked = config.autoSliceEnabled;
            chkAutoSlice.disabled = busy || isScanning;
            inpLinesQuick.value = String(config.linesPerChunk);
            inpLinesQuick.disabled = busy || isScanning || !config.autoSliceEnabled;
            chkPauseFinal.checked = config.pauseBeforeFinal;


            if (config.autoSliceEnabled) {
                filePicker.removeAttribute('multiple');
                dropzone.textContent = '拖曳單一原檔至此（自動切片｜Sleipnir 150% 縮放建議優先點「選檔案」）';
            } else {
                filePicker.setAttribute('multiple', '');
                dropzone.textContent = '拖曳多檔或資料夾至此（手動接力｜Sleipnir 150% 縮放建議優先點「選檔案」）';
            }


            if (busy || isScanning) {
                dropzone.classList.add('qatp-disabled');
            } else {
                dropzone.classList.remove('qatp-disabled');
            }


            btnPickFile.disabled = busy || isScanning;
            btnPickFolder.disabled = busy || isScanning;
            btnClear.disabled = busy || isScanning || (queue.length === 0 && !sourceFile);


            // 按鈕啟用與標籤
            btnStart.textContent = machineState === STATE.PAUSED ? '▶ 繼續' : '▶ 開始';
            btnStart.disabled = busy || isScanning || queue.length === 0;
            btnPause.disabled = !busy;
            btnNext.disabled = isScanning || queue.length === 0;
            btnReset.disabled = isScanning;


            // 設定頁鎖定
            txtFirst.disabled = busy;
            txtMidDS.disabled = busy;
            txtMidMimo.disabled = busy;
            txtFinal.disabled = busy;
            inpSetLines.disabled = busy;
            inpSetWarnMB.disabled = busy;
            chkSetPrefixEnable.disabled = busy;
            selSetPrefixTarget.disabled = busy;
            inpSetPrefixSplitKB.disabled = busy;
            inpSetPrefixWarnKB.disabled = busy;
            btnSaveSet.disabled = busy;
            btnDefaultSet.disabled = busy;
            setLockNote.style.display = busy ? 'block' : 'none';


            // 摘要
            const total = queue.length;
            let doneCount = 0;
            for (let i = 0; i < total; i += 1) {
                if (queue[i].status === 'done') doneCount += 1;
            }
            if (total === 0) {
                summaryName.textContent = '尚未載入檔案';
                summaryName.title = '';
                summaryStat.textContent = '0/0 包';
            } else if (total === 1) {
                const label = sourceFile ? sourceFile.name : queue[0].name;
                summaryName.textContent = '僅 1 檔 · ' + label;
                summaryName.title = label;
                summaryStat.textContent = doneCount + '/1 包';
            } else if (sourceFile) {
                summaryName.textContent = sourceFile.name + ' (' + formatBytes(sourceFile.size) + ')';
                summaryName.title = sourceFile.name;
                summaryStat.textContent = doneCount + '/' + total + ' 包';
            } else {
                summaryName.textContent = '手動模式 · ' + total + ' 檔';
                summaryName.title = '手動多檔／資料夾模式';
                summaryStat.textContent = doneCount + '/' + total + ' 包';
            }


            setWarning(warningText);
            renderPrefixBar();
            setStatus(statusText, statusKind);
            renderQueue();
            renderPillSummary();
        }


        // ==================== 佇列操作 ====================
        function syncQueueFileIndices() {
            let totalFiles = 0;
            for (let i = 0; i < queue.length; i += 1) {
                if (queue[i].kind !== 'prefix_text') totalFiles += 1;
            }
            let fileOrd = 0;
            for (let i = 0; i < queue.length; i += 1) {
                if (queue[i].kind === 'prefix_text') {
                    queue[i].fileIndex = 0;
                    queue[i].fileTotal = totalFiles;
                } else {
                    fileOrd += 1;
                    queue[i].fileIndex = fileOrd;
                    queue[i].fileTotal = totalFiles;
                }
            }
        }


        function clearQueue(silent) {
            invalidateRun();
            loadToken += 1;
            isScanning = false;
            sourceFile = null;
            prefixInfo = null;
            prefixMeta = null;
            prefixBypassed = false;
            queue = [];
            currentIndex = 0;
            pausedAtFinalConfirm = false;
            finalPauseConfirmed = false;
            completedAll = false;
            startHref = '';
            startOrigin = '';
            allowInitialRouteUpgrade = false;
            inInterPacketGap = false;
            machineState = STATE.IDLE;
            warningText = '';
            if (!silent) {
                setStatus('已清空佇列。', 'normal');
            }
            render();
        }


        function moveQueueItem(index, delta) {
            if (isBusy() || config.autoSliceEnabled) return;
            const target = index + delta;
            if (target < 0 || target >= queue.length) return;
            const tmp = queue[index];
            queue[index] = queue[target];
            queue[target] = tmp;
            if (currentIndex === index) currentIndex = target;
            else if (currentIndex === target) currentIndex = index;
            syncQueueFileIndices();
            render();
        }


        function removeQueueItem(index) {
            if (isBusy() || config.autoSliceEnabled) return;
            if (index < 0 || index >= queue.length) return;
            queue.splice(index, 1);
            if (queue.length === 0) {
                currentIndex = 0;
                machineState = STATE.IDLE;
                completedAll = false;
                pausedAtFinalConfirm = false;
                setStatus('已移除所有檔案。', 'normal');
            } else {
                if (index < currentIndex) currentIndex -= 1;
                if (currentIndex >= queue.length) currentIndex = queue.length - 1;
                syncQueueFileIndices();
            }
            render();
        }


        async function handleIncomingFiles(files) {
            if (isBusy()) return;
            if (!files || files.length === 0) return;


            if (config.autoSliceEnabled) {
                if (files.length > 1) {
                    setWarning(
                        '自動切片模式下請一次僅提供 1 個原檔；如需批次上傳已分拆檔案，請先關閉「自動切片上傳」開關。'
                    );
                    setStatus('已攔截多檔輸入（共 ' + files.length + ' 檔）。', 'warn');
                    render();
                    return;
                }
                await loadSingleFileForAutoSlice(files[0]);
            } else {
                loadMultipleFilesManual(files);
            }
        }


        function assembleQueueWithPrefix(fileSegs, detectedPrefix, bypassed) {
            for (let i = 0; i < fileSegs.length; i += 1) {
                fileSegs[i].attachedPrefix = null;
                fileSegs[i].isPrePrefixLastFile = false;
                fileSegs[i].prePrefixCount = 0;
            }


            if (!detectedPrefix || bypassed || !detectedPrefix.text) {
                return { builtQueue: fileSegs, builtMeta: null };
            }


            const totalBytes = getUtf8ByteLength(detectedPrefix.text);
            const splitLimitBytes = config.qaPrefixSplitKB * 1024;
            const prefixParts =
                totalBytes > splitLimitBytes
                    ? splitPrefixIntoTwoParts(detectedPrefix.text)
                    : [detectedPrefix.text];


            const fileTotal = fileSegs.length;


            if (prefixParts.length === 2) {
                const p1Bytes = getUtf8ByteLength(prefixParts[0]);
                const p2Bytes = getUtf8ByteLength(prefixParts[1]);


                if (config.qaPrefixTarget === 'first') {
                    const prefix1Item = {
                        kind: 'prefix_text',
                        prefixRole: 'part1',
                        isPrePrefixLastFile: false,
                        prePrefixCount: 0,
                        name: '[純文字] QA前綴 1/2',
                        textPayload:
                            prefixParts[0] +
                            '\n\n（以上為獨立覆核任務前綴 1/2，請確認收到即可，勿提前開始審查；待下一包補齊 2/2 與檔案。）',
                        rawPrefixPart: prefixParts[0],
                        attachedPrefix: null,
                        start: 0,
                        end: 0,
                        byteRanges: [],
                        lines: 0,
                        size: p1Bytes,
                        status: 'idle',
                        sent: false,
                        fileRef: null,
                        fileIndex: 0,
                        fileTotal: fileTotal,
                    };
                    const prefix2Item = {
                        kind: 'prefix_text',
                        prefixRole: 'part2_first',
                        isPrePrefixLastFile: false,
                        prePrefixCount: 0,
                        name: '[純文字] QA前綴 2/2',
                        textPayload:
                            prefixParts[1] +
                            '\n\n（以上為獨立覆核任務前綴 2/2，前綴已傳齊，請確認收到即可，接著將依序上傳檔案。）',
                        rawPrefixPart: prefixParts[1],
                        attachedPrefix: null,
                        start: 0,
                        end: 0,
                        byteRanges: [],
                        lines: 0,
                        size: p2Bytes,
                        status: 'idle',
                        sent: false,
                        fileRef: null,
                        fileIndex: 0,
                        fileTotal: fileTotal,
                    };
                    return {
                        builtQueue: [prefix1Item, prefix2Item].concat(fileSegs),
                        builtMeta: { split: true, part1Bytes: p1Bytes, part2Bytes: p2Bytes },
                    };
                }


                // 預設 final 模式：全檔傳完後獨立純文字 1/2 -> 2/2（併入 finalPrompt）
                if (fileTotal >= 2) {
                    fileSegs[fileTotal - 1].isPrePrefixLastFile = true;
                    fileSegs[fileTotal - 1].prePrefixCount = 2;
                }
                const prefix1FinalItem = {
                    kind: 'prefix_text',
                    prefixRole: 'part1',
                    isPrePrefixLastFile: false,
                    prePrefixCount: 0,
                    name: '[純文字] QA前綴 1/2',
                    textPayload:
                        prefixParts[0] +
                        '\n\n（以上為獨立覆核任務前綴 1/2，請確認收到即可，勿提前開始審查；待下一包補齊 2/2 與最終結論指令。）',
                    rawPrefixPart: prefixParts[0],
                    attachedPrefix: null,
                    start: 0,
                    end: 0,
                    byteRanges: [],
                    lines: 0,
                    size: p1Bytes,
                    status: 'idle',
                    sent: false,
                    fileRef: null,
                    fileIndex: 0,
                    fileTotal: fileTotal,
                };
                const prefix2FinalItem = {
                    kind: 'prefix_text',
                    prefixRole: 'part2_final',
                    isPrePrefixLastFile: false,
                    prePrefixCount: 0,
                    name: '[純文字] QA前綴 2/2',
                    textPayload:
                        prefixParts[1] +
                        '\n\n（以上為獨立覆核任務前綴 2/2，所有檔案與前綴均已傳齊。）',
                    rawPrefixPart: prefixParts[1],
                    attachedPrefix: null,
                    start: 0,
                    end: 0,
                    byteRanges: [],
                    lines: 0,
                    size: p2Bytes,
                    status: 'idle',
                    sent: false,
                    fileRef: null,
                    fileIndex: 0,
                    fileTotal: fileTotal,
                };
                return {
                    builtQueue: fileSegs.concat([prefix1FinalItem, prefix2FinalItem]),
                    builtMeta: { split: true, part1Bytes: p1Bytes, part2Bytes: p2Bytes },
                };
            }


            // 未拆分單段獨立純文字包
            const singleBytes = getUtf8ByteLength(prefixParts[0]);
            if (config.qaPrefixTarget === 'first') {
                const prefixSingleFirst = {
                    kind: 'prefix_text',
                    prefixRole: 'single_first',
                    isPrePrefixLastFile: false,
                    prePrefixCount: 0,
                    name: '[純文字] QA前綴',
                    textPayload:
                        prefixParts[0] +
                        '\n\n（以上為獨立覆核任務前綴，請確認收到即可，接著將依序上傳檔案。）',
                    rawPrefixPart: prefixParts[0],
                    attachedPrefix: null,
                    start: 0,
                    end: 0,
                    byteRanges: [],
                    lines: 0,
                    size: singleBytes,
                    status: 'idle',
                    sent: false,
                    fileRef: null,
                    fileIndex: 0,
                    fileTotal: fileTotal,
                };
                return {
                    builtQueue: [prefixSingleFirst].concat(fileSegs),
                    builtMeta: { split: false, part1Bytes: singleBytes, part2Bytes: 0 },
                };
            }


            if (fileTotal >= 2) {
                fileSegs[fileTotal - 1].isPrePrefixLastFile = true;
                fileSegs[fileTotal - 1].prePrefixCount = 1;
            }
            const prefixSingleFinal = {
                kind: 'prefix_text',
                prefixRole: 'single_final',
                isPrePrefixLastFile: false,
                prePrefixCount: 0,
                name: '[純文字] QA前綴',
                textPayload: prefixParts[0],
                rawPrefixPart: prefixParts[0],
                attachedPrefix: null,
                start: 0,
                end: 0,
                byteRanges: [],
                lines: 0,
                size: singleBytes,
                status: 'idle',
                sent: false,
                fileRef: null,
                fileIndex: 0,
                fileTotal: fileTotal,
            };
            return {
                builtQueue: fileSegs.concat([prefixSingleFinal]),
                builtMeta: { split: false, part1Bytes: singleBytes, part2Bytes: 0 },
            };
        }


        async function loadSingleFileForAutoSlice(file, options) {
            const myToken = ++loadToken;
            const preserveBypass = Boolean(options && options.preserveBypass);
            const keepCachedPrefix = Boolean(preserveBypass && sourceFile === file);
            const extraWarning = options && options.extraWarning ? String(options.extraWarning) : '';


            invalidateRun();
            machineState = STATE.IDLE;
            currentIndex = 0;
            pausedAtFinalConfirm = false;
            finalPauseConfirmed = false;
            completedAll = false;
            startHref = '';
            startOrigin = '';
            allowInitialRouteUpgrade = false;
            inInterPacketGap = false;
            queue = [];


            if (!preserveBypass) {
                prefixBypassed = false;
            }
            if (!keepCachedPrefix) {
                prefixInfo = null;
                prefixMeta = null;
            }
            sourceFile = null;
            warningText = buildAutoSliceWarnings(file, prefixInfo, prefixBypassed, prefixMeta, extraWarning);


            isScanning = true;
            setStatus('正在分塊掃描換行偏移（256 KB）：0%…', 'normal');
            render();


            try {
                let detectedPrefix = keepCachedPrefix ? prefixInfo : null;
                if (!keepCachedPrefix && config.extractQaPrefixEnabled) {
                    setStatus('正在輕掃 QA 前綴區段（256 KB 分塊）…', 'normal');
                    const prefixRes = await detectQaPrefixRange(file, function () {
                        return myToken !== loadToken;
                    });
                    if (myToken !== loadToken || prefixRes.cancelled) return;
                    detectedPrefix = prefixRes.prefixInfo;
                }


                const skipRange =
                    detectedPrefix && !prefixBypassed
                        ? { start: detectedPrefix.start, end: detectedPrefix.end }
                        : null;


                const res = await indexFileByLineBytes(
                    file,
                    config.linesPerChunk,
                    skipRange,
                    function (pct) {
                        if (myToken !== loadToken) return;
                        setStatus('正在分塊掃描換行偏移（256 KB）：' + pct + '%…', 'normal');
                    },
                    function () {
                        return myToken !== loadToken;
                    }
                );
                if (myToken !== loadToken || res.cancelled) return;


                if (res.empty) {
                    isScanning = false;
                    prefixInfo = null;
                    prefixMeta = null;
                    prefixBypassed = false;
                    warningText = buildAutoSliceWarnings(file, null, false, null, extraWarning);
                    setStatus('檔案內容為空，無可切片內容。', 'warn');
                    render();
                    return;
                }


                const assembled = assembleQueueWithPrefix(res.segments, detectedPrefix, prefixBypassed);


                sourceFile = file;
                prefixInfo = detectedPrefix;
                prefixMeta = assembled.builtMeta;
                queue = assembled.builtQueue;
                isScanning = false;
                warningText = buildAutoSliceWarnings(file, prefixInfo, prefixBypassed, prefixMeta, extraWarning);


                let prefixNote = '';
                if (prefixInfo && !prefixBypassed) {
                    if (prefixMeta && prefixMeta.split) {
                        prefixNote =
                            '（已拆 2 段純文字 QA 前綴：' +
                            (prefixMeta.part1Bytes / 1024).toFixed(1) +
                            '／' +
                            (prefixMeta.part2Bytes / 1024).toFixed(1) +
                            ' KB）';
                    } else {
                        prefixNote = '（已剝離獨立純文字 QA 前綴 ' + (prefixInfo.size / 1024).toFixed(1) + ' KB）';
                    }
                } else if (prefixInfo && prefixBypassed) {
                    prefixNote = '（已還原整檔直切）';
                }


                let okMsg;
                if (res.segments.length === 1 && queue.length === 1) {
                    okMsg =
                        '已載入單檔（僅 1 檔，將採首包 Option C 規則，不觸發末包前暫停）' + prefixNote + '。';
                } else {
                    okMsg =
                        '切片索引建立完成：共 ' +
                        queue.length +
                        ' 包（附件 ' +
                        res.segments.length +
                        ' 包，每包上限 ' +
                        config.linesPerChunk +
                        ' 行）' +
                        prefixNote +
                        '。';
                }


                if (extraWarning) {
                    setStatus(extraWarning.replace(/^⚠️\s*/, '') + '；' + okMsg, 'warn');
                } else {
                    setStatus(okMsg, 'ok');
                }
                render();
            } catch (err) {
                if (myToken !== loadToken) return;
                isScanning = false;
                setStatus('讀取／掃描檔案失敗：' + (err && err.message ? err.message : String(err)), 'error');
                render();
            }
        }


        function loadMultipleFilesManual(files) {
            loadToken += 1;
            isScanning = false;
            invalidateRun();
            machineState = STATE.IDLE;
            currentIndex = 0;
            pausedAtFinalConfirm = false;
            finalPauseConfirmed = false;
            completedAll = false;
            sourceFile = null;
            prefixInfo = null;
            prefixMeta = null;
            prefixBypassed = false;
            startHref = '';
            startOrigin = '';
            allowInitialRouteUpgrade = false;
            inInterPacketGap = false;
            warningText = '';


            const sorted = files.slice().sort(compareNaturalFiles);
            queue = sorted.map(function (f, idx) {
                return {
                    kind: 'file',
                    prefixRole: '',
                    isPrePrefixLastFile: false,
                    prePrefixCount: 0,
                    textPayload: '',
                    rawPrefixPart: '',
                    attachedPrefix: null,
                    start: 0,
                    end: f.size,
                    byteRanges: [{ start: 0, end: f.size }],
                    lines: 0,
                    size: f.size,
                    name: f.name,
                    status: 'idle',
                    sent: false,
                    fileRef: f,
                    fileIndex: idx + 1,
                    fileTotal: sorted.length,
                };
            });


            if (queue.length === 1) {
                setStatus('已載入 1 個檔案（僅 1 檔，不觸發末包前暫停）。', 'ok');
            } else {
                setStatus('已載入並依自然數字排序 ' + queue.length + ' 個檔案。', 'ok');
            }
            render();
        }


        // ==================== 三段式提示詞決策與獨立純文字 QA 前綴 ====================
        function isPrefixAlreadyInTextarea(existingTextareaText, targetPrefixText) {
            if (!existingTextareaText || !targetPrefixText) return false;
            return (
                normalizeNewlinesForCompare(existingTextareaText).indexOf(
                    normalizeNewlinesForCompare(targetPrefixText)
                ) !== -1
            );
        }


        function resolvePromptForPacket(item, index0Based, total, existingTextareaText) {
            const hasExisting = Boolean(existingTextareaText && existingTextareaText.trim().length > 0);
            let prompt = '';
            let keepExisting = false;
            let hasInjectedPrefix = false;


            if (item && item.kind === 'prefix_text') {
                hasInjectedPrefix = true;
                const dedupTarget = item.rawPrefixPart || item.textPayload;
                const fileTot = item.fileTotal || 1;
                let fullPayload = item.textPayload;


                if (
                    item.prefixRole === 'part2_final' ||
                    item.prefixRole === 'single_final'
                ) {
                    const finalText = replaceTemplateVars(config.finalPrompt, fileTot, fileTot);
                    if (finalText && finalText.trim().length > 0) {
                        fullPayload = item.textPayload + '\n\n' + finalText;
                    }
                }


                if (hasExisting && isPrefixAlreadyInTextarea(existingTextareaText, dedupTarget)) {
                    keepExisting = true;
                    prompt = existingTextareaText;
                } else if (index0Based === 0 && hasExisting) {
                    keepExisting = false;
                    prompt = existingTextareaText + '\n\n' + fullPayload;
                } else {
                    keepExisting = false;
                    prompt = fullPayload;
                }


                if (adapter.requiresNonEmptyPrompt && (!prompt || prompt.trim().length === 0)) {
                    keepExisting = false;
                    prompt = '1';
                }


                return {
                    prompt: prompt,
                    keepExisting: keepExisting,
                    hasInjectedPrefix: hasInjectedPrefix,
                };
            }


            const fileIdx = item && item.fileIndex ? item.fileIndex : index0Based + 1;
            const fileTot = item && item.fileTotal ? item.fileTotal : total;
            const isFirstFile = fileIdx === 1;
            const isLastFile = fileIdx === fileTot;


            if (item && item.isPrePrefixLastFile && fileTot >= 2) {
                prompt =
                    item.prePrefixCount === 2
                        ? '全部檔案已傳完（共 ' +
                          fileTot +
                          ' 檔），收到確認即可，接著將分 2 段傳送獨立覆核任務前綴，請勿提前開始審查。'
                        : '全部檔案已傳完（共 ' +
                          fileTot +
                          ' 檔），收到確認即可，接著將傳送獨立覆核任務前綴，請勿提前開始審查。';
            } else if (isFirstFile) {
                if (fileTot === 1 && index0Based > 0) {
                    // first 模式（前綴在前）之唯一檔案包，作為最終結論送出包
                    if (hasExisting) {
                        keepExisting = true;
                        prompt = existingTextareaText;
                    } else {
                        prompt = replaceTemplateVars(config.finalPrompt, fileIdx, fileTot);
                    }
                } else if (hasExisting) {
                    // Option C：框有字保留不覆蓋；空框帶首包模板（單檔 N=1 同規則）
                    keepExisting = true;
                    prompt = existingTextareaText;
                } else {
                    prompt = replaceTemplateVars(config.firstPrompt, fileIdx, fileTot);
                }
            } else if (isLastFile) {
                prompt = replaceTemplateVars(config.finalPrompt, fileIdx, fileTot);
            } else {
                const tpl =
                    adapter.id === 'mimo'
                        ? config.middlePromptMimo
                        : config.middlePromptDeepSeek;
                prompt = replaceTemplateVars(tpl, fileIdx, fileTot);
            }


            // MiMo 強制非空保底：第 1 輪墊 "1"，第 2 輪起墊當前包序 "{i}"（異常 fallback "2"）
            if (adapter.requiresNonEmptyPrompt && (!prompt || prompt.trim().length === 0)) {
                keepExisting = false;
                if (fileIdx === 1 && index0Based === 0) {
                    prompt = '1';
                } else {
                    prompt = Number.isInteger(fileIdx) && fileIdx >= 2 ? String(fileIdx) : '2';
                }
            }


            return {
                prompt: prompt,
                keepExisting: keepExisting,
                hasInjectedPrefix: hasInjectedPrefix,
            };
        }


        // ==================== 非同步世代鎖與 SPA 換頁煞車 ====================
        function normalizeRoutePath(pathname) {
            return (pathname || '/').replace(/\/+$/, '') || '/';
        }


        function normalizeRouteHash(hash) {
            return (hash || '').split('?')[0].replace(/\/+$/, '');
        }


        function summarizeRouteForDiag(href) {
            if (!href) return '(none)';
            try {
                const u = new URL(href);
                const h = u.hash ? u.hash.slice(0, 24) : '';
                return u.pathname + h;
            } catch (_err) {
                return String(href).slice(0, 48);
            }
        }


        function isBlankNewChatPath(adapterId, pathname, hash) {
            const cleanPath = normalizeRoutePath(pathname);
            const cleanHash = normalizeRouteHash(hash);
            if (adapterId === 'deepseek') {
                return cleanPath === '/';
            }
            if (adapterId === 'mimo') {
                if ((cleanPath === '/' || cleanPath === '/studio') && (cleanHash === '' || cleanHash === '#/c')) {
                    return true;
                }
                return cleanPath === '/chat' || cleanPath === '/new' || cleanPath === '/home';
            }
            return false;
        }


        function isNewSessionPath(adapterId, pathname, hash) {
            const cleanPath = normalizeRoutePath(pathname);
            const cleanHash = normalizeRouteHash(hash);
            if (adapterId === 'deepseek') {
                return cleanPath.indexOf('/a/chat/s/') === 0 && cleanPath.length > '/a/chat/s/'.length;
            }
            if (adapterId === 'mimo') {
                if ((cleanPath === '/' || cleanPath === '/studio') && MIMO_SESSION_HASH_RE.test(cleanHash)) {
                    return true;
                }
                if (
                    cleanPath !== '/' &&
                    cleanPath !== '/studio' &&
                    cleanPath !== '/chat' &&
                    cleanPath !== '/new' &&
                    cleanPath !== '/home'
                ) {
                    return true;
                }
                return false;
            }
            return false;
        }


        function captureStartRoute() {
            startHref = location.href;
            startOrigin = location.origin;
            allowInitialRouteUpgrade = isBlankNewChatPath(adapter.id, location.pathname, location.hash);
        }


        function isRouteStillValid() {
            if (!startHref || location.href === startHref) return true;
            const inFirstPacketWindow =
                currentIndex === 0 || (inInterPacketGap && currentIndex === 1);
            if (
                allowInitialRouteUpgrade &&
                location.origin === startOrigin &&
                inFirstPacketWindow &&
                isNewSessionPath(adapter.id, location.pathname, location.hash)
            ) {
                allowInitialRouteUpgrade = false;
                startHref = location.href;
                return true;
            }
            return false;
        }


        function invalidateRun() {
            currentRunId += 1;
            inInterPacketGap = false;
            if (activeTimerId !== null) {
                window.clearTimeout(activeTimerId);
                activeTimerId = null;
            }
            if (activeSleepResolve !== null) {
                const resolvePending = activeSleepResolve;
                activeSleepResolve = null;
                resolvePending(false);
            }
        }


        function isRunValid(myRunId) {
            if (myRunId !== currentRunId) return false;
            if (!isRouteStillValid()) {
                pauseDueToNavigation();
                return false;
            }
            return true;
        }


        function pauseDueToNavigation() {
            const prevRoute = summarizeRouteForDiag(startHref);
            const curRoute = summarizeRouteForDiag(location.href);
            invalidateRun();
            machineState = STATE.PAUSED;
            if (queue[currentIndex]) {
                queue[currentIndex].status = 'warning';
            }
            setStatus(
                '⚠️ 偵測到頁面切換（SPA 導航：' + prevRoute + ' → ' + curRoute + '），已自動暫停接力。',
                'error'
            );
            render();
        }


        function sleep(ms, myRunId) {
            return new Promise(function (resolve) {
                if (!isRunValid(myRunId)) {
                    resolve(false);
                    return;
                }
                activeSleepResolve = resolve;
                activeTimerId = window.setTimeout(function () {
                    activeTimerId = null;
                    const doneResolve = activeSleepResolve;
                    activeSleepResolve = null;
                    if (doneResolve) {
                        doneResolve(isRunValid(myRunId));
                    }
                }, ms);
            });
        }


        function startRunLoop() {
            const myRunId = currentRunId;
            runLoop(myRunId).catch(function (err) {
                pauseWithError(
                    '未預期執行錯誤：' + (err && err.message ? err.message : String(err)),
                    currentIndex
                );
            });
        }


        function pauseWithError(message, itemIndex, skipDefaultHint) {
            invalidateRun();
            machineState = STATE.PAUSED;
            pausedAtFinalConfirm = false;
            if (typeof itemIndex === 'number' && queue[itemIndex]) {
                queue[itemIndex].status = 'warning';
            }
            const suffix = skipDefaultHint
                ? ''
                : '（可按「▶ 繼續」重試或「⏭ 手動下一包」推進）';
            setStatus('⚠️ ' + message + suffix, 'error');
            render();
        }


        // ==================== 單包完整派發時序鏈（13 步） ====================
        async function runLoop(myRunId) {
            while (currentIndex < queue.length) {
                if (!isRunValid(myRunId)) return;


                const total = queue.length;
                const idx = currentIndex;
                const k = idx + 1;
                const item = queue[idx];
                const isPrefixText = item.kind === 'prefix_text';


                // 步驟 1：末包前暫停人工確認（單檔 N=1 不觸發）
                if (
                    total >= 2 &&
                    idx === total - 1 &&
                    config.pauseBeforeFinal &&
                    !finalPauseConfirmed
                ) {
                    invalidateRun();
                    machineState = STATE.PAUSED;
                    pausedAtFinalConfirm = true;
                    item.status = 'warning';
                    setStatus(
                        '⚠️ 已到達末包 [' + k + '/' + total + ']，請確認前文無誤後按「▶ 繼續」或「⏭ 手動下一包」送出結論請求。',
                        'warn'
                    );
                    render();
                    return;
                }


                machineState = STATE.RUNNING;
                pausedAtFinalConfirm = false;
                item.status = 'sending';
                setStatus(
                    isPrefixText
                        ? '🚀 [' + k + '/' + total + '] 正在準備送出 ' + item.name + '…'
                        : '🚀 [' + k + '/' + total + '] 正在注入附件 ' + item.name + '…',
                    'normal'
                );
                render();


                // 取得宿主 DOM 節點
                const textarea = adapter.getTextarea();
                const fileInput = isPrefixText ? null : adapter.getFileInput(textarea);
                if (!textarea) {
                    pauseWithError('找不到網站輸入框 textarea', idx);
                    return;
                }
                if (!isPrefixText && !fileInput) {
                    pauseWithError('找不到網站原生檔案輸入節點 input[type="file"]', idx);
                    return;
                }


                // MiMo 未登入／未水合態防護
                if (
                    adapter.id === 'mimo' &&
                    MIMO_UNHYDRATED_RE.test(textarea.placeholder || '') &&
                    !adapter.isSendButtonReady(adapter.getSendButton(textarea))
                ) {
                    pauseWithError(
                        'MiMo 頁面尚未完成登入或水合（偵測到「登录」提示且送出鈕禁用），請確認已登入並重新整理頁面',
                        idx
                    );
                    return;
                }


                // 步驟 3 前置：快照氣泡節點身分集（DS-01）與起跑訊號基準 prevStartSignalCount
                const prevAiBubbles = adapter.getAiBubbles();
                const prevAiCount = prevAiBubbles.length;
                const prevBubbleSet = new Set(prevAiBubbles);
                const prevLastBubble = prevAiCount > 0 ? prevAiBubbles[prevAiCount - 1] : null;
                const prevStartSignalCount =
                    typeof adapter.getStartSignalCount === 'function'
                        ? adapter.getStartSignalCount()
                        : 0;


                if (!isPrefixText) {
                    // 步驟 2：具現化 File_k（Lazy slice）
                    let fileObj = null;
                    try {
                        fileObj = materializeFileForItem(item, sourceFile);
                    } catch (err) {
                        pauseWithError('切片打包失敗：' + (err && err.message ? err.message : String(err)), idx);
                        return;
                    }


                    // 步驟 3：膠囊基準 prevCount
                    const initialSendBtn = adapter.getSendButton(textarea);
                    const composerContainer = getComposerContainer(textarea, initialSendBtn, fileInput);
                    const pillBaseline = collectScopeTextAndPillStats(item.name, composerContainer);


                    // 步驟 4：透過 DataTransfer 注入並派發冒泡 change（不查 files.length）
                    try {
                        const dt = new DataTransfer();
                        dt.items.add(fileObj);
                        fileInput.files = dt.files;
                        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
                    } catch (err) {
                        fileObj = null;
                        pauseWithError('DataTransfer 注入失敗：' + (err && err.message ? err.message : String(err)), idx);
                        return;
                    }


                    // 立即釋放區域 File_k 引用（保持常駐記憶體最小化）
                    const targetFileName = item.name;
                    fileObj = null;


                    // 步驟 5：輪詢膠囊出現（最長 10s）
                    const pillDeadline = Date.now() + UPLOAD_PILL_TIMEOUT_MS;
                    let pillDetected = false;
                    while (Date.now() < pillDeadline) {
                        const okSleep = await sleep(POLL_INTERVAL_MS, myRunId);
                        if (!okSleep) return;


                        const liveTa = adapter.getTextarea() || textarea;
                        const liveSend = adapter.getSendButton(liveTa);
                        const liveFile = adapter.getFileInput(liveTa);
                        const liveComposer = getComposerContainer(liveTa, liveSend, liveFile);
                        const stats = collectScopeTextAndPillStats(targetFileName, liveComposer);


                        if (
                            stats.exactTextCount > pillBaseline.exactTextCount ||
                            stats.pageExactCount > pillBaseline.pageExactCount ||
                            stats.attrOrChipMatches > pillBaseline.attrOrChipMatches
                        ) {
                            pillDetected = true;
                            break;
                        }
                        const remainSec = Math.ceil((pillDeadline - Date.now()) / 1000);
                        setStatus(
                            '🚀 [' + k + '/' + total + '] 等待附件膠囊掛載（剩餘 ' + Math.max(0, remainSec) + 's）…',
                            'normal'
                        );
                    }


                    if (!pillDetected) {
                        pauseWithError('等待附件膠囊逾時（10s），未偵測到 ' + targetFileName, idx);
                        return;
                    }
                }


                // 步驟 6：依三段式真值表與獨立前綴設定決定提示詞（含 HF-01 防重複）
                const activeTa = adapter.getTextarea();
                if (!activeTa) {
                    pauseWithError('寫入提示詞前找不到輸入框 textarea', idx);
                    return;
                }
                const resolved = resolvePromptForPacket(item, idx, total, activeTa.value);


                // 步驟 7：以原生 HTMLTextAreaElement setter 寫入並派發冒泡 input（保留原換行；長前綴保留 focus）
                if (resolved.hasInjectedPrefix && typeof activeTa.focus === 'function') {
                    activeTa.focus();
                }
                if (!resolved.keepExisting) {
                    setNativeTextareaValue(activeTa, resolved.prompt);
                }


                // 步驟 8：等待 settle（長前綴 700ms／常規 300ms）後驗證送出鈕可用（上限 3s）
                const settleDelayMs = resolved.hasInjectedPrefix
                    ? PREFIX_SETTLE_DELAY_MS
                    : NORMAL_SETTLE_DELAY_MS;
                const okSettle = await sleep(settleDelayMs, myRunId);
                if (!okSettle) return;


                const sendReadyDeadline = Date.now() + SEND_BTN_READY_TIMEOUT_MS;
                let readySendBtn = null;
                while (Date.now() < sendReadyDeadline) {
                    const liveTa = adapter.getTextarea() || activeTa;
                    const candidate = adapter.getSendButton(liveTa);
                    if (adapter.isSendButtonReady(candidate)) {
                        readySendBtn = candidate;
                        break;
                    }
                    const okPoll = await sleep(150, myRunId);
                    if (!okPoll) return;
                }


                if (!readySendBtn) {
                    const diagTa = adapter.getTextarea() || activeTa;
                    const diagBtn = adapter.getSendButton(diagTa);
                    const btnDesc = diagBtn
                        ? 'exists(disabled=' + Boolean(diagBtn.disabled) + ',aria=' + String(diagBtn.getAttribute('aria-disabled')) + ')'
                        : 'null';
                    const shortHash = (location.hash || '').slice(0, 32);
                    pauseWithError(
                        '送出按鈕未解鎖逾時（3s｜btn:' + btnDesc + '｜hash:' + (shortHash || '(none)') + '），請確認頁面狀態',
                        idx
                    );
                    return;
                }


                // 步驟 9：點擊前硬護欄（MM-02），記錄送出前輸入框長度快照，點擊送出鈕並標記 sent
                const taBeforeSend = adapter.getTextarea() || activeTa;
                const preSendLen = (taBeforeSend.value || '').trim().length;
                const liveSendBtn = adapter.getSendButton(taBeforeSend) || readySendBtn;
                if (adapter.isGenerating(liveSendBtn) || !adapter.isSendButtonReady(liveSendBtn)) {
                    pauseWithError(
                        '安全護欄攔截：偵測到送出鈕已處於停止／生成中態，已禁止點擊以避免誤停 AI 回覆',
                        idx
                    );
                    return;
                }
                try {
                    liveSendBtn.click();
                    item.sent = true;
                } catch (err) {
                    pauseWithError('點擊送出鈕失敗：' + (err && err.message ? err.message : String(err)), idx);
                    return;
                }


                machineState = STATE.WAITING_AI;
                item.status = 'waiting';
                setStatus('👀 [' + k + '/' + total + '] 已送出，鎖一：等待 AI 起跑訊號…', 'normal');
                render();


                // 步驟 10：鎖一（起跑訊號，DeepSeek 10s ／ MiMo 25s）
                const lock1Ms = adapter.lock1TimeoutMs || LOCK1_START_TIMEOUT_MS;
                const lock1Deadline = Date.now() + lock1Ms;
                const lock1Sec = Math.round(lock1Ms / 1000);
                let started = false;
                while (Date.now() < lock1Deadline) {
                    const okPoll = await sleep(POLL_INTERVAL_MS, myRunId);
                    if (!okPoll) return;


                    const curBubbles = adapter.getAiBubbles();
                    const liveTa = adapter.getTextarea();
                    const liveSend = adapter.getSendButton(liveTa);
                    const curStartSignalCount =
                        typeof adapter.getStartSignalCount === 'function'
                            ? adapter.getStartSignalCount()
                            : 0;


                    const bubbleIncreased = hasNewAiBubble(
                        curBubbles,
                        prevAiCount,
                        prevBubbleSet,
                        prevLastBubble
                    );
                    const inputCleared =
                        preSendLen > 0 && liveTa && (liveTa.value || '').trim().length === 0;
                    const generatingFlag = adapter.isGenerating(liveSend);
                    const startSignalIncreased = curStartSignalCount > prevStartSignalCount;


                    if (bubbleIncreased || inputCleared || generatingFlag || startSignalIncreased) {
                        started = true;
                        break;
                    }
                }


                if (!started) {
                    const finalBubbles = adapter.getAiBubbles();
                    const finalTa = adapter.getTextarea();
                    const finalTaLen = finalTa ? (finalTa.value || '').trim().length : -1;
                    const finalThinkCount =
                        typeof adapter.getStartSignalCount === 'function'
                            ? adapter.getStartSignalCount()
                            : 0;
                    pauseWithError(
                        '鎖一逾時（' +
                            lock1Sec +
                            's｜ai:' +
                            prevAiCount +
                            '→' +
                            finalBubbles.length +
                            '｜ta:' +
                            preSendLen +
                            '→' +
                            finalTaLen +
                            '｜think:' +
                            prevStartSignalCount +
                            '→' +
                            finalThinkCount +
                            '｜sent=true）。若頁面 AI 已開始思考／回覆，請按「⏭ 手動下一包」推進，勿按「▶ 繼續」以免重複送出！',
                        idx,
                        true
                    );
                    return;
                }


                // 步驟 11：鎖二（吐完訊號，DeepSeek 120s 軟展延至 360s ／ MiMo 180s）
                const lock2Start = Date.now();
                const baseWatchSec = Math.round(adapter.watchdogMs / 1000);
                let softDeadline = lock2Start + adapter.watchdogMs;
                const hardDeadline = lock2Start + (adapter.watchdogHardCapMs || adapter.watchdogMs);
                const hardSec = Math.round((hardDeadline - lock2Start) / 1000);
                const hasExtension = hardDeadline > softDeadline;


                let finished = false;
                let sawNewBubble = false;
                let lastObservedLen = -1;
                let lastTextChangeAt = Date.now();
                let lastActivitySig = '';


                while (Date.now() < softDeadline) {
                    const okPoll = await sleep(POLL_INTERVAL_MS, myRunId);
                    if (!okPoll) return;


                    const curBubbles = adapter.getAiBubbles();
                    const isNewBubble = hasNewAiBubble(
                        curBubbles,
                        prevAiCount,
                        prevBubbleSet,
                        prevLastBubble
                    );


                    if (isNewBubble) {
                        sawNewBubble = true;
                        const latestBubble = curBubbles[curBubbles.length - 1];


                        // MM-04：優先檢查是否已被用戶／系統中止
                        if (typeof adapter.checkBubbleAborted === 'function') {
                            const abortReason = adapter.checkBubbleAborted(latestBubble, curBubbles);
                            if (abortReason) {
                                pauseWithError(
                                    '偵測到 AI 回覆已被停止，未完成本回合（' +
                                        abortReason +
                                        '｜sent=true）。請確認是否重送或改按「⏭ 手動下一包」推進！',
                                    idx,
                                    true
                                );
                                return;
                            }
                        }


                        // 靜默時鐘（僅追蹤正文長度，不被思考區跳表干擾）
                        const curTextLen = adapter.getBubbleText(latestBubble).length;
                        if (curTextLen !== lastObservedLen) {
                            lastObservedLen = curTextLen;
                            lastTextChangeAt = Date.now();
                        }
                        const silenceElapsed = Date.now() - lastTextChangeAt;
                        if (adapter.checkBubbleComplete(latestBubble, curBubbles, silenceElapsed)) {
                            finished = true;
                            break;
                        }


                        // DS-03：活動軟展延（僅當 hardDeadline > softDeadline）
                        if (hasExtension) {
                            const curActivitySig =
                                typeof adapter.getBubbleActivitySig === 'function'
                                    ? adapter.getBubbleActivitySig(latestBubble, curBubbles)
                                    : String(curTextLen);
                            const activityChanged = curActivitySig !== lastActivitySig;
                            if (activityChanged) {
                                lastActivitySig = curActivitySig;
                            }
                            const liveTa = adapter.getTextarea();
                            const liveSend = adapter.getSendButton(liveTa);
                            const generatingNow = adapter.isGenerating(liveSend);
                            if (
                                (activityChanged || generatingNow) &&
                                softDeadline - Date.now() < SOFT_EXTEND_STEP_MS
                            ) {
                                softDeadline = Math.min(
                                    hardDeadline,
                                    Math.max(softDeadline, Date.now() + SOFT_EXTEND_STEP_MS)
                                );
                            }
                        }
                    } else if (hasExtension) {
                        const liveTa = adapter.getTextarea();
                        const liveSend = adapter.getSendButton(liveTa);
                        if (
                            adapter.isGenerating(liveSend) &&
                            softDeadline - Date.now() < SOFT_EXTEND_STEP_MS
                        ) {
                            softDeadline = Math.min(
                                hardDeadline,
                                Math.max(softDeadline, Date.now() + SOFT_EXTEND_STEP_MS)
                            );
                        }
                    }


                    const elapsedSec = Math.round((Date.now() - lock2Start) / 1000);
                    const curCapSec = Math.round((softDeadline - lock2Start) / 1000);
                    const timeDesc =
                        hasExtension && curCapSec > baseWatchSec
                            ? elapsedSec + 's / ' + curCapSec + 's，上限 ' + hardSec + 's'
                            : elapsedSec + 's / ' + curCapSec + 's';
                    setStatus(
                        '👀 [' + k + '/' + total + '] 等待 AI 回覆完成…（' + timeDesc + '）',
                        'normal'
                    );
                }


                // 步驟 12：逾時轉 PAUSED 紅警（DS-02 完整診斷＋防誤重送）；通過標記 ✅
                if (!finished) {
                    const finalCurBubbles = adapter.getAiBubbles();
                    const finalElapsedSec = Math.round((Date.now() - lock2Start) / 1000);
                    const finalSilenceSec =
                        lastObservedLen >= 0
                            ? Math.round((Date.now() - lastTextChangeAt) / 1000)
                            : 0;
                    const finalLatestBubble =
                        finalCurBubbles.length > 0
                            ? finalCurBubbles[finalCurBubbles.length - 1]
                            : null;
                    const finalDiag =
                        sawNewBubble &&
                        finalLatestBubble &&
                        typeof adapter.getBubbleCompleteDiag === 'function'
                            ? adapter.getBubbleCompleteDiag(
                                  finalLatestBubble,
                                  finalCurBubbles,
                                  Date.now() - lastTextChangeAt
                              )
                            : 'noNewBubble';
                    pauseWithError(
                        '鎖二看門狗逾時（' +
                            finalElapsedSec +
                            's/' +
                            hardSec +
                            's｜ai:' +
                            prevAiCount +
                            '→' +
                            finalCurBubbles.length +
                            '｜newNode:' +
                            sawNewBubble +
                            '｜len:' +
                            lastObservedLen +
                            '｜silence:' +
                            finalSilenceSec +
                            's｜' +
                            finalDiag +
                            '｜sent=true）。若 AI 已回覆完畢，請按「⏭ 手動下一包」推進，勿按「▶ 繼續」以免重複送出！',
                        idx,
                        true
                    );
                    return;
                }


                item.status = 'done';
                setStatus('✅ [' + k + '/' + total + '] 本包已完成。', 'ok');
                render();


                // 步驟 13：推進下一包或宣告完成
                if (currentIndex < queue.length - 1) {
                    currentIndex += 1;
                    inInterPacketGap = true;
                    const okGap = await sleep(INTER_PACKET_DELAY_MS, myRunId);
                    inInterPacketGap = false;
                    if (!okGap) return;
                } else {
                    currentIndex = queue.length;
                    completedAll = true;
                    finalPauseConfirmed = false;
                    pausedAtFinalConfirm = false;
                    machineState = STATE.IDLE;
                    setStatus('🎉 全部接力完成（共 ' + total + ' 包）！', 'ok');
                    render();
                    return;
                }
            }
        }


        // ==================== 按鈕與互動事件綁定 ====================
        btnCollapse.addEventListener('click', function () {
            collapsed = true;
            saveCollapsed(true);
            render();
            clampToViewport(false);
        });


        btnSettings.addEventListener('click', function () {
            inSettingsView = !inSettingsView;
            if (inSettingsView) {
                syncSettingsFormFromConfig();
            }
            render();
        });


        btnBackSet.addEventListener('click', function () {
            inSettingsView = false;
            render();
        });


        btnTogglePrefix.addEventListener('click', function () {
            if (isBusy() || isScanning || !sourceFile || !prefixInfo) return;
            prefixBypassed = !prefixBypassed;
            loadSingleFileForAutoSlice(sourceFile, { preserveBypass: true });
        });


        chkAutoSlice.addEventListener('change', function () {
            if (isBusy() || isScanning) {
                chkAutoSlice.checked = config.autoSliceEnabled;
                return;
            }
            const hadItems = queue.length > 0 || sourceFile !== null;
            config = saveConfig(Object.assign({}, config, { autoSliceEnabled: chkAutoSlice.checked }));
            if (hadItems) {
                clearQueue(true);
                setStatus('已切換模式並清空前一模式之佇列，請重新載入檔案。', 'warn');
            } else {
                warningText = '';
                setStatus(
                    config.autoSliceEnabled
                        ? '已切換為自動切片上傳模式（256 KB 惰性分塊）。'
                        : '已切換為手動多檔／資料夾模式（自然數字排序）。',
                    'normal'
                );
                render();
            }
        });


        inpLinesQuick.addEventListener('change', function () {
            if (isBusy() || isScanning) return;
            const rawLines = inpLinesQuick.value.trim();
            const val = rawLines === '' ? NaN : Number(rawLines);
            if (!Number.isInteger(val) || val < 1) {
                inpLinesQuick.value = String(config.linesPerChunk);
                setStatus('每包行數必須為 ≥ 1 之整數。', 'warn');
                return;
            }
            config = saveConfig(Object.assign({}, config, { linesPerChunk: val }));
            inpSetLines.value = String(val);
            if (config.autoSliceEnabled && sourceFile) {
                loadSingleFileForAutoSlice(sourceFile, { preserveBypass: true });
            } else {
                setStatus('已更新每包行數為 ' + val + ' 行。', 'ok');
                render();
            }
        });


        chkPauseFinal.addEventListener('change', function () {
            config = saveConfig(Object.assign({}, config, { pauseBeforeFinal: chkPauseFinal.checked }));
            render();
        });


        btnSaveSet.addEventListener('click', function () {
            if (isBusy()) return;
            const invalidFields = [];


            const rawLines = inpSetLines.value.trim();
            const linesVal = rawLines === '' ? NaN : Number(rawLines);
            const validLines =
                Number.isInteger(linesVal) && linesVal >= 1
                    ? linesVal
                    : (invalidFields.push('每包行數'), DEFAULT_CONFIG.linesPerChunk);


            const rawWarnMB = inpSetWarnMB.value.trim();
            const warnVal = rawWarnMB === '' ? NaN : Number(rawWarnMB);
            const validWarnMB =
                Number.isFinite(warnVal) && warnVal > 0
                    ? warnVal
                    : (invalidFields.push('黃警 MB'), DEFAULT_CONFIG.largeFileWarnMB);


            const rawPrefixSplitKB = inpSetPrefixSplitKB.value.trim();
            const prefixSplitVal = rawPrefixSplitKB === '' ? NaN : Number(rawPrefixSplitKB);
            const validPrefixSplitKB =
                Number.isFinite(prefixSplitVal) && prefixSplitVal > 0
                    ? prefixSplitVal
                    : (invalidFields.push('前綴雙段拆分 KB'), DEFAULT_CONFIG.qaPrefixSplitKB);


            const rawPrefixWarnKB = inpSetPrefixWarnKB.value.trim();
            const prefixWarnVal = rawPrefixWarnKB === '' ? NaN : Number(rawPrefixWarnKB);
            const validPrefixWarnKB =
                Number.isFinite(prefixWarnVal) && prefixWarnVal > 0
                    ? prefixWarnVal
                    : (invalidFields.push('長前綴黃警 KB'), DEFAULT_CONFIG.qaPrefixWarnKB);


            const nextCfg = saveConfig({
                autoSliceEnabled: config.autoSliceEnabled,
                linesPerChunk: validLines,
                largeFileWarnMB: validWarnMB,
                pauseBeforeFinal: config.pauseBeforeFinal,
                firstPrompt: txtFirst.value,
                middlePromptDeepSeek: txtMidDS.value,
                middlePromptMimo: txtMidMimo.value,
                finalPrompt: txtFinal.value,
                extractQaPrefixEnabled: chkSetPrefixEnable.checked,
                qaPrefixTarget: selSetPrefixTarget.value === 'first' ? 'first' : 'final',
                qaPrefixWarnKB: validPrefixWarnKB,
                qaPrefixSplitKB: validPrefixSplitKB,
            });
            const linesChanged = nextCfg.linesPerChunk !== config.linesPerChunk;
            const prefixEnableChanged =
                nextCfg.extractQaPrefixEnabled !== config.extractQaPrefixEnabled;
            const prefixSplitChanged = nextCfg.qaPrefixSplitKB !== config.qaPrefixSplitKB;
            const prefixTargetChanged = nextCfg.qaPrefixTarget !== config.qaPrefixTarget;
            config = nextCfg;
            syncSettingsFormFromConfig();


            const invalidWarn =
                invalidFields.length > 0
                    ? '⚠️ 設定欄位值無效已回退預設：' + invalidFields.join('、')
                    : '';


            inSettingsView = false;


            if (
                (linesChanged || prefixEnableChanged || prefixSplitChanged || prefixTargetChanged) &&
                config.autoSliceEnabled &&
                sourceFile
            ) {
                loadSingleFileForAutoSlice(sourceFile, {
                    preserveBypass: !prefixEnableChanged,
                    extraWarning: invalidWarn,
                });
            } else {
                if (config.autoSliceEnabled && sourceFile) {
                    warningText = buildAutoSliceWarnings(
                        sourceFile,
                        prefixInfo,
                        prefixBypassed,
                        prefixMeta,
                        invalidWarn
                    );
                } else {
                    warningText = invalidWarn;
                }
                if (invalidFields.length > 0) {
                    setStatus(
                        '設定已儲存，但下列欄位值無效已回退預設：' + invalidFields.join('、'),
                        'warn'
                    );
                } else {
                    setStatus('設定已儲存。', 'ok');
                }
                render();
            }
        });


        btnDefaultSet.addEventListener('click', function () {
            if (isBusy()) return;
            const prevAutoSlice = config.autoSliceEnabled;
            const prevLines = config.linesPerChunk;
            const prevPrefixEnabled = config.extractQaPrefixEnabled;
            const prevPrefixSplitKB = config.qaPrefixSplitKB;
            const prevPrefixTarget = config.qaPrefixTarget;
            const hadItems = queue.length > 0 || sourceFile !== null;


            config = saveConfig(Object.assign({}, DEFAULT_CONFIG));
            syncSettingsFormFromConfig();


            // QA-01：autoSliceEnabled 由手動切換回自動切片時清空異質佇列
            if (config.autoSliceEnabled !== prevAutoSlice && hadItems) {
                clearQueue(true);
                setStatus(
                    '已恢復所有預設設定值，並因切換模式清空前一模式佇列，請重新載入檔案。',
                    'warn'
                );
                return;
            }


            setStatus('已恢復所有預設設定值。', 'ok');
            if (
                (config.linesPerChunk !== prevLines ||
                    config.extractQaPrefixEnabled !== prevPrefixEnabled ||
                    config.qaPrefixSplitKB !== prevPrefixSplitKB ||
                    config.qaPrefixTarget !== prevPrefixTarget) &&
                config.autoSliceEnabled &&
                sourceFile
            ) {
                loadSingleFileForAutoSlice(sourceFile, {
                    preserveBypass: config.extractQaPrefixEnabled === prevPrefixEnabled,
                });
            } else {
                if (config.autoSliceEnabled && sourceFile) {
                    warningText = buildAutoSliceWarnings(sourceFile, prefixInfo, prefixBypassed, prefixMeta, '');
                }
                render();
            }
        });


        // 檔案／資料夾選擇（讀完一律清空 .value 以支援重選同名檔）
        btnPickFile.addEventListener('click', function () {
            if (isBusy() || isScanning) return;
            filePicker.click();
        });


        btnPickFolder.addEventListener('click', function () {
            if (isBusy() || isScanning) return;
            folderPicker.click();
        });


        filePicker.addEventListener('change', async function () {
            try {
                const picked = filePicker.files ? Array.prototype.slice.call(filePicker.files) : [];
                await handleIncomingFiles(picked);
            } catch (err) {
                setStatus('選檔處理失敗：' + (err && err.message ? err.message : String(err)), 'error');
            } finally {
                filePicker.value = '';
            }
        });


        folderPicker.addEventListener('change', async function () {
            try {
                const picked = folderPicker.files ? Array.prototype.slice.call(folderPicker.files) : [];
                await handleIncomingFiles(picked);
            } catch (err) {
                setStatus('選資料夾處理失敗：' + (err && err.message ? err.message : String(err)), 'error');
            } finally {
                folderPicker.value = '';
            }
        });


        // ==================== window Capture 全容器拖曳攔截與浮層驅散 ====================
        function isInDropzone(target) {
            return Boolean(target && dropzone.contains(target));
        }


        function isTargetInRoot(e) {
            const path = typeof e.composedPath === 'function' ? e.composedPath() : null;
            if (path) {
                return path.indexOf(root) !== -1;
            }
            return Boolean(e.target && root.contains(e.target));
        }


        function hasFilesInDataTransfer(dt) {
            if (!dt || !dt.types) return false;
            const types = dt.types;
            if (typeof types.indexOf === 'function') {
                return types.indexOf('Files') !== -1;
            }
            if (typeof types.contains === 'function') {
                return types.contains('Files');
            }
            return Array.prototype.indexOf.call(types, 'Files') !== -1;
        }


        function isSettingsTextareaPlainTextDrag(e) {
            const rawTarget = e.target;
            if (!rawTarget) return false;
            const targetEl = rawTarget.nodeType === 3 ? rawTarget.parentElement : rawTarget;
            if (!targetEl || typeof targetEl.closest !== 'function') return false;
            const settingsTa = targetEl.closest('#qatp-relay-view-settings textarea');
            if (!settingsTa) return false;
            return !hasFilesInDataTransfer(e.dataTransfer);
        }


        function stopDragEvent(e) {
            e.preventDefault();
            e.stopPropagation();
            if (typeof e.stopImmediatePropagation === 'function') {
                e.stopImmediatePropagation();
            }
        }


        function dismissHostDragOverlays() {
            if (isDispatchingSyntheticDragLeave) return;
            isDispatchingSyntheticDragLeave = true;
            try {
                const targets = [document.body, document, window];
                for (let i = 0; i < targets.length; i += 1) {
                    const target = targets[i];
                    if (!target || typeof target.dispatchEvent !== 'function') continue;
                    let evt;
                    try {
                        evt = new DragEvent('dragleave', {
                            bubbles: false,
                            cancelable: false,
                        });
                    } catch (_err) {
                        evt = new Event('dragleave', {
                            bubbles: false,
                            cancelable: false,
                        });
                    }
                    target.dispatchEvent(evt);
                }
            } finally {
                isDispatchingSyntheticDragLeave = false;
            }
        }


        window.addEventListener('dragenter', function (e) {
            if (isDispatchingSyntheticDragLeave) return;
            if (!isTargetInRoot(e)) return;
            if (isSettingsTextareaPlainTextDrag(e)) return;
            stopDragEvent(e);
            if (!isBusy() && !isScanning && isInDropzone(e.target)) {
                dropzone.classList.add('qatp-dragover');
            }
        }, true);


        window.addEventListener('dragover', function (e) {
            if (isDispatchingSyntheticDragLeave) return;
            if (!isTargetInRoot(e)) return;
            if (isSettingsTextareaPlainTextDrag(e)) return;
            stopDragEvent(e);
            if (!isBusy() && !isScanning && isInDropzone(e.target)) {
                dropzone.classList.add('qatp-dragover');
            } else {
                dropzone.classList.remove('qatp-dragover');
            }
        }, true);


        window.addEventListener('dragleave', function (e) {
            if (isDispatchingSyntheticDragLeave) return;
            if (!isTargetInRoot(e)) return;
            if (isSettingsTextareaPlainTextDrag(e)) return;
            stopDragEvent(e);
            if (!e.relatedTarget || !dropzone.contains(e.relatedTarget)) {
                dropzone.classList.remove('qatp-dragover');
            }
        }, true);


        window.addEventListener('drop', async function (e) {
            if (isDispatchingSyntheticDragLeave) return;
            if (!isTargetInRoot(e)) return;
            if (isSettingsTextareaPlainTextDrag(e)) return;
            stopDragEvent(e);
            dropzone.classList.remove('qatp-dragover');


            try {
                const busyOrScan = isBusy() || isScanning;
                const inDz = isInDropzone(e.target);
                let extractPromise = null;
                if (!busyOrScan && inDz) {
                    extractPromise = extractDroppedFiles(e.dataTransfer);
                }


                dismissHostDragOverlays();


                if (busyOrScan) {
                    setStatus('忙碌／掃描中已攔截拖曳，避免穿透至網頁或開檔。', 'warn');
                    return;
                }
                if (!inDz) {
                    setStatus('請將檔案拖放至虛線拖曳區，或改用「選檔案／選資料夾」。', 'warn');
                    return;
                }


                const droppedFiles = await extractPromise;
                await handleIncomingFiles(droppedFiles);
            } catch (err) {
                setStatus('拖曳處理失敗：' + (err && err.message ? err.message : String(err)), 'error');
            }
        }, true);


        // 狀態機控制按鈕
        btnStart.addEventListener('click', function () {
            if (isBusy() || isScanning || queue.length === 0) return;


            // DS-02 誤重送硬護欄：PAUSED 且當前項已送出過（非末包前確認）
            if (
                machineState === STATE.PAUSED &&
                !pausedAtFinalConfirm &&
                queue[currentIndex] &&
                queue[currentIndex].sent === true
            ) {
                const curIdx1 = currentIndex + 1;
                const totalCnt = queue.length;
                const curName = queue[currentIndex].name;
                const confirmedResend = window.confirm(
                    '目前第 [' +
                        curIdx1 +
                        '/' +
                        totalCnt +
                        '] 包（' +
                        curName +
                        '）先前已點擊送出過；繼續執行將會重複送出！若 AI 已收到或回覆完成，請按「取消」並改按「⏭ 手動下一包」推進。確定要強制重送嗎？'
                );
                if (!confirmedResend) return;
            }


            if (completedAll || currentIndex >= queue.length) {
                currentIndex = 0;
                completedAll = false;
                finalPauseConfirmed = false;
                pausedAtFinalConfirm = false;
                for (let i = 0; i < queue.length; i += 1) {
                    queue[i].status = 'idle';
                    queue[i].sent = false;
                }
            } else if (machineState === STATE.PAUSED && pausedAtFinalConfirm) {
                finalPauseConfirmed = true;
                pausedAtFinalConfirm = false;
            }
            invalidateRun();
            captureStartRoute();
            startRunLoop();
        });


        btnPause.addEventListener('click', function () {
            if (!isBusy()) return;
            invalidateRun();
            machineState = STATE.PAUSED;
            pausedAtFinalConfirm = false;
            if (queue[currentIndex]) {
                queue[currentIndex].status = 'warning';
            }
            setStatus('已手動暫停。可按「▶ 繼續」重試目前包，或按「⏭ 手動下一包」直接推進。', 'warn');
            render();
        });


        // 逃生門：⏭ 手動下一包（依 sent 旗標防跳包並保留末包確認保護）
        btnNext.addEventListener('click', function () {
            if (isScanning || queue.length === 0) return;
            const wasInGap = inInterPacketGap;
            const curItem = queue[currentIndex];


            // 1. 包間空檔：不標 done、不跳號；檢核路由後提早開跑下一包
            if (wasInGap) {
                if (!isRouteStillValid()) {
                    pauseDueToNavigation();
                    return;
                }
                invalidateRun();
                startRunLoop();
                return;
            }


            // 2. 末包前暫停人工確認：不標 done、不跳號；放行末包
            if (pausedAtFinalConfirm) {
                invalidateRun();
                pausedAtFinalConfirm = false;
                finalPauseConfirmed = true;
                captureStartRoute();
                startRunLoop();
                return;
            }


            // 3. 非 IDLE 態且當前包尚未點擊送出鈕（!sent）且非 warning 態：重跑當前包不跳號
            if (
                machineState !== STATE.IDLE &&
                curItem &&
                !curItem.sent &&
                curItem.status !== 'warning'
            ) {
                invalidateRun();
                captureStartRoute();
                startRunLoop();
                return;
            }


            // 4. 已送出（sent === true）或 PAUSED 且為 warning 態：標記 done 推進下一包
            if (
                curItem &&
                (curItem.sent || (machineState === STATE.PAUSED && curItem.status === 'warning'))
            ) {
                invalidateRun();
                curItem.status = 'done';
                currentIndex += 1;


                if (currentIndex >= queue.length) {
                    currentIndex = queue.length;
                    completedAll = true;
                    machineState = STATE.IDLE;
                    finalPauseConfirmed = false;
                    pausedAtFinalConfirm = false;
                    setStatus('🎉 已手動推進最後一包，全部接力完成！', 'ok');
                    render();
                    return;
                }


                // 若下一包為末包且勾選末包前暫停確認，先轉暫停供確認
                if (
                    queue.length >= 2 &&
                    currentIndex === queue.length - 1 &&
                    config.pauseBeforeFinal &&
                    !finalPauseConfirmed
                ) {
                    machineState = STATE.PAUSED;
                    pausedAtFinalConfirm = true;
                    queue[currentIndex].status = 'warning';
                    setStatus(
                        '⚠️ 已推進至末包 [' + (currentIndex + 1) + '/' + queue.length + ']，請確認後按「▶ 繼續」或「⏭ 手動下一包」送出。',
                        'warn'
                    );
                    render();
                    return;
                }


                captureStartRoute();
                startRunLoop();
                return;
            }


            // 5. IDLE 態視同直接開始執行目前包
            invalidateRun();
            if (completedAll || currentIndex >= queue.length) {
                currentIndex = 0;
                completedAll = false;
                finalPauseConfirmed = false;
                pausedAtFinalConfirm = false;
                for (let i = 0; i < queue.length; i += 1) {
                    queue[i].status = 'idle';
                    queue[i].sent = false;
                }
            }
            captureStartRoute();
            startRunLoop();
        });


        btnReset.addEventListener('click', function () {
            if (isScanning) return;
            invalidateRun();
            machineState = STATE.IDLE;
            currentIndex = 0;
            pausedAtFinalConfirm = false;
            finalPauseConfirmed = false;
            completedAll = false;
            startHref = '';
            startOrigin = '';
            allowInitialRouteUpgrade = false;
            for (let i = 0; i < queue.length; i += 1) {
                queue[i].status = 'idle';
                queue[i].sent = false;
            }
            setStatus('已重置進度，等待開始。', 'normal');
            render();
        });


        btnClear.addEventListener('click', function () {
            if (isBusy() || isScanning) return;
            clearQueue(false);
        });


        // 監聽歷史導航事件，加速 SPA 換頁煞車（與 isRunValid 共用單一判斷函式）
        const handleNavEvent = function () {
            if (isBusy() && !isRouteStillValid()) {
                pauseDueToNavigation();
            }
        };
        window.addEventListener('popstate', handleNavEvent);
        window.addEventListener('hashchange', handleNavEvent);


        // 初始化顯示
        syncSettingsFormFromConfig();
        applyInitialPosition();
        render();
    }


    try {
        if (document.readyState === 'loading') {
            document.addEventListener(
                'DOMContentLoaded',
                function () {
                    try {
                        initRelayTool();
                    } catch (err) {
                        console.error('[QA 切片接力器] 延遲初始化異常：', err);
                    }
                },
                { once: true }
            );
        } else {
            initRelayTool();
        }
    } catch (err) {
        console.error('[QA 切片接力器] 初始化異常：', err);
    }
})();