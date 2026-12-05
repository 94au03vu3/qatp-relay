// ==UserScript==
// @name         Facebook 貼文與留言純文字擷取工具 (可自訂 AI 提示詞同步版)
// @namespace    http://tampermonkey.net/
// @version      2.9.1
// @description  自動擷取 FB 燈箱/社團/動態/Reel/Watch 貼文與其下多層級樹狀子回覆留言，內建 ⚙️ 提示詞範本管理器，支援 Google 試算表 CSV 雙向同步（覆蓋/追加）、範本新增/刪除/排序、無損引號過濾與第三方素材邊界定界包裝。
// @author       Assistant & Tampermonkey Master
// @match        https://*.facebook.com/*
// @license      MIT
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_xmlhttpRequest
// @connect      docs.google.com
// @connect      googleusercontent.com
// @connect      *
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48Y2lyY2xlIGN4PSI1MCIgY3k9IjUwIiByPSI1MCIgZmlsbD0iI0U5REZGRiIvPjxwYXRoIGZpbGw9IiM2QTFCOUEiIGQ9Ik02MCAxMDBWNTguM2gxNGwyLjEtMTYuM0g2MHYtMTAuNGMwLTQuNyAxLjMtNy45IDgtNy45aDguNlY5LjFjLTEuNS0uMi02LjYtLjYtMTIuNi0uNi0xMi41IDAtMjEgNy42LTIxIDIxLjZ2MTEuOUgyOC44djE2LjNoMTQuMlYxMDBINjB6Ii8+PC9zdmc+
// @run-at       document-end
// ==/UserScript==


