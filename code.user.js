// ==UserScript==
// @name         FB 展開回覆助手 (亮暗雙主題・可調參數版)
// @namespace    http://tampermonkey.net/
// @version      1.3.3
// @description  展開 Facebook 摺疊的留言／回覆（含留言內「查看更多」與「查看隱藏的留言」）。支援劇院側欄／彈窗／動態牆單貼文三級作用域隔離、自動向下捲動載入更多留言、連續續頁展開、Zero-Link 防跳轉與 React 18 原生雙層點擊穿透；浮動可拖曳介面（支援圖示與主面板拖曳）、⚙️ 第二階設定視窗、亮暗雙主題、強停與每次上限控流；啟動時自動一次性切換「所有留言」，可一鍵診斷。
// @author       Assistant & Tampermonkey Master
// @match        https://*.facebook.com/*
// @license      MIT
// @grant        none
// @run-at       document-idle
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48ZGVmcz48bGluZWFyR3JhZGllbnQgaWQ9ImciIHgxPSIwIiB5MT0iMCIgeDI9IjAiIHkyPSIxIj48c3RvcCBvZmZzZXQ9IjAlIiBzdG9wLWNvbG9yPSIjM0I4MkY2Ii8+PHN0b3Agb2Zmc2V0PSIxMDAlIiBzdG9wLWNvbG9yPSIjMUQ2M0Q4Ii8+PC9saW5lYXJHcmFkaWVudD48L2RlZnM+PGNpcmNsZSBjeD0iNTAiIGN5PSI1MCIgcj0iNTAiIGZpbGw9IiNEQ0VFRkYiLz48cGF0aCBmaWxsPSIjNkZCM0ZGIiBkPSJNMjIgMzBjMC0zIDIuNS02IDYtNmgxNGw0IDZoMjZjMy41IDAgNiAyLjcgNiA2djMyYzAgMy0yLjUgNi02IDZIMjhjLTMuNSAwLTYtMy02LTZWMzB6Ii8+PHJlY3QgeD0iMjciIHk9IjM1IiB3aWR0aD0iNDYiIGhlaWdodD0iMTYiIHJ4PSIyIiBmaWxsPSIjRkZGIi8+PHJlY3QgeD0iMjkiIHk9IjM4IiB3aWR0aD0iNDIiIGhlaWdodD0iMTAiIHJ4PSIxIiBmaWxsPSIjRUFGNEZGIi8+PHBhdGggZmlsbD0idXJsKCNnKSIgZD0iTTE4IDQ2Yy0uNi0yLjUgMS4zLTQuNSAzLjgtNC41aDU2LjRjMi41IDAgNC40IDIgMy44IDQuNWwtNS4zIDIzLjVjLS42IDIuNi0zIDQuNS01LjYgNC41SDI4LjljLTIuNiAwLTUtMS45LTUuNi00LjVMMTggNDZ6Ii8+PHBhdGggZmlsbD0iI0RDRUJGRiIgZD0iTTIzIDY5aDU0bC0uNyAzYy0uNSAxLjgtMiAzLTMuOSAzSDI3LjZjLTEuOSAwLTMuNC0xLjItMy45LTNMMjMgNjl6Ii8+PC9zdmc+
// ==/UserScript==


