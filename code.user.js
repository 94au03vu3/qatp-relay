// ==UserScript==
// @name         AI Studio 專案主題自動切片與重命名工具
// @namespace    https://github.com/
// @version      1.0.7
// @description  精準提取 Gemini 回覆主旨並自動更名 AI Studio 專案。支援三級無損提取引擎 (Copy as markdown ➔ Edit textarea ➔ 潔淨 DOM 並排除 Thoughts)、JS/PY/AHK 腳本標頭外框解析與前序覆寫優先權、版號保護截斷、非同步重入鎖、前三行智慧特徵打分兜底、Google Sheets 雲端正則同步與 Angular 原型鏈穿透 (100% Safe DOM / Trusted Types 免疫)。
// @author       Frontend Integration Engineering Team
// @match        https://aistudio.google.com/*
// @icon         https://www.google.com/s2/favicons?domain=aistudio.google.com
// @grant        GM_setClipboard
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      docs.google.com
// @connect      googleusercontent.com
// @run-at       document-idle
// @license      MIT
// @downloadURL https://update.greasyfork.org/scripts/595233/AI%20Studio%20%E5%B0%88%E6%A1%88%E4%B8%BB%E9%A1%8C%E8%87%AA%E5%8B%95%E5%88%87%E7%89%87%E8%88%87%E9%87%8D%E5%91%BD%E5%90%8D%E5%B7%A5%E5%85%B7.user.js
// @updateURL https://update.greasyfork.org/scripts/595233/AI%20Studio%20%E5%B0%88%E6%A1%88%E4%B8%BB%E9%A1%8C%E8%87%AA%E5%8B%95%E5%88%87%E7%89%87%E8%88%87%E9%87%8D%E5%91%BD%E5%90%8D%E5%B7%A5%E5%85%B7.meta.js
// ==/UserScript==