(function() {
    'use strict';


    // 1. 備份原生 DOM 方法，防範 Zone.js 攔截與瀏覽器特權沙盒相容性問題 (歷史防禦設計)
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


    // 2. 預設設定
    const DEFAULT_PROMPTS = [
        {
            title: "💬 輿情輿論與風向分析",
            prompt: "請分析以下這篇 Facebook 貼文的社群輿論反應。請幫我梳理出：\n1. 貼文者的核心論點與態度。\n2. 留言大眾的主要立場分布與比例（支持、反對、或中立觀望）。\n3. 留言中是否有具備建設性的觀點、獨特見解或特殊的反饋亮點？"
        },
        {
            title: "📝 貼文與回文精簡摘要",
            prompt: "請為我摘要這篇 FB 貼文與底下的所有留言。請將貼文的主旨與回文大眾的討論結構進行整理，並以條列式清晰呈現雙方焦點爭議與探討主題。"
        },
        {
            title: "🎯 社群回應與公關小編策略",
            prompt: "你現在是一位資深的社群專家。請閱讀以下這篇貼文及底下的網友回文，並針對目前群眾的討論風向與情緒，為貼文作者設計 3 種不同風格的回覆策略建議（例如：幽默化解、理性客觀、感性溫馨互動）。"
        }
    ];


    const DEFAULT_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1f5PV2ZeZ2A0-RQ6l3721n_ab9aCjc6m8duVf-mYtikI/edit?usp=sharing';
    const DEFAULT_MATERIAL_START_TAG = '=== [第三方素材開始：Facebook 貼文與社群留言] ===';
    const DEFAULT_MATERIAL_END_TAG = '=== [第三方素材結束] ===';


    let prompts = GM_getValue('fb_ai_prompts', DEFAULT_PROMPTS);
    let selectedPromptIdx = GM_getValue('fb_selected_prompt_idx', 0);
    let promptSheetUrl = GM_getValue('fb_prompt_sheet_url', DEFAULT_SHEET_URL);
    let posConfig = GM_getValue('fb_extractor_pos', { top: 200, side: 'left' });
    let isPanelOpen = GM_getValue('fb_panel_open', false);


    let wrapMaterialTag = GM_getValue('fb_wrap_material_tag', true);
    let materialStartTag = GM_getValue('fb_material_start_tag', DEFAULT_MATERIAL_START_TAG);
    let materialEndTag = GM_getValue('fb_material_end_tag', DEFAULT_MATERIAL_END_TAG);
    let materialTrailingNewlines = GM_getValue('fb_material_trailing_newlines', 2);


    // 容錯檢查與自癒 (v2.9.1 Hotfix: 元素級陣列過濾與 posConfig 葉節點自癒)
    if (!Array.isArray(prompts)) {
        prompts = DEFAULT_PROMPTS;
    } else {
        prompts = prompts.filter(item =>
            item !== null &&
            typeof item === 'object' &&
            !Array.isArray(item) &&
            typeof item.title === 'string' &&
            item.title.trim() !== '' &&
            typeof item.prompt === 'string'
        );
        if (prompts.length === 0) {
            prompts = DEFAULT_PROMPTS;
        }
    }
    // v2.8.4: 修復 TC-DEBT-01，索引負數、非整數與越界全面自癒
    if (!Number.isInteger(selectedPromptIdx) || selectedPromptIdx < 0 || selectedPromptIdx >= prompts.length) {
        selectedPromptIdx = 0;
    }


    // v2.9.1 Hotfix: fb_extractor_pos 葉節點自癒
    if (!posConfig || typeof posConfig !== 'object' || Array.isArray(posConfig)) {
        posConfig = { top: 200, side: 'left' };
    }
    if (typeof posConfig.top !== 'number' || !Number.isFinite(posConfig.top)) {
        posConfig.top = 200;
    }
    if (posConfig.side !== 'left' && posConfig.side !== 'right') {
        posConfig.side = 'left';
    }


    // v2.9.1: 第三方素材邊界組態自癒
    if (typeof wrapMaterialTag !== 'boolean') {
        wrapMaterialTag = true;
    }
    if (typeof materialStartTag !== 'string' || materialStartTag.trim() === '') {
        materialStartTag = DEFAULT_MATERIAL_START_TAG;
    }
    if (typeof materialEndTag !== 'string' || materialEndTag.trim() === '') {
        materialEndTag = DEFAULT_MATERIAL_END_TAG;
    }
    if (typeof materialTrailingNewlines === 'string' && /^\s*\d+\s*$/.test(materialTrailingNewlines)) {
        materialTrailingNewlines = parseInt(materialTrailingNewlines.trim(), 10);
    }
    if (!Number.isInteger(materialTrailingNewlines) || materialTrailingNewlines < 0 || materialTrailingNewlines > 2) {
        materialTrailingNewlines = 2;
    }


    // 全域節點計數器 (v2.8.3: 用於 DOM 節點自增流水號，防止無 commentId 之「+1」跨節點誤殺)
    let globalNodeSeq = 0;


    // 3. 注入 CSS 樣式
    const styleEl = document.createElement('style');
    styleEl.textContent = `
        /* 懸浮總容器 */
        #fb-extractor-root {
            position: fixed;
            display: flex;
            align-items: center;
            z-index: 999999;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            user-select: none;
            transition: flex-direction 0.2s;
        }

        /* 經典 FB LOGO 改粉紫底色觸發鈕 */
        #fb-extractor-trigger {
            width: 46px;
            height: 46px;
            border-radius: 50%;
            background-color: #E9DFFF;
            border: 2px solid #BCA6F1;
            box-shadow: 0 4px 10px rgba(0,0,0,0.3);
            cursor: grab;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: transform 0.2s, background-color 0.2s;
            flex-shrink: 0;
        }
        #fb-extractor-trigger:hover {
            background-color: #DFD0FC;
            transform: scale(1.05);
        }

        /* 控制面板 */
        #fb-extractor-panel {
            background: rgba(36, 37, 38, 0.96);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            border: 1px solid #3E4042;
            border-radius: 14px;
            padding: 14px;
            width: 290px;
            box-shadow: 0 8px 24px rgba(0,0,0,0.4);
            display: none;
            flex-direction: column;
            gap: 10px;
            color: #E4E6EB;
        }

        .fb-ui-title {
            font-size: 14px;
            font-weight: bold;
            color: #E4E6EB;
            display: flex;
            align-items: center;
            width: 100%;
        }

        .fb-ui-material-label {
            font-size: 11px;
            display: flex;
            align-items: center;
            gap: 3px;
            margin-left: auto;
            margin-right: 4px;
            color: #8AB4F8;
            cursor: pointer;
            user-select: none;
            white-space: nowrap;
            flex-shrink: 0;
        }
        .fb-ui-material-label input[type="checkbox"] {
            margin: 0;
            cursor: pointer;
            accent-color: #8AB4F8;
        }

        .fb-ui-gear-btn {
            background: transparent;
            border: none;
            color: #9aa0a6;
            font-size: 14px;
            cursor: pointer;
            padding: 2px 6px;
            border-radius: 4px;
            transition: background-color 0.2s, color 0.2s;
            margin-left: 0;
            margin-right: 4px;
            flex-shrink: 0;
        }
        .fb-ui-gear-btn:hover {
            background: rgba(255, 255, 255, 0.15);
            color: #FFFFFF;
        }

        .fb-ui-close {
            background: none;
            border: none;
            color: #B0B3B8;
            font-size: 16px;
            cursor: pointer;
            padding: 0 4px;
            flex-shrink: 0;
        }
        .fb-ui-close:hover {
            color: #FFFFFF;
        }

        .fb-ui-label {
            font-size: 11px;
            color: #B0B3B8;
            margin-bottom: 2px;
            display: block;
        }

        .fb-ui-select {
            background: #3A3B3C;
            color: #E4E6EB;
            border: 1px solid #4E4F50;
            border-radius: 6px;
            padding: 6px 8px;
            font-size: 12px;
            outline: none;
            cursor: pointer;
            width: 100%;
            box-sizing: border-box;
        }

        .fb-ui-edit-toggle {
            color: #4599FF;
            font-size: 11px;
            cursor: pointer;
            text-align: right;
            display: inline-block;
            align-self: flex-end;
            margin-top: -2px;
        }
        .fb-ui-edit-toggle:hover {
            text-decoration: underline;
        }

        .fb-ui-edit-box {
            display: none;
            flex-direction: column;
            gap: 6px;
            background: #18191A;
            border: 1px solid #3E4042;
            border-radius: 6px;
            padding: 8px;
        }

        .fb-ui-textarea {
            width: 100%;
            background: #242526;
            color: #E4E6EB;
            border: 1px solid #3E4042;
            border-radius: 4px;
            padding: 6px;
            font-size: 11px;
            resize: vertical;
            box-sizing: border-box;
            outline: none;
        }

        .fb-ui-mini-btn {
            background: #007DFA;
            color: #FFFFFF;
            border: none;
            border-radius: 4px;
            padding: 4px 10px;
            font-size: 11px;
            font-weight: bold;
            cursor: pointer;
            align-self: flex-end;
        }
        .fb-ui-mini-btn:hover {
            background: #2690FF;
        }

        #fb-extract-btn {
            background: #6A1B9A;
            color: #FFFFFF;
            border: none;
            border-radius: 8px;
            padding: 10px;
            font-size: 13px;
            font-weight: bold;
            cursor: pointer;
            transition: background 0.2s, opacity 0.2s;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            width: 100%;
            box-sizing: border-box;
        }
        #fb-extract-btn:hover {
            background: #8E24AA;
        }
        #fb-extract-btn:disabled, #fb-extract-btn.is-loading {
            opacity: 0.6;
            cursor: not-allowed;
        }

        /* 管理器 Modal 視窗樣式 */
        #fb-prompt-mgr-overlay {
            position: fixed;
            top: 0;
            left: 0;
            width: 100vw;
            height: 100vh;
            background: rgba(0, 0, 0, 0.75);
            z-index: 10000000;
            display: none;
            align-items: center;
            justify-content: center;
        }

        #fb-prompt-mgr-modal {
            background: #202124;
            border: 1px solid #5F6368;
            border-radius: 12px;
            width: 480px;
            max-width: 95%;
            max-height: 85vh;
            display: flex;
            flex-direction: column;
            color: #E8EAED;
            box-shadow: 0 12px 36px rgba(0,0,0,0.6);
            font-family: sans-serif;
        }

        .fb-mgr-header {
            padding: 16px;
            border-bottom: 1px solid #3E4042;
            font-size: 16px;
            font-weight: bold;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .fb-mgr-close {
            background: none;
            border: none;
            color: #B0B3B8;
            font-size: 24px;
            cursor: pointer;
            line-height: 1;
        }
        .fb-mgr-close:hover {
            color: #FFFFFF;
        }

        .fb-mgr-body {
            padding: 16px;
            overflow-y: auto;
            flex: 1;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }

        .fb-mgr-section {
            background: #18191A;
            border: 1px solid #3E4042;
            border-radius: 8px;
            padding: 12px;
        }

        .fb-mgr-section-title {
            font-size: 13px;
            font-weight: bold;
            color: #8AB4F8;
            margin-bottom: 8px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .fb-mgr-input {
            width: 100%;
            box-sizing: border-box;
            background: #242526;
            border: 1px solid #4E4F50;
            color: #E4E6EB;
            padding: 6px 10px;
            border-radius: 6px;
            font-size: 12px;
            outline: none;
        }
        .fb-mgr-input:focus {
            border-color: #4599FF;
        }

        .fb-mgr-textarea {
            width: 100%;
            box-sizing: border-box;
            background: #242526;
            border: 1px solid #4E4F50;
            color: #E4E6EB;
            padding: 6px 10px;
            border-radius: 6px;
            font-size: 12px;
            outline: none;
            resize: vertical;
        }
        .fb-mgr-textarea:focus {
            border-color: #4599FF;
        }

        .fb-mgr-btn-group {
            display: flex;
            gap: 8px;
            margin-top: 8px;
        }

        .fb-mgr-btn-primary {
            background: #007DFA;
            color: white;
            border: none;
            border-radius: 6px;
            padding: 6px 12px;
            font-size: 12px;
            font-weight: bold;
            cursor: pointer;
            flex: 1;
        }
        .fb-mgr-btn-primary:hover {
            background: #2690FF;
        }

        .fb-mgr-btn-secondary {
            background: transparent;
            border: 1px solid #4E4F50;
            color: #B0B3B8;
            border-radius: 6px;
            padding: 6px 12px;
            font-size: 12px;
            font-weight: bold;
            cursor: pointer;
            flex: 1;
        }
        .fb-mgr-btn-secondary:hover {
            background: rgba(255, 255, 255, 0.05);
            color: white;
        }

        .fb-mgr-list {
            max-height: 160px;
            overflow-y: auto;
            border: 1px solid #3E4042;
            border-radius: 6px;
            padding: 6px;
            background: #18191A;
        }

        .fb-mgr-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 6px 4px;
            border-bottom: 1px solid rgba(255,255,255,0.05);
            font-size: 12px;
        }
        .fb-mgr-item:last-child {
            border-bottom: none;
        }

        .fb-mgr-footer {
            padding: 12px 16px;
            border-top: 1px solid #3E4042;
            display: flex;
            justify-content: flex-end;
        }

        /* Toast 吐司通知 */
        #fb-toast-box {
            position: fixed;
            bottom: 24px;
            left: 50%;
            transform: translateX(-50%) translateY(20px);
            background: rgba(30, 142, 62, 0.95);
            color: white;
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
        #fb-toast-box.show {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
    `;
    safeAppend(document.head || document.documentElement, styleEl);


    // 4. 安全構建 DOM 元素輔助函式
    function createEl(tag, attrs = {}, styles = {}) {
        const el = document.createElement(tag);
        for (let key in attrs) {
            if (key === 'textContent') {
                el.textContent = attrs[key];
            } else if (key === 'className') {
                el.className = attrs[key];
            } else {
                el.setAttribute(key, attrs[key]);
            }
        }
        for (let key in styles) {
            el.style[key] = styles[key];
        }
        return el;
    }


    // 5. 吐司訊息
    let toastTimeout;
    function showToast(message) {
        let toast = document.getElementById('fb-toast-box');
        if (!toast) {
            toast = createEl('div', { id: 'fb-toast-box' });
            safeAppend(document.body, toast);
        }
        toast.textContent = message;
        toast.classList.add('show');
        clearTimeout(toastTimeout);
        toastTimeout = setTimeout(() => {
            toast.classList.remove('show');
        }, 2500);
    }


    // 6. 智慧 URL 轉譯器
    function getGoogleSheetsCsvUrl(url) {
        if (!url) return '';
        const idMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
        if (idMatch && idMatch[1]) {
            const spreadsheetId = idMatch[1];
            const gidMatch = url.match(/[#&?]gid=([0-9]+)/);
            const gid = (gidMatch && gidMatch[1]) ? gidMatch[1] : '0';
            return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`;
        }
        return url;
    }


    // 7. 雲端下載防禦檢測
    function isHtmlResponse(text) {
        if (!text) return false;
        const lower = text.toLowerCase();
        return lower.includes('<!doctype html>') || lower.includes('<html') || lower.includes('id="login-form"') || lower.includes('accounts.google.com');
    }


    // 8. 智慧引號與 BOM 字元清洗 (用於 CSV 欄位內容確定後逐欄清洗)
    function sanitizeJsonString(text) {
        if (!text) return '';
        return text
            .trim()
            .replace(/^\uFEFF/, '')
            .replace(/[\u201C\u201D\u201E\u201F\u2033\u2036]/g, '"')
            .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'")
            .replace(/\u00a0/g, ' ');
    }


    // 9. 跨網域抓取原始資料 (雙管道降級請求架構)
    function fetchCloudData(url) {
        return fetch(url, { credentials: 'omit' })
            .then(res => {
                if (!res.ok) throw new Error("HTTP 狀態碼: " + res.status);
                return res.text();
            })
            .catch(err => {
                console.warn("優先匿名 fetch 失敗，自動啟用備用 GM_xmlhttpRequest 管道...", err);
                return new Promise((resolve, reject) => {
                    if (typeof GM_xmlhttpRequest !== 'undefined') {
                        GM_xmlhttpRequest({
                            method: "GET",
                            url: url,
                            anonymous: true,
                            onload: function(response) {
                                if (response.status >= 200 && response.status < 300) {
                                    resolve(response.responseText);
                                } else {
                                    reject(new Error("備用管道回應狀態碼: " + response.status));
                                }
                            },
                            onerror: function(xhrErr) {
                                reject(new Error("備用連線失敗，請確認共享設定。"));
                            }
                        });
                    } else {
                        reject(err);
                    }
                });
            });
    }


    // 10. CSV 解碼器 (RFC-4180 狀態機，v2.8.3: 修復引號清洗順序 D-NEW-1)
    function parseCSV(text) {
        if (!text) return [];
        const cleanText = text.trim().replace(/^\uFEFF/, '');
        const lines = [];
        let row = [""];
        lines.push(row);
        let inQuotes = false;
        for (let i = 0; i < cleanText.length; i++) {
            const c = cleanText[i];
            const next = cleanText[i+1];
            if (c === '"') {
                if (inQuotes && next === '"') {
                    row[row.length - 1] += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (c === ',' && !inQuotes) {
                row.push("");
            } else if ((c === '\r' || c === '\n') && !inQuotes) {
                if (c === '\r' && next === '\n') {
                    i++;
                }
                row = [""];
                lines.push(row);
            } else {
                row[row.length - 1] += c;
            }
        }


        const parsedTemplates = [];
        for (let i = 0; i < lines.length; i++) {
            const r = lines[i];
            if (r.length >= 2) {
                const title = sanitizeJsonString(r[0]);
                const content = sanitizeJsonString(r[1]);
                if (i === 0 && (
                    title.toLowerCase() === 'title' ||
                    title.toLowerCase() === 'name' ||
                    title.includes('名稱') ||
                    title.includes('標題') ||
                    title.includes('範本') ||
                    title.includes('提示')
                )) {
                    continue;
                }
                if (title && content !== undefined) {
                    parsedTemplates.push({ title: title, prompt: content });
                }
            }
        }
        return parsedTemplates;
    }


    // 11. 樹狀留言節點遞迴解析器 (DFS Tree Walker - v2.8.7 守衛加固)
    function parseCommentNode(articleNode, seenKeys = new Set(), parentAuthor = '', parentText = '') {
        let commentId = '';
        const linkWithId = articleNode.querySelector('a[href*="comment_id="]');
        if (linkWithId) {
            const m = linkWithId.getAttribute('href').match(/comment_id=([^&]+)/);
            if (m && m[1]) {
                commentId = m[1];
            }
        }


        let author = '';
        const authorLinks = articleNode.querySelectorAll('a[role="link"] span[dir="auto"]');
        for (let al of authorLinks) {
            if (al.closest('div[role="article"]') === articleNode) {
                const txt = al.innerText ? al.innerText.trim() : '';
                if (txt && !txt.match(/^(讚|回覆|分享|已編輯|頂級粉絲|來自作者|追蹤|檢舉|剛剛|昨天|\d+\s*(秒|分鐘|小時|天|週|年)(?:\s*前)?)$/)) {
                    author = txt;
                    break;
                }
            }
        }


        if (!author) {
            const ariaLabel = articleNode.getAttribute('aria-label') || '';
            const authorMatch = ariaLabel.match(/^(.*?)\s*的(?:留言|回覆)/);
            if (authorMatch) {
                author = authorMatch[1].trim();
            }
        }


        let commentText = '';
        const textCandidates = articleNode.querySelectorAll('span[lang] div[dir="auto"], div[dir="auto"][style*="text-align: start"], .xjkvuk6.x1iorvi4, span[lang], div[dir="auto"]');
        for (let el of textCandidates) {
            if (el.closest('div[role="article"]') !== articleNode) continue;
            const txt = el.innerText ? el.innerText.trim() : '';
            if (txt && !txt.match(/^(讚|回覆|分享|\d+\s*(秒|分鐘|小時|天|週|年)|已編輯|頂級粉絲|來自作者|追蹤|檢舉)$/)) {
                commentText = txt;
                break;
            }
        }


        if (!commentText) {
            commentText = '[純貼圖/表情/無文字]';
        }
        commentText = commentText.replace(/\n/g, ' ').trim();


        const isRepackagedWrapper = Boolean(parentAuthor && author === parentAuthor && commentText === parentText);


        let likes = '0';
        const likeCandidate = articleNode.querySelector('[aria-label*="個心情"], [aria-label*="个心情"], [aria-label*="reaction"], [aria-label*="likes"], [aria-label*="like"]');
        if (likeCandidate && likeCandidate.closest('div[role="article"]') === articleNode) {
            const rawLikes = likeCandidate.innerText ? likeCandidate.innerText.trim() : '';
            if (rawLikes) {
                likes = rawLikes;
            }
        }


        if (!articleNode._nodeUid) {
            articleNode._nodeUid = ++globalNodeSeq;
        }
        const dedupeKey = commentId ? `cid_${commentId}` : `seq_${articleNode._nodeUid}`;
        const isDuplicate = seenKeys.has(dedupeKey);
        if (!isDuplicate) {
            seenKeys.add(dedupeKey);
        }


        const childArticles = [];
        const allDescendants = articleNode.querySelectorAll('div[role="article"]');
        allDescendants.forEach((child) => {
            if (child.parentElement && child.parentElement.closest('div[role="article"]') === articleNode) {
                childArticles.push(child);
            }
        });


        const nextParentAuthor = isRepackagedWrapper ? parentAuthor : author;
        const nextParentText = isRepackagedWrapper ? parentText : commentText;
        const childrenData = childArticles
            .map(child => parseCommentNode(child, seenKeys, nextParentAuthor, nextParentText))
            .filter(item => item !== null && (item.text || item.children.length > 0));


        if ((isRepackagedWrapper || isDuplicate) && childrenData.length === 0) {
            return null;
        }


        return {
            author: author,
            text: (isRepackagedWrapper || isDuplicate) ? '' : commentText,
            likes: likes,
            commentId: commentId,
            isDuplicate: isDuplicate,
            children: childrenData
        };
    }


    // 12. 作用域根容器偵測器 (四階作用域決策鏈，彈窗絕對優先，根絕 Feed Reel 穿透)
    function detectModalRoot() {
        const closeButtons = document.querySelectorAll('div[aria-label="關閉"], div[aria-label="Close"], [aria-label="關閉"][role="button"], [aria-label="Close"][role="button"]');


        // 階梯 1：Tahoe 全螢幕專屬燈箱檢測
        for (let btn of closeButtons) {
            const tahoeParent = btn.closest('div[data-pagelet*="Tahoe"]');
            if (tahoeParent) return tahoeParent;
        }
        const explicitTahoe = document.querySelector('div[data-pagelet*="Tahoe"]');
        if (explicitTahoe) return explicitTahoe;


        // 階梯 2：Role Dialog 頂層貼文/Reel 彈窗檢測 (無論 URL 為何，只要存在含留言之 Dialog 彈窗，絕對優先鎖定)
        for (let btn of closeButtons) {
            const dialogParent = btn.closest('div[role="dialog"]');
            if (dialogParent && dialogParent.querySelector('div[role="article"]')) {
                return dialogParent;
            }
        }
        const dialogCandidates = document.querySelectorAll('div[role="dialog"]');
        for (let dlg of dialogCandidates) {
            if (dlg.querySelector('div[role="article"]')) {
                return dlg;
            }
        }


        // 階梯 3：動態最大留言集大容器探測 (僅在無 Tahoe 且無包含留言之 Dialog 彈窗時觸發，專供獨立 Standalone Reel 頁面)
        try {
            const allDivs = Array.from(document.querySelectorAll('div'));
            const candidateContainers = [];


            for (let d of allDivs) {
                const count = d.querySelectorAll('div[role="article"]').length;
                if (count >= 3) {
                    let depth = 0;
                    let p = d;
                    while (p) {
                        depth++;
                        p = p.parentElement;
                    }
                    candidateContainers.push({ el: d, count: count, depth: depth });
                }
            }


            if (candidateContainers.length > 0) {
                candidateContainers.sort((a, b) => {
                    if (b.count !== a.count) {
                        return b.count - a.count;
                    }
                    return b.depth - a.depth;
                });
                return candidateContainers[0].el;
            }
        } catch (e) {
            console.warn("最大留言集容器探測異常，降級處理：", e);
        }


        // 階梯 4：預設兜底容器
        return document.querySelector('div[role="main"]') || document.querySelector('.xb57i2i') || document.body || document;
    }


    // 13. 貼文主文與作者 Scoped 解析器 (v2.9.0 重構：作者留言區防篡奪鐵律 + Reel 側邊欄分離深度解析)
    function extractPost(container) {
        let author = '未知作者';


        // 輔助檢查：有效發文作者候選檢驗 (強制排除留言區之節點)
        function isValidAuthorCandidate(el) {
            if (!el) return false;
            if (el.closest && el.closest('div[role="article"]')) return false; // 【關鍵防篡奪鐵律】
            const txt = el.innerText ? el.innerText.trim() : '';
            if (!txt) return false;
            if (txt.match(/^(讚|回覆|分享|追蹤|發佈留言|公開留言|已編輯|頂級粉絲|\d+\s*(秒|分鐘|小時|天|週|年)(?:\s*前)?)$/)) {
                return false;
            }
            return true;
        }


        // 1. 優先在 container 內搜尋 h1~h3, [role="heading"]，套用 Dialog 標題正則提取
        const headerElements = container.querySelectorAll('h1, h2, h3, [role="heading"]');
        for (let h of headerElements) {
            if (h.closest('div[role="article"]')) continue;
            const hText = h.innerText ? h.innerText.trim() : '';
            const match = hText.match(/^(.*?)\s*的(?:貼文|相片|動態|影片)/);
            if (match && match[1]) {
                author = match[1].trim();
                break;
            }
        }


        // 2. 次級在 container 內搜尋 a[role="link"][href*="/user/"]，但必須通過 isValidAuthorCandidate 檢驗
        if (author === '未知作者') {
            const userLinks = container.querySelectorAll('a[role="link"][href*="/user/"]');
            for (let ul of userLinks) {
                if (isValidAuthorCandidate(ul)) {
                    author = ul.innerText.trim();
                    break;
                }
            }
        }


        // 3. 次級在 container 內搜尋 [data-ad-rendering-role="profile_name"]
        if (author === '未知作者') {
            const authorEls = container.querySelectorAll('[data-ad-rendering-role="profile_name"]');
            for (let authorEl of authorEls) {
                if (isValidAuthorCandidate(authorEl)) {
                    const rawAuthor = authorEl.innerText.trim();
                    author = rawAuthor.split('\n')[0].replace(/·.*$/, '').trim();
                    if (author) break;
                }
            }
        }


        // 4. 局部回溯祖先作用域，防止全域穿透至動態牆 (Feed)
        const parentScope = (container.closest && container.closest('div[role="dialog"], [data-pagelet*="Tahoe"], div[role="main"]')) || container;


        // 5. Reel/Watch 發文者局部祖先回溯 (嚴格限制於 parentScope 內且排除留言區)
        if (author === '未知作者' && parentScope !== container) {
            const reelAuthorEls = parentScope.querySelectorAll('a[role="link"][tabindex="0"] strong, a[role="link"] span[dir="auto"], [data-ad-rendering-role="profile_name"]');
            for (let reelAuthorEl of reelAuthorEls) {
                if (isValidAuthorCandidate(reelAuthorEl)) {
                    const rawAuthor = reelAuthorEl.innerText.trim();
                    const filtered = rawAuthor.split('\n')[0].replace(/·.*$/, '').trim();
                    if (filtered && !filtered.match(/^(讚|回覆|分享|追蹤|發佈留言|公開留言)$/)) {
                        author = filtered;
                        break;
                    }
                }
            }
        }


        // 6. Reel 專屬全景搜尋：若 author 仍為 '未知作者'，擴大在全域尋找非留言區的 Reel 發文者
        if (author === '未知作者') {
            const sideArea = document.querySelector('div[role="complementary"]') || document.body;
            const candidates = sideArea.querySelectorAll('a[role="link"][tabindex="0"] strong, a[role="link"] span[dir="auto"], span.xu06os2');
            for (let cand of candidates) {
                if (isValidAuthorCandidate(cand)) {
                    const rawText = cand.innerText.trim();
                    const filtered = rawText.split('\n')[0].replace(/·.*$/, '').trim();
                    if (filtered && !filtered.match(/^(讚|回覆|分享|追蹤|發佈留言|公開留言)$/)) {
                        author = filtered;
                        break;
                    }
                }
            }
        }


        // 主文提取
        let postText = '';
        const messageSelectors = [
            '[data-ad-rendering-role="story_message"]',
            '[data-ad-preview="message"]',
            '[data-ad-comet-preview="message"]',
            '[data-ad-rendering-role="description"]'
        ];


        for (let selector of messageSelectors) {
            const el = container.querySelector(selector);
            if (el && el.innerText && el.innerText.trim().length > 0) {
                const cloned = el.cloneNode(true);
                const buttons = cloned.querySelectorAll('[role="button"]');
                buttons.forEach(b => {
                    const bText = b.innerText ? b.innerText.trim() : '';
                    if (bText === '查看更多' || bText === 'See more') {
                        b.remove();
                    }
                });
                postText = cloned.innerText ? cloned.innerText.trim() : '';
                if (postText) break;
            }
        }


        if (!postText) {
            const candidates = container.querySelectorAll('div[dir="auto"], span[dir="auto"]');
            let maxLen = 0;
            let bestText = '';
            for (let cand of candidates) {
                if (cand.closest('div[role="article"]')) continue;
                const cloned = cand.cloneNode(true);
                const buttons = cloned.querySelectorAll('[role="button"]');
                buttons.forEach(b => {
                    const bText = b.innerText ? b.innerText.trim() : '';
                    if (bText === '查看更多' || bText === 'See more') {
                        b.remove();
                    }
                });
                const t = cloned.innerText ? cloned.innerText.trim() : '';
                if (t.length > maxLen && !t.includes('的貼文') && !t.includes('公開留言') && !t.includes('發佈留言')) {
                    maxLen = t.length;
                    bestText = t;
                }
            }
            if (maxLen > 30) {
                postText = bestText;
            }
        }


        // Reel/Watch 影片內文局部祖先回溯 (若 container 缺乏內文，向 parentScope 回溯)
        if (!postText && parentScope !== container) {
            const reelTextCandidates = parentScope.querySelectorAll('div[dir="auto"][style*="text-align"], span[dir="auto"], div[style*="-webkit-line-clamp"]');
            let maxLen = 0;
            let bestText = '';
            for (let cand of reelTextCandidates) {
                if (cand.closest('div[role="article"]')) continue;
                const cloned = cand.cloneNode(true);
                const buttons = cloned.querySelectorAll('[role="button"]');
                buttons.forEach(b => {
                    const bText = b.innerText ? b.innerText.trim() : '';
                    if (bText === '查看更多' || bText === 'See more') {
                        b.remove();
                    }
                });
                const t = cloned.innerText ? cloned.innerText.trim() : '';
                if (t.length > maxLen && !t.includes('的貼文') && !t.includes('公開留言') && !t.includes('發佈留言') && (!author || !t.includes(author))) {
                    maxLen = t.length;
                    bestText = t;
                }
            }
            if (maxLen > 10) {
                postText = bestText;
            }
        }


        // Reel 側邊欄深度穿透：若 postText 仍為空，主動定位並列側邊欄資訊區 (如 role="complementary" 或 document.body)
        if (!postText) {
            const sideArea = document.querySelector('div[role="complementary"]') || document.querySelector('div[role="main"]') || document.body;
            if (sideArea) {
                const candidates = sideArea.querySelectorAll('div[dir="auto"], span[dir="auto"]');
                let maxLen = 0;
                let bestText = '';
                for (let cand of candidates) {
                    if (cand.closest('div[role="article"]')) continue;
                    const cloned = cand.cloneNode(true);
                    const buttons = cloned.querySelectorAll('[role="button"]');
                    buttons.forEach(b => {
                        const bText = b.innerText ? b.innerText.trim() : '';
                        if (bText === '查看更多' || bText === 'See more') {
                            b.remove();
                        }
                    });
                    const t = cloned.innerText ? cloned.innerText.trim() : '';
                    if (t.length > maxLen && !t.includes('的貼文') && !t.includes('公開留言') && !t.includes('發佈留言') && (!author || !t.includes(author))) {
                        maxLen = t.length;
                        bestText = t;
                    }
                }
                if (maxLen > 20) {
                    postText = bestText;
                }
            }
        }


        return { author, postText };
    }


    // 14. 核心解析管線整合 (Dual-Mode Tree Builder 樹狀留言雙模建構演算法)
    function parseFacebookPost() {
        const container = detectModalRoot();
        const postInfo = extractPost(container);


        const allArticles = Array.from(container.querySelectorAll('div[role="article"]'));
        const rawCapturedCount = allArticles.length;


        // 檢驗是否存在巢狀 article
        let hasNestedArticles = false;
        for (let art of allArticles) {
            if (art.parentElement && art.parentElement.closest('div[role="article"]')) {
                hasNestedArticles = true;
                break;
            }
        }


        const seenKeys = new Set();
        let parsedTree = [];


        if (hasNestedArticles) {
            // 模式 1：傳統 DOM 巢狀結構 (DFS 樹狀解析)
            const topLevelArticles = [];
            allArticles.forEach((art) => {
                const ariaLabel = art.getAttribute('aria-label') || '';
                if (!ariaLabel.includes('的留言') && !ariaLabel.includes('的回覆')) return;


                const parentArticle = art.parentElement ? art.parentElement.closest('div[role="article"]') : null;
                if (!parentArticle) {
                    topLevelArticles.push(art);
                }
            });


            parsedTree = topLevelArticles
                .map(art => parseCommentNode(art, seenKeys, '', ''))
                .filter(item => item !== null && (item.text || item.children.length > 0));
        } else {
            // 模式 2：平級 Sibling 結構 (Aria 特徵狀態機還原樹狀階層)
            let lastTopLevel = null;


            for (let art of allArticles) {
                const ariaLabel = art.getAttribute('aria-label') || '';
                if (!ariaLabel.includes('留言') && !ariaLabel.includes('回覆')) continue;


                let commentId = '';
                const linkWithId = art.querySelector('a[href*="comment_id="]');
                if (linkWithId) {
                    const m = linkWithId.getAttribute('href').match(/comment_id=([^&]+)/);
                    if (m && m[1]) commentId = m[1];
                }


                if (!art._nodeUid) {
                    art._nodeUid = ++globalNodeSeq;
                }
                const dedupeKey = commentId ? `cid_${commentId}` : `seq_${art._nodeUid}`;
                if (seenKeys.has(dedupeKey)) continue;
                seenKeys.add(dedupeKey);


                let author = '';
                const authorLinks = art.querySelectorAll('a[role="link"] span[dir="auto"]');
                for (let al of authorLinks) {
                    if (al.closest('div[role="article"]') === art) {
                        const txt = al.innerText ? al.innerText.trim() : '';
                        if (txt && !txt.match(/^(讚|回覆|分享|已編輯|頂級粉絲|來自作者|追蹤|檢舉|剛剛|昨天|\d+\s*(秒|分鐘|小時|天|週|年)(?:\s*前)?)$/)) {
                            author = txt;
                            break;
                        }
                    }
                }


                let isReply = false;
                let replyTargetAuthor = '';
                const replyAriaMatch = ariaLabel.match(/^(.*?)\s*回覆\s*(.*?)\s*的留言/);
                if (replyAriaMatch) {
                    isReply = true;
                    if (!author) author = replyAriaMatch[1].trim();
                    replyTargetAuthor = replyAriaMatch[2].trim();
                } else {
                    const mainAriaMatch = ariaLabel.match(/^(.*?)\s*的(?:留言|回覆)/);
                    if (mainAriaMatch && !author) {
                        author = mainAriaMatch[1].trim();
                    }
                }


                let commentText = '';
                const textCandidates = art.querySelectorAll('span[lang] div[dir="auto"], div[dir="auto"][style*="text-align: start"], .xjkvuk6.x1iorvi4, span[lang], div[dir="auto"]');
                for (let el of textCandidates) {
                    if (el.closest('div[role="article"]') !== art) continue;
                    const txt = el.innerText ? el.innerText.trim() : '';
                    if (txt && !txt.match(/^(讚|回覆|分享|\d+\s*(秒|分鐘|小時|天|週|年)|已編輯|頂級粉絲|來自作者|追蹤|檢舉)$/)) {
                        commentText = txt;
                        break;
                    }
                }
                if (!commentText) {
                    commentText = '[純貼圖/表情/無文字]';
                }
                commentText = commentText.replace(/\n/g, ' ').trim();


                let likes = '0';
                const likeCandidate = art.querySelector('[aria-label*="個心情"], [aria-label*="个心情"], [aria-label*="reaction"], [aria-label*="likes"], [aria-label*="like"]');
                if (likeCandidate && likeCandidate.closest('div[role="article"]') === art) {
                    const rawLikes = likeCandidate.innerText ? likeCandidate.innerText.trim() : '';
                    if (rawLikes) likes = rawLikes;
                }


                const commentItem = {
                    author: author,
                    text: commentText,
                    likes: likes,
                    commentId: commentId,
                    targetParentAuthor: replyTargetAuthor,
                    children: []
                };


                if (isReply && lastTopLevel) {
                    lastTopLevel.children.push(commentItem);
                } else {
                    lastTopLevel = commentItem;
                    parsedTree.push(commentItem);
                }
            }
        }


        let formattedLines = [];
        let totalCommentsCount = 0;
        const flatCommentsList = [];


        function renderTree(items, prefixNum, depth) {
            items.forEach((item, idx) => {
                const currentNum = prefixNum ? `${prefixNum}-${idx + 1}` : `${idx + 1}`;
                const indent = depth > 0 ? '   '.repeat(depth - 1) + '└─ ' : '';


                if (item.text) {
                    totalCommentsCount++;
                    flatCommentsList.push({
                        index: totalCommentsCount,
                        author: item.author || '匿名用戶',
                        content: item.text,
                        likes: item.likes || '0'
                    });
                    let authorStr = item.author ? `${item.author}：` : '';
                    let likeStr = (item.likes && item.likes !== '0') ? ` (👍 ${item.likes})` : '';
                    let line = `${indent}${currentNum}. ${authorStr}${item.text}${likeStr}`;
                    formattedLines.push(line);
                }


                if (item.children && item.children.length > 0) {
                    renderTree(item.children, currentNum, depth + 1);
                }
            });
        }


        renderTree(parsedTree, '', 0);


        const structuredPayload = {
            post: postInfo.postText || '',
            uniqueCommentsCount: totalCommentsCount,
            rawCapturedCount: rawCapturedCount,
            comments: flatCommentsList
        };


        return {
            author: postInfo.author,
            postText: postInfo.postText,
            commentsText: formattedLines.join('\n'),
            topLevelCount: parsedTree.length,
            totalCommentsCount: totalCommentsCount,
            rawCapturedCount: rawCapturedCount,
            structuredPayload: structuredPayload
        };
    }


    // 15. Clipboard 複製鏈 (非同步連鎖規範)
    async function copyToClipboard(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try {
                await navigator.clipboard.writeText(text);
                showToast('📋 擷取成功！已複製樹狀留言至剪貼簿');
                return;
            } catch (err) {
                console.warn('navigator.clipboard 失敗，降級調用 fallbackCopy：', err);
            }
        }
        fallbackCopy(text);
    }


    // 16. 備用降級複製
    function fallbackCopy(text) {
        const ta = createEl('textarea', {}, { position: 'fixed', opacity: '0' });
        ta.value = text;
        safeAppend(document.body, ta);
        ta.select();
        try {
            const successful = document.execCommand('copy');
            if (!successful) throw new Error('execCommand returned false');
            showToast('📋 擷取成功！已複製樹狀留言至剪貼簿 (備用)');
        } catch (err) {
            showToast('❌ 複製失敗，資料已輸出於主控台');
            console.log("== 擷取純文字貼文內容 ==\n", text);
        }
        safeRemove(ta);
    }


    // 17. 構建並控制主 UI 介面
    const root = createEl('div', { id: 'fb-extractor-root' });
    const trigger = createEl('button', { id: 'fb-extractor-trigger', title: '展開/收納 AI 擷取面板' });


    const fbSvg = `
        <svg viewBox="0 0 24 24" width="26" height="26" fill="#6A1B9A">
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
        </svg>
    `;
    trigger.innerHTML = fbSvg;


    const panel = createEl('div', { id: 'fb-extractor-panel' });


    let mgrMaterialCheckboxRef = null;


    const pTitle = createEl('div', { className: 'fb-ui-title' });
    const pTitleText = createEl('span', { textContent: '💡 AI 貼文擷取' }, { whiteSpace: 'nowrap', flexShrink: '0' });


    const materialLabel = createEl('label', {
        className: 'fb-ui-material-label',
        title: '勾選後於擷取內容首尾加上第三方素材定界標籤與結尾留空'
    });
    const materialCheckbox = createEl('input', { type: 'checkbox' });
    materialCheckbox.checked = wrapMaterialTag;
    const materialText = createEl('span', { textContent: '素材' });
    safeAppend(materialLabel, materialCheckbox);
    safeAppend(materialLabel, materialText);


    materialCheckbox.onchange = () => {
        wrapMaterialTag = Boolean(materialCheckbox.checked);
        GM_setValue('fb_wrap_material_tag', wrapMaterialTag);
        if (mgrMaterialCheckboxRef) {
            mgrMaterialCheckboxRef.checked = wrapMaterialTag;
        }
    };


    const pGear = createEl('button', { className: 'fb-ui-gear-btn', textContent: '⚙️', title: '開啟 AI 提示詞管理器' });
    pGear.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        openPromptManager();
    };


    const pClose = createEl('button', { className: 'fb-ui-close', textContent: '×' });
    safeAppend(pTitle, pTitleText);
    safeAppend(pTitle, materialLabel);
    safeAppend(pTitle, pGear);
    safeAppend(pTitle, pClose);
    safeAppend(panel, pTitle);


    const dropdownLabel = createEl('label', { className: 'fb-ui-label', textContent: '選擇對話提示詞 (Prompt)：' });
    safeAppend(panel, dropdownLabel);


    const select = createEl('select', { className: 'fb-ui-select' });
    function updateDropdown() {
        select.textContent = '';
        prompts.forEach((p, idx) => {
            const opt = createEl('option', { value: idx, textContent: p.title });
            if (idx === parseInt(selectedPromptIdx)) opt.selected = true;
            safeAppend(select, opt);
        });
    }
    updateDropdown();
    safeAppend(panel, select);


    const editToggle = createEl('span', { className: 'fb-ui-edit-toggle', textContent: '✏️ 編輯提示詞模板' });
    safeAppend(panel, editToggle);


    const editBox = createEl('div', { className: 'fb-ui-edit-box' });
    const textarea = createEl('textarea', { className: 'fb-ui-textarea', rows: 4 });
    const saveBtn = createEl('button', { className: 'fb-ui-mini-btn', textContent: '儲存 💾' });
    safeAppend(editBox, textarea);
    safeAppend(editBox, saveBtn);
    safeAppend(panel, editBox);


    if (prompts[selectedPromptIdx]) {
        textarea.value = prompts[selectedPromptIdx].prompt;
    }


    select.onchange = (e) => {
        selectedPromptIdx = parseInt(e.target.value);
        GM_setValue('fb_selected_prompt_idx', selectedPromptIdx);
        if (prompts[selectedPromptIdx]) {
            textarea.value = prompts[selectedPromptIdx].prompt;
        }
    };


    editToggle.onclick = () => {
        const isVisible = editBox.style.display === 'flex';
        editBox.style.display = isVisible ? 'none' : 'flex';
        editToggle.textContent = isVisible ? '✏️ 編輯提示詞模板' : '收起編輯框 ↩';
    };


    saveBtn.onclick = () => {
        const updatedPrompt = textarea.value.trim();
        if (!updatedPrompt) {
            showToast('⚠️ 提示詞不可為空');
            return;
        }
        if (!prompts[selectedPromptIdx]) {
            showToast('⚠️ 查無有效範本，請重新選擇');
            return;
        }
        prompts[selectedPromptIdx].prompt = updatedPrompt;
        GM_setValue('fb_ai_prompts', prompts);
        showToast('💾 範本內容已更新儲存！');
        editBox.style.display = 'none';
        editToggle.textContent = '✏️ 編輯提示詞模板';
    };


    const extractBtn = createEl('button', { id: 'fb-extract-btn', textContent: '📋 擷取貼文與留言' });
    safeAppend(panel, extractBtn);


    extractBtn.onclick = async () => {
        extractBtn.disabled = true;
        extractBtn.classList.add('is-loading');


        try {
            const data = parseFacebookPost();
            const currentPromptObj = prompts[selectedPromptIdx];
            const selectedPrompt = currentPromptObj ? currentPromptObj.prompt : '';


            if (!data.postText && data.totalCommentsCount > 0) {
                showToast('未能擷取到貼文主文，僅載入留言。');
            } else if (data.postText && data.totalCommentsCount === 0) {
                showToast('貼文已擷取，無可視留言。');
            }


            let baseOutput = `【系統與對話引導指令 / AI Prompt】\n${selectedPrompt}\n\n`;
            baseOutput += `======================================\n`;
            baseOutput += `【說明：此段文字包含一篇 FB 貼文以及其下的樹狀階層留言回文（包含多層級子回覆）。
標記 (1., └─ 1-1., └─ 1-1-1.) 代表不同階層之獨立網友留言（留言者的用戶名已附隨於前）。
請將第一部分的「貼文主旨」與第二部分的「網友回文群眾」區分開來進行對話與分析，不要混淆。】\n`;
            baseOutput += `======================================\n\n`;
            baseOutput += `【第一部分：Facebook 貼文主體】\n`;
            baseOutput += `發文作者: ${data.author}\n`;
            baseOutput += `貼文內文:\n${data.postText || '(未擷取到文字主文)'}\n\n`;
            baseOutput += `(提示：若需要附上圖片，圖片會由用戶在後續用附件方式添加提供。)\n\n`;
            baseOutput += `【第二部分：網友回文列表】(共 ${data.topLevelCount} 則主留言，去重後可視留言共 ${data.totalCommentsCount} 則，原始節點共 ${data.rawCapturedCount} 個)\n`;
            if (data.commentsText) {
                baseOutput += data.commentsText;
            } else {
                baseOutput += `(當前畫面上未載入或無留言。若要擷取更多，請先展開留言。)\n`;
            }
            baseOutput += `\n======================================\n`;


            let output = baseOutput;
            if (wrapMaterialTag) {
                const trailingNewlinesStr = materialTrailingNewlines === 2 ? '\r\n\r\n' : (materialTrailingNewlines === 1 ? '\r\n' : '');
                output = `${materialStartTag}\n\n${baseOutput}\n${materialEndTag}${trailingNewlinesStr}`;
            }


            await copyToClipboard(output);
        } catch (err) {
            console.error('擷取過程發生異常：', err);
            showToast('❌ 擷取失敗，詳情請參閱主控台');
        } finally {
            extractBtn.disabled = false;
            extractBtn.classList.remove('is-loading');
        }
    };


    // 18. 提示詞範本管理器 Modal UI (v2.9.1: 標題明確標示版號 v2.9.1，新增第三方素材邊界自訂分區)
    function openPromptManager() {
        let overlay = document.getElementById('fb-prompt-mgr-overlay');
        if (!overlay) {
            overlay = createEl('div', { id: 'fb-prompt-mgr-overlay' });
            const modal = createEl('div', { id: 'fb-prompt-mgr-modal' });


            const header = createEl('div', { className: 'fb-mgr-header' });
            const hTitle = createEl('span', { textContent: '⚙️ AI 提示詞範本管理器 (v2.9.1)' });
            const hClose = createEl('button', { className: 'fb-mgr-close', textContent: '×' });
            hClose.onclick = () => { overlay.style.display = 'none'; };
            safeAppend(header, hTitle);
            safeAppend(header, hClose);
            safeAppend(modal, header);


            const body = createEl('div', { className: 'fb-mgr-body' });


            const syncSec = createEl('div', { className: 'fb-mgr-section' });
            const syncTitle = createEl('div', { className: 'fb-mgr-section-title', textContent: '☁️ 試算表 CSV 同步' });
            const syncLink = createEl('a', {
                href: promptSheetUrl,
                target: '_blank',
                textContent: '🔗 試算表編輯 ↗'
            }, { color: '#8ab4f8', fontSize: '11px', textDecoration: 'none', fontWeight: 'normal' });
            safeAppend(syncTitle, syncLink);


            const sheetInput = createEl('input', {
                type: 'text',
                className: 'fb-mgr-input',
                placeholder: '請貼上個人 Google 試算表共用連結',
                value: promptSheetUrl
            });
            sheetInput.onchange = (e) => {
                promptSheetUrl = e.target.value.trim();
                syncLink.href = promptSheetUrl;
                GM_setValue('fb_prompt_sheet_url', promptSheetUrl);
            };


            const syncBtns = createEl('div', { className: 'fb-mgr-btn-group' });
            const btnOverwrite = createEl('button', { className: 'fb-mgr-btn-primary', textContent: '🔄 雲端覆蓋' }, { background: '#34a853' });
            const btnAppend = createEl('button', { className: 'fb-mgr-btn-secondary', textContent: '➕ 雲端追加' });


            btnOverwrite.onclick = () => syncFromSheets(false);
            btnAppend.onclick = () => syncFromSheets(true);


            safeAppend(syncBtns, btnOverwrite);
            safeAppend(syncBtns, btnAppend);
            safeAppend(syncSec, syncTitle);
            safeAppend(syncSec, sheetInput);
            safeAppend(syncSec, syncBtns);
            safeAppend(body, syncSec);


            // 第三方素材邊界設定區
            const materialSec = createEl('div', { className: 'fb-mgr-section' });
            const materialTitleRow = createEl('div', { className: 'fb-mgr-section-title' });
            const materialTitleSpan = createEl('span', { textContent: '🏷️ 第三方素材邊界自訂' });
            const btnMaterialReset = createEl('button', {
                type: 'button',
                textContent: '↺ 恢復預設'
            }, {
                background: 'none',
                border: 'none',
                color: '#8ab4f8',
                fontSize: '11px',
                cursor: 'pointer',
                padding: '0',
                fontWeight: 'normal'
            });
            safeAppend(materialTitleRow, materialTitleSpan);
            safeAppend(materialTitleRow, btnMaterialReset);


            const mgrMaterialLabel = createEl('label', {}, {
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '12px',
                color: '#E4E6EB',
                marginBottom: '8px',
                cursor: 'pointer'
            });
            const mgrMaterialCheckbox = createEl('input', { type: 'checkbox' }, {
                margin: '0',
                cursor: 'pointer',
                accentColor: '#8AB4F8'
            });
            const mgrMaterialLabelText = createEl('span', { textContent: '啟用第三方素材邊界標記' });
            safeAppend(mgrMaterialLabel, mgrMaterialCheckbox);
            safeAppend(mgrMaterialLabel, mgrMaterialLabelText);
            mgrMaterialCheckboxRef = mgrMaterialCheckbox;


            const startTagLabel = createEl('label', { className: 'fb-ui-label', textContent: '開始標籤：' });
            const startTagInput = createEl('input', { type: 'text', className: 'fb-mgr-input' }, { marginBottom: '8px' });


            const endTagLabel = createEl('label', { className: 'fb-ui-label', textContent: '結束標籤：' });
            const endTagInput = createEl('input', { type: 'text', className: 'fb-mgr-input' }, { marginBottom: '8px' });


            const trailingLabel = createEl('label', { className: 'fb-ui-label', textContent: '結尾預留空行數：' });
            const trailingSelect = createEl('select', { className: 'fb-ui-select' });
            const optTrail2 = createEl('option', { value: '2', textContent: '留空 2 行 (\\r\\n\\r\\n) [預設]' });
            const optTrail1 = createEl('option', { value: '1', textContent: '留空 1 行 (\\r\\n)' });
            const optTrail0 = createEl('option', { value: '0', textContent: '不留空' });
            safeAppend(trailingSelect, optTrail2);
            safeAppend(trailingSelect, optTrail1);
            safeAppend(trailingSelect, optTrail0);


            mgrMaterialCheckbox.onchange = () => {
                wrapMaterialTag = Boolean(mgrMaterialCheckbox.checked);
                GM_setValue('fb_wrap_material_tag', wrapMaterialTag);
                materialCheckbox.checked = wrapMaterialTag;
            };


            startTagInput.onchange = () => {
                const val = startTagInput.value.trim();
                if (!val) {
                    materialStartTag = DEFAULT_MATERIAL_START_TAG;
                    startTagInput.value = materialStartTag;
                    GM_setValue('fb_material_start_tag', materialStartTag);
                    showToast('⚠️ 標籤不可為空，已恢復預設值');
                } else {
                    materialStartTag = val;
                    startTagInput.value = materialStartTag;
                    GM_setValue('fb_material_start_tag', materialStartTag);
                    showToast('💾 素材邊界標籤已儲存');
                }
            };


            endTagInput.onchange = () => {
                const val = endTagInput.value.trim();
                if (!val) {
                    materialEndTag = DEFAULT_MATERIAL_END_TAG;
                    endTagInput.value = materialEndTag;
                    GM_setValue('fb_material_end_tag', materialEndTag);
                    showToast('⚠️ 標籤不可為空，已恢復預設值');
                } else {
                    materialEndTag = val;
                    endTagInput.value = materialEndTag;
                    GM_setValue('fb_material_end_tag', materialEndTag);
                    showToast('💾 素材邊界標籤已儲存');
                }
            };


            trailingSelect.onchange = () => {
                let parsed = parseInt(trailingSelect.value, 10);
                if (!Number.isInteger(parsed) || parsed < 0 || parsed > 2) {
                    parsed = 2;
                }
                materialTrailingNewlines = parsed;
                trailingSelect.value = String(materialTrailingNewlines);
                GM_setValue('fb_material_trailing_newlines', materialTrailingNewlines);
            };


            btnMaterialReset.onclick = () => {
                wrapMaterialTag = true;
                materialStartTag = DEFAULT_MATERIAL_START_TAG;
                materialEndTag = DEFAULT_MATERIAL_END_TAG;
                materialTrailingNewlines = 2;


                GM_setValue('fb_wrap_material_tag', wrapMaterialTag);
                GM_setValue('fb_material_start_tag', materialStartTag);
                GM_setValue('fb_material_end_tag', materialEndTag);
                GM_setValue('fb_material_trailing_newlines', materialTrailingNewlines);


                mgrMaterialCheckbox.checked = wrapMaterialTag;
                startTagInput.value = materialStartTag;
                endTagInput.value = materialEndTag;
                trailingSelect.value = String(materialTrailingNewlines);
                materialCheckbox.checked = wrapMaterialTag;


                showToast('↺ 素材邊界設定已恢復預設值');
            };


            safeAppend(materialSec, materialTitleRow);
            safeAppend(materialSec, mgrMaterialLabel);
            safeAppend(materialSec, startTagLabel);
            safeAppend(materialSec, startTagInput);
            safeAppend(materialSec, endTagLabel);
            safeAppend(materialSec, endTagInput);
            safeAppend(materialSec, trailingLabel);
            safeAppend(materialSec, trailingSelect);
            safeAppend(body, materialSec);


            const listSec = createEl('div', { className: 'fb-mgr-section' });
            const listTitle = createEl('div', { className: 'fb-mgr-section-title', textContent: '📋 目前範本列表' });
            const listContainer = createEl('div', { className: 'fb-mgr-list' });
            safeAppend(listSec, listTitle);
            safeAppend(listSec, listContainer);
            safeAppend(body, listSec);


            const formSec = createEl('div', { className: 'fb-mgr-section' });
            const formTitle = createEl('div', { className: 'fb-mgr-section-title', textContent: '✏️ 新增 / 編輯自訂範本' });
            const inputTitle = createEl('input', { type: 'text', className: 'fb-mgr-input', placeholder: '自訂範本名稱 (例如: 社群小編分析)' }, { marginBottom: '8px' });
            const inputPrompt = createEl('textarea', { className: 'fb-mgr-textarea', rows: 3, placeholder: '自訂提示詞內容...' }, { marginBottom: '8px' });


            const formBtns = createEl('div', { className: 'fb-mgr-btn-group' });
            const btnSubmit = createEl('button', { className: 'fb-mgr-btn-primary', textContent: '新增範本' });
            let editingIdx = -1;


            btnSubmit.onclick = () => {
                const titleVal = inputTitle.value.trim();
                const promptVal = inputPrompt.value.trim();
                if (!titleVal || !promptVal) {
                    alert('請輸入完整的範本名稱與提示詞內容！');
                    return;
                }
                if (editingIdx >= 0 && editingIdx < prompts.length) {
                    prompts[editingIdx] = { title: titleVal, prompt: promptVal };
                } else {
                    prompts.push({ title: titleVal, prompt: promptVal });
                }
                editingIdx = -1;
                btnSubmit.textContent = '新增範本';
                inputTitle.value = '';
                inputPrompt.value = '';
                savePrompts();
                renderList();
            };


            safeAppend(formBtns, btnSubmit);
            safeAppend(formSec, formTitle);
            safeAppend(formSec, inputTitle);
            safeAppend(formSec, inputPrompt);
            safeAppend(formSec, formBtns);
            safeAppend(body, formSec);


            safeAppend(modal, body);


            const footer = createEl('div', { className: 'fb-mgr-footer' });
            const btnFinish = createEl('button', { className: 'fb-mgr-btn-primary', textContent: '完成並關閉' }, { width: '100px' });
            btnFinish.onclick = () => { overlay.style.display = 'none'; };
            safeAppend(footer, btnFinish);
            safeAppend(modal, footer);


            safeAppend(overlay, modal);
            safeAppend(document.body, overlay);


            function savePrompts() {
                GM_setValue('fb_ai_prompts', prompts);
                updateDropdown();
                if (selectedPromptIdx >= prompts.length) {
                    selectedPromptIdx = Math.max(0, prompts.length - 1);
                    GM_setValue('fb_selected_prompt_idx', selectedPromptIdx);
                }
                select.value = selectedPromptIdx;
                textarea.value = prompts[selectedPromptIdx] ? prompts[selectedPromptIdx].prompt : '';
            }


            function renderList() {
                listContainer.textContent = '';
                if (prompts.length === 0) {
                    const empty = createEl('div', { textContent: '目前尚無範本，可由試算表同步或手動新增' }, { color: '#9aa0a6', textAlign: 'center', padding: '12px', fontSize: '12px' });
                    safeAppend(listContainer, empty);
                    return;
                }
                prompts.forEach((p, index) => {
                    const item = createEl('div', { className: 'fb-mgr-item' });
                    const nameSpan = createEl('span', { textContent: `${index + 1}. ${p.title}` }, { fontWeight: 'bold' });
                    safeAppend(item, nameSpan);


                    const btns = createEl('div', {}, { display: 'flex', gap: '4px' });


                    const up = createEl('button', { textContent: '▲' }, { background: 'none', border: 'none', color: '#8ab4f8', cursor: 'pointer', fontSize: '11px' });
                    up.disabled = index === 0;
                    up.onclick = () => {
                        const temp = prompts[index];
                        prompts[index] = prompts[index - 1];
                        prompts[index - 1] = temp;
                        savePrompts();
                        renderList();
                    };


                    const dn = createEl('button', { textContent: '▼' }, { background: 'none', border: 'none', color: '#8ab4f8', cursor: 'pointer', fontSize: '11px' });
                    dn.disabled = index === prompts.length - 1;
                    dn.onclick = () => {
                        const temp = prompts[index];
                        prompts[index] = prompts[index + 1];
                        prompts[index + 1] = temp;
                        savePrompts();
                        renderList();
                    };


                    const editBtn = createEl('button', { textContent: '修改' }, { background: '#3c4043', border: 'none', color: '#8ab4f8', fontSize: '11px', padding: '2px 4px', borderRadius: '3px', cursor: 'pointer' });
                    editBtn.onclick = () => {
                        editingIdx = index;
                        inputTitle.value = p.title;
                        inputPrompt.value = p.prompt;
                        btnSubmit.textContent = '更新此範本';
                    };


                    const delBtn = createEl('button', { textContent: '刪' }, { background: '#c5221f', border: 'none', color: '#fff', fontSize: '11px', padding: '2px 4px', borderRadius: '3px', cursor: 'pointer' });
                    delBtn.onclick = () => {
                        if (confirm(`確定要刪除「${p.title}」範本嗎？`)) {
                            prompts.splice(index, 1);
                            if (editingIdx === index) {
                                editingIdx = -1;
                                inputTitle.value = '';
                                inputPrompt.value = '';
                                btnSubmit.textContent = '新增範本';
                            } else if (editingIdx > index) {
                                editingIdx = editingIdx - 1;
                            }
                            savePrompts();
                            renderList();
                        }
                    };


                    safeAppend(btns, up);
                    safeAppend(btns, dn);
                    safeAppend(btns, editBtn);
                    safeAppend(btns, delBtn);
                    safeAppend(item, btns);


                    safeAppend(listContainer, item);
                });
            }


            async function syncFromSheets(isAppend = false) {
                try {
                    const targetUrl = getGoogleSheetsCsvUrl(promptSheetUrl);
                    if (!targetUrl) throw new Error('試算表網址解析失敗！請確認網址。');
                    showToast('正在從雲端抓取 CSV 配置...');
                    const text = await fetchCloudData(targetUrl);
                    if (isHtmlResponse(text)) {
                        showToast('抓取失敗：此試算表可能未開啟公開檢視。');
                        alert('⚠️ 雲端同步失敗！\n此試算表未開啟公開共享權限。請在 Google 試算表中確認已點選「共用」，並設為「知道連結的任何人均可檢視」。');
                        return;
                    }
                    const fetched = parseCSV(text);
                    if (!fetched || fetched.length === 0) throw new Error('未能抓取到任何合法的提示詞範本資料（必須有名稱、內容兩欄）');


                    if (isAppend) {
                        prompts = [...prompts, ...fetched];
                        showToast(`追加成功：已匯入 ${fetched.length} 組範本！`);
                    } else {
                        if (confirm(`您確定要用雲端的 ${fetched.length} 組範本「完全覆蓋」目前現有的範本嗎？`)) {
                            prompts = fetched;
                            editingIdx = -1;
                            inputTitle.value = '';
                            inputPrompt.value = '';
                            btnSubmit.textContent = '新增範本';
                            showToast(`覆蓋成功：已匯入 ${fetched.length} 組範本！`);
                        } else {
                            return;
                        }
                    }
                    savePrompts();
                    renderList();
                } catch (err) {
                    console.error(err);
                    alert(`❌ 同步失敗：\n${err.message}\n\n請確認您的 Google 試算表連結正確。`);
                }
            }


            overlay.renderList = renderList;
            overlay.syncMaterialUI = () => {
                mgrMaterialCheckbox.checked = wrapMaterialTag;
                startTagInput.value = materialStartTag;
                endTagInput.value = materialEndTag;
                trailingSelect.value = String(materialTrailingNewlines);
            };
        }


        overlay.style.display = 'flex';
        overlay.renderList();
        overlay.syncMaterialUI();
    }


    // 19. 組裝與添加
    safeAppend(root, trigger);
    safeAppend(root, panel);
    safeAppend(document.body, root);


    // 面板開啟/收納
    function togglePanel() {
        isPanelOpen = !isPanelOpen;
        GM_setValue('fb_panel_open', isPanelOpen);
        panel.style.display = isPanelOpen ? 'flex' : 'none';
    }


    pClose.onclick = () => {
        togglePanel();
    };


    if (isPanelOpen) {
        panel.style.display = 'flex';
    }


    // 20. 智慧邊界磁吸 Y 軸 & X 軸側邊定位
    function updatePanelOrientation(side) {
        if (side === 'left') {
            root.style.left = '10px';
            root.style.right = 'auto';
            root.style.flexDirection = 'row';
        } else {
            root.style.left = 'auto';
            root.style.right = '10px';
            root.style.flexDirection = 'row-reverse';
        }
    }


    // 初始化位置
    root.style.top = posConfig.top + 'px';
    updatePanelOrientation(posConfig.side);


    // 拖曳處理
    let isDragging = false;
    let startY, startX, startTop, startLeft;
    const dragThreshold = 5;


    trigger.addEventListener('mousedown', dragStart);


    function dragStart(e) {
        isDragging = false;
        startX = e.clientX;
        startY = e.clientY;
        startTop = root.offsetTop;
        startLeft = root.offsetLeft;
        document.addEventListener('mousemove', dragging);
        document.addEventListener('mouseup', dragEnd);
    }


    function dragging(e) {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > dragThreshold || Math.abs(dy) > dragThreshold) {
            isDragging = true;
        }
        if (isDragging) {
            root.style.top = (startTop + dy) + 'px';
            root.style.left = (startLeft + dx) + 'px';
            root.style.right = 'auto';
        }
    }


    function dragEnd(e) {
        document.removeEventListener('mousemove', dragging);
        document.removeEventListener('mouseup', dragEnd);


        if (isDragging) {
            const screenWidth = window.innerWidth;
            let side = 'left';


            if (e.clientX < screenWidth / 2) {
                side = 'left';
            } else {
                side = 'right';
            }


            let finalTop = root.offsetTop;
            finalTop = Math.max(10, Math.min(finalTop, window.innerHeight - trigger.offsetHeight - 10));
            root.style.top = finalTop + 'px';


            updatePanelOrientation(side);
            GM_setValue('fb_extractor_pos', { top: finalTop, side: side });
        } else {
            togglePanel();
        }
    }


    window.addEventListener('resize', () => {
        let currentTop = root.offsetTop;
        currentTop = Math.max(10, Math.min(currentTop, window.innerHeight - trigger.offsetHeight - 10));
        root.style.top = currentTop + 'px';
    });


})();