(function () {
    'use strict';


    // 1. 備份原生 DOM 方法，防範 Zone.js 攔截
    const nativeAppend = Node.prototype.appendChild;
    const nativeRemoveChild = Node.prototype.removeChild;


    function safeAppend(parent, child) {
        nativeAppend.call(parent, child);
    }


    function safeRemove(el) {
        if (el && el.parentNode) {
            try {
                nativeRemoveChild.call(el.parentNode, el);
            } catch (e) {
                el.remove();
            }
        }
    }


    // 2. 預設設定與持久化（localStorage，不需要 GM 權限）
    const SETTINGS_KEY = 'fb_expander_settings_v1';


    const DEFAULT_SETTINGS = {
        theme: 'dark',        // dark / light / system
        scanMs: 1500,         // 掃描與捲動間隔（毫秒）
        idleStopSec: 45,      // 觸底且無轉圈、無新進度多久收手（秒）
        hardStopSec: 120,     // 強停時間（秒）
        batchLimit: 30,       // 每次最多展開幾個（0 代表不限制）
        allowWeak: true,      // 允許點擊留言區的「查看更多」
        expandHidden: true,   // 自動展開「查看隱藏的留言」
        autoSortAll: true,    // 啟動時對當前作用域自動切換一次「所有留言」
        smartClick: true,     // 點擊無反應時自動升級點擊策略
        autoScroll: true,     // 自動向下捲動載入更多留言
        openOnLoad: true,     // 載入頁面時預設展開面板
        panelOpen: true,      // 使用者最後一次的面板開關狀態
        pos: null             // 拖曳後座標 { left, top }
    };


    function loadSettings() {
        const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
        try {
            const raw = localStorage.getItem(SETTINGS_KEY);
            if (raw) {
                const p = JSON.parse(raw);
                Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
                    if (p[k] !== undefined && p[k] !== null) s[k] = p[k];
                });
            }
        } catch (e) { /* localStorage 不可用時安靜退回預設值 */ }
        return s;
    }


    function saveSettings() {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch (e) { /* 忽略寫入失敗 */ }
    }


    let settings = loadSettings();


    // 3. 注入 CSS 樣式（主題以 CSS 變數切換，暗色為預設；遵守 Specificity Guard，不使用 !important）
    const styleEl = document.createElement('style');
    styleEl.textContent = `
        /* ===== 主題變數：暗色（預設，資料夾藍主色調） ===== */
        html[data-fb-exp-theme="dark"] {
            --fbe-bg: rgba(36, 37, 38, 0.96);
            --fbe-bg-solid: #242526;
            --fbe-bg-deep: #18191A;
            --fbe-border: #3E4042;
            --fbe-border-strong: #5F6368;
            --fbe-text: #E4E6EB;
            --fbe-text-2: #B0B3B8;
            --fbe-text-3: #9aa0a6;
            --fbe-accent: #7CC0FF;
            --fbe-link: #4599FF;
            --fbe-primary: #1D63D8;
            --fbe-primary-hover: #2F7CF6;
            --fbe-danger: #E41E3F;
            --fbe-field: #3A3B3C;
            --fbe-field-border: #4E4F50;
            --fbe-overlay: rgba(0, 0, 0, 0.75);
        }
        html[data-fb-exp-theme="light"] {
            --fbe-bg: rgba(255, 255, 255, 0.97);
            --fbe-bg-solid: #FFFFFF;
            --fbe-bg-deep: #F7F8FA;
            --fbe-border: #D6D9DE;
            --fbe-border-strong: #C4C7CC;
            --fbe-text: #1F2328;
            --fbe-text-2: #606770;
            --fbe-text-3: #8A8D91;
            --fbe-accent: #1658C0;
            --fbe-link: #1877F2;
            --fbe-primary: #1A65DB;
            --fbe-primary-hover: #2E7CF6;
            --fbe-danger: #D93025;
            --fbe-field: #FFFFFF;
            --fbe-field-border: #D6D9DE;
            --fbe-overlay: rgba(0, 0, 0, 0.45);
        }

        /* 懸浮總容器 */
        #fb-exp-root {
            position: fixed;
            display: flex;
            align-items: center;
            gap: 10px;
            z-index: 999999;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            user-select: none;
        }

        /* 天藍圓形觸發鈕 */
        #fb-exp-trigger {
            width: 46px;
            height: 46px;
            border-radius: 50%;
            background-color: #DCEEFF;
            border: 2px solid #78B6FA;
            box-shadow: 0 4px 10px rgba(0,0,0,0.3);
            cursor: grab;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: transform 0.2s, background-color 0.2s;
            flex-shrink: 0;
            padding: 0;
        }
        #fb-exp-trigger:hover {
            background-color: #C7E2FF;
            transform: scale(1.05);
        }
        #fb-exp-trigger:active {
            cursor: grabbing;
        }

        /* 主面板（非互動區域皆可拖曳） */
        #fb-exp-panel {
            background: var(--fbe-bg);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            border: 1px solid var(--fbe-border);
            border-radius: 14px;
            padding: 14px;
            width: 300px;
            box-shadow: 0 8px 24px rgba(0,0,0,0.4);
            display: none;
            flex-direction: column;
            gap: 10px;
            color: var(--fbe-text);
            cursor: grab;
        }
        #fb-exp-panel button,
        #fb-exp-panel a,
        #fb-exp-panel input,
        #fb-exp-panel select {
            cursor: pointer;
        }

        .fb-exp-title {
            font-size: 14px;
            font-weight: bold;
            color: var(--fbe-text);
            display: flex;
            align-items: center;
            width: 100%;
            cursor: grab;
        }

        #fb-exp-root.is-dragging,
        #fb-exp-root.is-dragging #fb-exp-trigger,
        #fb-exp-root.is-dragging #fb-exp-panel,
        #fb-exp-root.is-dragging .fb-exp-title {
            cursor: grabbing;
        }
        .fb-exp-icon-btn {
            background: transparent;
            border: none;
            color: var(--fbe-text-3);
            font-size: 14px;
            cursor: pointer;
            padding: 2px 6px;
            border-radius: 4px;
            transition: background-color 0.2s, color 0.2s;
        }
        .fb-exp-icon-btn:hover {
            background: rgba(255, 255, 255, 0.15);
            color: #FFFFFF;
        }
        html[data-fb-exp-theme="light"] .fb-exp-icon-btn:hover {
            background: rgba(0, 0, 0, 0.08);
            color: #1F2328;
        }
        .fb-exp-close {
            background: none;
            border: none;
            color: var(--fbe-text-2);
            font-size: 16px;
            cursor: pointer;
            padding: 0 4px;
        }
        .fb-exp-close:hover {
            color: #FFFFFF;
        }
        html[data-fb-exp-theme="light"] .fb-exp-close:hover {
            color: #1F2328;
        }

        /* 狀態卡 */
        .fb-exp-card {
            background: var(--fbe-bg-deep);
            border: 1px solid var(--fbe-border);
            border-radius: 8px;
            padding: 10px;
            font-size: 12px;
            line-height: 1.7;
            color: var(--fbe-text-2);
        }
        .fb-exp-kv {
            display: flex;
            justify-content: space-between;
            gap: 10px;
        }
        .fb-exp-kv .v {
            color: var(--fbe-text);
            font-weight: bold;
            text-align: right;
        }

        /* 按鈕 */
        .fb-exp-btn {
            width: 100%;
            border: none;
            border-radius: 8px;
            padding: 10px;
            font-size: 13px;
            font-weight: bold;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            box-sizing: border-box;
            transition: background 0.2s, opacity 0.2s;
        }
        .fb-exp-btn-primary {
            background: var(--fbe-primary);
            color: #FFFFFF;
        }
        .fb-exp-btn-primary:hover {
            background: var(--fbe-primary-hover);
        }
        .fb-exp-btn-primary.is-running,
        .fb-exp-btn-primary.is-running:hover {
            background: var(--fbe-danger);
        }
        .fb-exp-btn-secondary {
            background: transparent;
            border: 1px solid var(--fbe-border-strong);
            color: var(--fbe-text-2);
            border-radius: 8px;
            padding: 8px;
            font-size: 12px;
            font-weight: bold;
            cursor: pointer;
            flex: 1;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            box-sizing: border-box;
        }
        .fb-exp-btn-secondary:hover {
            background: rgba(255, 255, 255, 0.06);
            color: var(--fbe-text);
        }
        .fb-exp-btn-row {
            display: flex;
            gap: 8px;
        }

        /* 設定 Modal */
        #fb-exp-settings-overlay {
            position: fixed;
            top: 0;
            left: 0;
            width: 100vw;
            height: 100vh;
            background: var(--fbe-overlay);
            z-index: 10000000;
            display: none;
            align-items: center;
            justify-content: center;
        }
        #fb-exp-settings-modal {
            background: var(--fbe-bg-solid);
            border: 1px solid var(--fbe-border-strong);
            border-radius: 12px;
            width: 480px;
            max-width: 95%;
            max-height: 85vh;
            display: flex;
            flex-direction: column;
            color: var(--fbe-text);
            box-shadow: 0 12px 36px rgba(0,0,0,0.6);
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        }
        .fb-exp-mgr-header {
            padding: 16px;
            border-bottom: 1px solid var(--fbe-border);
            font-size: 16px;
            font-weight: bold;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .fb-exp-mgr-body {
            padding: 16px;
            overflow-y: auto;
            flex: 1;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }
        .fb-exp-section {
            background: var(--fbe-bg-deep);
            border: 1px solid var(--fbe-border);
            border-radius: 8px;
            padding: 12px;
            display: flex;
            flex-direction: column;
        }
        .fb-exp-section-title {
            font-size: 13px;
            font-weight: bold;
            color: var(--fbe-accent);
            margin-bottom: 8px;
        }
        .fb-exp-label {
            font-size: 11px;
            color: var(--fbe-text-2);
            display: block;
            margin: 10px 0 2px;
        }
        .fb-exp-select {
            width: 100%;
            box-sizing: border-box;
            background: var(--fbe-field);
            color: var(--fbe-text);
            border: 1px solid var(--fbe-field-border);
            border-radius: 6px;
            padding: 6px 8px;
            font-size: 12px;
            outline: none;
            cursor: pointer;
        }
        .fb-exp-select:focus {
            border-color: var(--fbe-link);
        }
        .fb-exp-hint {
            font-size: 10px;
            color: var(--fbe-text-3);
            line-height: 1.5;
            margin-top: 4px;
        }
        .fb-exp-check {
            display: flex;
            align-items: center;
            gap: 8px;
            font-size: 12px;
            color: var(--fbe-text-2);
            margin-top: 10px;
            cursor: pointer;
        }
        .fb-exp-check input {
            accent-color: var(--fbe-primary);
            cursor: pointer;
        }
        .fb-exp-footer {
            padding: 12px 16px;
            border-top: 1px solid var(--fbe-border);
            display: flex;
            justify-content: flex-end;
            gap: 8px;
        }
        .fb-exp-btn-primary-sm {
            background: var(--fbe-primary);
            color: #FFFFFF;
            border: none;
            border-radius: 6px;
            padding: 8px 16px;
            font-size: 12px;
            font-weight: bold;
            cursor: pointer;
        }
        .fb-exp-btn-primary-sm:hover {
            background: var(--fbe-primary-hover);
        }
        .fb-exp-btn-secondary-sm {
            background: transparent;
            border: 1px solid var(--fbe-border-strong);
            color: var(--fbe-text-2);
            border-radius: 6px;
            padding: 8px 16px;
            font-size: 12px;
            font-weight: bold;
            cursor: pointer;
        }
        .fb-exp-btn-secondary-sm:hover {
            background: rgba(255, 255, 255, 0.06);
            color: var(--fbe-text);
        }

        /* Toast 吐司 */
        #fb-exp-toast-box {
            position: fixed;
            bottom: 24px;
            left: 50%;
            transform: translateX(-50%) translateY(20px);
            background: rgba(30, 142, 62, 0.95);
            color: #FFFFFF;
            padding: 10px 20px;
            border-radius: 20px;
            font-size: 13px;
            font-weight: bold;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            z-index: 100000001;
            opacity: 0;
            pointer-events: none;
            transition: all 0.3s ease;
        }
        #fb-exp-toast-box.show {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
        #fb-exp-toast-box.warn {
            background: rgba(202, 138, 26, 0.95);
        }
    `;
    safeAppend(document.head || document.documentElement, styleEl);


    // 4. 作用域解析、比對規則與候選收集
    const STRONG_PATTERNS = [
        /^(?:查看|顯示|展開|看)\s*(?:更多|先前的|之前的|前)?\s*(?:\d+\s*)?(?:則\s*)?(?:留言|回覆)/,
        /^(?:更多|先前的|之前的)\s*(?:留言|回覆)/,
        /^(?:view|see|show|read)\s+(?:\d+\s+)?(?:more\s+)?(?:previous\s+)?(?:comments?|replies)/i,
        /^(?:view|see|show|read)\s+(?:more\s+)?(?:\d+\s+)?(?:previous\s+)?(?:comments?|replies)/i,
        /^more\s+(?:comments?|replies)/i,
        /^\d+[^\S\r\n]*(?:則[^\S\r\n]*)?(?:回覆|replies)/i
    ];


    const PATTERN_EXPAND_ALL = /(?:查看|顯示|展開|更多|先前的|之前的)[^\n]*(?:留言|回覆)|\d+[^\S\r\n]*(?:則|條)?[^\S\r\n]*(?:回覆|replies)/i;


    const PATTERN_HIDDEN_COMMENTS = /(?:查看|顯示|展開)[^\n]*隱藏[^\n]*(?:留言|回覆)|(?:view|show|see)[^\n]*hidden[^\n]*(?:comments?|replies)/i;


    const PATTERN_POST_EXPAND = /^(?:查看更多|顯示更多|see[^\S\r\n]+more)$/i;


    const WEAK_PATTERNS = [
        /^(?:查看|顯示)更多$/,
        /^(?:see|show|view)\s+more$/i
    ];


    const PATTERN_COMMENT_ARTICLE_ARIA = /(?:留言|留了言|回覆|comments?|replies)/i;


    // 排除照片／影片／相簿／標籤／聯絡人／更多貼文等入口
    const EXCLUDE_WORDS = /(相片|照片|圖片|影片|視訊|相簿|標籤|聯絡人|更多貼文|更多粉絲|更多專頁|更多廣告|更多好友|photos?|videos?|albums?|tags?|contacts?|people|friends)/i;


    // 導覽列與雜訊黑名單（aria-label 前置過濾）
    const PATTERN_EXCLUDE_ARIA = /(?:回應[^\n]*貼文[^\n]*留言|查看更多探索商品|相片|照片|影片|上一張|下一張|探索|商品|Marketplace|捷徑|讚|分享)/i;


    // 會把已展開內容收合回去的按鈕（不得包含具備展開前置動詞之「查看隱藏的留言」）
    const COLLAPSE_WORDS = /(隱藏|收合|hide|collapse|show less)/i;


    // 實機驗證容器選擇器
    const DIALOG_SCOPE_SEL = 'div[role="dialog"]';
    const ARTICLE_SCOPE_SEL = 'div[role="article"]';
    const COMMENTS_SCOPE_SEL = '[data-testid*="CommentsList"], [data-testid*="Comments"], [data-testid*="CommentThread"], [data-testid*="comment"], [data-testid*="Comment"]';
    const LOADING_SEL = '[role="progressbar"], [aria-label*="Loading"], [aria-label*="載入"]';


    // 候選展開鈕選擇器：永久排除 a 標籤
    const CANDIDATE_SEL = 'div[role="button"], span[role="button"], button';


    // 成功點擊短冷卻（200ms）：僅防同毫秒重入，允許 React 原地重用的分頁按鈕下輪立即續點
    const SUCCESS_COOLDOWN_MS = 200;
    const CLICK_RETRY_LIMIT = 3;
    const CLICK_VERIFY_MS = 500;
    const clickedAt = new WeakMap();
    const failedKeys = new Set();
    const failCounts = new Map();


    // 排序選單文案常數（供排序切換與留言區保底排除共用）
    const SORT_CURRENT_LABELS = ['最相關', '最有關聯', '最具相關性', '最相關的留言', 'mostrelevant'];
    const SORT_ALL_LABELS = ['所有留言', '全部留言', '所有回覆', 'allcomments', 'allreplies'];


    function norm(s) {
        if (!s) return '';
        return String(s).replace(/\s+/g, ' ').replace(/[.…]{1,3}$/, '').trim().toLowerCase();
    }


    function cleanLabel(s) {
        return norm(s).replace(/[▾▼⌄∨▸›»\s]/g, '');
    }


    function sleep(ms) {
        return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }


    function isVisible(node) {
        if (!node || !node.isConnected) return false;
        if (node.getAttribute && node.getAttribute('aria-hidden') === 'true') return false;
        if (!node.getClientRects || node.getClientRects().length === 0) return false;
        const cs = window.getComputedStyle(node);
        if (cs && (cs.visibility === 'hidden' || cs.display === 'none')) return false;
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }


    function isScrollableEl(el) {
        if (!el || el.nodeType !== 1) return false;
        const cs = window.getComputedStyle(el);
        return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20;
    }


    function findScrollableDescendant(root) {
        if (!root) return null;
        const all = root.querySelectorAll('div, section, ul');
        let best = null;
        let bestHeight = 0;
        for (let i = 0; i < all.length; i++) {
            const el = all[i];
            if (!isVisible(el)) continue;
            if (isScrollableEl(el) && el.scrollHeight > bestHeight) {
                best = el;
                bestHeight = el.scrollHeight;
            }
        }
        return best;
    }


    // Zero-Link Guard：自身及最多 3 層祖先不得為 A 標籤或具備非空 href
    function hasLinkAncestor(node, scope) {
        let cur = node;
        for (let depth = 0; depth <= 3 && cur; depth++) {
            if (cur.tagName === 'A') return true;
            if (cur.getAttribute) {
                const href = cur.getAttribute('href');
                if (href && href.trim() !== '') return true;
            }
            if (cur === scope) break;
            cur = cur.parentElement;
        }
        return false;
    }


    function hasPostActionOrSortControl(art) {
        const btns = art.querySelectorAll('[role="button"], button, [role="combobox"]');
        for (let i = 0; i < btns.length; i++) {
            const b = btns[i];
            const aria = b.getAttribute('aria-label') || '';
            const txt = b.childElementCount <= 6 ? (b.textContent || '') : '';
            const cAria = cleanLabel(aria);
            const cTxt = cleanLabel(txt);
            if (cAria === '分享' || cAria === 'share' || cTxt === '分享' || cTxt === 'share') return true;
            if (/^(?:分享|將這則貼文分享|share)/i.test(norm(aria))) return true;
            if (SORT_CURRENT_LABELS.indexOf(cAria) !== -1 || SORT_CURRENT_LABELS.indexOf(cTxt) !== -1) return true;
            if (SORT_ALL_LABELS.indexOf(cAria) !== -1 || SORT_ALL_LABELS.indexOf(cTxt) !== -1) return true;
        }
        return false;
    }


    // 3.1 無 data-testid 相容之留言區作用域判定
    function inCommentsScope(node, scope) {
        const cs = node.closest(COMMENTS_SCOPE_SEL);
        if (cs && (!scope || scope.contains(cs) || cs === scope)) return true;


        const art = node.closest(ARTICLE_SCOPE_SEL);
        if (art && art !== scope && (!scope || scope.contains(art))) {
            // (a) 巢狀 article：父層在 scope 內仍存在上層 div[role="article"]
            const parentArt = art.parentElement ? art.parentElement.closest(ARTICLE_SCOPE_SEL) : null;
            if (parentArt && (!scope || scope.contains(parentArt))) return true;


            // (b) 留言／回覆語義標籤
            const artAria = art.getAttribute('aria-label');
            if (artAria && PATTERN_COMMENT_ARTICLE_ARIA.test(artAria)) return true;


            // (c) 劇院／彈窗葉節點留言保底（scope 非 article 且有多個 article，art 不含子 article 且無分享／排序控制項）
            if (scope && !scope.matches(ARTICLE_SCOPE_SEL) && scope.querySelectorAll(ARTICLE_SCOPE_SEL).length > 1) {
                if (!art.querySelector(ARTICLE_SCOPE_SEL) && !hasPostActionOrSortControl(art)) {
                    return true;
                }
            }
        }
        return false;
    }


    function classifyBase(label) {
        const t = norm(label);
        if (!t || t.length > 60) return null;
        if (EXCLUDE_WORDS.test(t)) return null;
        if (PATTERN_HIDDEN_COMMENTS.test(t)) {
            return settings.expandHidden ? 'hidden' : null;
        }
        if (COLLAPSE_WORDS.test(t)) return null;
        for (let i = 0; i < STRONG_PATTERNS.length; i++) {
            if (STRONG_PATTERNS[i].test(t)) return 'strong';
        }
        if (PATTERN_EXPAND_ALL.test(t)) return 'strong';
        if (PATTERN_POST_EXPAND.test(t)) return 'expandable';
        for (let i = 0; i < WEAK_PATTERNS.length; i++) {
            if (WEAK_PATTERNS[i].test(t)) return 'expandable';
        }
        return null;
    }


    function classify(label, node, scope) {
        const base = classifyBase(label);
        if (!base) return null;
        if (base === 'strong' || base === 'hidden') return base;
        if (inCommentsScope(node, scope)) return 'weak';
        if (scope && !state.postExpandedScopes.has(scope)) return 'post';
        return null;
    }


    function isTheaterCandidateValid(el) {
        if (!isVisible(el)) return false;
        if (el.querySelector('[role="feed"], [role="navigation"]')) return false;
        if (el.querySelector(COMMENTS_SCOPE_SEL)) return true;
        if (el.querySelector(ARTICLE_SCOPE_SEL)) return true;
        if (el.scrollHeight > 200) {
            const btns = el.querySelectorAll(CANDIDATE_SEL);
            for (let i = 0; i < btns.length; i++) {
                const lbl = btns[i].getAttribute('aria-label') || (btns[i].childElementCount <= 6 ? btns[i].textContent : '');
                if (lbl && classifyBase(lbl)) return true;
            }
        }
        return false;
    }


    // 3.1 作用域與捲軸解析器（劇院側欄 -> 彈窗 -> 動態牆單貼文；絕不退回 document.body）
    function resolveScopeAndScroller() {
        const rootScroller = document.scrollingElement || document.documentElement;


        // 1. 優先序最高：劇院模式容器（div.xb57i2i 或 [role="complementary"]）
        const xbNodes = document.querySelectorAll('div.xb57i2i');
        for (let i = 0; i < xbNodes.length; i++) {
            if (isTheaterCandidateValid(xbNodes[i])) {
                const scroller = isScrollableEl(xbNodes[i]) ? xbNodes[i] : (findScrollableDescendant(xbNodes[i]) || xbNodes[i]);
                return { scope: xbNodes[i], scroller: scroller, isTheater: true };
            }
        }
        const compNodes = document.querySelectorAll('[role="complementary"]');
        for (let i = 0; i < compNodes.length; i++) {
            if (isTheaterCandidateValid(compNodes[i])) {
                const scroller = isScrollableEl(compNodes[i]) ? compNodes[i] : (findScrollableDescendant(compNodes[i]) || compNodes[i]);
                return { scope: compNodes[i], scroller: scroller, isTheater: true };
            }
        }


        // 2. 次級：彈窗容器（div[role="dialog"]）
        const dialogs = document.querySelectorAll(DIALOG_SCOPE_SEL);
        let topDialog = null;
        let topZ = -Infinity;
        for (let i = 0; i < dialogs.length; i++) {
            const d = dialogs[i];
            if (!isVisible(d)) continue;
            const zRaw = parseInt(window.getComputedStyle(d).zIndex, 10);
            const z = isNaN(zRaw) ? 0 : zRaw;
            if (z >= topZ) {
                topZ = z;
                topDialog = d;
            }
        }
        if (topDialog) {
            const dlgScroller = findScrollableDescendant(topDialog) || rootScroller;
            return { scope: topDialog, scroller: dlgScroller, isTheater: false };
        }


        // 3. 保底：動態牆最接近視窗中心的單一貼文根節點（div[role="article"]）
        const allArticles = document.querySelectorAll(ARTICLE_SCOPE_SEL);
        const rootArticles = [];
        for (let i = 0; i < allArticles.length; i++) {
            const art = allArticles[i];
            if (!isVisible(art)) continue;
            if (!art.parentElement || !art.parentElement.closest(ARTICLE_SCOPE_SEL)) {
                rootArticles.push(art);
            }
        }
        const pool = rootArticles.length > 0 ? rootArticles : [];
        if (pool.length === 0) {
            for (let i = 0; i < allArticles.length; i++) {
                if (isVisible(allArticles[i])) pool.push(allArticles[i]);
            }
        }
        if (pool.length > 0) {
            const vh = window.innerHeight || document.documentElement.clientHeight || 800;
            const vCenter = vh / 2;
            let bestArt = null;
            let bestScore = -Infinity;
            for (let i = 0; i < pool.length; i++) {
                const r = pool[i].getBoundingClientRect();
                const overlap = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
                const centerDist = Math.abs((r.top + r.bottom) / 2 - vCenter);
                const score = overlap > 0 ? (overlap - centerDist * 0.25) : (-10000 - centerDist);
                if (score > bestScore) {
                    bestScore = score;
                    bestArt = pool[i];
                }
            }
            if (bestArt) {
                return { scope: bestArt, scroller: rootScroller, isTheater: false };
            }
        }


        // 安全邊界：查無任何合法作用域，絕不退回 document.body
        return null;
    }


    function collect(scopeArg) {
        let scope = scopeArg;
        if (!scope) {
            const resolved = resolveScopeAndScroller();
            scope = resolved ? resolved.scope : null;
        }
        if (!scope) return [];


        const rawOut = [];
        const candSet = new Set();
        const nodes = scope.querySelectorAll(CANDIDATE_SEL);


        for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i];
            if (hasLinkAncestor(node, scope)) continue;


            const ariaLabel = node.getAttribute('aria-label');
            if (ariaLabel && PATTERN_EXCLUDE_ARIA.test(ariaLabel)) continue;
            if (ariaLabel && PATTERN_HIDDEN_COMMENTS.test(norm(ariaLabel)) && !settings.expandHidden) continue;


            if (failedKeys.has(failKey(node, scope))) continue;
            if (node.closest('[hidden], [aria-hidden="true"], [contenteditable="true"], [role="textbox"]')) continue;
            if (node.getAttribute('aria-expanded') === 'true') continue;


            const smallText = node.childElementCount <= 6 ? node.textContent : '';
            if (smallText && PATTERN_HIDDEN_COMMENTS.test(norm(smallText)) && !settings.expandHidden) continue;


            let kind = classify(ariaLabel, node, scope);
            if (!kind && smallText) {
                kind = classify(smallText, node, scope);
            }
            if (!kind) continue;
            if (kind === 'weak' && !settings.allowWeak) continue;


            candSet.add(node);
            rawOut.push({ el: node, kind: kind });
        }


        // O(N * DOM深度) 線性父子重疊去重：存在內層候選時捨棄外層容器
        const superseded = new Set();
        for (let i = 0; i < rawOut.length; i++) {
            let p = rawOut[i].el.parentElement;
            while (p) {
                if (candSet.has(p)) {
                    superseded.add(p);
                }
                if (p === scope) break;
                p = p.parentElement;
            }
        }


        const leaf = [];
        for (let i = 0; i < rawOut.length; i++) {
            if (!superseded.has(rawOut[i].el)) {
                leaf.push(rawOut[i]);
            }
        }
        return leaf;
    }


    function mark(node) {
        clickedAt.set(node, Date.now());
    }


    function isFresh(item) {
        const t = clickedAt.get(item.el);
        if (t && Date.now() - t < SUCCESS_COOLDOWN_MS) return false;
        return true;
    }


    function hasLoadingSpinner(scope) {
        if (!scope) return false;
        return !!scope.querySelector(LOADING_SEL);
    }


    // 4.5 留言排序切換（啟動一次性 Per-Scope Run-Once + 手動觸發按鈕）
    function findSortControl(searchRoot) {
        const root = searchRoot || document;
        const nodes = root.querySelectorAll('[role="button"], button, [role="combobox"]');
        for (let i = 0; i < nodes.length; i++) {
            if (!isVisible(nodes[i])) continue;
            const t = cleanLabel(nodes[i].getAttribute('aria-label') || nodes[i].textContent);
            if (t && SORT_CURRENT_LABELS.indexOf(t) !== -1) return nodes[i];
        }
        return null;
    }


    function findAllCommentsItem() {
        const menuScope = document.querySelector('[role="menu"], [role="listbox"]');
        const root = menuScope || document.body;
        const items = root.querySelectorAll('[role="menuitemradio"], [role="menuitem"]');
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const directClean = cleanLabel(item.textContent);
            if (directClean && SORT_ALL_LABELS.indexOf(directClean) !== -1) {
                return item;
            }
            const subs = item.querySelectorAll('span, div');
            for (let k = 0; k < subs.length; k++) {
                const t = cleanLabel(subs[k].textContent);
                if (!t || t.length > 14) continue;
                if (SORT_ALL_LABELS.indexOf(t) !== -1) return item;
            }
        }
        const fallbackNodes = root.querySelectorAll('span, div');
        for (let i = 0; i < fallbackNodes.length; i++) {
            const t = cleanLabel(fallbackNodes[i].textContent);
            if (!t || t.length > 14) continue;
            if (SORT_ALL_LABELS.indexOf(t) !== -1) return fallbackNodes[i];
        }
        return null;
    }


    function pokeCommentAreas(searchRoot) {
        const root = searchRoot || document;
        const areas = root.querySelectorAll('[data-testid*="CommentsList"], [role="article"]');
        for (let i = 0; i < areas.length && i < 8; i++) {
            try {
                areas[i].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
            } catch (e) { /* 忽略 */ }
        }
    }


    function clickControlDual(ctl) {
        if (!ctl) return;
        const inner = deepestTextNode(ctl);
        if (typeof ctl.focus === 'function') {
            try { ctl.focus({ preventScroll: true }); } catch (e) {
                try { ctl.focus(); } catch (err) { /* 忽略 */ }
            }
        }
        if (inner && inner !== ctl && typeof inner.click === 'function') {
            inner.click();
        }
        if (typeof ctl.click === 'function') {
            ctl.click();
        }
    }


    // 啟動前置一次性排序切換（受 state.sortedScopes WeakSet 嚴格鎖定，絕不重入）
    async function ensureSortAllOnce(scope) {
        if (!scope || state.sortedScopes.has(scope)) return 0;
        if (state.sortBusy) return 0;


        const initialCtl = findSortControl(scope);
        if (!initialCtl) {
            state.sortedScopes.add(scope);
            return 0;
        }


        state.sortBusy = true;
        let switched = 0;
        try {
            for (let attempt = 0; attempt < 2; attempt++) {
                const ctl = attempt === 0 ? initialCtl : findSortControl(scope);
                if (!ctl) break;
                clickControlDual(ctl);


                let targetItem = null;
                const waitMenuEnd = Date.now() + 1500;
                while (Date.now() < waitMenuEnd) {
                    await sleep(100);
                    targetItem = findAllCommentsItem();
                    if (targetItem) break;
                }


                if (targetItem) {
                    clickControlDual(targetItem);
                    switched = 1;
                    state.sortSwitches++;
                    state.sortedScopes.add(scope);


                    const waitLoadEnd = Date.now() + 2000;
                    while (Date.now() < waitLoadEnd) {
                        await sleep(100);
                        if (!hasLoadingSpinner(scope)) break;
                    }
                    break;
                }
                await sleep(150);
            }
        } catch (e) {
            /* 忽略 */
        } finally {
            state.sortedScopes.add(scope);
            state.sortBusy = false;
        }
        return switched;
    }


    // 手動「⇅ 所有留言」切換（FR-01：不受自動 Run-Once WeakSet 鎖定影響）
    async function switchSortToAllManual(maxCount) {
        if (state.sortBusy) return -1;
        state.sortBusy = true;
        let done = 0;
        const resolved = resolveScopeAndScroller();
        const searchRoot = resolved ? resolved.scope : document;
        try {
            for (let i = 0; i < (maxCount || 3); i++) {
                const ctl = findSortControl(searchRoot) || findSortControl(document);
                if (!ctl) break;
                clickControlDual(ctl);
                let item = null;
                const deadline = Date.now() + 1500;
                while (Date.now() < deadline) {
                    await sleep(100);
                    item = findAllCommentsItem();
                    if (item) break;
                }
                if (!item) break;
                clickControlDual(item);
                done++;
                if (resolved && resolved.scope) state.sortedScopes.add(resolved.scope);
                await sleep(600);
            }
        } catch (e) {
            /* 忽略 */
        } finally {
            state.sortBusy = false;
        }
        return done;
    }


    // 5. 執行引擎與點擊策略
    const state = {
        running: false,
        runClicks: 0,
        totalClicks: 0,
        remaining: 0,
        idleRounds: 0,
        sortBusy: false,
        scanning: false,
        skipped: 0,
        lastFailure: null,
        lastFailureNode: null,
        sortSwitches: 0,
        lastSortTryAt: 0,
        startedAt: 0,
        lastProgressAt: 0,
        lastDomProgressAt: 0,
        sortedScopes: new WeakSet(),
        postExpandedScopes: new WeakSet(),
        timer: null,
        observer: null,
        statusText: '待命'
    };


    function failKey(node, scope) {
        const label = norm(node.textContent || node.getAttribute('aria-label')).slice(0, 40);
        const commentScope = node.closest(COMMENTS_SCOPE_SEL);
        const root = scope || document;
        const scopes = root.querySelectorAll(COMMENTS_SCOPE_SEL);
        let idx = -1;
        if (commentScope) {
            idx = 0;
            for (let i = 0; i < scopes.length; i++) {
                if (scopes[i] === commentScope) { idx = i; break; }
            }
        }
        return label + '#' + idx;
    }


    function getCommentCountRoot(node, scope) {
        return (node && node.closest(COMMENTS_SCOPE_SEL)) || scope || (node && node.closest(ARTICLE_SCOPE_SEL)) || document.body;
    }


    function measureCommentCount(countRoot) {
        let count = 0;
        try {
            count = countRoot.querySelectorAll(ARTICLE_SCOPE_SEL).length;
        } catch (e) { /* 忽略 */ }
        return count;
    }


    // 找出承載文字的最深層節點（內層 span）
    function deepestTextNode(node) {
        const label = (node.textContent || '').trim();
        if (!label) return node;
        const all = node.querySelectorAll('*');
        let best = node;
        for (let i = 0; i < all.length; i++) {
            const t = (all[i].textContent || '').trim();
            if (t && t === label) best = all[i];
        }
        return best;
    }


    function dispatchPress(node) {
        const r = node.getBoundingClientRect();
        const x = Math.round(r.left + r.width / 2);
        const y = Math.round(r.top + r.height / 2);
        const common = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, isPrimary: true, detail: 1 };
        try {
            if (typeof PointerEvent === 'function') {
                node.dispatchEvent(new PointerEvent('pointerover', Object.assign({}, common, { pointerId: 1, pointerType: 'mouse', buttons: 0 })));
                node.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, common, { pointerId: 1, pointerType: 'mouse', buttons: 1 })));
            }
            node.dispatchEvent(new MouseEvent('mouseover', Object.assign({}, common, { buttons: 0 })));
            node.dispatchEvent(new MouseEvent('mousedown', Object.assign({}, common, { buttons: 1 })));
            if (typeof PointerEvent === 'function') {
                node.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, common, { pointerId: 1, pointerType: 'mouse', buttons: 0 })));
            }
            node.dispatchEvent(new MouseEvent('mouseup', Object.assign({}, common, { buttons: 0 })));
        } catch (e) { /* 忽略 */ }
    }


    function describeNode(node) {
        const scope = node.closest('[data-testid]');
        const chain = [];
        let p = node;
        for (let i = 0; i < 4 && p; i++) {
            chain.push(p.tagName +
                (p.getAttribute('role') ? '[role=' + p.getAttribute('role') + ']' : '') +
                (p.className ? '.' + String(p.className).split(' ')[0] : ''));
            p = p.parentElement;
        }
        return {
            tag: node.tagName,
            role: node.getAttribute('role'),
            ariaLabel: node.getAttribute('aria-label'),
            text: (node.textContent || '').trim().slice(0, 100),
            cls: String(node.className || '').slice(0, 140),
            childCount: node.childElementCount,
            connected: node.isConnected,
            scopeTestId: scope ? scope.getAttribute('data-testid') : null,
            ancestors: chain,
            outerHTML: node.outerHTML.slice(0, 500)
        };
    }


    function diagnose() {
        const items = collect();
        const node = items.length ? items[0].el : state.lastFailureNode;
        if (!node) {
            showToast('沒有可診斷的按鈕：目前作用域內找不到展開鈕', true);
            return;
        }
        const info = describeNode(node);
        console.log('[FB展開回覆] 診斷資訊：', info);
        try {
            navigator.clipboard.writeText(JSON.stringify(info, null, 2)).then(function () {
                showToast('已複製診斷資訊，貼給開發者即可精準修正');
            }, function () {
                showToast('無法自動複製，請從 Console 貼出', true);
            });
        } catch (e) {
            showToast('無法自動複製，請從 Console 貼出', true);
        }
    }


    // 3.5 原生雙層點擊派發時序鏈與嚴格驗證（含已移除與 aria-expanded 判定）
    async function attemptClick(node, scope) {
        const host = node.closest('[role="button"], button') || node;
        const inner = deepestTextNode(host);
        const countRoot = getCommentCountRoot(host, scope);
        const beforeCount = measureCommentCount(countRoot);
        const beforeLabel = norm(host.textContent);
        const key = failKey(host, scope);
        const level = failCounts.get(key) || 0;


        function dualNativeClick() {
            if (typeof host.focus === 'function') {
                try { host.focus({ preventScroll: true }); } catch (e) {
                    try { host.focus(); } catch (err) { /* 忽略 */ }
                }
            }
            if (inner && inner !== host && typeof inner.click === 'function') {
                inner.click();
            }
            if (typeof host.click === 'function') {
                host.click();
            }
        }


        if (level === 0) {
            try { host.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) { host.scrollIntoView({ block: 'center' }); }
            dualNativeClick();
        } else if (level === 1 && settings.smartClick) {
            dispatchPress(inner || host);
            dualNativeClick();
        } else if (settings.smartClick) {
            try { host.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) { host.scrollIntoView({ block: 'center' }); }
            dualNativeClick();
        } else {
            dualNativeClick();
        }


        let ok = false;
        for (let i = 0; i < 3 && !ok; i++) {
            await sleep(CLICK_VERIFY_MS);
            if (measureCommentCount(countRoot) > beforeCount) ok = true;
            else if (norm(host.textContent) !== beforeLabel) ok = true;
            else if (host.getAttribute('aria-expanded') === 'true') ok = true;
            else if (!host.isConnected && (!scope || scope.isConnected)) ok = true;
        }
        if (ok) return true;


        const count = level + 1;
        failCounts.set(key, count);
        if (count >= CLICK_RETRY_LIMIT) {
            failedKeys.add(key);
            state.skipped++;
            state.lastFailureNode = host;
            state.lastFailure = describeNode(host);
        }
        return false;
    }


    async function scanAndClick(limit, scope) {
        if (state.scanning) return 0;
        state.scanning = true;
        let clicked = 0;
        try {
            const items = collect(scope);
            state.remaining = items.length;
            for (let i = 0; i < items.length && clicked < limit; i++) {
                if (!state.running) break;
                if (!isFresh(items[i]) || !isVisible(items[i].el)) continue;
                const ok = await attemptClick(items[i].el, scope);
                if (ok) {
                    mark(items[i].el);
                    if (items[i].kind === 'post' && scope) {
                        state.postExpandedScopes.add(scope);
                    }
                    clicked++;
                    state.runClicks++;
                    state.totalClicks++;
                }
            }
        } finally {
            state.scanning = false;
        }
        return clicked;
    }


    // 3.6 雙引擎主迴圈（優先展開 -> 無按鈕時自動向下捲動 -> 四合一終止判定）
    async function tick() {
        if (!state.running || state.scanning || state.sortBusy) return;
        const now = Date.now();


        // 強停閘門
        if (now - state.startedAt >= settings.hardStopSec * 1000) {
            stop('已達強停時間 ' + settings.hardStopSec + ' 秒，自動收手');
            return;
        }


        // 每次點擊上限閘門（0 代表無限制）
        if (settings.batchLimit > 0 && state.runClicks >= settings.batchLimit) {
            stop('已達本次上限 ' + settings.batchLimit + ' 個，可再按「繼續展開」追加');
            return;
        }


        const resolved = resolveScopeAndScroller();
        if (!resolved) {
            state.remaining = 0;
            state.idleRounds++;
            const idleMs = now - Math.max(state.lastProgressAt, state.lastDomProgressAt);
            state.statusText = '等待目標貼文進入視區… 第 ' + state.idleRounds + ' 輪';
            if (idleMs >= settings.idleStopSec * 1000) {
                stop('找不到作用中貼文或留言區，已自動收手');
                return;
            }
            renderStatus();
            return;
        }


        const scope = resolved.scope;
        const scroller = resolved.scroller;


        // 啟動前置一次性排序切換（每個 scope 最多執行一次）
        if (settings.autoSortAll && !state.sortedScopes.has(scope)) {
            state.statusText = '切換留言排序中…';
            renderStatus();
            await ensureSortAllOnce(scope);
            if (!state.running) return;
        }


        // 階段 A：優先掃描並點擊可見展開鈕
        const budget = settings.batchLimit > 0 ? Math.min(2, settings.batchLimit - state.runClicks) : 2;
        const clicked = await scanAndClick(budget, scope);
        if (!state.running) return;


        if (clicked > 0) {
            state.idleRounds = 0;
            state.lastProgressAt = Date.now();
            state.statusText = '展開中…（本輪 ' + clicked + ' 個）';
            renderStatus();
            return;
        }


        // 階段 B：目前無可點按鈕，若啟用自動捲動且未觸底，則向下推進
        const isAtBottom = !scroller || (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 40);
        if (settings.autoScroll && scroller && !isAtBottom) {
            const prevScrollHeight = scroller.scrollHeight;
            const prevDomAt = state.lastDomProgressAt;
            const delta = Math.max(120, Math.round(scroller.clientHeight * 0.75));
            const targetTop = Math.min(scroller.scrollHeight, scroller.scrollTop + delta);


            state.statusText = '向下捲動載入更多留言…';
            renderStatus();


            scroller.scrollTop = targetTop;
            if (Math.abs(scroller.scrollTop - targetTop) > 5 && typeof scroller.scrollBy === 'function') {
                try { scroller.scrollBy({ top: delta, behavior: 'smooth' }); } catch (e) { /* 忽略 */ }
            }


            await sleep(900);
            if (!state.running) return;


            if (scroller.scrollHeight > prevScrollHeight || state.lastDomProgressAt > prevDomAt) {
                state.idleRounds = 0;
                state.lastProgressAt = Date.now();
            } else {
                state.idleRounds++;
            }
            renderStatus();
            return;
        }


        // 階段 C：四合一終止判定（觸底 + 無轉圈 + 無可用／冷卻中候選 + 逾時無 DOM 進度）
        const pendingCandidates = collect(scope).filter(function (it) {
            return isVisible(it.el);
        });
        const hasPendingCandidates = pendingCandidates.length > 0;
        const loading = hasLoadingSpinner(scope);


        if (hasPendingCandidates || loading) {
            state.statusText = loading
                ? ('留言載入中… 第 ' + state.idleRounds + ' 輪')
                : '準備展開剩餘候選…';
        } else {
            state.idleRounds++;
            state.statusText = '等待新留言… 第 ' + state.idleRounds + ' 輪';
        }


        const idleMs = Date.now() - Math.max(state.lastProgressAt, state.lastDomProgressAt);
        if ((!settings.autoScroll || isAtBottom) && !loading && !hasPendingCandidates && idleMs >= settings.idleStopSec * 1000) {
            stop(state.skipped > 0 ? ('已展開完畢（' + state.skipped + ' 個按鈕點擊無反應，已略過）') : '已展開完畢（沒有新的可展開項目）');
            return;
        }
        renderStatus();
    }


    // Observer 降噪：僅記錄 DOM 變動時間戳，嚴禁於回呼內執行掃描點擊
    function onMutate() {
        if (!state.running) return;
        state.lastDomProgressAt = Date.now();
    }


    function start() {
        if (state.running) return;
        state.running = true;
        state.runClicks = 0;
        state.idleRounds = 0;
        state.startedAt = Date.now();
        state.lastProgressAt = Date.now();
        state.lastDomProgressAt = Date.now();
        state.statusText = '展開中…';
        btnPrimary.textContent = '■ 停止';
        btnPrimary.classList.add('is-running');
        renderStatus();
        state.timer = setInterval(tick, settings.scanMs);
        if (window.MutationObserver) {
            state.observer = new MutationObserver(onMutate);
            state.observer.observe(document.documentElement, { childList: true, subtree: true });
        }
        tick();
    }


    function stop(reason) {
        state.running = false;
        if (state.timer) { clearInterval(state.timer); state.timer = null; }
        if (state.observer) { state.observer.disconnect(); state.observer = null; }
        state.statusText = reason || '已停止';
        btnPrimary.classList.remove('is-running');
        btnPrimary.textContent = state.remaining > 0 ? '▶ 繼續展開' : '▶ 開始展開';
        renderStatus();
        if (reason) showToast(reason, true);
    }


    // 6. 建立 UI（全原生節點建構，相容 Trusted Types）
    function createEl(tag, attrs, styles) {
        const el = document.createElement(tag);
        attrs = attrs || {};
        for (const key in attrs) {
            if (key === 'textContent') el.textContent = attrs[key];
            else if (key === 'className') el.className = attrs[key];
            else el.setAttribute(key, attrs[key]);
        }
        if (styles) {
            for (const key in styles) el.style[key] = styles[key];
        }
        return el;
    }


    // 藍色立體開啟資料夾 SVG（與 @icon 保持幾何與色系一致）
    function createFolderSvg() {
        const svgNS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '26');
        svg.setAttribute('height', '26');


        const defs = document.createElementNS(svgNS, 'defs');
        const grad = document.createElementNS(svgNS, 'linearGradient');
        grad.setAttribute('id', 'fbe-folder-grad');
        grad.setAttribute('x1', '0');
        grad.setAttribute('y1', '0');
        grad.setAttribute('x2', '0');
        grad.setAttribute('y2', '1');


        const stop1 = document.createElementNS(svgNS, 'stop');
        stop1.setAttribute('offset', '0%');
        stop1.setAttribute('stop-color', '#3B82F6');
        const stop2 = document.createElementNS(svgNS, 'stop');
        stop2.setAttribute('offset', '100%');
        stop2.setAttribute('stop-color', '#1D63D8');


        grad.appendChild(stop1);
        grad.appendChild(stop2);
        defs.appendChild(grad);
        svg.appendChild(defs);


        // 圖層 1：資料夾後片與標籤耳
        const backPath = document.createElementNS(svgNS, 'path');
        backPath.setAttribute('fill', '#6FB3FF');
        backPath.setAttribute('d', 'M2.5 6.2c0-1.1.9-2 2-2h4.6l1.5 2h8.9c1.1 0 2 .9 2 2v9.6c0 1.1-.9 2-2 2h-15c-1.1 0-2-.9-2-2V6.2z');
        svg.appendChild(backPath);


        // 圖層 2：夾層內頁紙張邊緣
        const paperOuter = document.createElementNS(svgNS, 'rect');
        paperOuter.setAttribute('x', '4.2');
        paperOuter.setAttribute('y', '7.6');
        paperOuter.setAttribute('width', '15.6');
        paperOuter.setAttribute('height', '5');
        paperOuter.setAttribute('rx', '0.8');
        paperOuter.setAttribute('fill', '#FFFFFF');
        svg.appendChild(paperOuter);


        const paperInner = document.createElementNS(svgNS, 'rect');
        paperInner.setAttribute('x', '4.9');
        paperInner.setAttribute('y', '8.6');
        paperInner.setAttribute('width', '14.2');
        paperInner.setAttribute('height', '3');
        paperInner.setAttribute('rx', '0.4');
        paperInner.setAttribute('fill', '#EAF4FF');
        svg.appendChild(paperInner);


        // 圖層 3：微傾前翻蓋主體與底部高光帶
        const frontPath = document.createElementNS(svgNS, 'path');
        frontPath.setAttribute('fill', 'url(#fbe-folder-grad)');
        frontPath.setAttribute('d', 'M1.6 10.8c-.2-.9.5-1.7 1.4-1.7h18c.9 0 1.6.8 1.4 1.7l-1.7 7.6c-.2.9-1 1.5-1.9 1.5H5.2c-.9 0-1.7-.6-1.9-1.5l-1.7-7.6z');
        svg.appendChild(frontPath);


        const highlightPath = document.createElementNS(svgNS, 'path');
        highlightPath.setAttribute('fill', '#DCEBFF');
        highlightPath.setAttribute('d', 'M3.2 18.2h17.6l-.3 1c-.2.6-.7 1-1.3 1H4.8c-.6 0-1.1-.4-1.3-1l-.3-1z');
        svg.appendChild(highlightPath);


        return svg;
    }


    let toastTimeout;
    function showToast(message, warn) {
        let toast = document.getElementById('fb-exp-toast-box');
        if (!toast) {
            toast = createEl('div', { id: 'fb-exp-toast-box' });
            safeAppend(document.body, toast);
        }
        toast.textContent = message;
        toast.classList.toggle('warn', !!warn);
        toast.classList.add('show');
        clearTimeout(toastTimeout);
        toastTimeout = setTimeout(function () {
            toast.classList.remove('show');
        }, 2500);
    }


    const root = createEl('div', { id: 'fb-exp-root' });
    const trigger = createEl('button', { id: 'fb-exp-trigger', title: '展開／收納 FB 展開回覆面板（可拖曳）' });
    trigger.appendChild(createFolderSvg());


    const panel = createEl('div', { id: 'fb-exp-panel' });
    safeAppend(root, trigger);
    safeAppend(root, panel);
    safeAppend(document.body || document.documentElement, root);


    const pTitle = createEl('div', { className: 'fb-exp-title' });
    const pTitleText = createEl('span', { textContent: '📂 FB 展開回覆' }, { marginRight: 'auto' });
    const themeBtn = createEl('button', { className: 'fb-exp-icon-btn', textContent: '🌙', title: '切換亮／暗主題' });
    const gearBtn = createEl('button', { className: 'fb-exp-icon-btn', textContent: '⚙️', title: '開啟詳細設定' });
    const closeBtn = createEl('button', { className: 'fb-exp-close', textContent: '×' });
    safeAppend(pTitle, pTitleText);
    safeAppend(pTitle, themeBtn);
    safeAppend(pTitle, gearBtn);
    safeAppend(pTitle, closeBtn);
    safeAppend(panel, pTitle);


    const statusCard = createEl('div', { className: 'fb-exp-card' });
    safeAppend(panel, statusCard);


    const btnPrimary = createEl('button', { className: 'fb-exp-btn fb-exp-btn-primary', textContent: '▶ 開始展開' });
    safeAppend(panel, btnPrimary);


    const btnRow = createEl('div', { className: 'fb-exp-btn-row' });
    const btnPreview = createEl('button', { className: 'fb-exp-btn-secondary', textContent: '👁 預覽' });
    const btnSort = createEl('button', { className: 'fb-exp-btn-secondary', textContent: '⇅ 所有留言' });
    const btnReset = createEl('button', { className: 'fb-exp-btn-secondary', textContent: '↺ 歸零' });
    safeAppend(btnRow, btnPreview);
    safeAppend(btnRow, btnSort);
    safeAppend(btnRow, btnReset);
    safeAppend(panel, btnRow);


    const hint = createEl('div', {
        className: 'fb-exp-hint',
        textContent: 'Esc 可隨時停止。僅鎖定當前貼文／劇院側欄或彈窗展開，絕不誤觸超連結或導覽列。'
    });
    safeAppend(panel, hint);


    function renderStatus() {
        statusCard.textContent = '';
        const batchLabel = settings.batchLimit === 0
            ? (state.runClicks + ' / 不限')
            : (state.runClicks + ' / ' + settings.batchLimit);
        const rows = [
            ['狀態', state.statusText, true],
            ['本次點擊', batchLabel, false],
            ['累計點擊', String(state.totalClicks), false],
            ['剩餘候選', String(state.remaining), false],
            ['點擊無反應', String(state.skipped), false],
            ['強停', settings.hardStopSec + ' 秒', false],
            ['無進度收手', settings.idleStopSec + ' 秒', false]
        ];
        rows.forEach(function (pair) {
            const line = createEl('div', { className: 'fb-exp-kv' });
            line.appendChild(createEl('span', { textContent: pair[0] }));
            const val = createEl('span', { className: 'v', textContent: pair[1] });
            if (pair[2]) val.style.color = 'var(--fbe-accent)';
            if (pair[0] === '點擊無反應' && state.skipped > 0) val.style.color = 'var(--fbe-danger)';
            line.appendChild(val);
            safeAppend(statusCard, line);
        });
    }


    // 7. 主題
    function applyTheme() {
        let t = settings.theme;
        if (t === 'system') {
            t = (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
        }
        document.documentElement.setAttribute('data-fb-exp-theme', t);
        root.setAttribute('data-theme', t);
        themeBtn.textContent = t === 'light' ? '☀️' : '🌙';
    }


    themeBtn.onclick = function () {
        const current = root.getAttribute('data-theme');
        settings.theme = current === 'light' ? 'dark' : 'light';
        saveSettings();
        applyTheme();
    };


    // 8. 第二階設定視窗
    const overlay = createEl('div', { id: 'fb-exp-settings-overlay' });
    const modal = createEl('div', { id: 'fb-exp-settings-modal' });
    const mHeader = createEl('div', { className: 'fb-exp-mgr-header' });
    const mTitle = createEl('span', { textContent: '⚙️ FB 展開回覆 詳細設定' });
    const mClose = createEl('button', { className: 'fb-exp-close', textContent: '×' });
    mHeader.appendChild(mTitle);
    mHeader.appendChild(mClose);
    const mBody = createEl('div', { className: 'fb-exp-mgr-body' });
    const mFooter = createEl('div', { className: 'fb-exp-footer' });
    const mDone = createEl('button', { className: 'fb-exp-btn-primary-sm', textContent: '完成' });
    mFooter.appendChild(mDone);
    modal.appendChild(mHeader);
    modal.appendChild(mBody);
    modal.appendChild(mFooter);
    overlay.appendChild(modal);
    safeAppend(document.body, overlay);


    function makeSelect(options, value, onChange) {
        const sel = createEl('select', { className: 'fb-exp-select' });
        options.forEach(function (o) {
            const opt = createEl('option', { value: o[1], textContent: o[0] });
            if (String(o[1]) === String(value)) opt.selected = true;
            sel.appendChild(opt);
        });
        sel.onchange = function () { onChange(sel.value); };
        return sel;
    }


    function makeCheck(label, checked, onChange) {
        const row = createEl('label', { className: 'fb-exp-check' });
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = !!checked;
        box.onchange = function () { onChange(box.checked); };
        row.appendChild(box);
        row.appendChild(createEl('span', { textContent: label }));
        return row;
    }


    function buildSettingsUI() {
        mBody.textContent = '';


        // 執行參數
        const sec1 = createEl('div', { className: 'fb-exp-section' });
        sec1.appendChild(createEl('div', { className: 'fb-exp-section-title', textContent: '⚡ 執行參數' }));


        sec1.appendChild(createEl('label', { className: 'fb-exp-label', textContent: '掃描間隔' }));
        sec1.appendChild(makeSelect([
            ['快速（每 0.8 秒）', '800'],
            ['標準（每 1.5 秒）', '1500'],
            ['慢速（每 3 秒）', '3000']
        ], settings.scanMs, function (v) {
            settings.scanMs = parseInt(v, 10);
            saveSettings();
            if (state.running) { clearInterval(state.timer); state.timer = setInterval(tick, settings.scanMs); }
            renderStatus();
        }));


        sec1.appendChild(createEl('label', { className: 'fb-exp-label', textContent: '無進度多久收手' }));
        sec1.appendChild(makeSelect([
            ['20 秒', '20'],
            ['45 秒（建議）', '45'],
            ['90 秒', '90']
        ], settings.idleStopSec, function (v) {
            settings.idleStopSec = parseInt(v, 10);
            saveSettings();
            renderStatus();
        }));
        sec1.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: '觸底且無轉圈、連續這麼多秒都沒有新的可展開項目就收手，避免無謂空轉。'
        }));


        sec1.appendChild(createEl('label', { className: 'fb-exp-label', textContent: '強停時間（本次執行最長）' }));
        sec1.appendChild(makeSelect([
            ['60 秒', '60'],
            ['120 秒（建議）', '120'],
            ['300 秒', '300']
        ], settings.hardStopSec, function (v) {
            settings.hardStopSec = parseInt(v, 10);
            saveSettings();
            renderStatus();
        }));
        sec1.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: '不論是否還有進度，時間到一定收手。熱門貼文的留言通常 30～60 秒載完，120 秒留了慢速網路的餘裕，又不會讓自動行為長時間暴露。'
        }));


        sec1.appendChild(createEl('label', { className: 'fb-exp-label', textContent: '每次最多展開幾個' }));
        sec1.appendChild(makeSelect([
            ['10 個', '10'],
            ['30 個（建議）', '30'],
            ['60 個', '60'],
            ['100 個', '100'],
            ['無限制（0）', '0']
        ], settings.batchLimit, function (v) {
            settings.batchLimit = parseInt(v, 10);
            saveSettings();
            renderStatus();
        }));
        sec1.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: '單次點擊上限，避免一次灌爆上百則回覆；選「無限制（0）」則僅受強停時間與觸底條件限制。'
        }));


        sec1.appendChild(makeCheck('自動向下捲動載入更多留言', settings.autoScroll, function (v) {
            settings.autoScroll = v;
            saveSettings();
        }));
        sec1.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: '開啟後在展開目前可見留言後，會自動將目前貼文或劇院側欄向下捲動，直到觸底且無新留言為止'
        }));


        sec1.appendChild(makeCheck('點擊無反應時自動升級策略（指標事件／捲動重試）', settings.smartClick, function (v) {
            settings.smartClick = v;
            saveSettings();
        }));
        sec1.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: '開啟時會先對最內層文字節點與宿主按鈕執行雙層原生點擊並驗證是否真的展開；沒反應則補發指標事件序列或重新捲動置中重試。'
        }));


        safeAppend(mBody, sec1);


        // 外觀
        const sec2 = createEl('div', { className: 'fb-exp-section' });
        sec2.appendChild(createEl('div', { className: 'fb-exp-section-title', textContent: '🎨 外觀' }));
        sec2.appendChild(createEl('label', { className: 'fb-exp-label', textContent: '主題' }));
        sec2.appendChild(makeSelect([
            ['暗色（預設）', 'dark'],
            ['亮色', 'light'],
            ['跟隨系統', 'system']
        ], settings.theme, function (v) {
            settings.theme = v;
            saveSettings();
            applyTheme();
        }));
        sec2.appendChild(makeCheck('載入頁面時預設展開面板', settings.openOnLoad, function (v) {
            settings.openOnLoad = v;
            saveSettings();
        }));
        sec2.appendChild(makeCheck('允許點擊留言區的「查看更多」', settings.allowWeak, function (v) {
            settings.allowWeak = v;
            saveSettings();
        }));
        sec2.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: '關閉「查看更多」後只點「查看 N 則回覆」「View more comments」等明確展開鈕，行為最保守。'
        }));
        sec2.appendChild(makeCheck('自動展開「查看隱藏的留言」', settings.expandHidden, function (v) {
            settings.expandHidden = v;
            saveSettings();
        }));
        sec2.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: '預設開啟。Facebook 常將部分爭議或過濾留言摺疊於「查看隱藏的留言」中，開啟後會一併展開以利完整檢視討論。'
        }));
        safeAppend(mBody, sec2);


        // 留言排序
        const secSort = createEl('div', { className: 'fb-exp-section' });
        secSort.appendChild(createEl('div', { className: 'fb-exp-section-title', textContent: '🧭 留言排序' }));
        secSort.appendChild(makeCheck('啟動時自動切換一次留言排序為「所有留言」', settings.autoSortAll, function (v) {
            settings.autoSortAll = v;
            saveSettings();
        }));
        secSort.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: 'Facebook 預設依「最相關」排序。為避免反覆切換造成捲軸彈回頂部，腳本對每個貼文作用域僅於啟動時自動切換一次；若事後才出現選單，可用面板上的「⇅ 所有留言」手動觸發。'
        }));
        safeAppend(mBody, secSort);


        // 維護
        const sec3 = createEl('div', { className: 'fb-exp-section' });
        sec3.appendChild(createEl('div', { className: 'fb-exp-section-title', textContent: '🛠 維護' }));
        const diagRow = createEl('div', { className: 'fb-exp-btn-row' });
        const btnDiag = createEl('button', { className: 'fb-exp-btn-secondary-sm', textContent: '🔍 診斷並複製' });
        const btnClear = createEl('button', { className: 'fb-exp-btn-secondary-sm', textContent: '清除失敗記錄' });
        btnDiag.onclick = diagnose;
        btnClear.onclick = function () {
            failedKeys.clear();
            failCounts.clear();
            state.skipped = 0;
            state.lastFailure = null;
            state.lastFailureNode = null;
            renderStatus();
            showToast('已清除失敗記錄');
        };
        safeAppend(diagRow, btnDiag);
        safeAppend(diagRow, btnClear);
        sec3.appendChild(diagRow);
        sec3.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: '若「查看更多留言」點了沒反應，請按「🔍 診斷並複製」把資訊貼給開發者，可精準修正點擊目標。'
        }));
        const btnResetAll = createEl('button', { className: 'fb-exp-btn-secondary-sm', textContent: '重設為預設值' }, { marginTop: '8px' });
        btnResetAll.onclick = function () {
            const pos = settings.pos;
            settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
            settings.pos = pos;
            saveSettings();
            buildSettingsUI();
            applyTheme();
            renderStatus();
            showToast('已重設為預設值');
        };
        sec3.appendChild(btnResetAll);
        sec3.appendChild(createEl('div', {
            className: 'fb-exp-hint',
            textContent: '設定儲存在本機瀏覽器的 localStorage（鍵名 fb_expander_settings_v1），不會上傳任何資料。'
        }));
        safeAppend(mBody, sec3);
    }


    function openSettings() {
        buildSettingsUI();
        overlay.style.display = 'flex';
    }


    function closeSettings() {
        overlay.style.display = 'none';
    }


    gearBtn.onclick = function (e) {
        e.preventDefault();
        e.stopPropagation();
        openSettings();
    };
    mClose.onclick = closeSettings;
    mDone.onclick = closeSettings;
    overlay.onclick = function (e) {
        if (e.target === overlay) closeSettings();
    };


    // 9. 面板開合、雙區域拖曳狀態機、按鈕行為
    function setPanel(open) {
        panel.style.display = open ? 'flex' : 'none';
        settings.panelOpen = open;
        saveSettings();
    }


    closeBtn.onclick = function (e) {
        e.stopPropagation();
        setPanel(false);
    };


    btnPrimary.onclick = function () {
        if (state.running) {
            stop('已停止（手動）');
        } else {
            start();
        }
    };


    btnPreview.onclick = function () {
        const resolved = resolveScopeAndScroller();
        if (!resolved) {
            state.remaining = 0;
            renderStatus();
            showToast('目前畫面找不到作用中貼文或留言區', true);
            return;
        }
        const items = collect(resolved.scope);
        let s = 0, w = 0, h = 0, p = 0;
        items.forEach(function (it) {
            if (it.kind === 'strong') s++;
            else if (it.kind === 'weak') w++;
            else if (it.kind === 'hidden') h++;
            else p++;
        });
        state.remaining = items.length;
        renderStatus();
        showToast('偵測到 ' + items.length + ' 個可展開按鈕（強 ' + s + '／弱 ' + w + '／隱藏 ' + h + (p ? '／主文 ' + p : '') + '）');
    };


    btnSort.onclick = function () {
        if (state.sortBusy) {
            showToast('排序切換進行中，請稍候', true);
            return;
        }
        const resolved = resolveScopeAndScroller();
        pokeCommentAreas(resolved ? resolved.scope : document);
        switchSortToAllManual(3).then(function (n) {
            if (n > 0) showToast('已切換留言排序為「所有留言」（' + n + ' 處）');
            else if (n === 0) showToast('找不到排序選單，請先用滑鼠滑過留言區再按一次', true);
        });
    };


    btnReset.onclick = function () {
        state.runClicks = 0;
        state.totalClicks = 0;
        renderStatus();
        showToast('計數已歸零');
    };


    // 主面板與圖示雙區域拖曳狀態機
    let dragState = null;


    root.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const fromTrigger = !!(e.target && e.target.closest && e.target.closest('#fb-exp-trigger'));
        if (!fromTrigger) {
            if (e.target && e.target.closest && e.target.closest('button, a, input, select, textarea, [role="button"]')) {
                return;
            }
        }
        dragState = {
            pointerId: e.pointerId,
            fromTrigger: fromTrigger,
            dragMoved: false,
            startX: e.clientX,
            startY: e.clientY,
            startLeft: root.offsetLeft,
            startTop: root.offsetTop
        };
        root.style.left = dragState.startLeft + 'px';
        root.style.top = dragState.startTop + 'px';
        root.style.bottom = 'auto';
        if (fromTrigger) {
            try { trigger.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        }
    });


    window.addEventListener('pointermove', function (e) {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        const dx = e.clientX - dragState.startX;
        const dy = e.clientY - dragState.startY;
        if (!dragState.dragMoved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
            dragState.dragMoved = true;
            root.classList.add('is-dragging');
        }
        if (!dragState.dragMoved) return;
        const maxLeft = Math.max(0, window.innerWidth - 60);
        const maxTop = Math.max(0, window.innerHeight - 60);
        const nx = Math.max(0, Math.min(dragState.startLeft + dx, maxLeft));
        const ny = Math.max(0, Math.min(dragState.startTop + dy, maxTop));
        root.style.left = nx + 'px';
        root.style.top = ny + 'px';
    });


    function finishDrag(e, cancelled) {
        if (!dragState) return;
        if (e && e.pointerId !== undefined && e.pointerId !== dragState.pointerId) return;
        const cur = dragState;
        dragState = null;
        root.classList.remove('is-dragging');
        if (cur.fromTrigger) {
            try {
                if (trigger.hasPointerCapture && trigger.hasPointerCapture(cur.pointerId)) {
                    trigger.releasePointerCapture(cur.pointerId);
                }
            } catch (err) { /* 忽略 */ }
        }
        settings.pos = {
            left: parseInt(root.style.left, 10) || 0,
            top: parseInt(root.style.top, 10) || 0
        };
        saveSettings();
        if (cur.fromTrigger && !cur.dragMoved && !cancelled) {
            setPanel(panel.style.display !== 'flex');
        }
    }


    window.addEventListener('pointerup', function (e) {
        finishDrag(e, false);
    });
    window.addEventListener('pointercancel', function (e) {
        finishDrag(e, true);
    });


    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            if (overlay.style.display === 'flex') {
                closeSettings();
            } else if (state.running) {
                stop('已停止（Esc）');
            }
        }
    });


    // 10. 初始化
    applyTheme();
    if (settings.pos) {
        root.style.left = settings.pos.left + 'px';
        root.style.top = settings.pos.top + 'px';
        root.style.bottom = 'auto';
    } else {
        root.style.left = '12px';
        root.style.bottom = '16px';
    }
    setPanel(settings.openOnLoad ? true : settings.panelOpen);
    renderStatus();


    if (window.matchMedia) {
        const mq = window.matchMedia('(prefers-color-scheme: light)');
        const onScheme = function () { if (settings.theme === 'system') applyTheme(); };
        if (mq.addEventListener) mq.addEventListener('change', onScheme);
        else if (mq.addListener) mq.addListener(onScheme);
    }


    // 工具列若被 FB 重繪移除，順手接回來
    setInterval(function () {
        if (!root.isConnected) safeAppend(document.body || document.documentElement, root);
    }, 5000);
})();