(function () {
    'use strict';


    if (window.top !== window.self) return;


    // ==========================================
    // 1. 組態與本機儲存定義 (v1.0.7 Schema & DEF-04/07 淨化守衛)
    // ==========================================
    const STORAGE_KEY = 'gas_auto_title_syncer_v1';
    const CSS_PX_REGEX = /^-?\d+(?:\.\d+)?px$/i;


    const DOCK_THEMES = {
        purple: {
            name: '💜 科技紫 (預設)',
            bg: 'rgba(124, 58, 237, 0.28)',
            border: '#a855f7',
            shadow: '0 0 10px rgba(168, 85, 247, 0.65), inset 0 0 5px rgba(168, 85, 247, 0.3)',
            color: '#f3e8ff'
        },
        blue: {
            name: '💙 幻影藍',
            bg: 'rgba(37, 99, 235, 0.28)',
            border: '#3b82f6',
            shadow: '0 0 10px rgba(59, 130, 246, 0.65), inset 0 0 5px rgba(59, 130, 246, 0.3)',
            color: '#dbeafe'
        },
        dark: {
            name: '🖤 深邃灰',
            bg: '#27272a',
            border: '#52525b',
            shadow: '0 4px 12px rgba(0, 0, 0, 0.6)',
            color: '#a1a1aa'
        }
    };


    const DEFAULT_CONFIG = {
        dockSide: 'left',
        dockTop: 280,
        dockTheme: 'purple',
        dockSwipeMode: 'action',
        showActionOrb: true,
        actionOrbPos: { right: '28px', bottom: '160px' },
        primaryRegex: '/(?:主旨|標題)[^【\\[\\n\\r]*[【\\[]([^\\n\\r]+?)[】\\]]/i',
        fallbackRegex: '/(?:主旨|標題)[*】\\]\\s：:]+([^\\n\\r]+)/i',
        cleanRegex: '/^[【\\[#*\\s：:]+|[】\\]#*\\s]+$/gi',
        maxLength: 60,
        autoSave: true,
        useNativeCopyEngine: true,
        parseScriptMeta: true,
        fallbackToFirstLine: true,
        sheetSyncUrl: 'https://docs.google.com/spreadsheets/d/1GTZ0ZpDy9D39MHE-SikJhakCxYOlPUgEljrVJMzYe8c/edit?gid=741050899#gid=741050899'
    };


    function parseUserRegex(rawStr) {
        if (!rawStr || typeof rawStr !== 'string') return null;
        const str = rawStr.trim();
        if (!str) return null;
        const m = str.match(/^\/(.*)\/([a-z]*)$/i);
        try {
            const re = m ? new RegExp(m[1], m[2]) : new RegExp(str, 'i');
            if (re.test('')) return null;
            re.lastIndex = 0;
            return re;
        } catch (e) {
            return null;
        }
    }


    function sanitizeConfig(rawObj) {
        const raw = (rawObj && typeof rawObj === 'object') ? rawObj : {};


        const dockSide = (raw.dockSide === 'left' || raw.dockSide === 'right')
            ? raw.dockSide
            : DEFAULT_CONFIG.dockSide;


        const dockTheme = (typeof raw.dockTheme === 'string' && Object.prototype.hasOwnProperty.call(DOCK_THEMES, raw.dockTheme))
            ? raw.dockTheme
            : DEFAULT_CONFIG.dockTheme;


        const dockSwipeMode = (raw.dockSwipeMode === 'action' || raw.dockSwipeMode === 'config' || raw.dockSwipeMode === 'switchSide')
            ? raw.dockSwipeMode
            : DEFAULT_CONFIG.dockSwipeMode;


        const maxTopBound = Math.max(400, (typeof window !== 'undefined' && window.innerHeight ? window.innerHeight - 70 : 1080));
        const dockTop = (typeof raw.dockTop === 'number' && Number.isFinite(raw.dockTop))
            ? Math.max(40, Math.min(maxTopBound, Math.round(raw.dockTop)))
            : DEFAULT_CONFIG.dockTop;


        const parsedMaxLen = parseInt(raw.maxLength, 10);
        const maxLength = Number.isFinite(parsedMaxLen)
            ? Math.max(10, Math.min(100, parsedMaxLen))
            : DEFAULT_CONFIG.maxLength;


        let actionOrbPos = Object.assign({}, DEFAULT_CONFIG.actionOrbPos);
        if (raw.actionOrbPos && typeof raw.actionOrbPos === 'object' &&
            typeof raw.actionOrbPos.right === 'string' && CSS_PX_REGEX.test(raw.actionOrbPos.right.trim()) &&
            typeof raw.actionOrbPos.bottom === 'string' && CSS_PX_REGEX.test(raw.actionOrbPos.bottom.trim())) {
            actionOrbPos = {
                right: raw.actionOrbPos.right.trim(),
                bottom: raw.actionOrbPos.bottom.trim()
            };
        }


        const primaryRegex = (typeof raw.primaryRegex === 'string' && (!raw.primaryRegex.trim() || parseUserRegex(raw.primaryRegex) !== null))
            ? raw.primaryRegex.trim()
            : DEFAULT_CONFIG.primaryRegex;


        const fallbackRegex = (typeof raw.fallbackRegex === 'string' && (!raw.fallbackRegex.trim() || parseUserRegex(raw.fallbackRegex) !== null))
            ? raw.fallbackRegex.trim()
            : DEFAULT_CONFIG.fallbackRegex;


        const cleanRegex = (typeof raw.cleanRegex === 'string' && (!raw.cleanRegex.trim() || parseUserRegex(raw.cleanRegex) !== null))
            ? raw.cleanRegex.trim()
            : DEFAULT_CONFIG.cleanRegex;


        const sheetSyncUrl = typeof raw.sheetSyncUrl === 'string'
            ? raw.sheetSyncUrl.trim()
            : DEFAULT_CONFIG.sheetSyncUrl;


        return {
            dockSide,
            dockTop,
            dockTheme,
            dockSwipeMode,
            showActionOrb: typeof raw.showActionOrb === 'boolean' ? raw.showActionOrb : DEFAULT_CONFIG.showActionOrb,
            actionOrbPos,
            primaryRegex,
            fallbackRegex,
            cleanRegex,
            maxLength,
            autoSave: typeof raw.autoSave === 'boolean' ? raw.autoSave : DEFAULT_CONFIG.autoSave,
            useNativeCopyEngine: typeof raw.useNativeCopyEngine === 'boolean' ? raw.useNativeCopyEngine : DEFAULT_CONFIG.useNativeCopyEngine,
            parseScriptMeta: typeof raw.parseScriptMeta === 'boolean' ? raw.parseScriptMeta : DEFAULT_CONFIG.parseScriptMeta,
            fallbackToFirstLine: typeof raw.fallbackToFirstLine === 'boolean' ? raw.fallbackToFirstLine : DEFAULT_CONFIG.fallbackToFirstLine,
            sheetSyncUrl
        };
    }


    function loadConfig() {
        let saved = null;
        try {
            if (typeof GM_getValue !== 'undefined') {
                saved = GM_getValue(STORAGE_KEY, null);
            } else {
                saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
            }
        } catch (e) {}


        return sanitizeConfig(saved);
    }


    function saveConfig(cfg) {
        try {
            if (typeof GM_setValue !== 'undefined') {
                GM_setValue(STORAGE_KEY, cfg);
            } else {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
            }
        } catch (e) {}
    }


    let config = loadConfig();
    let isRunningPipeline = false;


    // ==========================================
    // 2. 雙軌位置一鍵重置
    // ==========================================
    function resetUiPosition() {
        config.dockSide = 'left';
        config.dockTop = 280;
        config.actionOrbPos = { right: '28px', bottom: '160px' };
        config.showActionOrb = true;
        config.dockSwipeMode = 'action';
        config.dockTheme = 'purple';
        saveConfig(config);
        injectUI(true);
        showToast('📍 光球與把手已成功歸位至預設狀態！');
    }


    if (typeof GM_registerMenuCommand !== 'undefined') {
        GM_registerMenuCommand('⚙️ 專案重命名參數設定', () => {
            openConfigModal();
        });
        GM_registerMenuCommand('📍 僅重置更名工具位置 (把手與光球)', () => {
            resetUiPosition();
        });
    }


    // ==========================================
    // 3. 輕量吐司通知 (Toast)
    // ==========================================
    function showToast(msg) {
        let t = document.getElementById('gas-title-toast');
        if (!t) {
            t = document.createElement('div');
            t.id = 'gas-title-toast';
            t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:rgba(24,24,27,0.95);color:#f4f4f5;padding:8px 18px;border-radius:8px;font-size:13px;font-weight:500;z-index:2147483647;border:1.5px solid #a855f7;transition:opacity 0.2s,transform 0.2s;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,0.5);font-family:-apple-system,BlinkMacSystemFont,sans-serif;white-space:pre-line;text-align:center;';
            document.body.appendChild(t);
        }
        t.textContent = msg;
        t.style.opacity = '1';
        t.style.transform = 'translateX(-50%) translateY(0)';
        clearTimeout(t._timer);
        t._timer = setTimeout(() => {
            t.style.opacity = '0';
            t.style.transform = 'translateX(-50%) translateY(10px)';
        }, 2600);
    }


    // ==========================================
    // 4. 三級無損回覆文本提取引擎
    // ==========================================
    function getLastModelTurn() {
        const turns = Array.from(document.querySelectorAll('ms-chat-turn'));
        const modelTurns = turns.filter(t => {
            if (t.querySelector('#gas-dock-orb, #gas-action-orb, #gas-syncer-modal-overlay, #gas-title-toast')) return false;
            const role = t.getAttribute('data-turn-role') || t.getAttribute('data-role');
            if (role && role.toLowerCase() === 'model') return true;
            if (role && role.toLowerCase() === 'user') return false;
            return !t.querySelector('[data-turn-role="User"], [data-turn-role="user"]');
        });
        return modelTurns.length > 0 ? modelTurns[modelTurns.length - 1] : null;
    }


    function findTurnEditButton(lastTurn) {
        const TITLE_EDIT_LABEL = 'Edit prompt title and description';
        const directBtns = Array.from(lastTurn.querySelectorAll('button[aria-label="Edit"], button[mattooltip="Edit"]'));
        const directMatch = directBtns.find(btn =>
            btn.getAttribute('aria-label') !== TITLE_EDIT_LABEL &&
            !btn.closest('ms-text-chunk, markdown-renderer, ms-thought-chunk, .thoughts-container')
        );
        if (directMatch) return directMatch;


        const actionScope = lastTurn.querySelector('.turn-actions, .actions-wrapper, [role="toolbar"], .model-turn-header') || lastTurn;
        const buttons = Array.from(actionScope.querySelectorAll('button'));
        return buttons.find(btn => {
            if (btn.getAttribute('aria-label') === TITLE_EDIT_LABEL) return false;
            if (btn.closest('ms-text-chunk, markdown-renderer, ms-thought-chunk, .thoughts-container')) return false;
            const icon = btn.querySelector('mat-icon');
            const iconText = icon ? (icon.textContent || '').trim().toLowerCase() : '';
            const btnText = (btn.textContent || '').trim().toLowerCase();
            return iconText === 'edit' || btnText === 'edit';
        }) || null;
    }


    function extractCleanDomText(lastTurn) {
        const contentCandidates = Array.from(lastTurn.querySelectorAll('ms-text-chunk, markdown-renderer, .turn-content, .model-prompt-response'))
            .filter(el => !el.closest('ms-thought-chunk, .thoughts-container'));
        const targetEl = contentCandidates[0] || lastTurn;
        const clone = targetEl.cloneNode(true);
        const noiseEls = clone.querySelectorAll('ms-thought-chunk, .thoughts-container, mat-icon, button, .turn-actions, .actions-wrapper, [role="toolbar"], .model-turn-header');
        noiseEls.forEach(el => el.remove());


        const brEls = Array.from(clone.querySelectorAll('br'));
        brEls.forEach(br => {
            if (br.parentNode) {
                br.parentNode.replaceChild(document.createTextNode('\n'), br);
            }
        });


        const blockEls = Array.from(clone.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, pre, blockquote, tr'));
        blockEls.forEach(el => {
            el.appendChild(document.createTextNode('\n'));
        });


        const rawText = clone.textContent || '';
        return rawText.replace(/\n{3,}/g, '\n\n');
    }


    async function fetchLastReplyText() {
        const lastTurn = getLastModelTurn();
        if (!lastTurn) {
            showToast('ℹ️ 尚未產生任何回覆內容');
            return null;
        }


        if (config.useNativeCopyEngine) {
            // Tier 1：Copy as markdown 原生無損複製
            const moreBtns = lastTurn.querySelectorAll('button[aria-label="View more actions"], button[mattooltip="View more actions"], button.mat-mdc-menu-trigger');
            const moreBtn = moreBtns.length > 0 ? moreBtns[moreBtns.length - 1] : null;
            if (moreBtn) {
                moreBtn.click();
                let copyItem = null;
                for (let i = 0; i < 15; i++) {
                    await new Promise(r => setTimeout(r, 40));
                    const overlay = document.querySelector('.cdk-overlay-container');
                    if (overlay) {
                        const items = Array.from(overlay.querySelectorAll('[role="menuitem"], .mat-mdc-menu-item'));
                        copyItem = items.find(el => /copy as markdown|複製為[^\S\r\n]*markdown/i.test(el.innerText || el.textContent || ''));
                        if (copyItem) break;
                    }
                }


                if (copyItem) {
                    copyItem.click();
                    await new Promise(r => setTimeout(r, 150));
                    try {
                        if (navigator.clipboard && navigator.clipboard.readText) {
                            const clipText = await navigator.clipboard.readText();
                            if (clipText && clipText.trim()) {
                                return clipText;
                            }
                        }
                    } catch (e) {}
                } else {
                    const backdrop = document.querySelector('.cdk-overlay-container .cdk-overlay-backdrop');
                    if (backdrop) {
                        backdrop.click();
                    } else {
                        const escTarget = document.activeElement || document.body;
                        escTarget.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
                    }
                    await new Promise(r => setTimeout(r, 40));
                }
            }


            // Tier 2：鉛筆 Edit 編輯框 Markdown 降級
            const editBtn = findTurnEditButton(lastTurn);
            if (editBtn) {
                editBtn.click();
                let textarea = null;
                for (let i = 0; i < 12; i++) {
                    await new Promise(r => setTimeout(r, 40));
                    textarea = lastTurn.querySelector('textarea');
                    if (textarea) break;
                }


                if (textarea) {
                    const rawMarkdown = textarea.value || '';
                    const exitBtn = Array.from(lastTurn.querySelectorAll('button')).find(b => {
                        const txt = (b.innerText || b.textContent || '').trim().toLowerCase();
                        return txt === 'cancel' || txt === '取消' || txt === 'stop editing';
                    });
                    if (exitBtn) {
                        exitBtn.click();
                    } else {
                        textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
                    }
                    await new Promise(r => setTimeout(r, 40));


                    if (rawMarkdown.trim()) {
                        return rawMarkdown;
                    }
                }
            }
        }


        // Tier 3：潔淨 DOM 降級
        return extractCleanDomText(lastTurn);
    }


    // ==========================================
    // 5. 多語系腳本標頭識別 ➔ 正則匹配 ➔ 前三行特徵打分 ➔ 清洗管線
    // ==========================================
    function extractAllMatches(text, regex) {
        if (!regex || !text) return [];
        const flags = regex.flags.includes('g') ? regex.flags : regex.flags + 'g';
        let gRegex;
        try {
            gRegex = new RegExp(regex.source, flags);
        } catch (e) {
            gRegex = regex;
        }
        const matches = [];
        const MAX_ITERATIONS = 1000;
        let iterations = 0;
        let m;
        while (iterations < MAX_ITERATIONS && (m = gRegex.exec(text)) !== null) {
            iterations++;
            const val = m[1] || m[0];
            if (val && val.trim()) matches.push(val.trim());
            if (!gRegex.global) break;
            if (m[0].length === 0) {
                if (gRegex.lastIndex >= text.length) break;
                gRegex.lastIndex += 1;
            }
        }
        return matches;
    }


    function extractScriptMeta(text) {
        if (!text) return null;
        const head = text.slice(0, 14000);


        // 1. JS Userscript
        const jsBlockMatch = head.match(/\/\/[^\S\r\n]*==UserScript==([\s\S]{1,3500}?)(?:\/\/[^\S\r\n]*==\/UserScript==|$)/i);
        if (jsBlockMatch) {
            const block = jsBlockMatch[1];
            const nameMatch = block.match(/^[^\S\r\n]*\/\/[^\S\r\n]*@name(?::[^\s\r\n]+)?[^\S\r\n]+([^\r\n]+)/m);
            if (nameMatch && nameMatch[1].trim()) {
                const verMatch = block.match(/^[^\S\r\n]*\/\/[^\S\r\n]*@version[^\S\r\n]+([^\r\n]+)/m);
                return {
                    startIndex: jsBlockMatch.index,
                    name: nameMatch[1].trim(),
                    version: verMatch ? verMatch[1].trim() : ''
                };
            }
        }


        // 2. AutoHotkey (.ahk / .ahk2)
        const ahkStartMatch = head.match(/^[^\S\r\n]*#Requires[^\S\r\n]+AutoHotkey|^[^\S\r\n]*;[^\S\r\n]*腳本名稱[：:]|```ahk|^[^\S\r\n]*(?:[a-zA-Z0-9_]+[^\S\r\n]*:=[^\S\r\n]*)?Gui[^\S\r\n]*\(/im);
        if (ahkStartMatch) {
            const ahkStart = ahkStartMatch.index;
            const ahkScope = /^```/i.test(ahkStartMatch[0]) ? head.slice(ahkStart) : head;
            let nameMatch = ahkScope.match(/^[^\S\r\n]*;[^\S\r\n]*(?:腳本|專案|工具)?名稱[：:][^\S\r\n]*([^\r\n]+)/m);
            if (!nameMatch) {
                nameMatch = ahkScope.match(/\bGui[^\S\r\n]*\([^\S\r\n]*(?:["'][^"'\r\n]*["'])?[^\S\r\n]*,[^\S\r\n]*["']([^"'\r\n]+)["']/i);
            }
            if (nameMatch && nameMatch[1].trim()) {
                return {
                    startIndex: ahkStart,
                    name: nameMatch[1].trim(),
                    version: ''
                };
            }
        }


        // 3. Python (.py)
        const pyStartMatch = head.match(/^[^\S\r\n]*__version__[^\S\r\n]*=|^[^\S\r\n]*# -\*- coding:|```py(?:thon)?\b/im);
        if (pyStartMatch) {
            const pyStart = pyStartMatch.index;
            const pyScope = /^```/i.test(pyStartMatch[0]) ? head.slice(pyStart) : head;
            const verMatch = pyScope.match(/^[^\S\r\n]*__version__[^\S\r\n]*=[^\S\r\n]*["']([^"'\r\n]+)["']/m);
            const version = verMatch ? verMatch[1].trim() : '';


            let name = '';
            const c1 = pyScope.match(/^[^\S\r\n]*#[^\S\r\n]*(?:腳本|專案|工具)?名稱[：:][^\S\r\n]*([^\r\n]+)/m);
            if (c1 && c1[1].trim()) {
                name = c1[1].trim();
            } else {
                const c2 = pyScope.match(/^(?:"""|''')[^\S\r\n]*([^\r\n]+)/m);
                if (c2 && c2[1].trim()) {
                    name = c2[1]
                        .replace(/(?:"""|''')+[^\S\r\n]*$/, '')
                        .replace(/[^\S\r\n]*\([^)\r\n]*\)[^\S\r\n]*$/, '')
                        .trim();
                }
            }


            if (!name) {
                const c3 = pyScope.match(/\.title\([^\S\r\n]*(?:\r?\n[^\S\r\n]*)?f?["']([^"'\r\n]+)["']/i);
                if (c3 && c3[1].trim()) {
                    name = c3[1]
                        .replace(/\{__version__\}/gi, version)
                        .replace(/\{[^}\r\n]+\}/g, '')
                        .trim();
                }
            }


            if (name) {
                return {
                    startIndex: pyStart,
                    name: name,
                    version: version
                };
            }
        }


        return null;
    }


    function isUiNoiseLine(line) {
        if (!line) return true;
        const l = line.trim();
        if (!l) return true;
        // 1. Markdown 代碼圍欄起訖行
        if (/^```/.test(l)) return true;
        // 2. 獨立語言識別標籤行
        if (/^(?:javascript|js|typescript|ts|python|py|ahk|autohotkey|ahk2|json|html|css|bash|shell|markdown|md)$/i.test(l)) return true;
        // 3. 思考過程標題與展開提示行
        if (/^thoughts$/i.test(l) || /^expand to view model thoughts$/i.test(l) || /^thinking process$/i.test(l)) return true;
        // 4. 模型與時間行 (e.g. Model • 7:23 PM, 19:20 等)
        if (/^Model\b/i.test(l) || /\b\d{1,2}:\d{2}\s*(?:AM|PM)?\b/i.test(l)) return true;
        // 5. Token 計數 (e.g. 70,899 tokens)
        if (/^[\d,]+\s*tokens\b/i.test(l)) return true;
        // 6. UI 操作字眼
        if (/^(?:edit|delete|branch from here|copy as text|copy as markdown|make this an app)$/i.test(l)) return true;
        // 7. 單純符號行
        if (/^[`\-_*#\s:：•|]+$/.test(l)) return true;
        return false;
    }


    function pickBestCandidateFromLines(lines) {
        const candidates = lines.slice(0, 5)
            .map(l => l.trim())
            .filter(l => !isUiNoiseLine(l))
            .slice(0, 3);


        if (candidates.length === 0) return null;


        let bestLine = candidates[0];
        let maxScore = -999;


        candidates.forEach((line) => {
            let score = 0;
            if (/\bv?\d+\.\d+(?:\.\d+)?\b/i.test(line) || /版(?:本)?/i.test(line)) score += 50;
            if (/[【\[].+?[】\]]/.test(line)) score += 40;
            if (/^#{1,4}\s+/.test(line)) score += 30;
            if (/(?:助手|工具|系統|腳本|擴充|專案|平台|管理器)/.test(line)) score += 20;
            if (/^(?:我已|已經|請注意|本腳本|依據|根據|好的|沒問題)/.test(line)) score -= 60;
            if (line.length > 80) score -= 30;


            if (score > maxScore) {
                maxScore = score;
                bestLine = line;
            }
        });


        return bestLine;
    }


    function pickLastValidTitle(candidates, rClean, max) {
        for (let i = candidates.length - 1; i >= 0; i--) {
            let t = candidates[i].trim();
            if (rClean) {
                try { t = t.replace(rClean, '').trim(); } catch (e) {}
            }
            if (t.length > max) {
                t = t.substring(0, max).trim();
            }
            if (t && !/^[\.\…\s—\-_]+$/.test(t)) {
                return t;
            }
        }
        return null;
    }


    function extractTitleFromText(text) {
        if (!text || !text.trim()) {
            showToast('ℹ️ 未能匹配到主旨內容，未變更名稱');
            return null;
        }


        const r1 = parseUserRegex(config.primaryRegex);
        const r2 = parseUserRegex(config.fallbackRegex);
        const rClean = parseUserRegex(config.cleanRegex);
        const max = parseInt(config.maxLength, 10) || 60;


        const meta = config.parseScriptMeta ? extractScriptMeta(text) : null;


        if (meta) {
            // 僅對程式碼起點之前的對話前序文字執行主旨覆寫檢查，徹底隔離程式碼正文
            const preamble = text.slice(0, meta.startIndex);
            let preambleCandidates = [];
            if (r1) preambleCandidates = extractAllMatches(preamble, r1);
            if (preambleCandidates.length === 0 && r2) preambleCandidates = extractAllMatches(preamble, r2);


            if (preambleCandidates.length > 0) {
                const overrideTitle = pickLastValidTitle(preambleCandidates, rClean, max);
                if (overrideTitle) return overrideTitle;
            }


            // 前序無覆寫時，採用腳本標頭名稱並執行版號保護組合與截斷
            let cleanName = (meta.name || '').trim();
            if (rClean) {
                try { cleanName = cleanName.replace(rClean, '').trim(); } catch (e) {}
            }


            let verSuffix = '';
            if (meta.version) {
                const cleanVer = meta.version.replace(/^v+/i, '').trim();
                if (cleanVer) {
                    const escapedVer = cleanVer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const verCheckRegex = new RegExp('(?:^|[^0-9.])v?' + escapedVer + '(?=$|[^0-9.])', 'i');
                    if (!verCheckRegex.test(cleanName)) {
                        verSuffix = ' v' + cleanVer;
                    }
                }
            }


            let finalTitle = cleanName;
            if (verSuffix) {
                if (cleanName.length + verSuffix.length > max) {
                    const allowedLen = Math.max(1, max - verSuffix.length);
                    finalTitle = cleanName.substring(0, allowedLen).trim() + verSuffix;
                } else {
                    finalTitle = cleanName + verSuffix;
                }
            } else if (finalTitle.length > max) {
                finalTitle = finalTitle.substring(0, max).trim();
            }


            if (finalTitle && !/^[\.\…\s—\-_]+$/.test(finalTitle)) {
                return finalTitle;
            }


            showToast('ℹ️ 未找到有效主旨（已自動忽略無效內容）');
            return null;
        }


        // 一般對話回覆路徑
        let candidates = [];
        if (r1) candidates = extractAllMatches(text, r1);
        if (candidates.length === 0 && r2) candidates = extractAllMatches(text, r2);


        if (candidates.length === 0 && config.fallbackToFirstLine) {
            const rawLines = text.slice(0, 3000).split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
            const bestCandidate = pickBestCandidateFromLines(rawLines);
            if (bestCandidate) {
                candidates.push(bestCandidate);
            }
        }


        if (candidates.length === 0) {
            showToast('ℹ️ 未能匹配到主旨內容，未變更名稱');
            return null;
        }


        const validTitle = pickLastValidTitle(candidates, rClean, max);
        if (!validTitle) {
            showToast('ℹ️ 未找到有效主旨（已自動忽略無效內容）');
            return null;
        }


        return validTitle;
    }


    // ==========================================
    // 6. Save Dialog 穿透寫入 (Angular 原型鏈)
    // ==========================================
    async function applyNewTitle(newTitle) {
        if (!newTitle) return;


        if (typeof GM_setClipboard !== 'undefined') {
            GM_setClipboard(newTitle);
        } else if (navigator.clipboard) {
            try { await navigator.clipboard.writeText(newTitle); } catch (e) {}
        }


        const editBtn = document.querySelector('button[aria-label="Edit prompt title and description"]') ||
                        document.querySelector('div.page-title button');


        if (!editBtn) {
            showToast('⚠️ 找不到標題鉛筆按鈕，已將名稱存入剪貼簿！');
            return;
        }


        editBtn.click();


        let inputEl = null;
        let saveBtn = null;


        for (let i = 0; i < 30; i++) {
            await new Promise(r => setTimeout(r, 45));
            const overlay = document.querySelector('.cdk-overlay-container');
            if (overlay) {
                const dialog = overlay.querySelector('.cdk-overlay-pane, .mat-mdc-dialog-panel');
                if (dialog) {
                    inputEl = dialog.querySelector('input');
                    const btns = Array.from(dialog.querySelectorAll('button'));
                    saveBtn = btns.find(b => {
                        const txt = (b.innerText || b.textContent || '').trim().toLowerCase();
                        return txt === 'save' || txt === '儲存';
                    });
                    if (inputEl && saveBtn) break;
                }
            }
        }


        if (!inputEl) {
            showToast('⚠️ 對話框開啟逾時，已將名稱存入剪貼簿！');
            return;
        }


        inputEl.focus();
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (nativeSetter) {
            nativeSetter.call(inputEl, newTitle);
        } else {
            inputEl.value = newTitle;
        }
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));


        if (config.autoSave && saveBtn) {
            await new Promise(r => setTimeout(r, 90));
            if (!saveBtn.disabled) {
                saveBtn.click();
                showToast(`🎉 成功更名為：\n${newTitle}`);
            } else {
                showToast('📝 已填入新名稱，請手動確認 Save！');
            }
        } else {
            showToast('📝 已填入新名稱，請手動確認 Save！');
        }
    }


    async function runPipeline() {
        if (isRunningPipeline) return;
        isRunningPipeline = true;
        try {
            const rawText = await fetchLastReplyText();
            if (rawText === null) return;
            const title = extractTitleFromText(rawText);
            if (title) {
                await applyNewTitle(title);
            }
        } finally {
            isRunningPipeline = false;
        }
    }


    // ==========================================
    // 7. 雲端試算表同步與 CSV 解析引擎 (DEF-02 白名單與安全請求)
    // ==========================================
    function getGoogleSheetsCsvUrl(rawUrl) {
        if (!rawUrl || typeof rawUrl !== 'string') return null;
        const trimmed = rawUrl.trim();
        const match = trimmed.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i);
        if (!match) return null;
        const docId = match[1];


        let gid = '';
        const gidMatch = trimmed.match(/[#?&]gid=([0-9]+)/);
        if (gidMatch) {
            gid = `&gid=${gidMatch[1]}`;
        }
        return `https://docs.google.com/spreadsheets/d/${docId}/export?format=csv${gid}`;
    }


    function fetchCloudData(url) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'undefined') {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url: url,
                    anonymous: true,
                    onload: (res) => {
                        if (res.status >= 200 && res.status < 300) {
                            resolve(res.responseText);
                        } else {
                            reject(new Error(`GM_xhr HTTP ${res.status}`));
                        }
                    },
                    onerror: (err) => reject(new Error((err && err.error) ? err.error : 'GM_xhr 連線錯誤'))
                });
            } else {
                fetch(url, { credentials: 'omit' })
                    .then(res => {
                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        return res.text();
                    })
                    .then(text => resolve(text))
                    .catch(err => reject(err));
            }
        });
    }


    function parseCsvToRows(csvText) {
        const rows = [];
        let row = [];
        let curVal = '';
        let inQuotes = false;


        for (let i = 0; i < csvText.length; i++) {
            const char = csvText[i];
            const nextChar = csvText[i + 1];


            if (char === '"') {
                if (inQuotes && nextChar === '"') {
                    curVal += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (char === ',' && !inQuotes) {
                row.push(curVal.trim());
                curVal = '';
            } else if ((char === '\r' || char === '\n') && !inQuotes) {
                if (char === '\r' && nextChar === '\n') i++;
                row.push(curVal.trim());
                if (row.some(col => col.length > 0)) rows.push(row);
                row = [];
                curVal = '';
            } else {
                curVal += char;
            }
        }
        if (curVal || row.length > 0) {
            row.push(curVal.trim());
            if (row.some(col => col.length > 0)) rows.push(row);
        }
        return rows;
    }


    // ==========================================
    // 8. 設定面板 (100% Trusted Types / 居中頂部錨定)
    // ==========================================
    function getMicrocopyText(mode) {
        switch (mode) {
            case 'config':
                return '💡 目前模式：【單擊把手】直接更名，【向內拉動】打開設定。';
            case 'switchSide':
                return '💡 目前模式：【單擊把手】打開設定，【向內拉動】切換左右吸附側。';
            case 'action':
            default:
                return '💡 目前模式：【單擊把手】打開設定，【向內拉動】直接更名。';
        }
    }


    function openConfigModal() {
        if (document.getElementById('gas-syncer-modal-overlay')) return;


        const overlay = document.createElement('div');
        overlay.id = 'gas-syncer-modal-overlay';
        overlay.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(0,0,0,0.65);z-index:2147483646;display:flex;align-items:flex-start;justify-content:center;padding-top:max(60px, calc(50vh - 250px));box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,sans-serif;';


        const modal = document.createElement('div');
        modal.id = 'gas-syncer-modal';
        modal.style.cssText = 'width:420px;max-width:92vw;background:#18181b;border:1px solid #3f3f46;border-radius:10px;padding:16px;z-index:2147483647;color:#f4f4f5;box-shadow:0 12px 32px rgba(0,0,0,0.7);font-size:13px;display:flex;flex-direction:column;gap:10px;box-sizing:border-box;overflow:hidden;';


        // 標題列
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-weight:bold;font-size:14px;border-bottom:1px solid #27272a;padding-bottom:6px;';
        const titleSpan = document.createElement('span');
        titleSpan.textContent = '🏷️ 專案重命名參數設定 (v1.0.7)';
        const closeX = document.createElement('span');
        closeX.textContent = '✕';
        closeX.style.cssText = 'cursor:pointer;color:#71717a;font-size:16px;line-height:1;';
        closeX.onclick = () => overlay.remove();
        head.appendChild(titleSpan);
        head.appendChild(closeX);
        modal.appendChild(head);


        // 頂部橫向頁籤
        const tabNav = document.createElement('div');
        tabNav.style.cssText = 'display:flex;background:#27272a;border-radius:6px;padding:3px;gap:4px;';


        const tabBtn1 = document.createElement('button');
        tabBtn1.textContent = '⚙️ 規則與手勢';
        tabBtn1.style.cssText = 'flex:1;padding:5px 0;background:#9333ea;color:#fff;border:none;border-radius:4px;font-size:12px;font-weight:bold;cursor:pointer;transition:background 0.15s;';


        const tabBtn2 = document.createElement('button');
        tabBtn2.textContent = '☁️ 雲端與備份';
        tabBtn2.style.cssText = 'flex:1;padding:5px 0;background:transparent;color:#a1a1aa;border:none;border-radius:4px;font-size:12px;font-weight:bold;cursor:pointer;transition:background 0.15s;';


        tabNav.appendChild(tabBtn1);
        tabNav.appendChild(tabBtn2);
        modal.appendChild(tabNav);


        const tab1Content = document.createElement('div');
        tab1Content.style.cssText = 'display:flex;flex-direction:column;gap:8px;';


        const tab2Content = document.createElement('div');
        tab2Content.style.cssText = 'display:none;flex-direction:column;gap:10px;';


        tabBtn1.onclick = () => {
            tabBtn1.style.background = '#9333ea'; tabBtn1.style.color = '#fff';
            tabBtn2.style.background = 'transparent'; tabBtn2.style.color = '#a1a1aa';
            tab1Content.style.display = 'flex';
            tab2Content.style.display = 'none';
        };


        tabBtn2.onclick = () => {
            tabBtn2.style.background = '#9333ea'; tabBtn2.style.color = '#fff';
            tabBtn1.style.background = 'transparent'; tabBtn1.style.color = '#a1a1aa';
            tab2Content.style.display = 'flex';
            tab1Content.style.display = 'none';
        };


        // [Tab 1 內容]
        const swipeRow = document.createElement('div');
        swipeRow.style.cssText = 'display:flex;flex-direction:column;gap:3px;';
        const swipeLbl = document.createElement('span');
        swipeLbl.textContent = '把手向中心拖曳行為：';
        swipeLbl.style.cssText = 'color:#a1a1aa;font-size:11px;font-weight:500;';
        const swipeSel = document.createElement('select');
        swipeSel.style.cssText = 'background:#27272a;border:1px solid #3f3f46;color:#fff;padding:4px 6px;border-radius:4px;font-size:11px;cursor:pointer;';


        const optA = document.createElement('option'); optA.value = 'action'; optA.textContent = '⚡ 執行主旨提取與更名 (推薦，把手與光球合一)';
        const optB = document.createElement('option'); optB.value = 'config'; optB.textContent = '⚙️ 展開設定面板 (此時「單擊把手」將變為執行更名)';
        const optC = document.createElement('option'); optC.value = 'switchSide'; optC.textContent = '🔄 左右邊界快速換側 (拉出 50px 切換)';


        swipeSel.appendChild(optA);
        swipeSel.appendChild(optB);
        swipeSel.appendChild(optC);
        swipeSel.value = config.dockSwipeMode || 'action';


        const microTip = document.createElement('div');
        microTip.style.cssText = 'font-size:11px;color:#c084fc;line-height:1.3;margin-top:1px;';
        microTip.textContent = getMicrocopyText(swipeSel.value);
        swipeSel.onchange = () => { microTip.textContent = getMicrocopyText(swipeSel.value); };


        swipeRow.appendChild(swipeLbl);
        swipeRow.appendChild(swipeSel);
        swipeRow.appendChild(microTip);
        tab1Content.appendChild(swipeRow);


        // 第一排勾選列：光球與前三行打分兜底開關
        const checkWrap = document.createElement('div');
        checkWrap.style.cssText = 'display:flex;gap:8px;';


        const orbChkLabel = document.createElement('label');
        orbChkLabel.style.cssText = 'flex:1;display:flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-size:11px;background:#27272a44;padding:4px 6px;border-radius:4px;border:1px dashed #3f3f46;';
        orbChkLabel.title = '取消勾選可隱藏懸浮光球，畫面更乾淨。';
        const orbChk = document.createElement('input');
        orbChk.type = 'checkbox';
        orbChk.checked = config.showActionOrb !== false;
        const orbChkTxt = document.createElement('span');
        orbChkTxt.textContent = '顯示執行光球 (✍️)';
        orbChkLabel.appendChild(orbChk);
        orbChkLabel.appendChild(orbChkTxt);
        checkWrap.appendChild(orbChkLabel);


        const firstLineChkLabel = document.createElement('label');
        firstLineChkLabel.style.cssText = 'flex:1;display:flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-size:11px;background:#27272a44;padding:4px 6px;border-radius:4px;border:1px dashed #3f3f46;';
        firstLineChkLabel.title = '當正則匹配不到主旨前綴時，自動啟動前三行智慧打分評估最像專案名稱的行。';
        const firstLineChk = document.createElement('input');
        firstLineChk.type = 'checkbox';
        firstLineChk.checked = config.fallbackToFirstLine !== false;
        const firstLineChkTxt = document.createElement('span');
        firstLineChkTxt.textContent = '前三行智慧打分兜底';
        firstLineChkLabel.appendChild(firstLineChk);
        firstLineChkLabel.appendChild(firstLineChkTxt);
        checkWrap.appendChild(firstLineChkLabel);


        tab1Content.appendChild(checkWrap);


        // 第二排勾選列：原生無損複製引擎與腳本標頭識別雙開關
        const checkWrap2 = document.createElement('div');
        checkWrap2.style.cssText = 'display:flex;gap:8px;';


        const nativeCopyChkLabel = document.createElement('label');
        nativeCopyChkLabel.style.cssText = 'flex:1;display:flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-size:11px;background:#27272a44;padding:4px 6px;border-radius:4px;border:1px dashed #3f3f46;';
        nativeCopyChkLabel.title = '優先透過 Copy as markdown 選單與編輯框取得無損原始 Markdown，自動排除 Thoughts 思考過程。';
        const nativeCopyChk = document.createElement('input');
        nativeCopyChk.type = 'checkbox';
        nativeCopyChk.checked = config.useNativeCopyEngine !== false;
        const nativeCopyChkTxt = document.createElement('span');
        nativeCopyChkTxt.textContent = '原生無損複製 (Markdown)';
        nativeCopyChkLabel.appendChild(nativeCopyChk);
        nativeCopyChkLabel.appendChild(nativeCopyChkTxt);
        checkWrap2.appendChild(nativeCopyChkLabel);


        const scriptMetaChkLabel = document.createElement('label');
        scriptMetaChkLabel.style.cssText = 'flex:1;display:flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-size:11px;background:#27272a44;padding:4px 6px;border-radius:4px;border:1px dashed #3f3f46;';
        scriptMetaChkLabel.title = '自動從回覆前段解析 JS UserScript、Python 與 AHK 腳本名稱及版本號，並防止長腳本正文註解誤觸正則。';
        const scriptMetaChk = document.createElement('input');
        scriptMetaChk.type = 'checkbox';
        scriptMetaChk.checked = config.parseScriptMeta !== false;
        const scriptMetaChkTxt = document.createElement('span');
        scriptMetaChkTxt.textContent = '腳本標頭識別 (JS/PY/AHK)';
        scriptMetaChkLabel.appendChild(scriptMetaChk);
        scriptMetaChkLabel.appendChild(scriptMetaChkTxt);
        checkWrap2.appendChild(scriptMetaChkLabel);


        tab1Content.appendChild(checkWrap2);


        const rowWrap = document.createElement('div');
        rowWrap.style.cssText = 'display:flex;gap:8px;justify-content:space-between;';


        const sideBlock = document.createElement('div');
        sideBlock.style.cssText = 'flex:1;display:flex;flex-direction:column;gap:3px;';
        const sideLbl = document.createElement('span');
        sideLbl.textContent = '吸附螢幕側：';
        sideLbl.style.cssText = 'color:#a1a1aa;font-size:11px;';
        const sideSel = document.createElement('select');
        sideSel.style.cssText = 'background:#27272a;border:1px solid #3f3f46;color:#fff;padding:3px 6px;border-radius:4px;font-size:11px;cursor:pointer;';
        const optL = document.createElement('option'); optL.value = 'left'; optL.textContent = '👈 靠左側';
        const optR = document.createElement('option'); optR.value = 'right'; optR.textContent = '👉 靠右側';
        if (config.dockSide === 'left') optL.selected = true; else optR.selected = true;
        sideSel.appendChild(optL); sideSel.appendChild(optR);
        sideBlock.appendChild(sideLbl);
        sideBlock.appendChild(sideSel);
        rowWrap.appendChild(sideBlock);


        const themeBlock = document.createElement('div');
        themeBlock.style.cssText = 'flex:1;display:flex;flex-direction:column;gap:3px;';
        const themeLbl = document.createElement('span');
        themeLbl.textContent = '把手配色：';
        themeLbl.style.cssText = 'color:#a1a1aa;font-size:11px;';
        const themeSel = document.createElement('select');
        themeSel.style.cssText = 'background:#27272a;border:1px solid #3f3f46;color:#fff;padding:3px 6px;border-radius:4px;font-size:11px;cursor:pointer;';
        Object.keys(DOCK_THEMES).forEach(k => {
            const opt = document.createElement('option');
            opt.value = k;
            opt.textContent = DOCK_THEMES[k].name;
            if ((config.dockTheme || 'purple') === k) opt.selected = true;
            themeSel.appendChild(opt);
        });
        themeBlock.appendChild(themeLbl);
        themeBlock.appendChild(themeSel);
        rowWrap.appendChild(themeBlock);
        tab1Content.appendChild(rowWrap);


        const lbl1 = document.createElement('div');
        lbl1.textContent = 'Stage 1：主正則提取 (優先)：';
        lbl1.style.cssText = 'font-size:11px;color:#a1a1aa;';
        const inp1 = document.createElement('input');
        inp1.value = config.primaryRegex;
        inp1.style.cssText = 'background:#27272a;border:1px solid #3f3f46;color:#fff;padding:4px 6px;border-radius:4px;font-family:monospace;font-size:11px;';
        tab1Content.appendChild(lbl1);
        tab1Content.appendChild(inp1);


        const lbl2 = document.createElement('div');
        lbl2.textContent = 'Stage 1 Fallback：備援正則：';
        lbl2.style.cssText = 'font-size:11px;color:#a1a1aa;';
        const inp2 = document.createElement('input');
        inp2.value = config.fallbackRegex;
        inp2.style.cssText = 'background:#27272a;border:1px solid #3f3f46;color:#fff;padding:4px 6px;border-radius:4px;font-family:monospace;font-size:11px;';
        tab1Content.appendChild(lbl2);
        tab1Content.appendChild(inp2);


        const lbl3 = document.createElement('div');
        lbl3.textContent = 'Stage 2：二次清洗正則 (剔除符號與 Markdown)：';
        lbl3.style.cssText = 'font-size:11px;color:#a1a1aa;';
        const inp3 = document.createElement('input');
        inp3.value = config.cleanRegex;
        inp3.style.cssText = 'background:#27272a;border:1px solid #3f3f46;color:#fff;padding:4px 6px;border-radius:4px;font-family:monospace;font-size:11px;';
        tab1Content.appendChild(lbl3);
        tab1Content.appendChild(inp3);


        const rowFooter = document.createElement('div');
        rowFooter.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';


        const lenWrap = document.createElement('div');
        lenWrap.style.cssText = 'display:flex;align-items:center;gap:6px;';
        const lenLbl = document.createElement('span');
        lenLbl.textContent = '長度上限：';
        lenLbl.style.cssText = 'color:#a1a1aa;font-size:11px;';
        const lenInp = document.createElement('input');
        lenInp.type = 'number'; lenInp.min = '10'; lenInp.max = '100';
        lenInp.value = config.maxLength || 60;
        lenInp.style.cssText = 'width:46px;background:#27272a;border:1px solid #3f3f46;color:#fff;padding:3px;border-radius:4px;font-size:11px;text-align:center;';
        lenWrap.appendChild(lenLbl);
        lenWrap.appendChild(lenInp);
        rowFooter.appendChild(lenWrap);


        const chkLabel = document.createElement('label');
        chkLabel.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer;user-select:none;font-size:11px;';
        const chkBox = document.createElement('input');
        chkBox.type = 'checkbox';
        chkBox.checked = config.autoSave;
        const chkTxt = document.createElement('span');
        chkTxt.textContent = '自動點擊 Save 儲存更名';
        chkLabel.appendChild(chkBox);
        chkLabel.appendChild(chkTxt);
        rowFooter.appendChild(chkLabel);
        tab1Content.appendChild(rowFooter);


        modal.appendChild(tab1Content);


        // [Tab 2 內容]
        const cloudBox = document.createElement('div');
        cloudBox.style.cssText = 'border:1px solid #22c55e44;background:#14532d18;padding:8px;border-radius:6px;display:flex;flex-direction:column;gap:6px;';


        const cloudTitle = document.createElement('div');
        cloudTitle.style.cssText = 'font-size:12px;color:#4ade80;font-weight:bold;';
        cloudTitle.textContent = '🟢 Google Sheets 雲端正則同步';
        cloudBox.appendChild(cloudTitle);


        const sheetUrlInp = document.createElement('input');
        sheetUrlInp.type = 'text';
        sheetUrlInp.placeholder = '貼上 Google 試算表共用網址...';
        sheetUrlInp.value = config.sheetSyncUrl || '';
        sheetUrlInp.style.cssText = 'background:#27272a;border:1px solid #3f3f46;color:#fff;padding:4px 6px;border-radius:4px;font-size:11px;width:100%;box-sizing:border-box;';
        cloudBox.appendChild(sheetUrlInp);


        const btnFetchSheet = document.createElement('button');
        btnFetchSheet.textContent = '🔄 從試算表拉取正則 (覆蓋並更新)';
        btnFetchSheet.style.cssText = 'background:#16a34a;color:#fff;border:none;border-radius:4px;padding:6px;font-size:11px;font-weight:bold;cursor:pointer;transition:background 0.15s;';
        btnFetchSheet.onmouseover = () => btnFetchSheet.style.background = '#22c55e';
        btnFetchSheet.onmouseout = () => btnFetchSheet.style.background = '#16a34a';


        btnFetchSheet.onclick = async () => {
            const rawUrl = sheetUrlInp.value.trim();
            const csvUrl = getGoogleSheetsCsvUrl(rawUrl);
            if (csvUrl === null) {
                showToast('⚠️ 請輸入有效的 Google 試算表網址 (docs.google.com)！');
                return;
            }
            btnFetchSheet.disabled = true;
            btnFetchSheet.textContent = '⏳ 連線同步中...';


            try {
                const csvData = await fetchCloudData(csvUrl);
                const rows = parseCsvToRows(csvData);


                let pendingPrimary = null;
                let pendingFallback = null;
                let pendingClean = null;
                let matchedRows = 0;


                rows.forEach(r => {
                    if (r.length < 2) return;
                    const colA = (r[0] || '').toLowerCase();
                    const colB = (r[1] || '').trim();


                    if (colA.includes('主正則') || colA.includes('stage 1')) {
                        pendingPrimary = colB;
                        matchedRows++;
                    } else if (colA.includes('備援') || colA.includes('fallback')) {
                        pendingFallback = colB;
                        matchedRows++;
                    } else if (colA.includes('清洗') || colA.includes('clean')) {
                        pendingClean = colB;
                        matchedRows++;
                    }
                });


                if (matchedRows === 0) {
                    showToast('⚠️ 未能識別到對應的 A 欄關鍵字\n(需包含：主正則 / 備援 / 清洗)');
                    return;
                }


                const hasValidPrimary = pendingPrimary !== null && pendingPrimary.length > 0;
                const hasValidFallback = pendingFallback !== null && pendingFallback.length > 0;
                const hasValidClean = pendingClean !== null && pendingClean.length > 0;


                if (!hasValidPrimary && !hasValidFallback && !hasValidClean) {
                    showToast('⚠️ 試算表正則內容全為空，已中止覆蓋！\n(原設定保持不變)');
                    return;
                }


                // DEF-01：寫入 config 前執行語法與零寬守衛驗證
                let updatedCount = 0;
                let rejectedCount = 0;


                if (hasValidPrimary) {
                    if (parseUserRegex(pendingPrimary) !== null) {
                        inp1.value = pendingPrimary;
                        config.primaryRegex = pendingPrimary;
                        updatedCount++;
                    } else {
                        rejectedCount++;
                    }
                }
                if (hasValidFallback) {
                    if (parseUserRegex(pendingFallback) !== null) {
                        inp2.value = pendingFallback;
                        config.fallbackRegex = pendingFallback;
                        updatedCount++;
                    } else {
                        rejectedCount++;
                    }
                }
                if (hasValidClean) {
                    if (parseUserRegex(pendingClean) !== null) {
                        inp3.value = pendingClean;
                        config.cleanRegex = pendingClean;
                        updatedCount++;
                    } else {
                        rejectedCount++;
                    }
                }


                if (updatedCount === 0) {
                    showToast('⚠️ 雲端正則均存在語法錯誤或退化零寬匹配，已拒絕寫入並維持原值！');
                    return;
                }


                config.sheetSyncUrl = rawUrl;
                saveConfig(config);


                if (rejectedCount > 0) {
                    showToast(`⚠️ 已同步 ${updatedCount} 組有效正則；另有 ${rejectedCount} 組退化零寬正則遭拒！`);
                } else {
                    showToast(`✅ 成功從雲端同步 ${updatedCount} 組正則！\n(已即時更新 Tab 1 欄位)`);
                }
            } catch (err) {
                showToast(`❌ 雲端同步失敗：${err.message || '連線錯誤'}`);
            } finally {
                btnFetchSheet.disabled = false;
                btnFetchSheet.textContent = '🔄 從試算表拉取正則 (覆蓋並更新)';
            }
        };
        cloudBox.appendChild(btnFetchSheet);


        const cloudTip = document.createElement('div');
        cloudTip.style.cssText = 'font-size:10px;color:#86efac;line-height:1.3;';
        cloudTip.textContent = '※ 試算表契約：A 欄標註「主正則 / 備援 / 清洗」，B 欄填寫正則表達式。';
        cloudBox.appendChild(cloudTip);
        tab2Content.appendChild(cloudBox);


        // JSON 備份
        const jsonBox = document.createElement('div');
        jsonBox.style.cssText = 'border:1px solid #3b82f644;background:#1e3a8a18;padding:8px;border-radius:6px;display:flex;flex-direction:column;gap:6px;';


        const jsonTitle = document.createElement('div');
        jsonTitle.style.cssText = 'font-size:12px;color:#60a5fa;font-weight:bold;';
        jsonTitle.textContent = '🔵 本機設定檔備份 (JSON)';
        jsonBox.appendChild(jsonTitle);


        const jsonBtnRow = document.createElement('div');
        jsonBtnRow.style.cssText = 'display:flex;gap:6px;';


        const btnExportJson = document.createElement('button');
        btnExportJson.textContent = '📋 複製設定 JSON';
        btnExportJson.style.cssText = 'flex:1;background:#2563eb;color:#fff;border:none;border-radius:4px;padding:6px;font-size:11px;font-weight:bold;cursor:pointer;transition:background 0.15s;';
        btnExportJson.onmouseover = () => btnExportJson.style.background = '#3b82f6';
        btnExportJson.onmouseout = () => btnExportJson.style.background = '#2563eb';
        btnExportJson.onclick = () => {
            const exportData = sanitizeConfig(Object.assign({}, config, {
                dockSwipeMode: swipeSel.value,
                showActionOrb: orbChk.checked,
                fallbackToFirstLine: firstLineChk.checked,
                useNativeCopyEngine: nativeCopyChk.checked,
                parseScriptMeta: scriptMetaChk.checked,
                dockSide: sideSel.value,
                dockTheme: themeSel.value,
                primaryRegex: inp1.value.trim(),
                fallbackRegex: inp2.value.trim(),
                cleanRegex: inp3.value.trim(),
                maxLength: parseInt(lenInp.value, 10) || 60,
                autoSave: chkBox.checked,
                sheetSyncUrl: sheetUrlInp.value.trim()
            }));
            const jsonStr = JSON.stringify(exportData, null, 2);
            if (typeof GM_setClipboard !== 'undefined') {
                GM_setClipboard(jsonStr);
            } else if (navigator.clipboard) {
                navigator.clipboard.writeText(jsonStr);
            }
            showToast('📋 完整設定 JSON 已複製至剪貼簿！');
        };


        const btnImportJson = document.createElement('button');
        btnImportJson.textContent = '📥 從剪貼簿匯入 JSON';
        btnImportJson.style.cssText = 'flex:1;background:#1e40af;color:#e0e7ff;border:none;border-radius:4px;padding:6px;font-size:11px;font-weight:bold;cursor:pointer;transition:background 0.15s;';
        btnImportJson.onmouseover = () => btnImportJson.style.background = '#2563eb';
        btnImportJson.onmouseout = () => btnImportJson.style.background = '#1e40af';
        btnImportJson.onclick = async () => {
            let jsonText = '';
            try {
                if (navigator.clipboard && navigator.clipboard.readText) {
                    jsonText = await navigator.clipboard.readText();
                }
            } catch (e) {}


            if (!jsonText || !jsonText.trim().startsWith('{')) {
                jsonText = prompt('請貼上設定 JSON 內容：', '');
            }


            if (!jsonText) return;


            try {
                const parsed = JSON.parse(jsonText);
                if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                    throw new Error('無效的 JSON 結構');
                }


                config = sanitizeConfig(Object.assign({}, config, parsed));


                swipeSel.value = config.dockSwipeMode;
                microTip.textContent = getMicrocopyText(swipeSel.value);
                orbChk.checked = config.showActionOrb;
                firstLineChk.checked = config.fallbackToFirstLine;
                nativeCopyChk.checked = config.useNativeCopyEngine;
                scriptMetaChk.checked = config.parseScriptMeta;
                sideSel.value = config.dockSide;
                themeSel.value = config.dockTheme;
                inp1.value = config.primaryRegex;
                inp2.value = config.fallbackRegex;
                inp3.value = config.cleanRegex;
                lenInp.value = config.maxLength;
                chkBox.checked = config.autoSave;
                sheetUrlInp.value = config.sheetSyncUrl;


                saveConfig(config);
                injectUI(true);
                showToast('✅ 設定已由剪貼簿成功還原並載入！');
            } catch (err) {
                showToast('❌ 匯入失敗：JSON 格式錯誤');
            }
        };


        jsonBtnRow.appendChild(btnExportJson);
        jsonBtnRow.appendChild(btnImportJson);
        jsonBox.appendChild(jsonBtnRow);
        tab2Content.appendChild(jsonBox);


        modal.appendChild(tab2Content);


        // 底部固定控制列
        const btnRow = document.createElement('div');
        btnRow.style.cssText = 'display:flex;gap:8px;margin-top:2px;border-top:1px solid #27272a;padding-top:8px;';


        const btnReset = document.createElement('button');
        btnReset.textContent = '📍 重置位置與外觀';
        btnReset.title = '光球與把手位置歸位、強制顯示光球並還原預設手勢';
        btnReset.style.cssText = 'flex:1;background:#27272a;color:#a1a1aa;border:1px solid #3f3f46;border-radius:5px;padding:7px;font-size:11px;font-weight:bold;cursor:pointer;transition:all 0.15s;';
        btnReset.onmouseover = () => { btnReset.style.background = '#3f3f46'; btnReset.style.color = '#fff'; };
        btnReset.onmouseout = () => { btnReset.style.background = '#27272a'; btnReset.style.color = '#a1a1aa'; };
        btnReset.onclick = () => {
            resetUiPosition();
            overlay.remove();
        };


        const btnSave = document.createElement('button');
        btnSave.textContent = '💾 儲存設定';
        btnSave.style.cssText = 'flex:2;background:#9333ea;color:#fff;border:none;border-radius:5px;padding:7px;font-weight:bold;cursor:pointer;transition:background 0.15s;font-size:12px;';
        btnSave.onmouseover = () => btnSave.style.background = '#a855f7';
        btnSave.onmouseout = () => btnSave.style.background = '#9333ea';
        btnSave.onclick = () => {
            const v1 = inp1.value.trim();
            const v2 = inp2.value.trim();
            const v3 = inp3.value.trim();


            if ((v1 && parseUserRegex(v1) === null) ||
                (v2 && parseUserRegex(v2) === null) ||
                (v3 && parseUserRegex(v3) === null)) {
                showToast('⚠️ 正則表達式語法無效或會匹配空字串（退化零寬匹配），已拒絕儲存並維持原值！');
                return;
            }


            config = sanitizeConfig(Object.assign({}, config, {
                dockSwipeMode: swipeSel.value,
                showActionOrb: orbChk.checked,
                fallbackToFirstLine: firstLineChk.checked,
                useNativeCopyEngine: nativeCopyChk.checked,
                parseScriptMeta: scriptMetaChk.checked,
                dockSide: sideSel.value,
                dockTheme: themeSel.value,
                primaryRegex: v1,
                fallbackRegex: v2,
                cleanRegex: v3,
                maxLength: parseInt(lenInp.value, 10) || 60,
                autoSave: chkBox.checked,
                sheetSyncUrl: sheetUrlInp.value.trim()
            }));
            saveConfig(config);
            overlay.remove();
            injectUI(true);
            showToast('✅ 設定已儲存！');
        };


        btnRow.appendChild(btnReset);
        btnRow.appendChild(btnSave);
        modal.appendChild(btnRow);


        overlay.appendChild(modal);


        setTimeout(() => {
            overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
        }, 150);


        document.body.appendChild(overlay);
    }


    // ==========================================
    // 9. 多工手勢把手與懸浮執行球核心引擎 (DEF-06 失焦釋放保護)
    // ==========================================
    function getHoverCursor(mode, isLeft) {
        if (mode === 'config') {
            return isLeft ? 'e-resize' : 'w-resize';
        } else if (mode === 'switchSide') {
            return 'ew-resize';
        }
        return 'pointer';
    }


    function getTargetIcon(mode) {
        if (mode === 'config') return '⚙️';
        if (mode === 'switchSide') return '🔄';
        return '⚡';
    }


    function injectUI(forceRebuild = false) {
        if (forceRebuild) {
            const oldDock = document.getElementById('gas-dock-orb');
            const oldAction = document.getElementById('gas-action-orb');
            if (oldDock) oldDock.remove();
            if (oldAction) oldAction.remove();
        }


        const isLeft = config.dockSide === 'left';
        const mode = config.dockSwipeMode || 'action';


        let dockOrb = document.getElementById('gas-dock-orb');
        if (!dockOrb) {
            dockOrb = document.createElement('div');
            dockOrb.id = 'gas-dock-orb';
            dockOrb.textContent = '🏷️';
            dockOrb.title = mode === 'config' ? '單擊執行更名 / 拖曳展開設定' : '單擊打開設定 / 向內拉動執行手勢';


            const radius = isLeft ? '0 8px 8px 0' : '8px 0 0 8px';
            const sidePos = isLeft ? 'left:0;' : 'right:0;';
            const currentTheme = DOCK_THEMES[config.dockTheme] || DOCK_THEMES.purple;
            const defaultCursor = getHoverCursor(mode, isLeft);


            dockOrb.style.cssText = `position:fixed;${sidePos}top:${config.dockTop}px;width:30px;height:38px;background:${currentTheme.bg};border:1.5px solid ${currentTheme.border};border-${isLeft ? 'left' : 'right'}:none;border-radius:${radius};box-shadow:${currentTheme.shadow};color:${currentTheme.color};backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;cursor:${defaultCursor};z-index:2147483640;font-size:14px;user-select:none;transition:transform 0.15s ease-out, filter 0.15s ease-out;`;


            dockOrb.onmouseenter = () => {
                if (!dockOrb._isDragging) {
                    dockOrb.style.transform = isLeft ? 'translateX(3px)' : 'translateX(-3px)';
                }
            };
            dockOrb.onmouseleave = () => {
                if (!dockOrb._isDragging) {
                    dockOrb.style.transform = 'translateX(0)';
                }
            };


            dockOrb.addEventListener('mousedown', (e) => {
                if (e.button !== 0) return;
                dockOrb._isDragging = true;
                const startX = e.clientX;
                const startY = e.clientY;
                const initialTop = dockOrb.offsetTop;
                let dragDirection = null;
                let isThresholdPassed = false;
                let cleanedUp = false;


                dockOrb.style.transition = 'none';


                function onMouseMove(me) {
                    const dx = me.clientX - startX;
                    const dy = me.clientY - startY;


                    if (!dragDirection) {
                        if (Math.abs(dy) > 5 && Math.abs(dy) > Math.abs(dx)) {
                            dragDirection = 'vertical';
                            dockOrb.style.cursor = 'ns-resize';
                        } else if (Math.abs(dx) > 5 && Math.abs(dx) >= Math.abs(dy)) {
                            dragDirection = 'horizontal';
                            dockOrb.style.cursor = 'crosshair';
                        }
                    }


                    if (dragDirection === 'vertical') {
                        let newTop = initialTop + dy;
                        newTop = Math.max(40, Math.min(window.innerHeight - 70, newTop));
                        dockOrb.style.top = `${newTop}px`;
                    } else if (dragDirection === 'horizontal') {
                        const inwardDist = isLeft ? Math.max(0, dx) : Math.max(0, -dx);
                        const visualShift = Math.min(inwardDist, 120);
                        dockOrb.style.transform = isLeft ? `translateX(${visualShift}px)` : `translateX(-${visualShift}px)`;


                        if (inwardDist >= 50) {
                            if (!isThresholdPassed) {
                                isThresholdPassed = true;
                                dockOrb.style.filter = 'brightness(1.4)';
                                dockOrb.textContent = getTargetIcon(mode);
                            }
                        } else {
                            if (isThresholdPassed) {
                                isThresholdPassed = false;
                                dockOrb.style.filter = 'none';
                                dockOrb.textContent = '🏷️';
                            }
                        }
                    }
                }


                function finishDockDrag() {
                    if (cleanedUp) return;
                    cleanedUp = true;
                    window.removeEventListener('mousemove', onMouseMove);
                    window.removeEventListener('mouseup', finishDockDrag);
                    window.removeEventListener('blur', finishDockDrag);


                    dockOrb._isDragging = false;
                    dockOrb.style.transition = 'transform 0.2s ease-out, filter 0.15s ease-out';
                    dockOrb.style.cursor = getHoverCursor(config.dockSwipeMode || 'action', config.dockSide === 'left');


                    dockOrb.style.transform = 'translateX(0)';
                    dockOrb.style.filter = 'none';
                    dockOrb.textContent = '🏷️';


                    if (dragDirection === 'vertical') {
                        config.dockTop = dockOrb.offsetTop;
                        saveConfig(config);
                    } else if (dragDirection === 'horizontal') {
                        if (isThresholdPassed) {
                            if (mode === 'action') {
                                runPipeline();
                            } else if (mode === 'config') {
                                setTimeout(() => openConfigModal(), 30);
                            } else if (mode === 'switchSide') {
                                config.dockSide = isLeft ? 'right' : 'left';
                                saveConfig(config);
                                injectUI(true);
                                showToast(`🔄 已切換至靠${config.dockSide === 'left' ? '左' : '右'}吸附`);
                            }
                        }
                    } else {
                        setTimeout(() => {
                            if (mode === 'config') {
                                runPipeline();
                            } else {
                                openConfigModal();
                            }
                        }, 30);
                    }
                }


                window.addEventListener('mousemove', onMouseMove);
                window.addEventListener('mouseup', finishDockDrag);
                window.addEventListener('blur', finishDockDrag);
            });


            document.body.appendChild(dockOrb);
        }


        const actionOrb = document.getElementById('gas-action-orb');
        if (!config.showActionOrb) {
            if (actionOrb) actionOrb.remove();
        } else {
            if (!actionOrb) {
                const newActionOrb = document.createElement('div');
                newActionOrb.id = 'gas-action-orb';
                newActionOrb.textContent = '✍️';
                newActionOrb.title = '一鍵提取主旨並重命名 (按住可自由拖曳)';
                newActionOrb.style.cssText = `position:fixed;right:${config.actionOrbPos.right};bottom:${config.actionOrbPos.bottom};width:38px;height:38px;border-radius:50%;background:#7c3aed;border:2px solid #c4b5fd;box-shadow:0 0 14px rgba(124,58,237,0.6),0 4px 12px rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;cursor:grab;z-index:2147483640;font-size:16px;user-select:none;transition:transform 0.15s;`;


                let isMovingAction = false, startX = 0, startY = 0, initialR = 0, initialB = 0;
                newActionOrb.addEventListener('mousedown', (e) => {
                    if (e.button !== 0) return;
                    isMovingAction = false;
                    startX = e.clientX;
                    startY = e.clientY;
                    const rect = newActionOrb.getBoundingClientRect();
                    initialR = window.innerWidth - rect.right;
                    initialB = window.innerHeight - rect.bottom;
                    let cleanedUp = false;
                    newActionOrb.style.cursor = 'grabbing';


                    function onMouseMove(me) {
                        const dx = me.clientX - startX;
                        const dy = me.clientY - startY;
                        if (!isMovingAction && Math.hypot(dx, dy) > 5) isMovingAction = true;
                        if (isMovingAction) {
                            newActionOrb.style.right = `${initialR - dx}px`;
                            newActionOrb.style.bottom = `${initialB - dy}px`;
                        }
                    }


                    function finishActionDrag() {
                        if (cleanedUp) return;
                        cleanedUp = true;
                        window.removeEventListener('mousemove', onMouseMove);
                        window.removeEventListener('mouseup', finishActionDrag);
                        window.removeEventListener('blur', finishActionDrag);
                        newActionOrb.style.cursor = 'grab';


                        if (isMovingAction) {
                            config.actionOrbPos = { right: newActionOrb.style.right, bottom: newActionOrb.style.bottom };
                            saveConfig(config);
                        } else {
                            runPipeline();
                        }
                    }


                    window.addEventListener('mousemove', onMouseMove);
                    window.addEventListener('mouseup', finishActionDrag);
                    window.addEventListener('blur', finishActionDrag);
                });


                document.body.appendChild(newActionOrb);
            }
        }
    }


    setInterval(() => injectUI(false), 1500);
})();