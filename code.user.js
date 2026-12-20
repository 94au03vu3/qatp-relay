// ==UserScript==
// @name         Google AI Studio - 快速字串插入工具
// @namespace    http://tampermonkey.net/
// @version      3.0.6.1
// @description  整合本機短語與雲端長篇對照，支援 Google AI Studio、Perplexity、Grok、ChatGPT、MiniMax Agent/Code、Xiaomi MiMo、Dola AI、Kimi、Mistral、HuggingFace、智譜清言、通義千問、DeepSeek、Z.AI 多平台自適應、跨分頁並發防覆寫與即時水合、動態流動折行膠囊、膠囊配置與調色盤、雙向雲端同步與整機遷移。
// @author       Gwei & AI Studio UI Master
// @match        https://aistudio.google.com/*
// @match        https://console.mistral.ai/*
// @match        https://huggingface.co/chat/*
// @match        https://www.kimi.ai/*
// @match        https://kimi.moonshot.cn/*
// @match        https://www.kimi.com/*
// @match        https://bigmodel.cn/*
// @match        https://chat.qwen.ai/*
// @match        https://chat.deepseek.com/*
// @match        https://chat.z.ai/*
// @match        https://www.perplexity.ai/*
// @match        https://agent.minimax.io/*
// @match        https://code.minimax.io/*
// @match        https://chatgpt.com/*
// @match        https://mimo.mi.com/*
// @match        https://www.dola.com/*
// @match        https://dola.com/*
// @match        https://grok.com/*
// @match        https://*.grok.com/*
// @icon         https://www.google.com/s2/favicons?domain=aistudio.google.com
// @license      MIT
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @connect      docs.google.com
// @connect      googleusercontent.com
// @connect      *
// @run-at       document-idle
// @downloadURL  https://update.greasyfork.org/scripts/585024/Google%20AI%20Studio%20-%20%E5%BF%AB%E9%80%9F%E5%AD%97%E4%B8%B2%E6%8F%92%E5%85%A5%E5%B7%A5%E5%85%B7.user.js
// @updateURL    https://update.greasyfork.org/scripts/585024/Google%20AI%20Studio%20-%20%E5%BF%AB%E9%80%9F%E5%AD%97%E4%B8%B2%E6%8F%92%E5%85%A5%E5%B7%A5%E5%85%B7.meta.js
// ==/UserScript==


(function() {
    'use strict';


    // ⚠️ 防嵌套注入哨兵 (Top Window Defense)：嚴禁在宿主網站 iframe 內重複注入
    if (window.top !== window.self) {
        return;
    }


    // 全域站點識別常量
    const currentHost = window.location.hostname;


    // 卡片寬度常數定義 (雙端收斂)
    const MIN_CARD_WIDTH = 240;
    const MAX_CARD_WIDTH = 450;


    // 網址安全協定白名單校驗器 [BOUNDARY: SINGLE_LINE]
    const SAFE_HTTP_URL_RE = /^https?:\/\//i;
    const isSafeHttpUrl = (url) => typeof url === 'string' && SAFE_HTTP_URL_RE.test(url.trim());


    // Hex 色碼校驗與正規化正則 [BOUNDARY: SINGLE_LINE]
    const HEX_6_RE = /^(?:#)?([0-9a-fA-F]{6})$/;
    const HEX_3_RE = /^(?:#)?([0-9a-fA-F]{3})$/;


    const normalizeHexColor = (raw) => {
        if (typeof raw !== 'string') return null;
        const trimmed = raw.trim();
        const m6 = trimmed.match(HEX_6_RE);
        if (m6) {
            return `#${m6[1].toLowerCase()}`;
        }
        const m3 = trimmed.match(HEX_3_RE);
        if (m3) {
            const c = m3[1].toLowerCase();
            return `#${c[0]}${c[0]}${c[1]}${c[1]}${c[2]}${c[2]}`;
        }
        return null;
    };


    const getContrastTextColor = (hex) => {
        const norm = normalizeHexColor(hex);
        if (!norm) return '#ffffff';
        const r = parseInt(norm.slice(1, 3), 16);
        const g = parseInt(norm.slice(3, 5), 16);
        const b = parseInt(norm.slice(5, 7), 16);
        const y = (r * 299 + g * 587 + b * 114) / 1000;
        return y > 155 ? '#202124' : '#ffffff';
    };


    // 純物件型別過濾器 (排除 null、原始值與陣列)
    const isPlainObject = (item) => !!(item && typeof item === 'object' && !Array.isArray(item));


    // SPA 異步水合延遲防早產降級計數器 (以 Hostname 為鍵)
    const mountRetryMap = {};


    // 執行期降級自由懸浮旗標 (僅記於記憶體，不污染 sitePositions 持久字典)
    let runtimeFallbackFloatingHost = null;


    // 遠端水合通知管理面板之回呼掛鉤
    let onRemoteConfigHydrated = null;


    // 插入執行中互斥防重入鎖
    let isInserting = false;


    // AI Studio footer 左側動態外掛單節點觀察器
    let aisResizeObserver = null;
    let aisObservedEl = null;


    // 備份原生 DOM 方法，防範 Zone.js 攔截與 Firefox Xray 沙盒相容性問題 (嚴禁破壞)
    const nativeAppend = Node.prototype.appendChild;
    const nativeInsertBefore = Node.prototype.insertBefore;
    const nativeRemoveChild = Node.prototype.removeChild;


    const safeRemove = (el) => {
        if (el && el.parentNode) {
            try {
                nativeRemoveChild.call(el.parentNode, el);
            } catch (e) {
                el.remove();
            }
        }
    };


    // 目標輸入框後備選擇器通用可見性過濾器 (優先幾何矩形判斷，支援 position: fixed)
    const isVisibleInput = (el) => {
        if (!el || el.disabled) return false;
        if (typeof el.getClientRects === 'function') {
            const rects = el.getClientRects();
            if (rects && rects.length > 0 && rects[0].width > 0 && rects[0].height > 0) {
                return true;
            }
        }
        return el.offsetParent !== null;
    };


    // 產生隨機 ID，用於排序與綁定
    function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substring(2, 7);
    }


    try {
        // --- 預設組態架構 ---
        const DEFAULT_CONFIG = {
            position: 'footer', // 全域備用模式
            fontSize: 17,       // 預設字型大小調優為 17px (全域備用)
            siteModalFontSize: 20, // 大 UI 預設 20px
            sheetUrl: 'https://docs.google.com/spreadsheets/d/1GTZ0ZpDy9D39MHE-SikJhakCxYOlPUgEljrVJMzYe8c/edit?gid=0#gid=0',
            jsonSyncUrl: 'https://docs.google.com/document/d/13CIJYoLyYcBjjERUvOPVODFEd9XfUjXVcbcv3_EOA8A/edit?usp=drive_link',
            activeTrack: 'local', // 向下相容安全墊
            defaultTrack: 'local', // 開頁 / F5 預設起始軌道 ('local' | 'cloud')
            categoryDefaultTracks: {}, // 逐分類預設軌道字典 { [category]: 'local' | 'cloud' }
            showPrefix: true,     // 顯示選項前綴


            // 控制項設定
            showCategoryCount: false,     // 顯示分類膠囊數量統計
            miniBtnFontSize: 11,          // 小 UI 控制項/膠囊字型大小 (px，範圍 9 ~ 24，預設 11)
            siteMiniBtnFontSizes: {},     // 分站獨立小 UI 按鈕字型字典
            enableSelectLoop: true,       // 啟用選單滑鼠滾輪循環選取


            // 分類膠囊排列佈局模式 ('wrap': 多排流動折行 [預設推薦], 'scroll': 單排水平滑動)
            categoryLayoutMode: 'wrap',


            // 分類專屬高對比自訂色彩字典 { [category]: "#hex" }
            categoryColors: {},


            // 分站獨立自訂拉伸寬度記憶字典 (px，範圍 240 ~ 450)
            siteCardWidths: {},


            // 雙旗艦站點偏好預設左側導覽列 (已移除死鍵 'perplexity.ai')
            sitePositions: {
                'aistudio.google.com': 'sidebar',
                'www.perplexity.ai': 'sidebar'
            },


            // 收納與懸浮偏好
            collapseMode: 'orb',         // 發光小光球 (Orb)
            dockSide: 'left',            // 螢幕左壁
            globalCollapseSync: false,   // 全域跨站連動收納態
            autoCollapseOnInsert: false, // 點擊插入按鈕後自動收納
            globalIsCollapsed: false,    // 全域收納狀態


            // 分站獨立座標與收納狀態
            siteFloatingPositions: {},
            siteCollapsed: {},


            templates: [
                { id: "init-1", title: "已知無狀態(自動搜尋)", content: "**`[已知無狀態/上下文限制/請搜尋後回復]`**\n", category: "系統提示" },
                { id: "init-2", title: "繁體中文回答", content: "請一律使用台灣繁體中文（Traditional Chinese）回答，並使用台灣常用語彙。\n", category: "語言設定" }
            ],
            cloudTemplates: [
                {
                    title: "雲端同步與本機管理 UI 框架",
                    url: "https://drive.google.com/file/d/1_d-mYRx55ulAb9uPdAomIks9QPNSwLfk/view?usp=drive_link",
                    mode: "text",
                    category: "開發指令"
                },
                {
                    title: "側邊滑動抽屜 UI",
                    url: "https://drive.google.com/file/d/1Ngx2hVx4i6agXcr43sVvF8n5p5Ay6WKl/view?usp=drive_link",
                    mode: "text",
                    category: "前端範例"
                },
                {
                    title: "浮動按鈕UI指令",
                    url: "https://drive.google.com/file/d/1luuEy53fEI9EcjvppAzord9MWCk-RR-d/view?usp=drive_link",
                    mode: "url_context",
                    category: "系統提示"
                }
            ],
            customLinks: [
                { name: "共享版雲端交接檔", url: "" },
                { name: "個人備份配置 Doc", url: "" },
                { name: "專案參考文件", url: "" }
            ],
            siteOrders: {},
            siteFontSizes: {},
            siteModalFontSizes: {},
            siteInnerFontSizes: {}
        };


        // 預設組態初始化與救援選單優先註冊 (早於 GM_getValue 與 sanitizeConfig)
        let config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));


        if (typeof GM_registerMenuCommand !== 'undefined') {
            GM_registerMenuCommand("⚙️ 雙軌範本管理面板", () => openManager());
            GM_registerMenuCommand("⚙️ 📍 僅重置插字工具位置與寬度", () => resetUiPosition());
        }


        // 向後相容與安全補全 (深拷貝隔離防指針污染 + 損壞陣列元素過濾)
        function sanitizeConfig(loaded) {
            if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
                return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
            }


            if (!['footer', 'sidebar', 'floating'].includes(loaded.position)) loaded.position = 'footer';
            if (typeof loaded.fontSize !== 'number' || loaded.fontSize <= 0) loaded.fontSize = 17;
            if (typeof loaded.siteModalFontSize !== 'number' || loaded.siteModalFontSize <= 0) loaded.siteModalFontSize = 20;
            if (typeof loaded.sheetUrl !== 'string') loaded.sheetUrl = DEFAULT_CONFIG.sheetUrl;
            if (typeof loaded.jsonSyncUrl !== 'string') loaded.jsonSyncUrl = DEFAULT_CONFIG.jsonSyncUrl;
            if (!['local', 'cloud'].includes(loaded.activeTrack)) loaded.activeTrack = 'local';
            if (!['local', 'cloud'].includes(loaded.defaultTrack)) loaded.defaultTrack = 'local';


            if (!loaded.categoryDefaultTracks || typeof loaded.categoryDefaultTracks !== 'object' || Array.isArray(loaded.categoryDefaultTracks)) {
                loaded.categoryDefaultTracks = {};
            } else {
                const cleanedTracks = {};
                Object.keys(loaded.categoryDefaultTracks).forEach(k => {
                    const v = loaded.categoryDefaultTracks[k];
                    if (v === 'local' || v === 'cloud') {
                        cleanedTracks[k] = v;
                    }
                });
                loaded.categoryDefaultTracks = cleanedTracks;
            }


            if (typeof loaded.showPrefix !== 'boolean') loaded.showPrefix = true;


            if (typeof loaded.showCategoryCount !== 'boolean') loaded.showCategoryCount = false;
            if (typeof loaded.miniBtnFontSize !== 'number' || loaded.miniBtnFontSize < 9 || loaded.miniBtnFontSize > 24) {
                loaded.miniBtnFontSize = 11;
            }
            if (!loaded.siteMiniBtnFontSizes || typeof loaded.siteMiniBtnFontSizes !== 'object' || Array.isArray(loaded.siteMiniBtnFontSizes)) {
                loaded.siteMiniBtnFontSizes = {};
            }
            if (typeof loaded.enableSelectLoop !== 'boolean') loaded.enableSelectLoop = true;


            if (!['wrap', 'scroll'].includes(loaded.categoryLayoutMode)) {
                loaded.categoryLayoutMode = 'wrap';
            }


            if (!loaded.categoryColors || typeof loaded.categoryColors !== 'object' || Array.isArray(loaded.categoryColors)) {
                loaded.categoryColors = {};
            } else {
                const cleanedColors = {};
                Object.keys(loaded.categoryColors).forEach(k => {
                    const norm = normalizeHexColor(loaded.categoryColors[k]);
                    if (norm) {
                        cleanedColors[k] = norm;
                    }
                });
                loaded.categoryColors = cleanedColors;
            }


            if (!loaded.siteCardWidths || typeof loaded.siteCardWidths !== 'object' || Array.isArray(loaded.siteCardWidths)) {
                loaded.siteCardWidths = {};
            }


            if (!loaded.sitePositions || typeof loaded.sitePositions !== 'object' || Array.isArray(loaded.sitePositions)) {
                loaded.sitePositions = JSON.parse(JSON.stringify(DEFAULT_CONFIG.sitePositions));
            } else if ('perplexity.ai' in loaded.sitePositions) {
                delete loaded.sitePositions['perplexity.ai'];
            }


            if (!['orb', 'dock', 'disabled'].includes(loaded.collapseMode)) loaded.collapseMode = 'orb';
            if (!['left', 'right'].includes(loaded.dockSide)) loaded.dockSide = 'left';
            if (typeof loaded.globalCollapseSync !== 'boolean') loaded.globalCollapseSync = false;
            if (typeof loaded.autoCollapseOnInsert !== 'boolean') loaded.autoCollapseOnInsert = false;
            if (typeof loaded.globalIsCollapsed !== 'boolean') loaded.globalIsCollapsed = false;


            if (!loaded.siteFloatingPositions || typeof loaded.siteFloatingPositions !== 'object' || Array.isArray(loaded.siteFloatingPositions)) loaded.siteFloatingPositions = {};
            if (!loaded.siteCollapsed || typeof loaded.siteCollapsed !== 'object' || Array.isArray(loaded.siteCollapsed)) loaded.siteCollapsed = {};


            // 過濾非純物件並標準化陣列元素
            if (!Array.isArray(loaded.templates)) {
                loaded.templates = JSON.parse(JSON.stringify(DEFAULT_CONFIG.templates));
            } else {
                loaded.templates = loaded.templates.filter(isPlainObject);
            }
            loaded.templates.forEach(t => {
                if (!t.id) t.id = generateId();
                if (typeof t.title !== 'string') t.title = t.title != null ? String(t.title) : '';
                if (typeof t.content !== 'string') t.content = t.content != null ? String(t.content) : '';
                if (!t.category || typeof t.category !== 'string' || !t.category.trim()) t.category = '一般';
                else t.category = t.category.trim();
            });


            if (!Array.isArray(loaded.cloudTemplates)) {
                loaded.cloudTemplates = JSON.parse(JSON.stringify(DEFAULT_CONFIG.cloudTemplates));
            } else {
                loaded.cloudTemplates = loaded.cloudTemplates.filter(isPlainObject);
            }
            loaded.cloudTemplates.forEach(t => {
                if (typeof t.title !== 'string') t.title = t.title != null ? String(t.title) : '';
                if (typeof t.url !== 'string') t.url = t.url != null ? String(t.url) : '';
                if (!t.mode) t.mode = 'text';
                if (!t.category || typeof t.category !== 'string' || !t.category.trim()) t.category = '一般';
                else t.category = t.category.trim();
            });


            if (!Array.isArray(loaded.customLinks)) {
                loaded.customLinks = JSON.parse(JSON.stringify(DEFAULT_CONFIG.customLinks));
            } else {
                loaded.customLinks = loaded.customLinks.filter(isPlainObject).slice(0, 3);
                loaded.customLinks.forEach(l => {
                    if (typeof l.name !== 'string') l.name = l.name != null ? String(l.name) : '';
                    if (typeof l.url !== 'string') l.url = l.url != null ? String(l.url) : '';
                });
                while (loaded.customLinks.length < 3) {
                    loaded.customLinks.push({ name: `自訂連結 ${loaded.customLinks.length + 1}`, url: "" });
                }
            }


            if (!loaded.siteOrders || typeof loaded.siteOrders !== 'object' || Array.isArray(loaded.siteOrders)) loaded.siteOrders = {};
            if (!loaded.siteFontSizes || typeof loaded.siteFontSizes !== 'object' || Array.isArray(loaded.siteFontSizes)) loaded.siteFontSizes = {};
            if (!loaded.siteModalFontSizes || typeof loaded.siteModalFontSizes !== 'object' || Array.isArray(loaded.siteModalFontSizes)) loaded.siteModalFontSizes = {};
            if (!loaded.siteInnerFontSizes || typeof loaded.siteInnerFontSizes !== 'object' || Array.isArray(loaded.siteInnerFontSizes)) loaded.siteInnerFontSizes = {};


            return loaded;
        }


        // 局部 try-catch 包覆初始化讀取與校驗，防範損毀 Storage 阻斷腳本載入
        let rawInitialConfig = null;
        try {
            rawInitialConfig = GM_getValue('gas_quick_insert_config', null);
            config = sanitizeConfig(rawInitialConfig ? JSON.parse(JSON.stringify(rawInitialConfig)) : null);
        } catch (storageInitErr) {
            console.error('[GAS Quick Insert] 本機組態讀取或清洗異常，已安全回退預設組態:', storageInitErr);
            rawInitialConfig = null;
            config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
        }


        // --- 寫前讀取定點合併持久化核心引擎 (跨分頁防競態覆寫) ---
        function mutateAndPersistConfig(mutator) {
            let latestRaw = null;
            try {
                latestRaw = GM_getValue('gas_quick_insert_config', null);
            } catch (e) {
                latestRaw = null;
            }
            const base = latestRaw ? JSON.parse(JSON.stringify(latestRaw)) : JSON.parse(JSON.stringify(config));
            const latest = sanitizeConfig(base);
            mutator(latest);
            config = sanitizeConfig(latest);
            try {
                GM_setValue('gas_quick_insert_config', config);
            } catch (persistErr) {
                console.error('[GAS Quick Insert] 設定儲存失敗:', persistErr);
                showToast('設定儲存失敗，請檢查瀏覽器儲存空間。', 'error');
            }
        }


        function persistConfigPatch(patch) {
            if (!patch || typeof patch !== 'object') return;
            mutateAndPersistConfig((latest) => {
                Object.keys(patch).forEach(k => {
                    const val = patch[k];
                    latest[k] = (val && typeof val === 'object') ? JSON.parse(JSON.stringify(val)) : val;
                });
            });
        }


        function persistSiteDictPatch(dictKey, host, value, isDelete = false) {
            mutateAndPersistConfig((latest) => {
                if (!latest[dictKey] || typeof latest[dictKey] !== 'object' || Array.isArray(latest[dictKey])) {
                    latest[dictKey] = {};
                }
                if (isDelete) {
                    delete latest[dictKey][host];
                } else {
                    latest[dictKey][host] = (value && typeof value === 'object') ? JSON.parse(JSON.stringify(value)) : value;
                }
            });
        }


        // 收斂單次升級遷移守衛 (僅補齊未定義欄位與未設定之雙旗艦站點，嚴禁無條件強制覆蓋既有偏好)
        const v304SolidifyKey = 'gas_migrated_v304_solidify_sidebar';
        if (!GM_getValue(v304SolidifyKey, false)) {
            if (rawInitialConfig && typeof rawInitialConfig === 'object' && !Array.isArray(rawInitialConfig)) {
                let needsPatch = false;
                const rawSitePos = (rawInitialConfig.sitePositions && typeof rawInitialConfig.sitePositions === 'object') ? rawInitialConfig.sitePositions : {};
                if (rawSitePos['aistudio.google.com'] === undefined) {
                    config.sitePositions['aistudio.google.com'] = 'sidebar';
                    needsPatch = true;
                }
                if (rawSitePos['www.perplexity.ai'] === undefined) {
                    config.sitePositions['www.perplexity.ai'] = 'sidebar';
                    needsPatch = true;
                }
                if ('perplexity.ai' in rawSitePos) {
                    delete config.sitePositions['perplexity.ai'];
                    needsPatch = true;
                }
                const fillCheckKeys = [
                    'siteModalFontSize', 'showCategoryCount', 'showPrefix',
                    'autoCollapseOnInsert', 'globalCollapseSync', 'enableSelectLoop',
                    'collapseMode', 'dockSide', 'categoryLayoutMode', 'defaultTrack'
                ];
                fillCheckKeys.forEach(k => {
                    if (rawInitialConfig[k] === undefined) {
                        needsPatch = true;
                    }
                });
                if (needsPatch) {
                    mutateAndPersistConfig((latest) => {
                        if (!latest.sitePositions['aistudio.google.com']) latest.sitePositions['aistudio.google.com'] = 'sidebar';
                        if (!latest.sitePositions['www.perplexity.ai']) latest.sitePositions['www.perplexity.ai'] = 'sidebar';
                        delete latest.sitePositions['perplexity.ai'];
                    });
                }
            }
            GM_setValue(v304SolidifyKey, true);
        }


        // 解耦分站預設與使用者顯式選擇權 (雙旗艦預設 sidebar；新站及 Grok 預設 floating)
        function getEffectivePosition() {
            if (config.sitePositions && config.sitePositions[currentHost]) {
                return config.sitePositions[currentHost];
            }
            // 雙旗艦站點智慧預設：AI Studio 與 Perplexity 預設常駐側欄
            if (currentHost.includes('aistudio.google.com') || currentHost.includes('perplexity.ai')) {
                return 'sidebar';
            }
            // 純懸浮站點智慧預設：ChatGPT、Xiaomi MiMo、Dola AI、Grok 預設自由懸浮
            if (
                currentHost.includes('chatgpt.com') ||
                currentHost.includes('mimo.mi.com') ||
                currentHost.includes('dola.com') ||
                currentHost.includes('grok.com')
            ) {
                return 'floating';
            }
            if (config.position && config.position !== 'footer') {
                return config.position;
            }
            return config.position || 'footer';
        }


        // 判定當前是否處於有效自由懸浮態 (含降級懸浮)
        function isEffectivelyFloating() {
            return getEffectivePosition() === 'floating' || runtimeFallbackFloatingHost === currentHost;
        }


        // 執行階段純記憶體狀態：當前分類過濾（預設 '全部'）與分頁軌道生命週期
        let currentSelectedCategory = '全部';
        let sessionActiveTrack = (config.defaultTrack === 'cloud') ? 'cloud' : 'local';
        let hasManualTrackSwitch = false;


        // 判定當前是否為收納態 (納入降級懸浮態)
        function isCurrentCollapsed() {
            if (!isEffectivelyFloating()) return false;
            if (config.collapseMode === 'disabled') return false;
            if (config.globalCollapseSync) {
                return !!config.globalIsCollapsed;
            }
            return !!(config.siteCollapsed && config.siteCollapsed[currentHost]);
        }


        function setCurrentCollapsed(collapsed) {
            if (config.globalCollapseSync) {
                persistConfigPatch({ globalIsCollapsed: collapsed });
            } else {
                persistSiteDictPatch('siteCollapsed', currentHost, collapsed);
            }
            renderFloatingState();
        }


        // URL Hash 旗標自癒救援
        if (window.location.hash.includes('#gas-reset-pos')) {
            runtimeFallbackFloatingHost = null;
            mutateAndPersistConfig((latest) => {
                if (latest.siteFloatingPositions) delete latest.siteFloatingPositions[currentHost];
                if (latest.siteCollapsed) delete latest.siteCollapsed[currentHost];
                if (latest.siteCardWidths) delete latest.siteCardWidths[currentHost];
                if (!latest.sitePositions) latest.sitePositions = {};
                if (currentHost.includes('aistudio.google.com') || currentHost.includes('perplexity.ai')) {
                    latest.sitePositions[currentHost] = 'sidebar';
                } else {
                    delete latest.sitePositions[currentHost];
                }
                latest.globalIsCollapsed = false;
            });
            mountRetryMap[currentHost] = 0;
            try {
                history.replaceState(null, "", window.location.pathname + window.location.search);
            } catch (e) {}
            setTimeout(() => {
                alert('🎉 [快速字串插入工具] 已成功為此站點重置座標、寬度與位置！');
            }, 300);
        }


        // 字型取得
        function getSiteFontSize() {
            if (config.siteFontSizes && config.siteFontSizes[currentHost]) {
                return config.siteFontSizes[currentHost];
            }
            if (config.fontSize && typeof config.fontSize === 'number' && config.fontSize > 0) {
                return config.fontSize;
            }
            return 17;
        }


        function getMiniBtnFontSize() {
            if (config.siteMiniBtnFontSizes && config.siteMiniBtnFontSizes[currentHost]) {
                const val = parseInt(config.siteMiniBtnFontSizes[currentHost]);
                if (!isNaN(val) && val >= 9 && val <= 24) {
                    return val;
                }
            }
            if (config.miniBtnFontSize) {
                const val = parseInt(config.miniBtnFontSize);
                if (!isNaN(val) && val >= 9 && val <= 24) {
                    return val;
                }
            }
            return 11;
        }


        function getSiteModalFontSize() {
            if (config.siteModalFontSizes && config.siteModalFontSizes[currentHost]) {
                return config.siteModalFontSizes[currentHost];
            }
            if (config.siteModalFontSize && typeof config.siteModalFontSize === 'number' && config.siteModalFontSize > 0) {
                return config.siteModalFontSize;
            }
            return 20;
        }


        function getSiteInnerFontSize() {
            if (config.siteInnerFontSizes && config.siteInnerFontSizes[currentHost]) {
                return config.siteInnerFontSizes[currentHost];
            }
            return 11;
        }


        // 排序校驗 (過濾非純物件元素)
        function ensureIdsAndOrdersOnConfig(targetConfig) {
            let changed = false;
            if (!Array.isArray(targetConfig.templates)) {
                targetConfig.templates = JSON.parse(JSON.stringify(DEFAULT_CONFIG.templates));
                changed = true;
            } else {
                const filtered = targetConfig.templates.filter(isPlainObject);
                if (filtered.length !== targetConfig.templates.length) {
                    targetConfig.templates = filtered;
                    changed = true;
                }
            }
            targetConfig.templates.forEach(t => {
                if (!t.id) {
                    t.id = generateId();
                    changed = true;
                }
            });


            if (!targetConfig.siteOrders || typeof targetConfig.siteOrders !== 'object') {
                targetConfig.siteOrders = {};
                changed = true;
            }


            if (!targetConfig.siteOrders[currentHost] || !Array.isArray(targetConfig.siteOrders[currentHost])) {
                targetConfig.siteOrders[currentHost] = targetConfig.templates.map(t => t.id);
                changed = true;
            } else {
                const existingIds = new Set(targetConfig.templates.map(t => t.id));
                let order = targetConfig.siteOrders[currentHost].filter(id => existingIds.has(id));


                const orderSet = new Set(order);
                targetConfig.templates.forEach(t => {
                    if (!orderSet.has(t.id)) {
                        order.push(t.id);
                    }
                });


                if (JSON.stringify(order) !== JSON.stringify(targetConfig.siteOrders[currentHost])) {
                    targetConfig.siteOrders[currentHost] = order;
                    changed = true;
                }
            }


            return changed;
        }


        function ensureIdsAndOrders(persistIfChanged = true) {
            const changed = ensureIdsAndOrdersOnConfig(config);
            if (changed && persistIfChanged) {
                mutateAndPersistConfig((latest) => {
                    ensureIdsAndOrdersOnConfig(latest);
                });
            }
        }


        ensureIdsAndOrders(true);


        function getOrderedTemplates() {
            const order = config.siteOrders[currentHost];
            if (!order || !Array.isArray(order)) {
                return config.templates;
            }


            const templateMap = new Map(config.templates.map(t => [t.id, t]));
            const ordered = [];
            order.forEach(id => {
                if (templateMap.has(id)) {
                    ordered.push(templateMap.get(id));
                }
            });


            const orderedIds = new Set(ordered.map(t => t.id));
            config.templates.forEach(t => {
                if (!orderedIds.has(t.id)) {
                    ordered.push(t);
                }
            });


            return ordered;
        }


        // --- CSS 樣式注入 (解除膠囊色票 !important 與 #gas-ais-footer-dock 寬度鎖死) ---
        const styleEl = document.createElement('style');
        styleEl.textContent = `
            /* --- 通用側邊外側懸掛定位容器 (PPLX / Kimi / DeepSeek / Z.AI) --- */
            #gas-kimi-wrapper, .gas-dock-wrapper, #gas-pplx-footer-dock {
                position: absolute !important;
                right: 100% !important;
                bottom: 0px !important;
                margin-right: 12px !important;
                width: 220px !important;
                z-index: 1000 !important;
                height: auto !important;
                max-height: max-content !important;
                display: block !important;
                user-select: none !important;
                box-sizing: border-box !important;
            }

            /* --- AI Studio footer 左側動態寬度外掛容器 (寬度由行內動態計算值主導) --- */
            #gas-ais-footer-dock {
                position: absolute !important;
                right: 100% !important;
                bottom: 0px !important;
                margin-right: 6px !important;
                z-index: 1000 !important;
                height: auto !important;
                max-height: max-content !important;
                display: block !important;
                user-select: none !important;
                box-sizing: border-box !important;
            }

            /* --- 側邊欄外側掛載容器 --- */
            #gas-sidebar-dock-wrapper {
                width: 100% !important;
                box-sizing: border-box !important;
                flex-shrink: 0 !important;
                margin-top: auto !important;
                padding: 4px 8px 8px 8px !important;
                display: flex !important;
                flex-direction: column !important;
                z-index: 10 !important;
                user-select: none !important;
            }

            /* --- 主卡片容器本體 --- */
            #gas-template-injector {
                --gas-mini-btn-fs: 11px;
                --gas-max-card-w: 450px;
                display: flex;
                flex-direction: column;
                gap: 6px !important;
                padding: 8px 10px 10px 10px !important;
                background: #202124;
                border: 1px solid #5f6368;
                border-radius: 8px;
                box-shadow: 0 1px 3px rgba(0,0,0,0.3);
                z-index: 10;
                box-sizing: border-box !important;
                font-family: Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            }

            #gas-template-injector.gas-floating-mode {
                position: fixed !important;
                z-index: 2147483640 !important;
                width: calc(255px + (var(--gas-mini-btn-fs) - 11px) * 8);
                min-width: 240px !important;
                max-width: var(--gas-max-card-w) !important;
                height: auto !important;
                margin: 0 !important;
                box-shadow: 0 8px 24px rgba(0,0,0,0.65), 0 0 0 1px rgba(255,255,255,0.08) !important;
                cursor: default;
                user-select: none;
                box-sizing: border-box !important;
                resize: horizontal !important;
                overflow: hidden !important;
            }

            /* 收納態隱藏卡片主體 */
            #gas-template-injector.gas-collapsed {
                display: none !important;
            }

            body:not([data-gas-platform="kimi"]):not([data-gas-platform="docked"]):not([data-gas-platform="sidebar-dock"]) #gas-template-injector:not(.gas-floating-mode):not(.sidebar-injector) {
                margin: 6px 12px;
                width: calc(100% - 24px);
            }

            /* 外側懸掛卡片強制充滿物理外殼 */
            #gas-pplx-footer-dock #gas-template-injector,
            #gas-kimi-wrapper #gas-template-injector:not(.gas-floating-mode),
            .gas-dock-wrapper #gas-template-injector:not(.gas-floating-mode),
            #gas-ais-footer-dock #gas-template-injector:not(.gas-floating-mode) {
                width: 100% !important;
                min-width: 200px !important;
                max-width: 240px !important;
                margin: 0 !important;
                box-shadow: 0 4px 16px rgba(0,0,0,0.45) !important;
                height: auto !important;
                flex-shrink: 0 !important;
                box-sizing: border-box !important;
            }

            #gas-sidebar-dock-wrapper #gas-template-injector:not(.gas-floating-mode) {
                width: 100% !important;
                margin: 0 !important;
                box-shadow: 0 2px 8px rgba(0,0,0,0.35) !important;
                height: auto !important;
                flex-shrink: 0 !important;
            }

            /* --- 控制列 (高度收斂鎖定 28px) --- */
            .gas-ui-row-top {
                display: flex !important;
                justify-content: space-between !important;
                align-items: center !important;
                width: 100%;
                gap: 4px;
                height: 28px !important;
                flex-shrink: 0;
            }
            .gas-floating-mode .gas-ui-row-top {
                cursor: grab;
            }
            .gas-floating-mode .gas-ui-row-top:active {
                cursor: grabbing;
            }
            .gas-btn-gear, .gas-btn-collapse {
                background: transparent;
                border: none;
                color: #9aa0a6;
                font-size: 16px !important;
                height: 24px !important;
                width: 24px !important;
                cursor: pointer;
                padding: 0 !important;
                border-radius: 4px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
                transition: background-color 0.2s, color 0.2s;
            }
            .gas-btn-gear:hover, .gas-btn-collapse:hover {
                background: rgba(255, 255, 255, 0.1);
                color: #fff;
            }
            .gas-font-size-select {
                background: #1e1f20;
                color: #9aa0a6;
                border: 1px solid #5f6368;
                border-radius: 4px;
                padding: 2px 4px;
                font-size: 11px !important;
                outline: none;
                cursor: pointer;
                height: 24px !important;
                box-sizing: border-box;
            }
            .gas-btn-insert {
                background: #8ab4f8;
                color: #202124;
                border: none;
                border-radius: 6px;
                padding: 0 12px !important;
                font-size: 12px !important;
                font-weight: bold !important;
                cursor: pointer;
                height: 24px !important;
                flex-shrink: 0;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                transition: background-color 0.2s, box-shadow 0.2s;
            }
            .gas-btn-insert:hover {
                background: #aecbfa;
                box-shadow: 0 1px 4px rgba(0,0,0,0.4);
            }

            /* --- 軌道切換膠囊 (鎖定 28px 高度，嚴禁折行，文字水平置中) --- */
            .gas-ui-row-mid {
                display: flex;
                gap: 6px;
                width: 100%;
                height: 28px !important;
                flex-shrink: 0;
            }
            .gas-track-indicators {
                display: flex;
                gap: 6px;
                width: 100%;
            }
            .gas-indicator-btn {
                flex: 1;
                background: #2d2f31;
                border: 1px solid #5f6368;
                color: #9aa0a6;
                border-radius: 12px;
                font-size: var(--gas-mini-btn-fs) !important;
                font-weight: bold;
                cursor: pointer;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 4px !important;
                height: 28px !important;
                padding: 0 8px !important;
                white-space: nowrap !important;
                box-sizing: border-box !important;
                user-select: none;
                transition: all 0.2s;
            }
            .gas-indicator-btn.active {
                background: #1e291b; 
                border-color: #34a853; 
                color: #e3e3e3;
                box-shadow: 0 0 4px rgba(52, 168, 83, 0.4);
            }
            .gas-led {
                width: 6px;
                height: 6px;
                border-radius: 50%;
                background: #5f6368; 
                display: inline-block;
                flex-shrink: 0;
                transition: background-color 0.2s, box-shadow 0.2s;
            }
            .gas-indicator-btn.active .gas-led {
                background: #34a853; 
                box-shadow: 0 0 6px #34a853;
            }

            /* --- 分類膠囊容器 (雙排版模式支援) --- */
            .gas-layout-wrap .gas-category-bar {
                display: flex !important;
                flex-wrap: wrap !important;
                align-items: center !important;
                gap: 5px 6px !important;
                width: 100% !important;
                height: auto !important;
                min-height: 26px !important;
                max-height: none !important;
                overflow: visible !important;
                box-sizing: border-box !important;
                padding: 2px 0 4px 0 !important;
                margin-bottom: 4px !important;
            }

            .gas-layout-scroll .gas-category-bar {
                display: flex !important;
                align-items: flex-start !important;
                gap: 5px !important;
                width: 100% !important;
                height: 38px !important;
                min-height: 38px !important;
                max-height: 38px !important;
                overflow-x: auto !important;
                overflow-y: hidden !important;
                white-space: nowrap !important;
                box-sizing: border-box !important;
                padding-top: 2px !important;
                padding-bottom: 14px !important;
                margin-bottom: 2px !important;
                color-scheme: dark !important;
                scrollbar-width: thin !important;
                scrollbar-color: #5f6368 transparent !important;
            }
            .gas-layout-scroll .gas-category-bar::-webkit-scrollbar {
                height: 4px !important;
            }
            .gas-layout-scroll .gas-category-bar::-webkit-scrollbar-track {
                background: transparent !important;
            }
            .gas-layout-scroll .gas-category-bar::-webkit-scrollbar-thumb {
                background: #5f6368 !important;
                border-radius: 4px !important;
            }
            .gas-layout-scroll .gas-category-bar::-webkit-scrollbar-thumb:hover {
                background: #8ab4f8 !important;
            }

            /* 分類膠囊按鈕：1:1 等比字級與彈性釋放高度 (嚴禁對 background / border / color 使用 !important) */
            .gas-cat-btn {
                background: #2d2f31;
                border: 1px solid #5f6368;
                color: #9aa0a6;
                border-radius: 10px !important;
                font-size: var(--gas-mini-btn-fs) !important;
                padding: 2px 10px !important;
                cursor: pointer;
                outline: none;
                flex-shrink: 0;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                height: auto !important;
                min-height: 26px !important;
                max-width: 150px !important;
                white-space: nowrap !important;
                overflow: hidden !important;
                text-overflow: ellipsis !important;
                box-sizing: border-box !important;
                transition: all 0.15s ease-in-out;
            }
            .gas-cat-btn:hover {
                background: rgba(255,255,255,0.08);
                color: #fff;
            }
            .gas-cat-btn.active {
                background: #1a73e8;
                border-color: #8ab4f8;
                color: #fff;
                font-weight: bold;
            }
            .gas-cat-btn.empty-cat {
                opacity: 0.45;
            }

            /* 下拉選單列 */
            .gas-ui-row-item {
                display: flex !important;
                width: 100% !important;
                height: 30px !important;
                min-height: 30px !important;
                max-height: 30px !important;
                flex-shrink: 0 !important;
                box-sizing: border-box !important;
            }
            .gas-select {
                background: #1e1f20;
                color: #e3e3e3;
                border: 1px solid #5f6368;
                border-radius: 6px;
                padding: 0 8px;
                cursor: pointer;
                outline: none;
                width: 100%; 
                height: 30px !important;
                min-height: 30px !important;
                max-height: 30px !important;
                box-sizing: border-box;
                transition: border-color 0.2s, font-size 0.1s;
                appearance: none; 
                padding-right: 22px;
                background-image: url("data:image/svg+xml;utf8,<svg fill='%239aa0a6' height='20' viewBox='0 0 24 24' width='20' xmlns='http://www.w3.org/2000/svg'><path d='M7 10l5 5 5-5z'/></svg>");
                background-repeat: no-repeat;
                background-position: right 4px center;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .gas-select:focus {
                border-color: #8ab4f8;
            }
            .gas-select:disabled {
                opacity: 0.5;
                cursor: not-allowed;
                border-color: #3c4043;
            }

            /* --- 懸浮小光球 (Floating Orb) --- */
            #gas-floating-orb {
                position: fixed !important;
                z-index: 2147483640 !important;
                width: 36px !important;
                height: 36px !important;
                border-radius: 50% !important;
                background: #1e1f20 !important;
                border: 1.5px solid #8ab4f8 !important;
                box-shadow: 0 0 12px rgba(138, 180, 248, 0.6), 0 4px 10px rgba(0,0,0,0.5) !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                cursor: grab !important;
                user-select: none !important;
                transition: transform 0.15s, box-shadow 0.2s;
            }
            #gas-floating-orb:active {
                cursor: grabbing !important;
                transform: scale(0.92) !important;
            }
            #gas-floating-orb:hover {
                box-shadow: 0 0 16px rgba(138, 180, 248, 0.9), 0 6px 14px rgba(0,0,0,0.6) !important;
            }
            .gas-orb-icon {
                font-size: 16px;
                pointer-events: none;
            }

            /* --- 側邊吸附把手 (Edge Dock) --- */
            #gas-edge-dock {
                position: fixed !important;
                z-index: 2147483640 !important;
                width: 14px !important;
                height: 72px !important;
                background: #1e1f20 !important;
                border: 1.5px solid #8ab4f8 !important;
                box-shadow: 0 0 10px rgba(138, 180, 248, 0.7), 0 2px 8px rgba(0,0,0,0.5) !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                cursor: grab !important;
                user-select: none !important;
                transition: width 0.2s, background-color 0.2s, box-shadow 0.2s;
            }
            #gas-edge-dock:hover {
                width: 24px !important;
                background: #2d2f31 !important;
                box-shadow: 0 0 15px rgba(138, 180, 248, 0.95), 0 3px 10px rgba(0,0,0,0.6) !important;
            }
            #gas-edge-dock.dock-left {
                left: 0 !important;
                border-left: none !important;
                border-radius: 0 8px 8px 0 !important;
            }
            #gas-edge-dock.dock-right {
                right: 0 !important;
                border-right: none !important;
                border-radius: 8px 0 0 8px !important;
            }
            .gas-dock-handle {
                font-size: 14px;
                color: #8ab4f8;
                font-weight: bold;
                pointer-events: none;
            }

            /* 吐司通知與遮罩 */
            #gas-toast-container {
                position: fixed;
                bottom: 24px;
                right: 24px;
                z-index: 2147483647;
                display: flex;
                flex-direction: column;
                gap: 8px;
                pointer-events: none;
            }
            .gas-toast {
                padding: 10px 18px;
                border-radius: 6px;
                font-family: sans-serif;
                font-size: 14px;
                color: #fff;
                box-shadow: 0 4px 12px rgba(0,0,0,0.4);
                opacity: 0;
                transition: opacity 0.3s, transform 0.3s;
                transform: translateY(20px);
                pointer-events: auto;
            }
            #gas-modal-overlay, #gas-backup-wizard-overlay, #gas-batch-overlay {
                position: fixed;
                top: 0;
                left: 0;
                width: 100vw;
                height: 100vh;
                background: rgba(0, 0, 0, 0.7);
                z-index: 2147483645;
                display: flex;
                justify-content: center;
                align-items: center;
                font-family: sans-serif;
            }
            #gas-batch-overlay {
                z-index: 2147483646 !important;
            }
            
            #gas-modal {
                --gas-modal-fs: 20px;
                --gas-modal-inner-fs: 11px;
                font-size: var(--gas-modal-fs) !important;
                background: #202124;
                color: #e8eaed;
                border: 1px solid #5f6368;
                border-radius: 8px;
                width: 820px;
                max-width: 95%;
                display: flex;
                flex-direction: column;
                box-shadow: 0 12px 24px rgba(0,0,0,0.5);
                overflow: hidden;
            }
            .gas-modal-header {
                padding: 14px 16px;
                border-bottom: 1px solid #5f6368;
                font-size: calc(var(--gas-modal-fs) * 1.05) !important;
                font-weight: bold;
                display: flex;
                justify-content: space-between;
                align-items: center;
                background: #1e1f20;
            }
            .gas-close-x {
                background: none;
                border: none;
                color: #9aa0a6;
                font-size: 22px;
                cursor: pointer;
                padding: 0;
                line-height: 1;
            }
            .gas-close-x:hover { color: #fff; }

            .gas-modal-two-col-body {
                display: flex;
                height: 490px; 
                overflow: hidden;
            }
            .gas-modal-sidebar-tabs {
                width: max-content;
                min-width: 155px;
                max-width: 210px;
                border-right: 1px solid #5f6368;
                display: flex;
                flex-direction: column;
                gap: 4px;
                padding: 10px 0;
                background: #1e1f20;
                flex-shrink: 0;
            }
            .gas-side-tab {
                background: transparent;
                border: none;
                color: #9aa0a6;
                text-align: left;
                padding: 12px 16px;
                font-size: var(--gas-modal-fs) !important;
                cursor: pointer;
                border-left: 3px solid transparent;
                transition: all 0.2s;
                font-weight: bold;
                outline: none;
                white-space: nowrap;
            }
            .gas-side-tab:hover {
                background: rgba(255, 255, 255, 0.04);
                color: #fff;
            }
            .gas-side-tab.active {
                color: #8ab4f8;
                background: rgba(138, 180, 248, 0.08);
                border-left-color: #8ab4f8;
            }
            .gas-modal-content-pane {
                flex: 1;
                padding: 16px;
                overflow-y: auto; 
                background: #202124;
                box-sizing: border-box;
                font-size: var(--gas-modal-fs) !important;
                display: flex;
                flex-direction: column;
            }
            
            #gas-modal input, #gas-modal select, #gas-modal textarea, #gas-modal button, #gas-modal span, #gas-modal div, #gas-modal p {
                font-size: inherit;
            }

            .gas-sort-num-input {
                width: 45px;
                text-align: center;
                background: #1e1f20;
                border: 1px solid #5f6368;
                color: #fff;
                border-radius: 4px;
                padding: 2px;
                font-size: calc(var(--gas-modal-fs) * 0.85) !important;
                outline: none;
            }
            .gas-sort-num-input:focus { border-color: #8ab4f8; }

            .gas-pane-site {
                display: flex;
                flex-direction: column;
                height: 100%;
                box-sizing: border-box;
            }
            
            #gas-modal-list-local,
            #gas-modal-list-cloud,
            .gas-site-list-container {
                font-size: var(--gas-modal-inner-fs, 11px) !important;
                flex: 1 !important; 
                overflow-y: auto;
                border: 1px solid #5f6368;
                border-radius: 4px;
                padding: 6px;
                margin-bottom: 12px;
            }
            #gas-modal-list-local *,
            #gas-modal-list-cloud *,
            .gas-site-list-container * {
                font-size: inherit !important;
            }

            /* 按鈕盒模型標準化 */
            .gas-btn-action-green {
                width: 100% !important;
                box-sizing: border-box !important;
                min-height: 34px !important;
                height: 34px !important;
                flex-shrink: 0 !important;
                flex-grow: 0 !important;
                padding: 6px 12px !important;
                font-size: 13px !important;
                font-weight: bold !important;
                background: #1e8e3e !important;
                color: #ffffff !important;
                border: none !important;
                border-radius: 6px !important;
                cursor: pointer !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 4px !important;
                transition: background-color 0.2s !important;
            }
            .gas-btn-action-green:hover { background: #34a853 !important; }

            .gas-btn-action-outline {
                box-sizing: border-box !important;
                min-height: 34px !important;
                height: 34px !important;
                flex-shrink: 0 !important;
                flex-grow: 0 !important;
                padding: 6px 12px !important;
                font-size: 13px !important;
                font-weight: bold !important;
                background: transparent !important;
                color: #9aa0a6 !important;
                border: 1px solid #5f6368 !important;
                border-radius: 6px !important;
                cursor: pointer !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 4px !important;
                transition: background-color 0.2s, color 0.2s, border-color 0.2s !important;
            }
            .gas-btn-action-outline:hover {
                background: rgba(255, 255, 255, 0.08) !important;
                color: #ffffff !important;
                border-color: #9aa0a6 !important;
            }

            .gas-btn-action-primary {
                width: 100% !important;
                box-sizing: border-box !important;
                min-height: 34px !important;
                height: 34px !important;
                flex-shrink: 0 !important;
                flex-grow: 0 !important;
                padding: 6px 14px !important;
                font-size: 13px !important;
                font-weight: bold !important;
                background: #8ab4f8 !important;
                color: #202124 !important;
                border: none !important;
                border-radius: 6px !important;
                cursor: pointer !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                transition: background-color 0.2s !important;
            }
            .gas-btn-action-primary:hover { background: #aecbfa !important; }

            .gas-btn-copy-json {
                width: 100% !important;
                box-sizing: border-box !important;
                min-height: 34px !important;
                height: 34px !important;
                flex-shrink: 0 !important;
                flex-grow: 0 !important;
                padding: 6px 10px !important;
                font-size: 13px !important;
                background: #1a73e8 !important;
                color: #ffffff !important;
                border: none !important;
                border-radius: 6px !important;
                cursor: pointer !important;
                font-weight: bold !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                transition: background-color 0.2s !important;
            }
            .gas-btn-copy-json:hover { background: #4285f4 !important; }

            .gas-btn-download-json {
                width: 100% !important;
                box-sizing: border-box !important;
                min-height: 34px !important;
                height: 34px !important;
                flex-shrink: 0 !important;
                flex-grow: 0 !important;
                padding: 6px 10px !important;
                font-size: 13px !important;
                background: #5c6bc0 !important;
                color: #ffffff !important;
                border: none !important;
                border-radius: 6px !important;
                cursor: pointer !important;
                font-weight: bold !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                transition: background-color 0.2s !important;
            }
            .gas-btn-download-json:hover { background: #7986cb !important; }

            .gas-btn-action-amber {
                width: 100% !important;
                box-sizing: border-box !important;
                min-height: 34px !important;
                height: 34px !important;
                flex-shrink: 0 !important;
                flex-grow: 0 !important;
                padding: 6px 12px !important;
                font-size: 13px !important;
                font-weight: bold !important;
                background: #ea8600 !important;
                color: #ffffff !important;
                border: none !important;
                border-radius: 6px !important;
                cursor: pointer !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 4px !important;
                transition: background-color 0.2s !important;
            }
            .gas-btn-action-amber:hover { background: #fb8c00 !important; }

            .gas-sync-btn-group {
                display: flex !important;
                gap: 8px !important;
                width: 100% !important;
                box-sizing: border-box !important;
            }
            .gas-sync-btn-group > button { flex: 1 !important; }

            /* --- 膠囊配置頁籤專屬樣式 --- */
            .gas-swatch-btn {
                width: 24px !important;
                height: 24px !important;
                min-width: 24px !important;
                min-height: 24px !important;
                border-radius: 5px !important;
                border: 1px solid rgba(255, 255, 255, 0.35) !important;
                cursor: pointer !important;
                padding: 0 !important;
                flex-shrink: 0 !important;
                transition: transform 0.12s, box-shadow 0.12s !important;
            }
            .gas-swatch-btn:hover {
                transform: scale(1.1) !important;
                box-shadow: 0 0 6px rgba(255, 255, 255, 0.5) !important;
            }
            .gas-capsule-mini-btn {
                background: #2d2f31 !important;
                color: #e8eaed !important;
                border: 1px solid #5f6368 !important;
                border-radius: 4px !important;
                padding: 3px 7px !important;
                font-size: 11px !important;
                cursor: pointer !important;
                white-space: nowrap !important;
                flex-shrink: 0 !important;
                height: 26px !important;
                box-sizing: border-box !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
            }
            .gas-capsule-mini-btn:hover {
                background: rgba(255, 255, 255, 0.12) !important;
                color: #ffffff !important;
            }

            /* --- Tab 5 佈局 --- */
            .gas-export-top-grid {
                display: grid !important;
                grid-template-columns: 1fr 1fr !important;
                gap: 12px !important;
                width: 100% !important;
                box-sizing: border-box !important;
                margin-bottom: 12px !important;
            }
            .gas-sync-card, .gas-export-card {
                background: #2d2f31 !important;
                border: 1px solid #5f6368 !important;
                padding: 12px !important;
                border-radius: 6px !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                box-sizing: border-box !important;
            }
            .gas-card-header {
                font-weight: bold !important;
                margin-bottom: 8px !important;
                font-size: 14px !important;
                color: #8ab4f8 !important;
                display: flex !important;
                justify-content: space-between !important;
                align-items: center !important;
            }
            .gas-floating-link-btn {
                color: #8ab4f8 !important;
                font-size: 12px !important;
                text-decoration: none !important;
                cursor: pointer !important;
                font-weight: normal !important;
                padding: 2px 6px !important;
                border-radius: 4px !important;
                background: rgba(138, 180, 248, 0.08) !important;
                border: 1px solid rgba(138, 180, 248, 0.3) !important;
                display: inline-flex !important;
                align-items: center !important;
                gap: 2px !important;
                white-space: nowrap !important;
                transition: all 0.2s !important;
            }
            .gas-floating-link-btn:hover {
                background: rgba(138, 180, 248, 0.2) !important;
                color: #aecbfa !important;
            }
            .gas-floating-link-btn.disabled {
                opacity: 0.35 !important;
                pointer-events: none !important;
                border-color: #5f6368 !important;
                color: #9aa0a6 !important;
            }

            #gas-json-sync-input {
                width: 100% !important;
                box-sizing: border-box !important;
                background: #1e1f20 !important;
                border: 1px solid #5f6368 !important;
                color: #fff !important;
                padding: 6px 8px !important;
                border-radius: 4px !important;
                font-size: 13px !important;
                margin-bottom: 8px !important;
                outline: none !important;
            }
            #gas-json-sync-input:focus { border-color: #8ab4f8 !important; }

            .gas-export-stacked-btns {
                display: flex !important;
                flex-direction: column !important;
                gap: 8px !important;
                width: 100% !important;
                box-sizing: border-box !important;
                justify-content: center !important;
            }

            /* 常用雲端連結手風琴卡片 */
            .gas-custom-links-card {
                background: #2d2f31 !important;
                border: 1px solid #5f6368 !important;
                padding: 12px !important;
                border-radius: 6px !important;
                display: flex !important;
                flex-direction: column !important;
                gap: 8px !important;
                box-sizing: border-box !important;
                margin-bottom: 12px !important;
            }
            .gas-accordion-toggle-btn {
                background: transparent !important;
                border: 1px solid #5f6368 !important;
                color: #aecbfa !important;
                padding: 2px 8px !important;
                border-radius: 4px !important;
                font-size: 12px !important;
                cursor: pointer !important;
            }
            .gas-custom-link-slot {
                display: flex !important;
                flex-direction: column !important;
                gap: 4px !important;
                background: #1e1f20 !important;
                border: 1px solid rgba(255, 255, 255, 0.08) !important;
                border-radius: 6px !important;
                padding: 6px 8px !important;
            }
            .gas-slot-header-row {
                display: flex !important;
                justify-content: space-between !important;
                align-items: center !important;
                gap: 8px !important;
                width: 100% !important;
            }
            .gas-link-name-input {
                flex: 1 !important;
                background: transparent !important;
                border: none !important;
                border-bottom: 1px solid #5f6368 !important;
                color: #fff !important;
                padding: 2px 4px !important;
                font-size: 13px !important;
                font-weight: bold !important;
                outline: none !important;
            }
            .gas-link-name-input:focus { border-bottom-color: #8ab4f8 !important; }
            .gas-slot-url-row {
                width: 100% !important;
                padding-top: 4px !important;
            }
            .gas-link-url-input {
                width: 100% !important;
                box-sizing: border-box !important;
                background: #2d2f31 !important;
                border: 1px solid #5f6368 !important;
                color: #e8eaed !important;
                padding: 4px 8px !important;
                border-radius: 4px !important;
                font-size: 12px !important;
                outline: none !important;
            }
            .gas-link-url-input:focus { border-color: #8ab4f8 !important; }

            /* 完整遷移卡片 */
            .gas-wizard-card {
                background: #2d2f31 !important;
                border: 1px solid #5f6368 !important;
                padding: 12px !important;
                border-radius: 6px !important;
                display: flex !important;
                flex-direction: column !important;
                gap: 8px !important;
                box-sizing: border-box !important;
            }

            /* 備份精靈與批次精靈彈窗 */
            #gas-backup-wizard-modal, #gas-batch-modal {
                background: #202124;
                color: #e8eaed;
                border: 1px solid #5f6368;
                border-radius: 8px;
                width: 480px;
                max-width: 95%;
                display: flex;
                flex-direction: column;
                box-shadow: 0 16px 32px rgba(0,0,0,0.6);
            }
            .gas-wizard-body, .gas-batch-body {
                padding: 16px;
                display: flex;
                flex-direction: column;
                gap: 12px;
                font-size: 13px;
            }
            .gas-wizard-tip {
                color: #9aa0a6;
                font-size: 12px;
                margin: 0;
                line-height: 1.4;
            }
            .gas-checkbox-row {
                display: flex;
                align-items: center;
                gap: 8px;
                cursor: pointer;
            }
            .gas-checkbox-row input[type="checkbox"] {
                cursor: pointer;
                width: 15px;
                height: 15px;
            }
            .gas-wizard-footer, .gas-batch-footer {
                padding: 12px 16px;
                border-top: 1px solid #5f6368;
                display: flex;
                gap: 10px;
                justify-content: flex-end;
                background: #1e1f20;
            }

            /* 核心防護：嚴禁全域隱藏 #gas-template-injector，僅針對側欄掛載態生效 */
            [data-state="collapsed"] .sidebar-injector, 
            [data-state="closed"] .sidebar-injector, 
            .collapsed .sidebar-injector, 
            [data-sidebar-collapsible="icon"] .sidebar-injector { 
                display: none !important; 
            }

            .sidebar-injector {
                flex-shrink: 0 !important;
                margin: 6px auto !important; 
                width: calc(100% - 16px) !important;
                box-sizing: border-box !important;
            }
        `;
        nativeAppend.call(document.head || document.documentElement, styleEl);


        // --- 吐司訊息系統 (Toast) ---
        function showToast(message, type = 'success') {
            if (!document.body) return;
            let toastContainer = document.getElementById('gas-toast-container');
            if (!toastContainer) {
                toastContainer = document.createElement('div');
                toastContainer.id = 'gas-toast-container';
                nativeAppend.call(document.body, toastContainer);
            }
            const toast = document.createElement('div');
            toast.className = 'gas-toast';
            toast.style.background = type === 'success' ? '#1e8e3e' : '#d93025';
            toast.textContent = message;


            nativeAppend.call(toastContainer, toast);
            toast.offsetHeight; 
            toast.style.opacity = '1';
            toast.style.transform = 'translateY(0)';


            setTimeout(() => {
                toast.style.opacity = '0';
                toast.style.transform = 'translateY(-20px)';
                setTimeout(() => { safeRemove(toast); }, 300);
            }, 2500);
        }


        // --- 定位目標輸入框 (跨平台 + V3.0.6 Grok 隔離隱藏 textarea 與 Perplexity 解除 #ask-input 依賴) ---
        function getTargetInput() {
            const host = window.location.hostname;


            // Grok 平台 (嚴格鎖定 [contenteditable="true"] 並經 isVisibleInput 過濾，隔離 body 隱藏 textarea 陷阱)
            if (host.includes('grok.com')) {
                let el = Array.from(document.querySelectorAll('div.tiptap.ProseMirror[data-query-bar-editor][contenteditable="true"]')).find(isVisibleInput);
                if (!el) el = Array.from(document.querySelectorAll('[data-testid="chat-input"] [contenteditable="true"]')).find(isVisibleInput);
                if (!el) el = Array.from(document.querySelectorAll('div.ProseMirror[contenteditable="true"]')).find(isVisibleInput);
                if (!el) el = Array.from(document.querySelectorAll('div[role="textbox"][contenteditable="true"]')).find(isVisibleInput);
                return el || null;
            }


            // ChatGPT 平台
            if (host.includes('chatgpt.com')) {
                let el = document.querySelector('div.ProseMirror[contenteditable="true"]');
                if (!el) el = document.querySelector('#prompt-textarea');
                if (!el) el = Array.from(document.querySelectorAll('div[contenteditable="true"], textarea')).find(isVisibleInput);
                return el || null;
            }


            // MiniMax Agent & Code 平台 (放寬網域至 minimax.io 並強制要求 [contenteditable="true"])
            if (host.includes('minimax.io')) {
                let el = document.querySelector('div[data-testid="message-textarea"].tiptap.ProseMirror[contenteditable="true"]');
                if (!el) el = document.querySelector('div[data-testid="message-textarea"][contenteditable="true"]');
                if (!el) el = Array.from(document.querySelectorAll('.tiptap.ProseMirror[contenteditable="true"]')).find(isVisibleInput);
                return el || null;
            }


            // Xiaomi MiMo 平台
            if (host.includes('mimo.mi.com')) {
                let el = document.querySelector('div.relative.rounded-2xl textarea');
                if (!el) el = Array.from(document.querySelectorAll('textarea')).find(isVisibleInput);
                return el || null;
            }


            // Dola AI 平台
            if (host.includes('dola.com')) {
                let el = document.querySelector('div.tiptap.ProseMirror[contenteditable="true"]');
                if (!el) el = Array.from(document.querySelectorAll('.ProseMirror[contenteditable="true"], div[contenteditable="true"]')).find(isVisibleInput);
                return el || null;
            }


            // Z.AI 平台
            if (host.includes('chat.z.ai')) {
                let el = document.querySelector('textarea[placeholder*="输入消息"]');
                if (!el) el = document.querySelector('textarea[placeholder*="輸入消息"]');
                if (!el) el = document.querySelector('.chat-input textarea');
                if (!el) el = Array.from(document.querySelectorAll('textarea')).find(isVisibleInput) || null;
                return el;
            }


            // Perplexity 平台定位器 (解除已移除之 #ask-input 強依賴)
            if (host.includes('perplexity.ai')) {
                let el = Array.from(document.querySelectorAll('div[data-lexical-editor="true"][contenteditable="true"]')).find(isVisibleInput);
                if (!el) el = Array.from(document.querySelectorAll('div[role="textbox"][contenteditable="true"]')).find(isVisibleInput);
                if (!el) el = Array.from(document.querySelectorAll('textarea, div[contenteditable="true"]')).find(isVisibleInput);
                return el || null;
            }


            // Kimi 平台
            if (host.includes('kimi.ai') || host.includes('moonshot.cn') || host.includes('kimi.com')) {
                let el = document.querySelector('div.chat-input-editor[contenteditable="true"]');
                if (!el) el = document.querySelector('.chat-editor [contenteditable="true"]');
                if (!el) el = document.querySelector('.chat-editor textarea');
                if (!el) el = document.querySelector('textarea[class*="chat-input"]');
                if (!el) el = Array.from(document.querySelectorAll('textarea')).find(isVisibleInput) || null;
                return el;
            }


            // 智譜 BigModel 平台
            if (host.includes('bigmodel.cn')) {
                let el = document.querySelector('textarea.el-textarea__inner');
                if (!el) el = document.querySelector('textarea[placeholder*="向我发指令"]');
                if (!el) el = document.querySelector('.search-box-input textarea');
                if (!el) el = Array.from(document.querySelectorAll('textarea')).find(isVisibleInput) || null;
                return el;
            }


            // 通義千問 Qwen 平台
            if (host.includes('chat.qwen.ai')) {
                let el = document.querySelector('textarea.message-input-textarea');
                if (!el) el = document.querySelector('textarea[placeholder*="Qwen"]');
                if (!el) el = document.querySelector('.message-input-wrapper textarea');
                if (!el) el = Array.from(document.querySelectorAll('textarea')).find(isVisibleInput) || null;
                return el;
            }


            // DeepSeek 平台
            if (host.includes('chat.deepseek.com')) {
                let el = document.querySelector('textarea[placeholder*="DeepSeek"]');
                if (!el) el = document.querySelector('textarea[class*="ds-scroll-area"]');
                if (!el) el = Array.from(document.querySelectorAll('textarea')).find(isVisibleInput) || null;
                return el;
            }


            // AI Studio
            if (host.includes('aistudio.google.com')) {
                let ta = document.querySelector('textarea.cdk-textarea-autosize');
                if (!ta) ta = document.querySelector('textarea[formcontrolname="promptText"]');
                if (!ta) ta = document.querySelector('textarea[aria-label="Enter a prompt"]');
                if (!ta) ta = document.querySelector('ms-prompt-box textarea');
                if (!ta) ta = Array.from(document.querySelectorAll('textarea')).find(isVisibleInput) || null;
                return ta;
            }


            // Mistral / HuggingFace 通用探測
            let ta = document.querySelector('textarea[placeholder*="Type a message"]') || document.querySelector('textarea[placeholder*="Ask"]');
            if (!ta) ta = document.querySelector('textarea[placeholder*="message"]');
            if (!ta) ta = Array.from(document.querySelectorAll('textarea')).find(isVisibleInput) || null;
            return ta;
        }


        // --- 智慧 URL 轉譯器 ---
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


        function getGoogleDriveRawUrl(url) {
            if (!url) return '';
            const fileIdMatch = url.match(/\/file\/d\/([a-zA-Z0-9-_]+)/);
            if (fileIdMatch && fileIdMatch[1]) {
                return `https://drive.google.com/uc?export=download&id=${fileIdMatch[1]}`;
            }
            return url;
        }


        function getGoogleDocRawUrl(url) {
            if (!url) return '';
            const docMatch = url.match(/\/document\/d\/([a-zA-Z0-9-_]+)/);
            if (docMatch && docMatch[1]) {
                return `https://docs.google.com/document/d/${docMatch[1]}/export?format=txt`;
            }
            return url;
        }


        function isHtmlResponse(text) {
            if (!text) return false;
            const lower = text.toLowerCase();
            return lower.includes('<!doctype html>') || lower.includes('<html') || lower.includes('id="login-form"') || lower.includes('accounts.google.com');
        }


        function sanitizeJsonString(text) {
            if (!text) return '';
            return text
                .trimEnd()
                .replace(/^\uFEFF/, '')
                .replace(/[\u201C\u201D\u201E\u201F\u2033\u2036]/g, '"')
                .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'")
                .replace(/\u2014/g, '--')
                .replace(/\u00a0/g, ' ');
        }


        function ensureUrlContextEnabled() {
            let btn = document.querySelector('button[role="switch"][aria-label="Browse the url context"]');
            if (!btn) {
                const h3s = Array.from(document.querySelectorAll('h3'));
                const urlContextH3 = h3s.find(el => el.textContent.trim() === 'URL context');
                if (urlContextH3) {
                    const parent = urlContextH3.closest('.settings-tool') || urlContextH3.parentElement;
                    if (parent) {
                        btn = parent.querySelector('button[role="switch"]');
                    }
                }
            }


            if (btn) {
                const isChecked = btn.getAttribute('aria-checked') === 'true' || btn.classList.contains('mdc-switch--selected');
                if (!isChecked) {
                    btn.click();
                    showToast('已自動開啟右側 URL context 工具！', 'success');
                }
            }
        }


        // --- 跨框架字串寫入器 (非同步後驗降級 + 瞬態單節點 MutationObserver + defaultPrevented 感知) ---
        async function writeToTargetInput(textToInsert) {
            const target = getTargetInput();
            if (!target) {
                showToast('找不到輸入框，請確認對話區塊存在。', 'error');
                return false;
            }


            const tagName = (target.tagName || '').toUpperCase();
            const isTextField = tagName === 'TEXTAREA' || tagName === 'INPUT';
            const isEditable = target.isContentEditable === true || (typeof target.getAttribute === 'function' && target.getAttribute('contenteditable') === 'true');


            if (!isTextField && !isEditable) {
                showToast('目標元素不可寫入，已取消插入。', 'error');
                return false;
            }


            target.focus();


            if (isEditable) {
                // 統一將 CRLF 正規化為 LF，避免富文本編輯器殘留孤立 \r 或雙重斷行
                const editableText = typeof textToInsert === 'string' ? textToInsert.replace(/\r\n/g, '\n') : String(textToInsert || '');


                // 失焦且無有效選區時確保選區落於編輯器內部末文字節點 / <p>
                const initSel = typeof window.getSelection === 'function' ? window.getSelection() : null;
                const selInsideTarget = !!(
                    initSel &&
                    initSel.rangeCount > 0 &&
                    target.contains(initSel.getRangeAt(0).commonAncestorContainer)
                );
                if (!selInsideTarget && initSel) {
                    try {
                        const fallbackRange = document.createRange();
                        const paragraphs = target.querySelectorAll('p');
                        const lastBlock = paragraphs.length > 0 ? paragraphs[paragraphs.length - 1] : target.lastElementChild;
                        if (lastBlock && target.contains(lastBlock)) {
                            fallbackRange.selectNodeContents(lastBlock);
                            fallbackRange.collapse(lastBlock.textContent.length === 0);
                        } else {
                            fallbackRange.selectNodeContents(target);
                            fallbackRange.collapse(target.textContent.length === 0);
                        }
                        initSel.removeAllRanges();
                        initSel.addRange(fallbackRange);
                    } catch (selErr) {}
                }


                const beforeText = target.textContent || '';
                const selForSnap = typeof window.getSelection === 'function' ? window.getSelection() : null;
                const hadReplacingSelection = !!(
                    selForSnap &&
                    selForSnap.rangeCount > 0 &&
                    !selForSnap.isCollapsed &&
                    target.contains(selForSnap.getRangeAt(0).commonAncestorContainer)
                );


                // 瞬態單節點 MutationObserver (生命週期 < 50ms，finally 確保 disconnect)
                let mutationObserved = false;
                const observer = new MutationObserver((mutations) => {
                    if (mutations && mutations.length > 0) {
                        mutationObserved = true;
                    }
                });
                observer.observe(target, { childList: true, characterData: true, subtree: true });


                const isWriteSucceeded = (evDefaultPrevented = false) => {
                    const curText = target.textContent || '';
                    if (curText !== beforeText) return true;
                    if (mutationObserved) return true;
                    if (hadReplacingSelection && evDefaultPrevented) {
                        const curSel = typeof window.getSelection === 'function' ? window.getSelection() : null;
                        if (!curSel || curSel.rangeCount === 0 || curSel.isCollapsed) {
                            return true;
                        }
                    }
                    return false;
                };


                const waitAndVerifyWrite = async (evDefaultPrevented, allowAsyncWait) => {
                    await Promise.resolve();
                    if (isWriteSucceeded(evDefaultPrevented)) return true;


                    await new Promise((resolve) => requestAnimationFrame(resolve));
                    if (isWriteSucceeded(evDefaultPrevented)) return true;


                    if (allowAsyncWait) {
                        await new Promise((resolve) => setTimeout(resolve, 30));
                        if (isWriteSucceeded(evDefaultPrevented)) return true;
                    }
                    return false;
                };


                try {
                    const isLexical = typeof target.getAttribute === 'function' && target.getAttribute('data-lexical-editor') === 'true';


                    // 階段 1：Lexical 前置攔截 + 非同步後驗
                    if (isLexical) {
                        let lexicalPrevented = false;
                        try {
                            mutationObserved = false;
                            const dt = new DataTransfer();
                            dt.setData('text/plain', editableText);
                            const pasteEv = new ClipboardEvent('paste', {
                                bubbles: true,
                                cancelable: true,
                                clipboardData: dt
                            });
                            const dispatchOk = target.dispatchEvent(pasteEv);
                            lexicalPrevented = pasteEv.defaultPrevented || dispatchOk === false;
                        } catch (err) {
                            lexicalPrevented = false;
                        }
                        if (await waitAndVerifyWrite(lexicalPrevented, isLexical || lexicalPrevented)) {
                            return true;
                        }
                        console.warn('[GAS Quick Insert] Lexical paste 事件後文字狀態未變化，自動降級至通用三防線...');
                    }


                    // 階段 2：通用第一防線 execCommand('insertText')
                    let execSuccess = false;
                    let beforeInputPrevented = false;
                    const onBeforeInput = (biEv) => {
                        if (biEv.defaultPrevented) {
                            beforeInputPrevented = true;
                        }
                    };
                    mutationObserved = false;
                    document.addEventListener('beforeinput', onBeforeInput, { once: true });
                    try {
                        execSuccess = document.execCommand('insertText', false, editableText);
                    } catch (err) {
                        execSuccess = false;
                    } finally {
                        document.removeEventListener('beforeinput', onBeforeInput);
                    }


                    if (await waitAndVerifyWrite(beforeInputPrevented, execSuccess || beforeInputPrevented || isLexical)) {
                        return true;
                    }


                    // 階段 3：通用第二防線 DataTransfer 合成剪貼簿 paste 事件
                    let pastePrevented = false;
                    try {
                        mutationObserved = false;
                        const dt = new DataTransfer();
                        dt.setData('text/plain', editableText);
                        const pasteEvent = new ClipboardEvent('paste', {
                            bubbles: true,
                            cancelable: true,
                            clipboardData: dt
                        });
                        const dispatchOk = target.dispatchEvent(pasteEvent);
                        pastePrevented = pasteEvent.defaultPrevented || dispatchOk === false;
                    } catch (e) {
                        pastePrevented = false;
                    }


                    if (await waitAndVerifyWrite(pastePrevented, pastePrevented || isLexical)) {
                        return true;
                    }


                    // 階段 4：通用第三防線 Selection / Range 物理節點插入 (強制校驗 Range 歸屬 target 內部)
                    const sel = window.getSelection();
                    let range = null;
                    if (sel && sel.rangeCount > 0) {
                        const candidate = sel.getRangeAt(0);
                        if (candidate && target.contains(candidate.commonAncestorContainer)) {
                            range = candidate;
                        }
                    }
                    if (!range) {
                        range = document.createRange();
                        range.selectNodeContents(target);
                        range.collapse(false);
                    }
                    range.deleteContents();
                    const textNode = document.createTextNode(editableText);
                    range.insertNode(textNode);
                    range.setStartAfter(textNode);
                    range.setEndAfter(textNode);
                    if (sel) {
                        sel.removeAllRanges();
                        sel.addRange(range);
                    }


                    target.dispatchEvent(new Event('input', { bubbles: true }));
                    return true;
                } finally {
                    observer.disconnect();
                    target.focus();
                }
            } else {
                const originalValue = target.value || '';
                const start = (typeof target.selectionStart === 'number') ? target.selectionStart : originalValue.length;
                const end = (typeof target.selectionEnd === 'number') ? target.selectionEnd : originalValue.length;
                const newValue = originalValue.substring(0, start) + textToInsert + originalValue.substring(end);


                // React 16+ / Vue / Svelte 原型鏈原生 Setter 調用
                const proto = tagName === 'INPUT' ? window.HTMLInputElement.prototype : window.HTMLTextAreaElement.prototype;
                const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
                if (nativeSetter) {
                    nativeSetter.call(target, newValue);
                } else {
                    target.value = newValue;
                }


                try {
                    target.selectionStart = target.selectionEnd = start + textToInsert.length;
                } catch (e) {}


                // 連續派發合成事件保證狀態同調
                target.dispatchEvent(new Event('input', { bubbles: true }));
                target.dispatchEvent(new Event('change', { bubbles: true }));
                target.dispatchEvent(new Event('keyup', { bubbles: true }));


                target.focus();
                return true;
            }
        }


        // --- 一鍵插入總分配器 (互斥防重入鎖 + 外層例外保護) ---
        async function performInsert() {
            if (isInserting) return;
            isInserting = true;
            try {
                const isLocal = sessionActiveTrack === 'local';


                if (isLocal) {
                    const select = document.getElementById('gas-select-local');
                    if (!select) return;
                    const id = select.value;
                    if (!id) {
                        showToast('目前分類無符合短語！', 'error');
                        return;
                    }
                    const tmpl = config.templates.find(t => t.id === id);
                    if (!tmpl) {
                        showToast('無效的範本選擇！', 'error');
                        return;
                    }
                    if (await writeToTargetInput(tmpl.content)) {
                        showToast(`已插入本機短語："${tmpl.title}"`);
                        if (config.autoCollapseOnInsert && isEffectivelyFloating()) {
                            setCurrentCollapsed(true);
                        }
                    }
                } else {
                    const select = document.getElementById('gas-select-cloud');
                    if (!select) return;
                    const idx = parseInt(select.value);
                    if (isNaN(idx) || idx < 0 || idx >= config.cloudTemplates.length) {
                        showToast('目前分類無符合雲端範本！', 'error');
                        return;
                    }
                    const tmpl = config.cloudTemplates[idx];


                    if (tmpl.mode === 'url_context') {
                        if (await writeToTargetInput(tmpl.url)) {
                            showToast(`已插入雲端網址："${tmpl.title}"`);
                            ensureUrlContextEnabled();
                            if (config.autoCollapseOnInsert && isEffectivelyFloating()) {
                                setCurrentCollapsed(true);
                            }
                        }
                    } else {
                        showToast('正在從雲端抓取文字...', 'success');
                        try {
                            const rawUrl = tmpl.url.includes('/document/d/') ? getGoogleDocRawUrl(tmpl.url) : getGoogleDriveRawUrl(tmpl.url);
                            const text = await fetchCloudData(rawUrl);
                            if (isHtmlResponse(text)) {
                                showToast('此字串於雲端非共享狀態，請至雲端確認檔案狀態。', 'error');
                                alert('⚠️ 下載失敗！\n此字串於雲端非共享狀態，請至雲端確認檔案共享狀態。');
                                return;
                            }
                            if (text) {
                                if (await writeToTargetInput(text)) {
                                    showToast(`已下載並插入長篇："${tmpl.title}"`);
                                    if (config.autoCollapseOnInsert && isEffectivelyFloating()) {
                                        setCurrentCollapsed(true);
                                    }
                                }
                            } else {
                                throw new Error('未獲取到任何純文字內容。');
                            }
                        } catch (err) {
                            console.error(err);
                            showToast('雲端下載失敗，請檢查網路或共享權限。', 'error');
                        }
                    }
                }
            } catch (err) {
                console.error('[GAS Quick Insert] 插入執行異常:', err);
                showToast('寫入輸入框時發生異常，請確認目標輸入框狀態。', 'error');
            } finally {
                isInserting = false;
            }
        }


        // --- 指針捕捉拖曳引擎與邊界約束 (5px 動靜分離防誤觸 + clickKiller 超時保險) ---
        function clampContainerToViewport(x, y, w, h) {
            const minX = 10;
            const maxX = Math.max(10, window.innerWidth - w - 10);
            const minY = 10;
            const maxY = Math.max(10, window.innerHeight - h - 10);
            return {
                x: Math.max(minX, Math.min(x, maxX)),
                y: Math.max(minY, Math.min(y, maxY))
            };
        }


        function makeDraggable(element, handle, onDragEnd) {
            let isTracking = false;
            let isDragging = false;
            let startX = 0;
            let startY = 0;
            let origX = 0;
            let origY = 0;


            handle.addEventListener('pointerdown', (e) => {
                if (e.target.tagName === 'BUTTON' || e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') {
                    return;
                }
                isTracking = true;
                isDragging = false;
                startX = e.clientX;
                startY = e.clientY;


                const rect = element.getBoundingClientRect();
                origX = rect.left;
                origY = rect.top;


                handle.setPointerCapture(e.pointerId);
            });


            handle.addEventListener('pointermove', (e) => {
                if (!isTracking) return;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;


                if (!isDragging && Math.hypot(dx, dy) > 5) {
                    isDragging = true;
                }


                if (isDragging) {
                    const rect = element.getBoundingClientRect();
                    const clamped = clampContainerToViewport(origX + dx, origY + dy, rect.width, rect.height);
                    element.style.left = `${clamped.x}px`;
                    element.style.top = `${clamped.y}px`;
                    element.style.right = 'auto';
                    element.style.bottom = 'auto';
                }
            });


            const endHandler = (e) => {
                if (!isTracking) return;
                try { handle.releasePointerCapture(e.pointerId); } catch (err) {}
                isTracking = false;


                if (isDragging) {
                    isDragging = false;
                    const clickKiller = (clickEvent) => {
                        clickEvent.stopImmediatePropagation();
                        clickEvent.preventDefault();
                    };
                    window.addEventListener('click', clickKiller, { capture: true, once: true });
                    setTimeout(() => {
                        window.removeEventListener('click', clickKiller, { capture: true });
                    }, 100);


                    const rect = element.getBoundingClientRect();
                    if (typeof onDragEnd === 'function') {
                        onDragEnd(rect.left, rect.top);
                    }
                }
            };


            handle.addEventListener('pointerup', endHandler);
            handle.addEventListener('pointercancel', endHandler);
        }


        // 局部更新單站懸浮子座標 (card / orb / dock) 防同站覆蓋
        function persistFloatingSubPos(subKey, coords) {
            mutateAndPersistConfig((latest) => {
                if (!latest.siteFloatingPositions || typeof latest.siteFloatingPositions !== 'object') {
                    latest.siteFloatingPositions = {};
                }
                const prevHostPos = (latest.siteFloatingPositions[currentHost] && typeof latest.siteFloatingPositions[currentHost] === 'object')
                    ? latest.siteFloatingPositions[currentHost]
                    : {};
                latest.siteFloatingPositions[currentHost] = {
                    ...prevHostPos,
                    [subKey]: coords
                };
            });
        }


        // --- 萃取分類與計數 ---
        function extractCategories() {
            const catSet = new Set();
            catSet.add('全部');
            config.templates.forEach(t => catSet.add(t.category || '一般'));
            config.cloudTemplates.forEach(t => catSet.add(t.category || '一般'));
            return Array.from(catSet);
        }


        function getCategoryCounts(category, track) {
            if (category === '全部') {
                return track === 'local' ? config.templates.length : config.cloudTemplates.length;
            }
            if (track === 'local') {
                return config.templates.filter(t => (t.category || '一般') === category).length;
            } else {
                return config.cloudTemplates.filter(t => (t.category || '一般') === category).length;
            }
        }


        // --- 膠囊文字格式化演算法 ---
        function formatCategoryButtonText(categoryName, count, showCount) {
            if (showCount) {
                return `${categoryName} (${count})`;
            }
            return categoryName;
        }


        // --- 建立主卡片 DOM 實體 ---
        function createInjectorCardDOM() {
            const injector = document.createElement('div');
            injector.id = 'gas-template-injector';


            const effectiveFloating = isEffectivelyFloating();


            // 佈局模式 Class 標記
            const layoutMode = config.categoryLayoutMode || 'wrap';
            injector.classList.add(layoutMode === 'wrap' ? 'gas-layout-wrap' : 'gas-layout-scroll');


            // 容器 CSS 變數掛載
            const miniFs = getMiniBtnFontSize();
            injector.style.setProperty('--gas-mini-btn-fs', `${miniFs}px`);


            if (effectiveFloating) {
                injector.classList.add('gas-floating-mode');


                // 手動拉伸記憶寬度套用 (240 ~ 450)
                if (config.siteCardWidths && config.siteCardWidths[currentHost]) {
                    const savedW = config.siteCardWidths[currentHost];
                    if (savedW >= MIN_CARD_WIDTH && savedW <= MAX_CARD_WIDTH) {
                        injector.style.setProperty('width', `${savedW}px`, 'important');
                    }
                }


                // 監聽手動拉伸寬度並定點合併持久化記憶
                let preResizeWidth = 0;
                injector.addEventListener('pointerdown', () => {
                    preResizeWidth = Math.round(injector.getBoundingClientRect().width);
                });
                injector.addEventListener('pointerup', () => {
                    setTimeout(() => {
                        const newW = Math.round(injector.getBoundingClientRect().width);
                        if (Math.abs(newW - preResizeWidth) > 3) {
                            const clampedW = Math.max(MIN_CARD_WIDTH, Math.min(MAX_CARD_WIDTH, newW));
                            injector.style.setProperty('width', `${clampedW}px`, 'important');
                            persistSiteDictPatch('siteCardWidths', currentHost, clampedW);
                        }
                    }, 50);
                });
            }


            // Row 1: ⚙️ | [🗕] | Font size | [插入]
            const rowTop = document.createElement('div');
            rowTop.className = 'gas-ui-row-top';


            const btnManage = document.createElement('button');
            btnManage.className = 'gas-btn-gear';
            btnManage.textContent = '⚙️';
            btnManage.title = '管理快速範本';
            btnManage.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                openManager();
            };
            nativeAppend.call(rowTop, btnManage);


            if (effectiveFloating && config.collapseMode !== 'disabled') {
                const btnCollapse = document.createElement('button');
                btnCollapse.className = 'gas-btn-collapse';
                btnCollapse.textContent = '🗕';
                btnCollapse.title = '收納為捷徑';
                btnCollapse.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setCurrentCollapsed(true);
                };
                nativeAppend.call(rowTop, btnCollapse);
            }


            const titleSpan = document.createElement('span');
            titleSpan.className = 'gas-ui-title';
            titleSpan.style.flexGrow = '1';
            nativeAppend.call(rowTop, titleSpan);


            const fontSizeSelect = document.createElement('select');
            fontSizeSelect.className = 'gas-font-size-select';
            const currentSize = getSiteFontSize();
            const standardSizes = [10, 12, 14, 16, 17, 18];
            const isCustom = !standardSizes.includes(currentSize);


            standardSizes.forEach(size => {
                const opt = document.createElement('option');
                opt.value = size;
                opt.textContent = `${size}px`;
                if (size === currentSize) opt.selected = true;
                nativeAppend.call(fontSizeSelect, opt);
            });


            const customOpt = document.createElement('option');
            customOpt.value = 'custom';
            customOpt.textContent = isCustom ? `${currentSize}px` : '自訂...';
            if (isCustom) customOpt.selected = true;
            nativeAppend.call(fontSizeSelect, customOpt);


            fontSizeSelect.onchange = (e) => {
                const val = e.target.value;
                let parsed;
                if (val === 'custom') {
                    const promptVal = prompt('請輸入自訂字型大小 (px)：', currentSize);
                    parsed = parseInt(promptVal);
                    if (isNaN(parsed) || parsed <= 0) {
                        fontSizeSelect.value = isCustom ? 'custom' : currentSize.toString();
                        return;
                    }
                } else {
                    parsed = parseInt(val);
                }
                mutateAndPersistConfig((latest) => {
                    if (!latest.siteFontSizes || typeof latest.siteFontSizes !== 'object') latest.siteFontSizes = {};
                    latest.siteFontSizes[currentHost] = parsed;
                    latest.fontSize = parsed;
                });
                injectUI(true);
            };
            nativeAppend.call(rowTop, fontSizeSelect);


            const btnInsert = document.createElement('button');
            btnInsert.className = 'gas-btn-insert';
            btnInsert.textContent = '插入';
            btnInsert.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                performInsert();
            };
            nativeAppend.call(rowTop, btnInsert);


            // Row 2: 膠囊指示器
            const rowMid = document.createElement('div');
            rowMid.className = 'gas-ui-row-mid';


            const indicatorsWrapper = document.createElement('div');
            indicatorsWrapper.className = 'gas-track-indicators';


            const indLocal = document.createElement('button');
            indLocal.id = 'gas-indicator-local';
            indLocal.className = 'gas-indicator-btn';
            const ledLocal = document.createElement('span');
            ledLocal.className = 'gas-led';
            nativeAppend.call(indLocal, ledLocal);
            nativeAppend.call(indLocal, document.createTextNode(' 本機'));


            const indCloud = document.createElement('button');
            indCloud.id = 'gas-indicator-cloud';
            indCloud.className = 'gas-indicator-btn';
            const ledCloud = document.createElement('span');
            ledCloud.className = 'gas-led';
            nativeAppend.call(indCloud, ledCloud);
            nativeAppend.call(indCloud, document.createTextNode(' 雲端'));


            nativeAppend.call(indicatorsWrapper, indLocal);
            nativeAppend.call(indicatorsWrapper, indCloud);
            nativeAppend.call(rowMid, indicatorsWrapper);


            // Row 3: 分類膠囊列
            const catBar = document.createElement('div');
            catBar.className = 'gas-category-bar';


            if (layoutMode === 'scroll') {
                catBar.addEventListener('wheel', (e) => {
                    if (e.deltaY !== 0) {
                        e.preventDefault();
                        catBar.scrollLeft += e.deltaY;
                    }
                }, { passive: false });
            }


            // Row 4: A 軌下拉選單容器
            const rowItemA = document.createElement('div');
            rowItemA.className = 'gas-ui-row-item';


            const selectLocal = document.createElement('select');
            selectLocal.id = 'gas-select-local';
            selectLocal.className = 'gas-select';
            selectLocal.style.fontSize = `${getSiteFontSize()}px`;
            nativeAppend.call(rowItemA, selectLocal);


            // Row 5: B 軌下拉選單容器
            const rowItemB = document.createElement('div');
            rowItemB.className = 'gas-ui-row-item';


            const selectCloud = document.createElement('select');
            selectCloud.id = 'gas-select-cloud';
            selectCloud.className = 'gas-select';
            selectCloud.style.fontSize = `${getSiteFontSize()}px`;
            nativeAppend.call(rowItemB, selectCloud);


            // 下拉選單滑鼠滾輪項次切換與循環演算法通用綁定器
            function attachSelectWheelNavigation(selectEl) {
                selectEl.addEventListener('wheel', (e) => {
                    if (selectEl.disabled || selectEl.options.length <= 1) return;
                    if (selectEl.value === '' || (selectEl.selectedOptions[0] && selectEl.selectedOptions[0].disabled)) return;


                    e.preventDefault();
                    e.stopPropagation();


                    const step = e.deltaY > 0 ? 1 : (e.deltaY < 0 ? -1 : 0);
                    if (step === 0) return;


                    const len = selectEl.options.length;
                    const cur = selectEl.selectedIndex;
                    const enableLoop = config.enableSelectLoop !== false;
                    let next = cur;


                    if (enableLoop) {
                        next = (cur + step + len) % len;
                    } else {
                        next = Math.max(0, Math.min(len - 1, cur + step));
                    }


                    if (next !== cur) {
                        selectEl.selectedIndex = next;
                        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                }, { passive: false });
            }


            attachSelectWheelNavigation(selectLocal);
            attachSelectWheelNavigation(selectCloud);


            // 【P0 物理紅線】：僅更新膠囊標籤按鈕的文字、高對比動態色彩與分組預設軌道！
            function updateCategoryBarOnly() {
                catBar.textContent = '';
                const allCategories = extractCategories();
                const showCount = config.showCategoryCount !== false;
                const colors = config.categoryColors || {};


                allCategories.forEach(cat => {
                    const count = getCategoryCounts(cat, sessionActiveTrack);
                    const btn = document.createElement('button');
                    const isActive = cat === currentSelectedCategory;
                    btn.className = 'gas-cat-btn' + (isActive ? ' active' : '') + (count === 0 ? ' empty-cat' : '');
                    
                    btn.textContent = formatCategoryButtonText(cat, count, showCount);
                    btn.title = count === 0 ? '當前軌道此分類無內容' : `分類：${cat} (${count} 筆)`;


                    // 行內樣式動態級聯著色 (YIQ 亮度自適應對比度文字色)
                    const customColor = normalizeHexColor(colors[cat]);
                    if (customColor) {
                        if (isActive) {
                            btn.style.backgroundColor = customColor;
                            btn.style.borderColor = customColor;
                            btn.style.color = getContrastTextColor(customColor);
                            btn.style.fontWeight = 'bold';
                        } else {
                            btn.style.border = `1px solid ${customColor}`;
                            btn.style.backgroundColor = `${customColor}22`;
                            btn.style.color = '#ffffff';
                        }
                    }


                    btn.onclick = (e) => {
                        e.preventDefault();
                        currentSelectedCategory = cat;


                        // 分類預設軌道決策 + 無項目智慧尋優補底
                        const preset = (cat !== '全部' && config.categoryDefaultTracks && config.categoryDefaultTracks[cat])
                            ? config.categoryDefaultTracks[cat]
                            : '';
                        let nextTrack = (preset === 'local' || preset === 'cloud') ? preset : sessionActiveTrack;
                        const altTrack = nextTrack === 'local' ? 'cloud' : 'local';
                        const curCount = getCategoryCounts(cat, nextTrack);
                        const altCount = getCategoryCounts(cat, altTrack);


                        if (curCount === 0 && altCount > 0) {
                            nextTrack = altTrack;
                        }


                        if (nextTrack !== sessionActiveTrack) {
                            hasManualTrackSwitch = true;
                            setTrackState(nextTrack);
                        }


                        refreshSelectDropdowns();
                    };
                    nativeAppend.call(catBar, btn);
                });
            }


            // 【P0 物理紅線】：僅在真正切換分類標籤時才執行下拉選單重建，且記住原先選取的項目
            function refreshSelectDropdowns() {
                const prevLocalVal = selectLocal.value;
                const prevCloudVal = selectCloud.value;


                // 1. 刷新 Local Select
                selectLocal.textContent = '';
                const ordered = getOrderedTemplates();
                const filteredLocal = ordered.filter(t => currentSelectedCategory === '全部' || (t.category || '一般') === currentSelectedCategory);


                if (filteredLocal.length === 0) {
                    const opt = document.createElement('option');
                    opt.disabled = true;
                    opt.selected = true;
                    opt.textContent = '(無符合項目)';
                    nativeAppend.call(selectLocal, opt);
                    selectLocal.disabled = true;
                } else {
                    selectLocal.disabled = false;
                    let foundPrevious = false;
                    filteredLocal.forEach((item) => {
                        const opt = document.createElement('option');
                        opt.value = item.id;
                        opt.textContent = config.showPrefix ? `[本機] ${item.title}` : item.title;
                        if (item.id === prevLocalVal) {
                            opt.selected = true;
                            foundPrevious = true;
                        }
                        nativeAppend.call(selectLocal, opt);
                    });
                    if (!foundPrevious && filteredLocal.length > 0) {
                        selectLocal.selectedIndex = 0;
                    }
                }


                // 2. 刷新 Cloud Select
                selectCloud.textContent = '';
                const filteredCloud = [];
                config.cloudTemplates.forEach((t, idx) => {
                    if (currentSelectedCategory === '全部' || (t.category || '一般') === currentSelectedCategory) {
                        filteredCloud.push({ item: t, originalIdx: idx });
                    }
                });


                if (filteredCloud.length === 0) {
                    const opt = document.createElement('option');
                    opt.disabled = true;
                    opt.selected = true;
                    opt.textContent = '(無符合項目)';
                    nativeAppend.call(selectCloud, opt);
                    selectCloud.disabled = true;
                } else {
                    selectCloud.disabled = false;
                    let foundPrevious = false;
                    filteredCloud.forEach(({ item, originalIdx }) => {
                        const opt = document.createElement('option');
                        opt.value = originalIdx.toString();
                        opt.textContent = config.showPrefix ? `[雲端] ${item.title}` : item.title;
                        if (originalIdx.toString() === prevCloudVal) {
                            opt.selected = true;
                            foundPrevious = true;
                        }
                        nativeAppend.call(selectCloud, opt);
                    });
                    if (!foundPrevious && filteredCloud.length > 0) {
                        selectCloud.selectedIndex = 0;
                    }
                }


                // 3. 同步更新膠囊按鈕狀態
                updateCategoryBarOnly();
            }


            // 【P0 物理紅線】：設定軌道狀態時，僅更新分頁記憶體 sessionActiveTrack、外觀與計數，嚴禁寫入 Storage 或清空 Select Dropdown！
            const setTrackState = (track) => {
                sessionActiveTrack = track === 'cloud' ? 'cloud' : 'local';


                if (sessionActiveTrack === 'local') {
                    indLocal.classList.add('active');
                    indCloud.classList.remove('active');
                } else {
                    indCloud.classList.add('active');
                    indLocal.classList.remove('active');
                }


                updateCategoryBarOnly();
            };


            // 初次裝配：構建選單
            refreshSelectDropdowns();


            // 初始高亮
            if (sessionActiveTrack === 'local') {
                indLocal.classList.add('active');
                indCloud.classList.remove('active');
            } else {
                indCloud.classList.add('active');
                indLocal.classList.remove('active');
            }


            indLocal.onclick = (e) => { e.preventDefault(); hasManualTrackSwitch = true; setTrackState('local'); };
            indCloud.onclick = (e) => { e.preventDefault(); hasManualTrackSwitch = true; setTrackState('cloud'); };


            selectLocal.onchange = () => {
                if (sessionActiveTrack !== 'local') { hasManualTrackSwitch = true; setTrackState('local'); }
            };
            selectLocal.onclick = () => {
                if (sessionActiveTrack !== 'local') { hasManualTrackSwitch = true; setTrackState('local'); }
            };
            selectCloud.onchange = () => {
                if (sessionActiveTrack !== 'cloud') { hasManualTrackSwitch = true; setTrackState('cloud'); }
            };
            selectCloud.onclick = () => {
                if (sessionActiveTrack !== 'cloud') { hasManualTrackSwitch = true; setTrackState('cloud'); }
            };


            nativeAppend.call(injector, rowTop);
            nativeAppend.call(injector, rowMid);
            nativeAppend.call(injector, catBar);
            nativeAppend.call(rowItemA, selectLocal);
            nativeAppend.call(rowItemB, selectCloud);
            nativeAppend.call(injector, rowItemA);
            nativeAppend.call(injector, rowItemB);


            if (effectiveFloating) {
                makeDraggable(injector, rowTop, (x, y) => {
                    persistFloatingSubPos('card', { left: x, top: y });
                });
            }


            return injector;
        }


        // --- 建立收納態組件 (dockUp clickKiller 超時保險) ---
        function createCollapsedComponentDOM() {
            if (config.collapseMode === 'orb') {
                const orb = document.createElement('div');
                orb.id = 'gas-floating-orb';
                const icon = document.createElement('span');
                icon.className = 'gas-orb-icon';
                icon.textContent = '🎯';
                nativeAppend.call(orb, icon);


                orb.onclick = () => setCurrentCollapsed(false);


                makeDraggable(orb, orb, (x, y) => {
                    persistFloatingSubPos('orb', { left: x, top: y });
                });


                return orb;
            } else if (config.collapseMode === 'dock') {
                const dock = document.createElement('div');
                dock.id = 'gas-edge-dock';
                dock.className = config.dockSide === 'right' ? 'dock-right' : 'dock-left';
                const handle = document.createElement('div');
                handle.className = 'gas-dock-handle';
                handle.textContent = config.dockSide === 'right' ? '‹' : '›';
                nativeAppend.call(dock, handle);


                dock.onclick = () => setCurrentCollapsed(false);


                let isTracking = false;
                let isDragging = false;
                let startY = 0;
                let origY = 0;


                dock.addEventListener('pointerdown', (e) => {
                    isTracking = true;
                    isDragging = false;
                    startY = e.clientY;
                    origY = dock.getBoundingClientRect().top;
                    dock.setPointerCapture(e.pointerId);
                });


                dock.addEventListener('pointermove', (e) => {
                    if (!isTracking) return;
                    const dy = e.clientY - startY;
                    if (!isDragging && Math.abs(dy) > 5) isDragging = true;
                    if (isDragging) {
                        const clampedY = Math.max(10, Math.min(origY + dy, window.innerHeight - 80));
                        dock.style.top = `${clampedY}px`;
                    }
                });


                const dockUp = (e) => {
                    if (!isTracking) return;
                    try { dock.releasePointerCapture(e.pointerId); } catch (err) {}
                    isTracking = false;
                    if (isDragging) {
                        isDragging = false;
                        const clickKiller = (ev) => {
                            ev.stopImmediatePropagation();
                            ev.preventDefault();
                        };
                        window.addEventListener('click', clickKiller, { capture: true, once: true });
                        setTimeout(() => {
                            window.removeEventListener('click', clickKiller, { capture: true });
                        }, 100);


                        persistFloatingSubPos('dock', { top: dock.getBoundingClientRect().top });
                    }
                };


                dock.addEventListener('pointerup', dockUp);
                dock.addEventListener('pointercancel', dockUp);


                return dock;
            }
            return null;
        }


        // --- 渲染懸浮模式位置與展開/收納狀態 (納入降級懸浮態) ---
        function renderFloatingState() {
            const injector = document.getElementById('gas-template-injector');
            let orb = document.getElementById('gas-floating-orb');
            let dock = document.getElementById('gas-edge-dock');


            if (!isEffectivelyFloating()) {
                safeRemove(orb);
                safeRemove(dock);
                if (injector) injector.classList.remove('gas-collapsed');
                return;
            }


            const collapsed = isCurrentCollapsed();
            const hostPositions = (config.siteFloatingPositions && config.siteFloatingPositions[currentHost]) || {};


            if (collapsed) {
                if (injector) injector.classList.add('gas-collapsed');


                if (config.collapseMode === 'orb') {
                    safeRemove(dock);
                    if (!orb) {
                        orb = createCollapsedComponentDOM();
                        if (orb) nativeAppend.call(document.body, orb);
                    }
                    if (orb) {
                        const pos = hostPositions.orb || { left: 24, top: Math.max(10, window.innerHeight - 120) };
                        const clamped = clampContainerToViewport(pos.left, pos.top, 36, 36);
                        orb.style.left = `${clamped.x}px`;
                        orb.style.top = `${clamped.y}px`;
                        orb.style.right = 'auto';
                        orb.style.bottom = 'auto';
                    }
                } else if (config.collapseMode === 'dock') {
                    safeRemove(orb);
                    if (!dock) {
                        dock = createCollapsedComponentDOM();
                        if (dock) nativeAppend.call(document.body, dock);
                    }
                    if (dock) {
                        const top = (hostPositions.dock && hostPositions.dock.top) || 200;
                        const clampedY = Math.max(10, Math.min(top, window.innerHeight - 80));
                        dock.style.top = `${clampedY}px`;
                    }
                } else {
                    safeRemove(orb);
                    safeRemove(dock);
                }
            } else {
                safeRemove(orb);
                safeRemove(dock);
                if (injector) {
                    injector.classList.remove('gas-collapsed');
                    const pos = hostPositions.card || { left: 24, top: Math.max(10, window.innerHeight - 250) };


                    const cardW = injector.offsetWidth || (config.siteCardWidths && config.siteCardWidths[currentHost]) || 255;
                    const cardH = injector.offsetHeight || 220;


                    const clamped = clampContainerToViewport(pos.left, pos.top, cardW, cardH);
                    injector.style.left = `${clamped.x}px`;
                    injector.style.top = `${clamped.y}px`;
                    injector.style.right = 'auto';
                    injector.style.bottom = 'auto';
                }
            }
        }


        // --- AI Studio footer 左側可用淨寬動態計算與節點同步 (FIX-AIS-LEFT-DOCK) ---
        function disconnectAisResizeObserver() {
            if (aisResizeObserver) {
                try { aisResizeObserver.disconnect(); } catch (e) {}
                aisResizeObserver = null;
            }
            aisObservedEl = null;
        }


        function findAiStudioFooterAnchor() {
            let footerAnchor = document.querySelector('ms-prompt-box div.prompt-box-container');
            if (!footerAnchor) footerAnchor = document.querySelector('ms-prompt-box');
            if (!footerAnchor) footerAnchor = document.querySelector('footer.ng-star-inserted');
            if (!footerAnchor) footerAnchor = document.querySelector('section.chunk-editor-main');
            return footerAnchor;
        }


        function measureAiStudioFooterLayout(footerAnchor) {
            const pbR = footerAnchor.getBoundingClientRect();
            if (!pbR || pbR.width === 0) {
                return { widthZero: true, availW: 0, clipEl: null };
            }
            let clipL = 0;
            let clipEl = null;
            let anc = footerAnchor.parentElement;
            while (anc && anc !== document.body && anc !== document.documentElement) {
                const st = window.getComputedStyle(anc);
                const ox = st ? st.overflowX : '';
                if (ox === 'hidden' || ox === 'clip' || ox === 'auto') {
                    clipEl = anc;
                    const ar = anc.getBoundingClientRect();
                    if (ar && ar.left > clipL) {
                        clipL = ar.left;
                    }
                    break;
                }
                anc = anc.parentElement;
            }
            const navList = document.querySelectorAll('ms-navbar, nav');
            navList.forEach((navEl) => {
                const st = window.getComputedStyle(navEl);
                if (!st || st.display === 'none' || st.visibility === 'hidden') return;
                const nr = navEl.getBoundingClientRect();
                if (nr && nr.height > 200 && nr.width > 0 && nr.left < pbR.left && nr.right <= pbR.left + 20) {
                    if (nr.right > clipL) {
                        clipL = nr.right;
                    }
                }
            });
            return { widthZero: false, availW: pbR.left - clipL, clipEl };
        }


        function syncAiStudioFooterDock(footerAnchor, forceRebuild = false) {
            const metrics = measureAiStudioFooterLayout(footerAnchor);
            if (metrics.widthZero) return false;


            const existing = document.getElementById('gas-template-injector');
            let dockWrapper = document.getElementById('gas-ais-footer-dock');


            // 掛載單節點 ResizeObserver 追蹤 layout-main / footerAnchor 寬度變化
            const observeTarget = metrics.clipEl || footerAnchor;
            if (typeof ResizeObserver === 'function' && aisObservedEl !== observeTarget) {
                disconnectAisResizeObserver();
                aisObservedEl = observeTarget;
                aisResizeObserver = new ResizeObserver(() => {
                    if (currentHost.includes('aistudio.google.com') && getEffectivePosition() === 'footer' && !isEffectivelyFloating()) {
                        const liveAnchor = findAiStudioFooterAnchor();
                        if (liveAnchor && liveAnchor.parentNode) {
                            syncAiStudioFooterDock(liveAnchor, false);
                        }
                    }
                });
                aisResizeObserver.observe(observeTarget);
            }


            if (metrics.availW >= 210) {
                const dockW = Math.min(220, Math.floor(metrics.availW - 7));
                document.body.setAttribute('data-gas-platform', 'docked');


                if (!forceRebuild && dockWrapper && footerAnchor.contains(dockWrapper) && existing && dockWrapper.contains(existing)) {
                    dockWrapper.style.width = `${dockW}px`;
                    return true;
                }


                if (window.getComputedStyle(footerAnchor).position === 'static') {
                    footerAnchor.style.position = 'relative';
                }
                if (!dockWrapper) {
                    dockWrapper = document.createElement('div');
                    dockWrapper.id = 'gas-ais-footer-dock';
                }
                dockWrapper.style.width = `${dockW}px`;


                let card = null;
                if (!forceRebuild && existing) {
                    card = existing;
                } else {
                    if (existing) safeRemove(existing);
                    card = createInjectorCardDOM();
                }
                card.classList.remove('sidebar-injector', 'gas-floating-mode', 'gas-collapsed');
                if (!dockWrapper.contains(card)) {
                    nativeAppend.call(dockWrapper, card);
                }
                if (!footerAnchor.contains(dockWrapper)) {
                    nativeAppend.call(footerAnchor, dockWrapper);
                }
                return true;
            } else {
                // 窄屏平滑退回輸入框上方流式定位，搬移既有卡片保留選單選中項
                document.body.removeAttribute('data-gas-platform');
                let card = null;
                if (!forceRebuild && existing) {
                    card = existing;
                }
                if (forceRebuild && existing) {
                    safeRemove(existing);
                }
                if (!card) {
                    card = createInjectorCardDOM();
                }
                card.classList.remove('sidebar-injector', 'gas-floating-mode', 'gas-collapsed');


                if (dockWrapper) {
                    if (dockWrapper.contains(card)) {
                        try { nativeRemoveChild.call(dockWrapper, card); } catch (e) {}
                    }
                    safeRemove(dockWrapper);
                }


                if (card.parentNode !== footerAnchor.parentNode || card.nextSibling !== footerAnchor) {
                    nativeInsertBefore.call(footerAnchor.parentNode, card, footerAnchor);
                }
                return true;
            }
        }


        window.addEventListener('resize', () => {
            if (isEffectivelyFloating()) {
                renderFloatingState();
            } else if (currentHost.includes('aistudio.google.com') && getEffectivePosition() === 'footer') {
                const liveAnchor = findAiStudioFooterAnchor();
                if (liveAnchor && liveAnchor.parentNode) {
                    syncAiStudioFooterDock(liveAnchor, false);
                }
            }
        });


        // --- DeepSeek 導覽列四防線混合防禦錨點檢索器 ---
        function getDeepSeekSidebarAnchor() {
            // 防線 0：側欄收折守衛
            const sidebarContainer = document.querySelector('aside') ||
                                     document.querySelector('nav') ||
                                     document.querySelector('div[class*="sidebar"]') ||
                                     document.body.firstElementChild;
            if (sidebarContainer) {
                const sRect = sidebarContainer.getBoundingClientRect();
                if (sRect.width > 0 && sRect.width < 60) {
                    return null; // 收折窄條態，平滑降級至 Footer
                }
            }


            // 防線 1：結構特徵優先末端過濾
            const candidateNodes = Array.from(document.querySelectorAll('div[tabindex="0"], div[role="button"], button'));
            const bottomCandidates = candidateNodes.filter(el => {
                const r = el.getBoundingClientRect();
                return r.left >= 0 && r.left < 280 && r.bottom > (window.innerHeight - 120) && r.height >= 36;
            });


            if (bottomCandidates.length > 0) {
                const lastNode = bottomCandidates[bottomCandidates.length - 1];
                let curr = lastNode;
                while (curr && curr !== document.body) {
                    const r = curr.getBoundingClientRect();
                    const p = curr.parentElement;
                    const pr = p ? p.getBoundingClientRect() : null;
                    if (r.height >= 40 && r.height <= 90 && pr && pr.height > 150) {
                        return curr;
                    }
                    curr = curr.parentElement;
                }
                return lastNode;
            }


            // 防線 2：幾何座標保底採樣
            const hitEl = document.elementFromPoint(50, window.innerHeight - 30);
            if (hitEl && hitEl !== document.body && hitEl !== document.documentElement) {
                let curr = hitEl;
                while (curr && curr !== document.body) {
                    const r = curr.getBoundingClientRect();
                    const p = curr.parentElement;
                    const pr = p ? p.getBoundingClientRect() : null;
                    if (r.height >= 40 && r.height <= 90 && pr && pr.height > 150) {
                        return curr;
                    }
                    curr = curr.parentElement;
                }
            }


            return null; // 防線 3：皆未命中，降級至 Footer
        }


        // Perplexity 側邊欄常駐錨點檢索器 (精確鎖定升級列上方)
        function getPerplexitySidebarAnchor() {
            const upgradeBtn = Array.from(document.querySelectorAll('button, a, div[role="button"]')).find(el => {
                const t = el.textContent || '';
                return t.includes('升級') || t.includes('Upgrade');
            });


            let bottomWrapper = null;
            if (upgradeBtn) {
                bottomWrapper = upgradeBtn.closest('div.empty\\:hidden') ||
                                upgradeBtn.closest('div[class*="py-"]') ||
                                upgradeBtn.parentElement?.parentElement;
            }
            if (!bottomWrapper) {
                const acc = document.querySelector('div.flex.h-10');
                if (acc) bottomWrapper = acc.parentElement;
            }
            if (bottomWrapper && bottomWrapper.parentNode) {
                return bottomWrapper;
            }
            return null;
        }


        // --- UI 注入器分配與掛載 (含 SPA 異步水合延遲防早產降級機制) ---
        function injectUI(forceRebuild = false) {
            if (!document.body) return;
            const existing = document.getElementById('gas-template-injector');
            const existingOrb = document.getElementById('gas-floating-orb');
            const existingDock = document.getElementById('gas-edge-dock');


            const host = window.location.hostname;
            const effectivePos = getEffectivePosition();


            if (existing && !forceRebuild) {
                if (document.body.contains(existing)) {
                    if (isEffectivelyFloating()) {
                        renderFloatingState();
                        return;
                    }
                    if (host.includes('aistudio.google.com') && effectivePos === 'footer') {
                        const liveAnchor = findAiStudioFooterAnchor();
                        if (liveAnchor && liveAnchor.parentNode) {
                            syncAiStudioFooterDock(liveAnchor, false);
                            return;
                        }
                        if (existing.classList.contains('sidebar-injector')) {
                            disconnectAisResizeObserver();
                            return;
                        }
                        disconnectAisResizeObserver();
                        safeRemove(existing);
                        safeRemove(document.getElementById('gas-ais-footer-dock'));
                    } else {
                        return;
                    }
                } else {
                    safeRemove(existing);
                }
            } else if (!forceRebuild && isEffectivelyFloating() && isCurrentCollapsed() && (existingOrb || existingDock)) {
                renderFloatingState();
                return;
            } else if (existing && forceRebuild) {
                safeRemove(existing);
            }


            // 若強制重建或宿主節點曾卸載重試，清除降級旗標以重新探測正常錨點
            runtimeFallbackFloatingHost = null;


            // 優先支援懸浮模式 (含 ChatGPT / MiMo / Dola / Grok 預設 floating)
            if (effectivePos === 'floating') {
                disconnectAisResizeObserver();
                mountRetryMap[currentHost] = 0;
                document.body.removeAttribute('data-gas-platform');
                safeRemove(document.getElementById('gas-kimi-wrapper'));
                safeRemove(document.getElementById('gas-pplx-footer-dock'));
                safeRemove(document.getElementById('gas-ais-footer-dock'));
                safeRemove(document.getElementById('gas-mistral-wrapper'));
                safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                const injector = createInjectorCardDOM();
                nativeAppend.call(document.body, injector);
                renderFloatingState();
                return;
            }


            safeRemove(document.getElementById('gas-floating-orb'));
            safeRemove(document.getElementById('gas-edge-dock'));


            // 輔助函式：失聯自動降級懸浮保底 (連動 runtimeFallbackFloatingHost 與收納/拖拽)
            const fallbackToFloating = (reason) => {
                disconnectAisResizeObserver();
                runtimeFallbackFloatingHost = currentHost;
                document.body.removeAttribute('data-gas-platform');
                safeRemove(document.getElementById('gas-kimi-wrapper'));
                safeRemove(document.getElementById('gas-pplx-footer-dock'));
                safeRemove(document.getElementById('gas-ais-footer-dock'));
                safeRemove(document.getElementById('gas-mistral-wrapper'));
                safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                const injector = createInjectorCardDOM();
                nativeAppend.call(document.body, injector);
                renderFloatingState();
                showToast('⚠️ 未偵測到側欄或輸入框錨點，已自動切換為左側自由懸浮保底！', 'error');
            };


            // 輔助函式：SPA 水合延遲閘門決策 (4 次輪詢約 6 秒窗口)
            const handleMountMissing = (reason) => {
                const currentRetries = mountRetryMap[currentHost] || 0;
                if (currentRetries < 4) {
                    mountRetryMap[currentHost] = currentRetries + 1;
                    return; // 靜默返回，等待下次輪詢
                }
                mountRetryMap[currentHost] = 0;
                fallbackToFloating(reason);
            };


            // 輔助函式：外側懸掛掛載
            const mountDockedWrapper = (anchor, isKimiPlatform = false) => {
                disconnectAisResizeObserver();
                mountRetryMap[currentHost] = 0;
                runtimeFallbackFloatingHost = null;
                document.body.setAttribute('data-gas-platform', isKimiPlatform ? 'kimi' : 'docked');
                safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                safeRemove(document.getElementById('gas-pplx-footer-dock'));
                safeRemove(document.getElementById('gas-ais-footer-dock'));
                safeRemove(document.getElementById('gas-mistral-wrapper'));


                if (window.getComputedStyle(anchor).position === 'static') {
                    anchor.style.position = 'relative';
                }


                let kimiWrapper = document.getElementById('gas-kimi-wrapper');
                if (!kimiWrapper) {
                    kimiWrapper = document.createElement('div');
                    kimiWrapper.id = 'gas-kimi-wrapper';
                    kimiWrapper.className = 'gas-dock-wrapper';
                }


                const injector = createInjectorCardDOM();
                nativeAppend.call(kimiWrapper, injector);
                nativeAppend.call(anchor, kimiWrapper);
            };


            // 1. Google AI Studio 平台 (預設 sidebar；footer 左側動態外掛)
            if (host.includes('aistudio.google.com')) {
                safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                safeRemove(document.getElementById('gas-kimi-wrapper'));
                safeRemove(document.getElementById('gas-pplx-footer-dock'));


                if (effectivePos === 'sidebar') {
                    disconnectAisResizeObserver();
                    safeRemove(document.getElementById('gas-ais-footer-dock'));
                    const nav = document.querySelector('nav') || document.querySelector('ms-navbar');
                    const bottomActions = nav ? (nav.querySelector('.bottom-actions') || nav.querySelector('div[class*="empty-space"]') || nav.lastElementChild) : null;
                    if (nav && bottomActions && bottomActions.parentNode) {
                        mountRetryMap[currentHost] = 0;
                        document.body.removeAttribute('data-gas-platform');
                        const injector = createInjectorCardDOM();
                        injector.classList.add('sidebar-injector');
                        nativeInsertBefore.call(bottomActions.parentNode, injector, bottomActions);
                        return;
                    }
                    handleMountMissing('AI Studio sidebar bottom-actions not found');
                    return;
                } else {
                    // footer 模式左側動態外掛優先檢索鏈
                    const footerAnchor = findAiStudioFooterAnchor();
                    if (footerAnchor && footerAnchor.parentNode) {
                        if (syncAiStudioFooterDock(footerAnchor, forceRebuild)) {
                            mountRetryMap[currentHost] = 0;
                            return;
                        }
                        handleMountMissing('AI Studio footerAnchor width is 0');
                        return;
                    }


                    disconnectAisResizeObserver();
                    safeRemove(document.getElementById('gas-ais-footer-dock'));


                    // 次級智慧駐留機制 (/library 等無輸入框路由)
                    const nav = document.querySelector('nav') || document.querySelector('ms-navbar');
                    const bottomActions = nav ? (nav.querySelector('.bottom-actions') || nav.querySelector('div[class*="empty-space"]') || nav.lastElementChild) : null;
                    if (nav && bottomActions && bottomActions.parentNode) {
                        mountRetryMap[currentHost] = 0;
                        document.body.removeAttribute('data-gas-platform');
                        const injector = createInjectorCardDOM();
                        injector.classList.add('sidebar-injector');
                        nativeInsertBefore.call(bottomActions.parentNode, injector, bottomActions);
                        return;
                    }


                    handleMountMissing('AI Studio prompt-box & secondary nav retention not found');
                    return;
                }
            }


            disconnectAisResizeObserver();
            safeRemove(document.getElementById('gas-ais-footer-dock'));


            // 2. DeepSeek 平台
            if (host.includes('chat.deepseek.com')) {
                if (effectivePos === 'sidebar') {
                    const anchor = getDeepSeekSidebarAnchor();
                    if (anchor && anchor.parentNode) {
                        mountRetryMap[currentHost] = 0;
                        document.body.removeAttribute('data-gas-platform');
                        safeRemove(document.getElementById('gas-kimi-wrapper'));
                        safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                        safeRemove(document.getElementById('gas-pplx-footer-dock'));
                        const injector = createInjectorCardDOM();
                        injector.classList.add('sidebar-injector');
                        nativeInsertBefore.call(anchor.parentNode, injector, anchor);
                        return;
                    }
                }


                // footer 模式 (或 sidebar 降級)
                const target = getTargetInput();
                let anchor = null;
                if (target) {
                    anchor = target.parentElement?.parentElement?.parentElement?.parentElement ||
                             target.parentElement?.parentElement?.parentElement;
                }
                if (anchor) {
                    mountDockedWrapper(anchor, false);
                    return;
                }
                handleMountMissing('DeepSeek input wrapper anchor not found');
                return;
            }


            // 3. Z.AI 平台
            if (host.includes('chat.z.ai')) {
                if (effectivePos === 'sidebar') {
                    const aside = document.querySelector('aside') || document.querySelector('#sidebar');
                    if (aside) {
                        const settingBtn = aside.querySelector('button[aria-label*="Setting"]') ||
                                           aside.querySelector('button[aria-label*="setting"]') ||
                                           aside.querySelector('button[aria-label*="设置"]');
                        const userBarAnchor = settingBtn ?
                            (settingBtn.closest('div[class*="user-bar"]') || settingBtn.closest('div.mt-auto') || settingBtn.closest('div[class*="border-t"]') || settingBtn.parentElement) :
                            aside.lastElementChild;
                        if (userBarAnchor && userBarAnchor.parentNode) {
                            mountRetryMap[currentHost] = 0;
                            document.body.removeAttribute('data-gas-platform');
                            safeRemove(document.getElementById('gas-kimi-wrapper'));
                            safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                            safeRemove(document.getElementById('gas-pplx-footer-dock'));
                            const injector = createInjectorCardDOM();
                            injector.classList.add('sidebar-injector');
                            nativeInsertBefore.call(userBarAnchor.parentNode, injector, userBarAnchor);
                            return;
                        }
                    }
                    handleMountMissing('Z.AI sidebar anchor not found');
                    return;
                } else {
                    const target = getTargetInput();
                    const anchor = target ? (target.closest('div.rounded-xl') || target.parentElement?.parentElement) : null;
                    if (anchor) {
                        mountDockedWrapper(anchor, false);
                        return;
                    }
                    handleMountMissing('Z.AI chat input card anchor not found');
                    return;
                }
            }


            // 4. MiniMax Agent & Code 平台 (放寬至 minimax.io 同源復用)
            if (host.includes('minimax.io')) {
                if (effectivePos === 'sidebar') {
                    const baseCard = document.querySelector('div[data-testid="sidebar-base-card"]');
                    if (baseCard) {
                        const bottomCardAnchor = baseCard.querySelector('div.relative.flex-shrink-0') || baseCard.lastElementChild;
                        if (bottomCardAnchor && bottomCardAnchor.parentNode) {
                            mountRetryMap[currentHost] = 0;
                            document.body.removeAttribute('data-gas-platform');
                            safeRemove(document.getElementById('gas-kimi-wrapper'));
                            safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                            safeRemove(document.getElementById('gas-pplx-footer-dock'));
                            const injector = createInjectorCardDOM();
                            injector.classList.add('sidebar-injector');
                            nativeInsertBefore.call(bottomCardAnchor.parentNode, injector, bottomCardAnchor);
                            return;
                        }
                    }
                    handleMountMissing('MiniMax sidebar base card not found');
                    return;
                } else {
                    const target = getTargetInput();
                    const anchor = target ? (target.closest('.rich-text-wrapper')?.parentElement?.parentElement || target.closest('div[data-testid="message-textarea"]')?.parentElement) : null;
                    if (anchor) {
                        mountDockedWrapper(anchor, false);
                        return;
                    }
                    handleMountMissing('MiniMax message textarea outer card not found');
                    return;
                }
            }


            // 5. 通義千問 Qwen 平台
            if (host.includes('chat.qwen.ai')) {
                if (effectivePos === 'sidebar') {
                    const sidebarSide = document.querySelector('div.sidebar-side') || document.querySelector('aside');
                    if (sidebarSide) {
                        const bottomUserBar = sidebarSide.lastElementChild;
                        if (bottomUserBar && bottomUserBar.parentNode) {
                            mountRetryMap[currentHost] = 0;
                            document.body.removeAttribute('data-gas-platform');
                            safeRemove(document.getElementById('gas-kimi-wrapper'));
                            safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                            safeRemove(document.getElementById('gas-pplx-footer-dock'));
                            const injector = createInjectorCardDOM();
                            injector.classList.add('sidebar-injector');
                            nativeInsertBefore.call(bottomUserBar.parentNode, injector, bottomUserBar);
                            return;
                        }
                    }
                    handleMountMissing('Qwen sidebar-side not found');
                    return;
                } else {
                    const target = getTargetInput();
                    const anchor = document.querySelector('.message-input-wrapper') ||
                                   document.querySelector('.message-input') ||
                                   (target ? (target.closest('.message-input-wrapper') || target.closest('.message-input')) : null);
                    if (anchor) {
                        mountDockedWrapper(anchor, false);
                        return;
                    }
                    handleMountMissing('Qwen message input wrapper not found');
                    return;
                }
            }


            // 6. Kimi 平台 (雙態兼顧)
            if (host.includes('kimi.ai') || host.includes('moonshot.cn') || host.includes('kimi.com')) {
                if (effectivePos === 'sidebar') {
                    const aside = document.querySelector('aside');
                    const nextSidebarFooter = aside ? (aside.querySelector('.next-sidebar__footer') || document.querySelector('.next-sidebar__footer') || aside.lastElementChild) : null;
                    if (aside && nextSidebarFooter && nextSidebarFooter.parentNode) {
                        mountRetryMap[currentHost] = 0;
                        document.body.removeAttribute('data-gas-platform');
                        safeRemove(document.getElementById('gas-kimi-wrapper'));
                        safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                        safeRemove(document.getElementById('gas-pplx-footer-dock'));
                        const injector = createInjectorCardDOM();
                        injector.classList.add('sidebar-injector');
                        nativeInsertBefore.call(nextSidebarFooter.parentNode, injector, nextSidebarFooter);
                        return;
                    }
                    handleMountMissing('Kimi sidebar footer not found');
                    return;
                } else {
                    let anchor = document.querySelector('.chat-editor-wrap') ||
                                 document.querySelector('.chat-editor') ||
                                 document.querySelector('.chat-action .chat-editor') ||
                                 document.querySelector('.chat-action') ||
                                 document.querySelector('#chat-container .chat-editor');
                    if (anchor) {
                        mountDockedWrapper(anchor, true);
                        return;
                    }
                    handleMountMissing('Kimi chat editor wrapper not found');
                    return;
                }
            }


            // 7. Perplexity 平台 (雙態精確掛載：完全杜絕 Radix 誤殺與內層裁切)
            if (host.includes('perplexity.ai')) {
                if (effectivePos === 'sidebar') {
                    const bottomCardAnchor = getPerplexitySidebarAnchor();
                    if (bottomCardAnchor && bottomCardAnchor.parentNode) {
                        mountRetryMap[currentHost] = 0;
                        document.body.removeAttribute('data-gas-platform');
                        safeRemove(document.getElementById('gas-kimi-wrapper'));
                        safeRemove(document.getElementById('gas-pplx-footer-dock'));
                        safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));


                        const injector = createInjectorCardDOM();
                        injector.classList.add('sidebar-injector');
                        nativeInsertBefore.call(bottomCardAnchor.parentNode, injector, bottomCardAnchor);
                        return;
                    }
                    handleMountMissing('Perplexity sidebar bottom wrapper not found');
                    return;
                } else {
                    const target = getTargetInput();
                    const chatCard = target ? (
                        target.closest('div[class*="rounded-[20px]"]') ||
                        target.closest('form') ||
                        target.parentElement?.parentElement?.parentElement
                    ) : null;


                    if (chatCard && chatCard.parentNode) {
                        mountRetryMap[currentHost] = 0;
                        document.body.removeAttribute('data-gas-platform');
                        safeRemove(document.getElementById('gas-pplx-footer-dock'));
                        safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
                        safeRemove(document.getElementById('gas-kimi-wrapper'));


                        if (window.getComputedStyle(chatCard).position === 'static') {
                            chatCard.style.position = 'relative';
                        }


                        let dockWrapper = document.getElementById('gas-pplx-footer-dock');
                        if (!dockWrapper) {
                            dockWrapper = document.createElement('div');
                            dockWrapper.id = 'gas-pplx-footer-dock';
                            dockWrapper.className = 'gas-dock-wrapper';
                            dockWrapper.style.cssText = 'position: absolute !important; right: 100% !important; bottom: 0px !important; margin-right: 12px !important; width: 220px !important; z-index: 1000 !important;';
                        }


                        const injector = createInjectorCardDOM();
                        nativeAppend.call(dockWrapper, injector);
                        nativeAppend.call(chatCard, dockWrapper);
                        return;
                    }
                    handleMountMissing('Perplexity chat card anchor not found');
                    return;
                }
            }


            // 8. Mistral Console 畫布與 Playground 容錯掛載
            if (host.includes('console.mistral.ai') && effectivePos === 'footer') {
                const instTextarea = document.querySelector('textarea#instructions') || 
                                     document.querySelector('textarea[name="instructions"]') ||
                                     document.querySelector('textarea[placeholder*="system" i]') ||
                                     document.querySelector('textarea[placeholder*="Type a message"]') ||
                                     document.querySelector('textarea');


                const instCard = instTextarea ? (instTextarea.closest('div[class*="rounded"]') || instTextarea.parentElement) : null;


                if (instCard) {
                    mountRetryMap[currentHost] = 0;
                    document.body.removeAttribute('data-gas-platform');
                    safeRemove(document.getElementById('gas-mistral-wrapper'));
                    safeRemove(document.getElementById('gas-kimi-wrapper'));
                    safeRemove(document.getElementById('gas-pplx-footer-dock'));
                    safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));


                    if (window.getComputedStyle(instCard).position === 'static') {
                        instCard.style.position = 'relative';
                    }
                    instCard.style.setProperty('overflow', 'visible', 'important');


                    let mistralWrapper = document.getElementById('gas-mistral-wrapper');
                    if (!mistralWrapper) {
                        mistralWrapper = document.createElement('div');
                        mistralWrapper.id = 'gas-mistral-wrapper';
                        mistralWrapper.style.cssText = 'position: absolute !important; right: 12px !important; bottom: 12px !important; z-index: 50 !important; width: 220px !important; display: flex !important; flex-direction: column-reverse !important; align-items: flex-end !important; user-select: none !important;';
                    }


                    const injector = createInjectorCardDOM();
                    nativeAppend.call(mistralWrapper, injector);
                    nativeAppend.call(instCard, mistralWrapper);
                    return;
                }
                handleMountMissing('Mistral canvas instructions/chat card anchor not found');
                return;
            }


            // 9. 智譜 BigModel 平台
            if (host.includes('bigmodel.cn')) {
                const target = getTargetInput();
                const anchor = document.querySelector('.search-box') ||
                               document.querySelector('.search-box-container') ||
                               (target ? (target.closest('.search-box') || target.closest('.search-box-container')) : null);
                if (anchor) {
                    mountDockedWrapper(anchor, false);
                    return;
                }
                handleMountMissing('BigModel search box anchor not found');
                return;
            }


            // 10. 傳統流式嵌入群 (Mistral 側欄 / Hugging Face)
            safeRemove(document.getElementById('gas-sidebar-dock-wrapper'));
            safeRemove(document.getElementById('gas-kimi-wrapper'));
            safeRemove(document.getElementById('gas-pplx-footer-dock'));
            safeRemove(document.getElementById('gas-mistral-wrapper'));


            let target = null;
            let insertBeforeRef = null;


            if (host.includes('console.mistral.ai')) {
                const aside = document.querySelector('aside') || document.querySelector('div[class*="sidebar-wrapper"]');
                const userWorkspace = aside ? (aside.querySelector('div[class*="mt-auto"]') || aside.querySelector('div[class*="border-t"]') || aside.lastElementChild) : null;
                if (userWorkspace && userWorkspace.parentNode) {
                    target = userWorkspace.parentNode;
                    insertBeforeRef = userWorkspace;
                } else {
                    const scrollContainer = document.querySelector('div.-mx-3.min-h-0.overflow-y-auto') || document.querySelector('div[class*="overflow-y-auto"]');
                    if (scrollContainer && scrollContainer.parentNode) {
                        target = scrollContainer.parentNode;
                        insertBeforeRef = scrollContainer.nextSibling;
                    } else {
                        target = document.querySelector('aside nav') || document.querySelector('aside');
                    }
                }
            } else if (host.includes('huggingface.co')) {
                const scrollContainer = document.querySelector('nav div.scrollbar-custom');
                if (scrollContainer && scrollContainer.parentNode) {
                    target = scrollContainer.parentNode;
                    insertBeforeRef = scrollContainer.nextSibling;
                } else {
                    target = document.querySelector('nav');
                }
            }


            if (!target) {
                handleMountMissing('traditional stream target not found');
                return;
            }


            mountRetryMap[currentHost] = 0;
            document.body.removeAttribute('data-gas-platform');


            const injector = createInjectorCardDOM();
            injector.classList.add('sidebar-injector');


            if (insertBeforeRef) {
                nativeInsertBefore.call(target, injector, insertBeforeRef);
            } else {
                nativeAppend.call(target, injector);
            }
        }


        // --- 跨網域抓取資料 ---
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


        // --- CSV 解析器 (自動感應 2 欄與 3 欄雙軌相容) ---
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


            if (lines.length === 0) return [];


            let titleCol = 0;
            let contentCol = 1;
            let categoryCol = -1;
            let startIndex = 0;


            const header = lines[0].map(c => c.trim().toLowerCase());
            const hasHeader = header.some(h => ['title', 'name', '名稱', '範本', 'content', '內容', 'category', 'tag', '分類', '標籤', '分組'].includes(h));


            if (hasHeader) {
                startIndex = 1;
                header.forEach((h, idx) => {
                    if (/^(title|name|名稱|範本)$/i.test(h)) titleCol = idx;
                    else if (/^(content|內容)$/i.test(h)) contentCol = idx;
                    else if (/^(category|tag|分類|標籤|分組)$/i.test(h)) categoryCol = idx;
                });
            } else {
                if (lines[0].length >= 3) categoryCol = 2;
            }


            const templates = [];
            for (let i = startIndex; i < lines.length; i++) {
                const r = lines[i];
                if (r.length >= 2) {
                    const title = r[titleCol] ? r[titleCol].trim() : '';
                    const content = r[contentCol] !== undefined ? r[contentCol] : '';
                    let category = '一般';
                    if (categoryCol !== -1 && r[categoryCol] && r[categoryCol].trim() !== '') {
                        category = r[categoryCol].trim();
                    }
                    if (title) {
                        templates.push({ id: generateId(), title, content, category });
                    }
                }
            }
            return templates;
        }


        // --- 快取與寫前合併粒度分離儲存發送 ---
        function saveAllDataExternally(localTemplates, cloudTemplates, localSheetUrl, localJsonSyncUrl, localShowPrefix, localCustomLinks, newPrefs = {}, scopeOpts = {}) {
            mutateAndPersistConfig((latest) => {
                if (scopeOpts.updateLocal) {
                    latest.templates = JSON.parse(JSON.stringify(localTemplates));
                }
                if (scopeOpts.updateCloud) {
                    latest.cloudTemplates = JSON.parse(JSON.stringify(cloudTemplates));
                }
                if (scopeOpts.updateMeta) {
                    latest.sheetUrl = localSheetUrl;
                    latest.jsonSyncUrl = localJsonSyncUrl;
                    latest.showPrefix = localShowPrefix;
                    if (localCustomLinks) {
                        latest.customLinks = JSON.parse(JSON.stringify(localCustomLinks.slice(0, 3)));
                    }


                    if (newPrefs.collapseMode) latest.collapseMode = newPrefs.collapseMode;
                    if (newPrefs.dockSide) latest.dockSide = newPrefs.dockSide;
                    if (typeof newPrefs.globalCollapseSync === 'boolean') latest.globalCollapseSync = newPrefs.globalCollapseSync;
                    if (typeof newPrefs.autoCollapseOnInsert === 'boolean') latest.autoCollapseOnInsert = newPrefs.autoCollapseOnInsert;


                    if (typeof newPrefs.showCategoryCount === 'boolean') latest.showCategoryCount = newPrefs.showCategoryCount;
                    if (typeof newPrefs.enableSelectLoop === 'boolean') latest.enableSelectLoop = newPrefs.enableSelectLoop;
                    if (newPrefs.categoryLayoutMode) latest.categoryLayoutMode = newPrefs.categoryLayoutMode;
                    if (newPrefs.categoryColors) latest.categoryColors = JSON.parse(JSON.stringify(newPrefs.categoryColors));
                    if (newPrefs.defaultTrack === 'local' || newPrefs.defaultTrack === 'cloud') latest.defaultTrack = newPrefs.defaultTrack;
                    if (newPrefs.categoryDefaultTracks) latest.categoryDefaultTracks = JSON.parse(JSON.stringify(newPrefs.categoryDefaultTracks));
                }


                if (scopeOpts && Array.isArray(scopeOpts.siteOrder)) {
                    if (!latest.siteOrders || typeof latest.siteOrders !== 'object') latest.siteOrders = {};
                    latest.siteOrders[currentHost] = [...scopeOpts.siteOrder];
                }


                ensureIdsAndOrdersOnConfig(latest);
            });


            injectUI(true);
        }


        // Google AI Studio 與 Perplexity 歸位重置鎖定為 sidebar (清零降級旗標)
        function resetUiPosition() {
            runtimeFallbackFloatingHost = null;
            mutateAndPersistConfig((latest) => {
                if (!latest.siteFloatingPositions) latest.siteFloatingPositions = {};
                delete latest.siteFloatingPositions[currentHost];
                if (!latest.siteCollapsed) latest.siteCollapsed = {};
                delete latest.siteCollapsed[currentHost];
                if (!latest.siteCardWidths) latest.siteCardWidths = {};
                delete latest.siteCardWidths[currentHost];


                if (!latest.sitePositions) latest.sitePositions = {};
                if (currentHost.includes('aistudio.google.com') || currentHost.includes('perplexity.ai')) {
                    latest.sitePositions[currentHost] = 'sidebar';
                } else {
                    delete latest.sitePositions[currentHost];
                }
                latest.globalIsCollapsed = false;
            });


            mountRetryMap[currentHost] = 0;
            injectUI(true);
            const isSidebarDefault = currentHost.includes('aistudio.google.com') || currentHost.includes('perplexity.ai');
            showToast(isSidebarDefault ? 
                '已成功為此站點歸位至左側導覽列！' : 
                '已成功為此站點重置懸浮座標至安全區間並展開！'
            );
        }


        // --- 管理面板 UI (6 頁籤結構) ---
        function openManager() {
            if (!document.body || document.getElementById('gas-modal-overlay')) return;


            let localTemplates = JSON.parse(JSON.stringify(config.templates || []));
            let cloudTemplates = JSON.parse(JSON.stringify(config.cloudTemplates || []));
            cloudTemplates.forEach(t => {
                if (!t.mode) t.mode = 'text';
                if (!t.category) t.category = '一般';
            });


            let localPosition = getEffectivePosition();
            let localSheetUrl = config.sheetUrl || '';
            let localJsonSyncUrl = config.jsonSyncUrl || '';
            let localShowPrefix = config.showPrefix !== false;
            let localCustomLinks = JSON.parse(JSON.stringify(config.customLinks || DEFAULT_CONFIG.customLinks)).slice(0, 3);
            while (localCustomLinks.length < 3) {
                localCustomLinks.push({ name: `自訂連結 ${localCustomLinks.length + 1}`, url: "" });
            }


            let localCollapseMode = config.collapseMode || 'orb';
            let localDockSide = config.dockSide || 'left';
            let localGlobalCollapseSync = !!config.globalCollapseSync;
            let localAutoCollapseOnInsert = !!config.autoCollapseOnInsert;


            let localShowCategoryCount = !!config.showCategoryCount;
            let localMiniBtnFontSize = getMiniBtnFontSize();
            let localEnableSelectLoop = config.enableSelectLoop !== false;
            let localCategoryLayoutMode = config.categoryLayoutMode || 'wrap';
            let localCategoryColors = JSON.parse(JSON.stringify(config.categoryColors || {}));
            let localDefaultTrack = config.defaultTrack === 'cloud' ? 'cloud' : 'local';
            let localCategoryDefaultTracks = JSON.parse(JSON.stringify(config.categoryDefaultTracks || {}));
            let sharedPaletteHex = '#1a73e8';


            const modalOverlay = document.createElement('div');
            modalOverlay.id = 'gas-modal-overlay';


            const closeModalWithBlurGuard = () => {
                onRemoteConfigHydrated = null;
                if (document.activeElement && typeof document.activeElement.blur === 'function') {
                    try { document.activeElement.blur(); } catch (e) {}
                }
                safeRemove(modalOverlay);
            };


            const modalContainer = document.createElement('div');
            modalContainer.id = 'gas-modal';


            // Header (V3.0.6)
            const modalHeader = document.createElement('div');
            modalHeader.className = 'gas-modal-header';
            
            const headerTitle = document.createElement('span');
            headerTitle.textContent = '⚙️ 快速字串插入工具管理器 (V3.0.6.1)';
            nativeAppend.call(modalHeader, headerTitle);


            const headerSpacer = document.createElement('div');
            headerSpacer.style.cssText = 'flex-grow: 1;';
            nativeAppend.call(modalHeader, headerSpacer);


            const bigUiSizeLabel = document.createElement('span');
            bigUiSizeLabel.style.cssText = 'font-size:14px; font-weight:normal; color:#9aa0a6; display:inline-flex; align-items:center; gap:4px; margin-right:16px; flex-shrink: 0;';
            bigUiSizeLabel.textContent = '大UI:';
            
            const bigUiInput = document.createElement('input');
            bigUiInput.type = 'number';
            bigUiInput.style.cssText = 'width:55px; background:#1e1f20; border:1px solid #5f6368; color:#fff; padding:2px; border-radius:4px; text-align:center; font-size:14px; outline:none;';
            bigUiInput.value = getSiteModalFontSize();


            let modalSizeInput = null;


            function previewModalFontSize(val) {
                const parsed = parseInt(val);
                if (!isNaN(parsed) && parsed > 0) {
                    bigUiInput.value = parsed;
                    if (modalSizeInput) modalSizeInput.value = parsed;
                    modalContainer.style.setProperty('--gas-modal-fs', `${parsed}px`);
                }
            }


            function saveModalFontSize(val) {
                const parsed = parseInt(val);
                if (!isNaN(parsed) && parsed > 0) {
                    mutateAndPersistConfig((latest) => {
                        latest.siteModalFontSize = parsed;
                        if (!latest.siteModalFontSizes || typeof latest.siteModalFontSizes !== 'object') latest.siteModalFontSizes = {};
                        latest.siteModalFontSizes[currentHost] = parsed;
                    });
                    previewModalFontSize(parsed);
                }
            }


            bigUiInput.oninput = (e) => previewModalFontSize(e.target.value);
            bigUiInput.onchange = (e) => saveModalFontSize(e.target.value);
            
            nativeAppend.call(bigUiSizeLabel, bigUiInput);
            nativeAppend.call(bigUiSizeLabel, document.createTextNode('px'));
            nativeAppend.call(modalHeader, bigUiSizeLabel);


            const closeX = document.createElement('button');
            closeX.className = 'gas-close-x';
            closeX.textContent = '×';
            closeX.onclick = closeModalWithBlurGuard;
            nativeAppend.call(modalHeader, closeX);
            nativeAppend.call(modalContainer, modalHeader);


            modalContainer.style.setProperty('--gas-modal-fs', `${getSiteModalFontSize()}px`);
            modalContainer.style.setProperty('--gas-modal-inner-fs', `${getSiteInnerFontSize()}px`);


            // Body
            const modalBody = document.createElement('div');
            modalBody.className = 'gas-modal-two-col-body';


            const paneSite = document.createElement('div');
            const paneLocal = document.createElement('div');
            const paneCloud = document.createElement('div');
            const paneCapsule = document.createElement('div');
            const paneInterface = document.createElement('div');
            const paneExport = document.createElement('div');


            paneSite.style.display = 'none';
            paneLocal.style.display = 'none';
            paneCloud.style.display = 'none';
            paneCapsule.style.display = 'none';
            paneInterface.style.display = 'block';
            paneExport.style.display = 'none';


            const sideTabsDiv = document.createElement('div');
            sideTabsDiv.className = 'gas-modal-sidebar-tabs';


            const contentPane = document.createElement('div');
            contentPane.className = 'gas-modal-content-pane';


            nativeAppend.call(contentPane, paneSite);
            nativeAppend.call(contentPane, paneLocal);
            nativeAppend.call(contentPane, paneCloud);
            nativeAppend.call(contentPane, paneCapsule);
            nativeAppend.call(contentPane, paneInterface);
            nativeAppend.call(contentPane, paneExport);


            const tabNames = [
                { id: 'tab-site', text: '📍 本站專屬', pane: paneSite },
                { id: 'tab-local', text: '💻 本機短語', pane: paneLocal },
                { id: 'tab-cloud', text: '☁️ 雲端長篇', pane: paneCloud },
                { id: 'tab-capsule', text: '🏷️ 膠囊配置', pane: paneCapsule },
                { id: 'tab-interface', text: '🎨 介面設定', pane: paneInterface },
                { id: 'tab-export', text: '📤 雙向匯出', pane: paneExport }
            ];


            const tabButtons = [];
            tabNames.forEach((t, i) => {
                const btn = document.createElement('button');
                btn.className = 'gas-side-tab' + (i === 4 ? ' active' : ''); // 預設聚焦 🎨 介面設定
                btn.textContent = t.text;
                btn.setAttribute('data-tab', t.id);
                btn.onclick = () => {
                    tabButtons.forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');


                    paneSite.style.display = 'none';
                    paneLocal.style.display = 'none';
                    paneCloud.style.display = 'none';
                    paneCapsule.style.display = 'none';
                    paneInterface.style.display = 'none';
                    paneExport.style.display = 'none';


                    t.pane.style.display = 'block';


                    if (t.id === 'tab-site') renderListSite();
                    else if (t.id === 'tab-capsule') renderPaneCapsule();
                    else if (t.id === 'tab-interface') renderPaneInterface();
                    else if (t.id === 'tab-export') renderPaneExport();
                };
                nativeAppend.call(sideTabsDiv, btn);
                tabButtons.push(btn);
            });


            nativeAppend.call(modalBody, sideTabsDiv);
            nativeAppend.call(modalBody, contentPane);
            nativeAppend.call(modalContainer, modalBody);


            // 粒度分離存檔輔助函式
            function saveAllData(scopeOpts = {}) {
                saveAllDataExternally(
                    localTemplates,
                    cloudTemplates,
                    localSheetUrl,
                    localJsonSyncUrl,
                    localShowPrefix,
                    localCustomLinks,
                    {
                        collapseMode: localCollapseMode,
                        dockSide: localDockSide,
                        globalCollapseSync: localGlobalCollapseSync,
                        autoCollapseOnInsert: localAutoCollapseOnInsert,
                        showCategoryCount: localShowCategoryCount,
                        enableSelectLoop: localEnableSelectLoop,
                        categoryLayoutMode: localCategoryLayoutMode,
                        categoryColors: localCategoryColors,
                        defaultTrack: localDefaultTrack,
                        categoryDefaultTracks: localCategoryDefaultTracks
                    },
                    scopeOpts
                );
            }


            // --- 批次分類管理精靈彈窗 ---
            function openBatchCategoryWizard(targetTrack) {
                const isLocal = targetTrack === 'local';
                const items = isLocal ? localTemplates : cloudTemplates;


                if (items.length === 0) {
                    showToast('目前無任何項目可進行批次分類！', 'error');
                    return;
                }


                const batchOverlay = document.createElement('div');
                batchOverlay.id = 'gas-batch-overlay';


                const batchModal = document.createElement('div');
                batchModal.id = 'gas-batch-modal';


                const bHeader = document.createElement('div');
                bHeader.className = 'gas-modal-header';
                bHeader.textContent = `🏷️ 批次修改分類標籤 (${isLocal ? '本機短語' : '雲端長篇'})`;


                const bClose = document.createElement('button');
                bClose.className = 'gas-close-x';
                bClose.textContent = '×';
                bClose.onclick = () => safeRemove(batchOverlay);
                nativeAppend.call(bHeader, bClose);
                nativeAppend.call(batchModal, bHeader);


                const bBody = document.createElement('div');
                bBody.className = 'gas-batch-body';


                const bInputRow = document.createElement('div');
                bInputRow.style.cssText = 'display:flex; flex-direction:column; gap:6px;';


                const bInputLabel = document.createElement('span');
                bInputLabel.textContent = '新分類標籤名稱：';
                bInputLabel.style.cssText = 'font-weight:bold; font-size:12px; color:#aecbfa;';
                nativeAppend.call(bInputRow, bInputLabel);


                const bCatInput = document.createElement('input');
                bCatInput.type = 'text';
                bCatInput.placeholder = '請輸入分類名稱 (如: 系統提示、PM專用，空白則為「一般」)';
                bCatInput.style.cssText = 'width:100%; box-sizing:border-box; background:#1e1f20; border:1px solid #5f6368; color:#fff; padding:6px 8px; border-radius:4px; font-size:12px; outline:none;';
                nativeAppend.call(bInputRow, bCatInput);
                nativeAppend.call(bBody, bInputRow);


                const bToolbar = document.createElement('div');
                bToolbar.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px; padding:4px 0;';


                const bToolLeft = document.createElement('div');
                bToolLeft.style.cssText = 'display:flex; gap:6px; align-items:center;';


                const btnSelectAll = document.createElement('button');
                btnSelectAll.className = 'gas-btn-action-outline';
                btnSelectAll.style.cssText = 'width:auto !important; height:24px !important; min-height:24px !important; font-size:11px !important; padding:2px 8px !important;';
                btnSelectAll.textContent = '全選';


                const btnSelectNone = document.createElement('button');
                btnSelectNone.className = 'gas-btn-action-outline';
                btnSelectNone.style.cssText = 'width:auto !important; height:24px !important; min-height:24px !important; font-size:11px !important; padding:2px 8px !important;';
                btnSelectNone.textContent = '全不選';


                nativeAppend.call(bToolLeft, btnSelectAll);
                nativeAppend.call(bToolLeft, btnSelectNone);
                nativeAppend.call(bToolbar, bToolLeft);


                const bCountSpan = document.createElement('span');
                bCountSpan.style.cssText = 'font-size:12px; color:#8ab4f8; font-weight:bold;';
                bCountSpan.textContent = '(已勾選 0 筆)';
                nativeAppend.call(bToolbar, bCountSpan);
                nativeAppend.call(bBody, bToolbar);


                const bListBox = document.createElement('div');
                bListBox.style.cssText = 'height:220px; overflow-y:auto; border:1px solid #5f6368; border-radius:4px; padding:6px; background:#1e1f20; display:flex; flex-direction:column; gap:4px; box-sizing:border-box;';


                const checkboxes = [];


                function updateCount() {
                    const cnt = checkboxes.filter(cb => cb.checked).length;
                    bCountSpan.textContent = `(已勾選 ${cnt} 筆)`;
                }


                items.forEach((item, idx) => {
                    const row = document.createElement('label');
                    row.className = 'gas-checkbox-row';
                    row.style.cssText = 'display:flex; align-items:center; gap:8px; padding:4px 6px; border-radius:4px; cursor:pointer; user-select:none; border-bottom:1px solid rgba(255,255,255,0.04);';
                    row.onmouseenter = () => row.style.background = 'rgba(255,255,255,0.05)';
                    row.onmouseleave = () => row.style.background = 'transparent';


                    const cb = document.createElement('input');
                    cb.type = 'checkbox';
                    cb.setAttribute('data-id', isLocal ? item.id : idx.toString());
                    cb.onchange = updateCount;
                    checkboxes.push(cb);


                    const catBadge = document.createElement('span');
                    catBadge.style.cssText = 'background:#2d2f31; border:1px solid #5f6368; color:#aecbfa; padding:1px 6px; border-radius:4px; font-size:10px; flex-shrink:0;';
                    catBadge.textContent = item.category || '一般';


                    const titleSpan = document.createElement('span');
                    titleSpan.textContent = item.title;
                    titleSpan.style.cssText = 'font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex:1; text-align:left;';


                    nativeAppend.call(row, cb);
                    nativeAppend.call(row, catBadge);
                    nativeAppend.call(row, titleSpan);
                    nativeAppend.call(bListBox, row);
                });


                btnSelectAll.onclick = () => {
                    checkboxes.forEach(cb => cb.checked = true);
                    updateCount();
                };


                btnSelectNone.onclick = () => {
                    checkboxes.forEach(cb => cb.checked = false);
                    updateCount();
                };


                nativeAppend.call(bBody, bListBox);
                nativeAppend.call(batchModal, bBody);


                const bFooter = document.createElement('div');
                bFooter.className = 'gas-batch-footer';


                const cancelBtn = document.createElement('button');
                cancelBtn.className = 'gas-btn-action-outline';
                cancelBtn.style.cssText = 'width:auto !important; padding:4px 14px !important;';
                cancelBtn.textContent = '取消';
                cancelBtn.onclick = () => safeRemove(batchOverlay);


                const applyBtn = document.createElement('button');
                applyBtn.className = 'gas-btn-action-primary';
                applyBtn.style.cssText = 'width:auto !important; padding:4px 18px !important;';
                applyBtn.textContent = '確認套用變更';
                applyBtn.onclick = () => {
                    const selectedBoxes = checkboxes.filter(cb => cb.checked);
                    if (selectedBoxes.length === 0) {
                        showToast('請至少勾選一筆項目！', 'error');
                        return;
                    }


                    const finalCategory = bCatInput.value.trim() || '一般';
                    const selectedKeys = new Set(selectedBoxes.map(cb => cb.getAttribute('data-id')));


                    if (isLocal) {
                        localTemplates.forEach(t => {
                            if (selectedKeys.has(t.id)) {
                                t.category = finalCategory;
                            }
                        });
                        saveAllData({ updateLocal: true });
                        renderListA();
                    } else {
                        selectedKeys.forEach(idxStr => {
                            const i = parseInt(idxStr);
                            if (!isNaN(i) && i >= 0 && i < cloudTemplates.length) {
                                cloudTemplates[i].category = finalCategory;
                            }
                        });
                        saveAllData({ updateCloud: true });
                        renderListB();
                    }


                    safeRemove(batchOverlay);
                    showToast(`已成功將 ${selectedBoxes.length} 筆項目分類變更為 [${finalCategory}]！`);
                };


                nativeAppend.call(bFooter, cancelBtn);
                nativeAppend.call(bFooter, applyBtn);
                nativeAppend.call(batchModal, bFooter);


                nativeAppend.call(batchOverlay, batchModal);
                nativeAppend.call(document.body, batchOverlay);
            }


            // --- Tab 1: 本站專屬 ---
            function renderListSite() {
                paneSite.textContent = '';
                paneSite.className = 'gas-pane-site';


                const headerRow = document.createElement('div');
                headerRow.style.cssText = 'display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; flex-wrap: wrap;';


                const siteHeader = document.createElement('div');
                siteHeader.style.cssText = 'font-weight: bold; color: #8ab4f8;';
                siteHeader.textContent = `📍 當前活躍站點: ${currentHost}`;
                nativeAppend.call(headerRow, siteHeader);


                const smallUiSizeDiv = document.createElement('div');
                smallUiSizeDiv.style.cssText = 'display: flex; align-items: center; gap: 6px; background: #2d2f31; border: 1px solid #5f6368; padding: 4px 8px; border-radius: 6px;';
                
                const smallUiLabel = document.createElement('span');
                smallUiLabel.style.cssText = 'font-size: 11px; font-weight: bold; color: #aecbfa;';
                smallUiLabel.textContent = '小UI字型:';
                
                const smallUiInput = document.createElement('input');
                smallUiInput.type = 'number';
                smallUiInput.style.cssText = 'width: 50px; background: #1e1f20; border: 1px solid #5f6368; color: #fff; padding: 2px; border-radius: 4px; text-align: center; font-size: 11px; outline: none;';
                smallUiInput.value = getSiteFontSize();
                smallUiInput.onchange = (e) => {
                    const parsed = parseInt(e.target.value);
                    if (!isNaN(parsed) && parsed > 0) {
                        mutateAndPersistConfig((latest) => {
                            if (!latest.siteFontSizes || typeof latest.siteFontSizes !== 'object') latest.siteFontSizes = {};
                            latest.siteFontSizes[currentHost] = parsed;
                            latest.fontSize = parsed;
                        });
                        injectUI(true);
                    }
                };


                nativeAppend.call(smallUiSizeDiv, smallUiLabel);
                nativeAppend.call(smallUiSizeDiv, smallUiInput);
                nativeAppend.call(smallUiSizeDiv, document.createTextNode('px'));
                nativeAppend.call(headerRow, smallUiSizeDiv);
                nativeAppend.call(paneSite, headerRow);


                const desc = document.createElement('p');
                desc.style.cssText = 'font-size: 12px; color: #9aa0a6; margin-bottom: 12px; line-height: 1.4;';
                desc.textContent = '此處排序決定主頁面「本機選單」在此站點的先後順序。更改前方數字並點擊重排按鈕即可生效。';
                nativeAppend.call(paneSite, desc);


                const listContainer = document.createElement('div');
                listContainer.className = 'gas-site-list-container';
                nativeAppend.call(paneSite, listContainer);


                const ordered = getOrderedTemplates();
                if (ordered.length === 0) {
                    const noData = document.createElement('div');
                    noData.style.cssText = 'color:#9aa0a6; text-align:center; padding:10px;';
                    noData.textContent = '本機無短語可排序。';
                    nativeAppend.call(listContainer, noData);
                    return;
                }


                const inputsMap = [];
                ordered.forEach((item, index) => {
                    const row = document.createElement('div');
                    row.style.cssText = 'display: flex; gap: 8px; align-items: center; padding: 5px 0; border-bottom: 1px solid rgba(255,255,255,0.05);';


                    const input = document.createElement('input');
                    input.type = 'number';
                    input.className = 'gas-sort-num-input';
                    input.value = index + 1;


                    const catBadge = document.createElement('span');
                    catBadge.style.cssText = 'background: #1e1f20; border: 1px solid #5f6368; color: #aecbfa; padding: 1px 6px; border-radius: 4px; font-size: 10px;';
                    catBadge.textContent = item.category || '一般';


                    const name = document.createElement('span');
                    name.textContent = item.title;
                    name.style.cssText = 'font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1;';


                    nativeAppend.call(row, input);
                    nativeAppend.call(row, catBadge);
                    nativeAppend.call(row, name);
                    nativeAppend.call(listContainer, row);


                    inputsMap.push({ id: item.id, inputEl: input, originalIndex: index });
                });


                const reorderBtn = document.createElement('button');
                reorderBtn.className = 'gas-btn-action-green';
                reorderBtn.style.cssText = 'margin-top: auto;';
                reorderBtn.textContent = '🔢 依照數值重排';
                reorderBtn.onclick = () => {
                    const sortedData = inputsMap.map(item => {
                        const valStr = item.inputEl.value.trim();
                        let parsedVal = parseInt(valStr);
                        if (isNaN(parsedVal)) parsedVal = 999;
                        return { id: item.id, typedValue: parsedVal, originalIndex: item.originalIndex };
                    });


                    sortedData.sort((a, b) => {
                        if (a.typedValue !== b.typedValue) return a.typedValue - b.typedValue;
                        return a.originalIndex - b.originalIndex;
                    });


                    saveAllData({ siteOrder: sortedData.map(d => d.id) });
                    renderListSite();
                    showToast('順序已更新！');
                };
                nativeAppend.call(paneSite, reorderBtn);
            }


            // --- Tab 2: 本機短語 ---
            const syncSection = document.createElement('div');
            syncSection.style.cssText = 'background:#2d2f31; border:1px dashed #5f6368; padding:12px; border-radius:6px; margin-bottom:12px;';


            const syncHeader = document.createElement('div');
            syncHeader.style.cssText = 'font-weight:bold; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; font-size:13px;';


            const syncTitle = document.createElement('span');
            syncTitle.textContent = '☁️ 試算表 CSV 同步 (自動感應 2 欄或 3 欄分類)';
            nativeAppend.call(syncHeader, syncTitle);


            const syncLink = document.createElement('a');
            syncLink.target = '_blank';
            syncLink.rel = 'noopener noreferrer';
            syncLink.style.cssText = 'color:#8ab4f8; font-size:12px; text-decoration:none; font-weight:normal; cursor:pointer;';
            syncLink.textContent = '🔗 試算表編輯 ↗';
            const updateSyncLink = () => {
                const candidate = (localSheetUrl || DEFAULT_CONFIG.sheetUrl || '').trim();
                if (isSafeHttpUrl(candidate)) {
                    syncLink.href = candidate;
                    syncLink.classList.remove('disabled');
                } else {
                    syncLink.href = '#';
                    syncLink.classList.add('disabled');
                }
            };
            updateSyncLink();


            nativeAppend.call(syncHeader, syncLink);
            nativeAppend.call(syncSection, syncHeader);


            const sheetInput = document.createElement('input');
            sheetInput.type = 'text';
            sheetInput.placeholder = '貼上個人 Google 試算表共用連結';
            sheetInput.value = localSheetUrl;
            sheetInput.style.cssText = 'width:100%; box-sizing:border-box; background:#1e1f20; border:1px solid #5f6368; color:#fff; padding:6px 10px; border-radius:4px; font-size:12px; margin-bottom:10px;';
            sheetInput.onchange = (e) => {
                localSheetUrl = e.target.value.trim();
                updateSyncLink();
                persistConfigPatch({ sheetUrl: localSheetUrl });
            };
            nativeAppend.call(syncSection, sheetInput);


            const syncBtnGroup = document.createElement('div');
            syncBtnGroup.className = 'gas-sync-btn-group';


            const syncBtn = document.createElement('button');
            syncBtn.className = 'gas-btn-action-green';
            syncBtn.textContent = '🔄 雲端覆蓋';
            syncBtn.onclick = () => syncFromSheets(false);


            const appendBtn = document.createElement('button');
            appendBtn.className = 'gas-btn-action-outline';
            appendBtn.textContent = '➕ 雲端追加';
            appendBtn.onclick = () => syncFromSheets(true);


            nativeAppend.call(syncBtnGroup, syncBtn);
            nativeAppend.call(syncBtnGroup, appendBtn);
            nativeAppend.call(syncSection, syncBtnGroup);
            nativeAppend.call(paneLocal, syncSection);


            const batchBarA = document.createElement('div');
            batchBarA.style.cssText = 'display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;';


            const listTitleA = document.createElement('span');
            listTitleA.style.cssText = 'font-weight:bold; font-size:12px; color:#8ab4f8;';
            listTitleA.textContent = '📋 本機短語清單：';


            const batchBtnA = document.createElement('button');
            batchBtnA.className = 'gas-btn-action-outline';
            batchBtnA.style.cssText = 'width:auto !important; height:26px !important; min-height:26px !important; font-size:11px !important; padding:2px 10px !important;';
            batchBtnA.textContent = '🏷️ 批次分類管理...';
            batchBtnA.onclick = () => openBatchCategoryWizard('local');


            nativeAppend.call(batchBarA, listTitleA);
            nativeAppend.call(batchBarA, batchBtnA);
            nativeAppend.call(paneLocal, batchBarA);


            const listA = document.createElement('div');
            listA.id = 'gas-modal-list-local';
            listA.style.cssText = 'max-height:140px; overflow-y:auto; border:1px solid #5f6368; border-radius:4px; padding:6px; margin-bottom:10px;';
            nativeAppend.call(paneLocal, listA);


            const addTitleA = document.createElement('h5');
            addTitleA.textContent = '新增/編輯本機短語：';
            addTitleA.style.margin = '10px 0 5px 0';
            nativeAppend.call(paneLocal, addTitleA);


            const rowFormA = document.createElement('div');
            rowFormA.style.cssText = 'display: flex; gap: 8px; margin-bottom: 6px;';


            const formTitleA = document.createElement('input');
            formTitleA.placeholder = '短語名稱';
            formTitleA.style.cssText = 'flex: 2; box-sizing:border-box; background:#3c4043; border:1px solid #5f6368; color:#fff; padding:6px; border-radius:4px; font-size:13px;';


            const formCategoryA = document.createElement('input');
            formCategoryA.placeholder = '分類標籤 (預設: 一般)';
            formCategoryA.style.cssText = 'flex: 1; box-sizing:border-box; background:#3c4043; border:1px solid #5f6368; color:#fff; padding:6px; border-radius:4px; font-size:13px;';


            nativeAppend.call(rowFormA, formTitleA);
            nativeAppend.call(rowFormA, formCategoryA);
            nativeAppend.call(paneLocal, rowFormA);


            const formContentA = document.createElement('textarea');
            formContentA.placeholder = '欲插入的文字內容';
            formContentA.rows = 3;
            formContentA.style.cssText = 'width:100%; box-sizing:border-box; background:#3c4043; border:1px solid #5f6368; color:#fff; padding:6px; border-radius:4px; margin-bottom:8px; font-size:12px; resize:vertical;';
            nativeAppend.call(paneLocal, formContentA);


            const submitA = document.createElement('button');
            submitA.className = 'gas-btn-action-primary';
            submitA.textContent = '新增本機短語';
            let editingIdxA = -1;
            submitA.onclick = () => {
                const title = formTitleA.value.trim();
                const content = formContentA.value;
                const category = formCategoryA.value.trim() || '一般';
                if (!title) { showToast('請輸入名稱', 'error'); return; }
                if (editingIdxA === -1) {
                    localTemplates.push({ id: generateId(), title, content, category });
                } else {
                    const originalId = localTemplates[editingIdxA] ? localTemplates[editingIdxA].id : null;
                    localTemplates[editingIdxA] = { id: originalId || generateId(), title, content, category };
                    editingIdxA = -1;
                    submitA.textContent = '新增本機短語';
                }
                formTitleA.value = '';
                formCategoryA.value = '';
                formContentA.value = '';
                saveAllData({ updateLocal: true, siteOrder: localTemplates.map(t => t.id) });
                renderListA();
            };
            nativeAppend.call(paneLocal, submitA);


            // --- Tab 3: 雲端長篇 ---
            const batchBarB = document.createElement('div');
            batchBarB.style.cssText = 'display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;';


            const listTitleB = document.createElement('span');
            listTitleB.style.cssText = 'font-weight:bold; font-size:12px; color:#8ab4f8;';
            listTitleB.textContent = '☁️ 雲端長篇對照清單：';


            const batchBtnB = document.createElement('button');
            batchBtnB.className = 'gas-btn-action-outline';
            batchBtnB.style.cssText = 'width:auto !important; height:26px !important; min-height:26px !important; font-size:11px !important; padding:2px 10px !important;';
            batchBtnB.textContent = '🏷️ 批次分類管理...';
            batchBtnB.onclick = () => openBatchCategoryWizard('cloud');


            nativeAppend.call(batchBarB, listTitleB);
            nativeAppend.call(batchBarB, batchBtnB);
            nativeAppend.call(paneCloud, batchBarB);


            const listB = document.createElement('div');
            listB.id = 'gas-modal-list-cloud';
            listB.style.cssText = 'max-height:140px; overflow-y:auto; border:1px solid #5f6368; border-radius:4px; padding:6px; margin-bottom:10px;';
            nativeAppend.call(paneCloud, listB);


            const cloudFormHeader = document.createElement('div');
            cloudFormHeader.className = 'gas-card-header';
            cloudFormHeader.style.cssText = 'margin-top: 10px; margin-bottom: 6px;';


            const addTitleB = document.createElement('span');
            addTitleB.textContent = '新增/編輯雲端長篇對照：';
            addTitleB.style.cssText = 'font-weight: bold; font-size: 13px; color: #8ab4f8;';


            const cloudDirectLink = document.createElement('a');
            cloudDirectLink.className = 'gas-floating-link-btn disabled';
            cloudDirectLink.target = '_blank';
            cloudDirectLink.rel = 'noopener noreferrer';
            cloudDirectLink.href = '#';
            cloudDirectLink.textContent = '🔗 雲端直達 ↗';
            cloudDirectLink.title = '請先輸入或載入有效連結';


            nativeAppend.call(cloudFormHeader, addTitleB);
            nativeAppend.call(cloudFormHeader, cloudDirectLink);
            nativeAppend.call(paneCloud, cloudFormHeader);


            const rowFormB = document.createElement('div');
            rowFormB.style.cssText = 'display: flex; gap: 8px; margin-bottom: 6px;';


            const formTitleB = document.createElement('input');
            formTitleB.placeholder = '名稱 (如: 浮動按鈕UI指令)';
            formTitleB.style.cssText = 'flex: 2; box-sizing:border-box; background:#3c4043; border:1px solid #5f6368; color:#fff; padding:6px; border-radius:4px; font-size:13px;';


            const formCategoryB = document.createElement('input');
            formCategoryB.placeholder = '分類 (預設: 一般)';
            formCategoryB.style.cssText = 'flex: 1; box-sizing:border-box; background:#3c4043; border:1px solid #5f6368; color:#fff; padding:6px; border-radius:4px; font-size:13px;';


            nativeAppend.call(rowFormB, formTitleB);
            nativeAppend.call(rowFormB, formCategoryB);
            nativeAppend.call(paneCloud, rowFormB);


            const formUrlB = document.createElement('input');
            formUrlB.placeholder = 'Google Drive / Doc 可共享連結';
            formUrlB.style.cssText = 'width:100%; box-sizing:border-box; background:#3c4043; border:1px solid #5f6368; color:#fff; padding:6px; border-radius:4px; margin-bottom:6px; font-size:13px;';


            const updateCloudDirectLink = () => {
                const urlVal = formUrlB.value.trim();
                if (isSafeHttpUrl(urlVal)) {
                    cloudDirectLink.href = urlVal;
                    cloudDirectLink.classList.remove('disabled');
                    cloudDirectLink.title = '於新分頁開啟此雲端文件 ↗';
                } else {
                    cloudDirectLink.href = '#';
                    cloudDirectLink.classList.add('disabled');
                    cloudDirectLink.title = urlVal ? '網址協定不安全，僅支援 http/https' : '請先輸入或載入有效連結';
                }
            };
            formUrlB.oninput = updateCloudDirectLink;
            formUrlB.onchange = updateCloudDirectLink;
            nativeAppend.call(paneCloud, formUrlB);


            const formModeB = document.createElement('select');
            formModeB.className = 'gas-select';
            formModeB.style.cssText = 'width:100%; margin-bottom:10px; font-size:13px;';
            const optMode1 = document.createElement('option');
            optMode1.value = 'text';
            optMode1.textContent = '📥 下載並直接插入文字';
            const optMode2 = document.createElement('option');
            optMode2.value = 'url_context';
            optMode2.textContent = '🔗 插入網址 + 自動開啟 URL Context 側邊欄';
            nativeAppend.call(formModeB, optMode1);
            nativeAppend.call(formModeB, optMode2);
            nativeAppend.call(paneCloud, formModeB);


            const submitB = document.createElement('button');
            submitB.className = 'gas-btn-action-primary';
            submitB.textContent = '新增雲端對照';
            let editingIdxB = -1;
            submitB.onclick = () => {
                const title = formTitleB.value.trim();
                const url = formUrlB.value.trim();
                const mode = formModeB.value;
                const category = formCategoryB.value.trim() || '一般';
                if (!title || !url) { showToast('請填寫完整資訊', 'error'); return; }
                if (editingIdxB === -1) {
                    cloudTemplates.push({ title, url, mode, category });
                } else {
                    cloudTemplates[editingIdxB] = { title, url, mode, category };
                    editingIdxB = -1;
                    submitB.textContent = '新增雲端對照';
                }
                formTitleB.value = '';
                formCategoryB.value = '';
                formUrlB.value = '';
                formModeB.value = 'text';
                updateCloudDirectLink();
                saveAllData({ updateCloud: true });
                renderListB();
            };
            nativeAppend.call(paneCloud, submitB);


            // --- Tab 4 (新增): 🏷️ 膠囊配置 ---
            function renderPaneCapsule() {
                paneCapsule.textContent = '';
                const container = document.createElement('div');
                container.style.cssText = 'display:flex; flex-direction:column; gap:12px;';


                // 卡片一：預設軌道設定
                const trackCard = document.createElement('div');
                trackCard.style.cssText = 'background:#2d2f31; border:1px solid #5f6368; padding:12px; border-radius:6px; display:flex; flex-direction:column; gap:10px;';


                const trackHeader = document.createElement('div');
                trackHeader.style.cssText = 'font-weight:bold; font-size:14px; color:#8ab4f8;';
                trackHeader.textContent = '🧭 預設軌道設定';
                nativeAppend.call(trackCard, trackHeader);


                const trackRow = document.createElement('div');
                trackRow.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:8px;';


                const trackLabel = document.createElement('span');
                trackLabel.style.cssText = 'font-size:13px; font-weight:bold;';
                trackLabel.textContent = '開頁／F5 預設起始軌道：';


                const trackSelect = document.createElement('select');
                trackSelect.className = 'gas-select';
                trackSelect.style.width = '185px';
                const optTrLocal = document.createElement('option');
                optTrLocal.value = 'local';
                optTrLocal.textContent = '本機短語 (local)';
                const optTrCloud = document.createElement('option');
                optTrCloud.value = 'cloud';
                optTrCloud.textContent = '雲端長篇 (cloud)';
                nativeAppend.call(trackSelect, optTrLocal);
                nativeAppend.call(trackSelect, optTrCloud);
                trackSelect.value = localDefaultTrack;
                trackSelect.onchange = (e) => {
                    localDefaultTrack = e.target.value === 'cloud' ? 'cloud' : 'local';
                    persistConfigPatch({ defaultTrack: localDefaultTrack });
                    if (!hasManualTrackSwitch) {
                        sessionActiveTrack = localDefaultTrack;
                        injectUI(true);
                    }
                    showToast(`已更新開頁預設起始軌道為：${localDefaultTrack === 'cloud' ? '雲端長篇' : '本機短語'}`);
                };


                nativeAppend.call(trackRow, trackLabel);
                nativeAppend.call(trackRow, trackSelect);
                nativeAppend.call(trackCard, trackRow);
                nativeAppend.call(container, trackCard);


                // 卡片二：頂部共用調色盤與 9 顆預設高對比快選色票
                const paletteCard = document.createElement('div');
                paletteCard.style.cssText = 'background:#2d2f31; border:1px solid #5f6368; padding:12px; border-radius:6px; display:flex; flex-direction:column; gap:10px;';


                const paletteHeader = document.createElement('div');
                paletteHeader.style.cssText = 'font-weight:bold; font-size:14px; color:#8ab4f8;';
                paletteHeader.textContent = '🎨 頂部共用調色盤與預設高對比色票';
                nativeAppend.call(paletteCard, paletteHeader);


                // 列 1：共用調色盤控制列
                const sharedRow = document.createElement('div');
                sharedRow.style.cssText = 'display:flex; align-items:center; gap:8px; flex-wrap:wrap;';


                const sharedLbl = document.createElement('span');
                sharedLbl.style.cssText = 'font-size:13px; font-weight:bold; flex-shrink:0;';
                sharedLbl.textContent = '共用調色盤';


                const sharedPicker = document.createElement('input');
                sharedPicker.type = 'color';
                sharedPicker.value = sharedPaletteHex;
                sharedPicker.style.cssText = 'width:34px; height:26px; padding:0; border:1px solid #5f6368; border-radius:4px; background:#1e1f20; cursor:pointer; flex-shrink:0;';


                const sharedHexInput = document.createElement('input');
                sharedHexInput.type = 'text';
                sharedHexInput.value = sharedPaletteHex;
                sharedHexInput.placeholder = '#1a73e8';
                sharedHexInput.style.cssText = 'width:86px; background:#1e1f20; border:1px solid #5f6368; color:#fff; padding:3px 6px; border-radius:4px; font-size:12px; font-family:monospace; outline:none;';


                sharedPicker.oninput = () => {
                    sharedPaletteHex = sharedPicker.value;
                    sharedHexInput.value = sharedPaletteHex;
                };
                sharedPicker.onchange = () => {
                    sharedPaletteHex = sharedPicker.value;
                    sharedHexInput.value = sharedPaletteHex;
                };
                const commitSharedHexInput = () => {
                    const norm = normalizeHexColor(sharedHexInput.value);
                    if (!norm) {
                        showToast('無效的 Hex 色碼格式（例：#1a73e8）', 'error');
                        sharedHexInput.value = sharedPaletteHex;
                        return;
                    }
                    sharedPaletteHex = norm;
                    sharedHexInput.value = norm;
                    sharedPicker.value = norm;
                };
                sharedHexInput.onchange = commitSharedHexInput;
                sharedHexInput.addEventListener('keydown', (ev) => {
                    if (ev.key === 'Enter') {
                        ev.preventDefault();
                        commitSharedHexInput();
                    }
                });


                const copySharedBtn = document.createElement('button');
                copySharedBtn.className = 'gas-capsule-mini-btn';
                copySharedBtn.textContent = '📋 複製';
                copySharedBtn.onclick = () => copyToClipboard(sharedPaletteHex);


                nativeAppend.call(sharedRow, sharedLbl);
                nativeAppend.call(sharedRow, sharedPicker);
                nativeAppend.call(sharedRow, sharedHexInput);
                nativeAppend.call(sharedRow, copySharedBtn);
                nativeAppend.call(paletteCard, sharedRow);


                // 列 2：9 顆常用預設高對比色票按鈕列
                const swatchesRow = document.createElement('div');
                swatchesRow.style.cssText = 'display:flex; align-items:center; gap:8px; flex-wrap:wrap;';


                const presetSwatches = [
                    { name: '科技藍 (#1a73e8)', hex: '#1a73e8' },
                    { name: '翡翠綠 (#1e8e3e)', hex: '#1e8e3e' },
                    { name: '琥珀橙 (#e37400)', hex: '#e37400' },
                    { name: '赤焰紅 (#d93025)', hex: '#d93025' },
                    { name: '紫羅蘭 (#8430ce)', hex: '#8430ce' },
                    { name: '極光青 (#007b83)', hex: '#007b83' },
                    { name: '洋紅玫瑰 (#c2185b)', hex: '#c2185b' },
                    { name: '暖棕咖啡 (#5d4037)', hex: '#5d4037' },
                    { name: '石板灰藍 (#455a64)', hex: '#455a64' }
                ];


                presetSwatches.forEach((sw) => {
                    const swBtn = document.createElement('button');
                    swBtn.className = 'gas-swatch-btn';
                    swBtn.style.backgroundColor = sw.hex;
                    swBtn.title = sw.name;
                    swBtn.onclick = (e) => {
                        e.preventDefault();
                        sharedPaletteHex = sw.hex;
                        sharedPicker.value = sw.hex;
                        sharedHexInput.value = sw.hex;
                    };
                    nativeAppend.call(swatchesRow, swBtn);
                });


                nativeAppend.call(paletteCard, swatchesRow);
                nativeAppend.call(container, paletteCard);


                // 卡片三：逐分類軌道與色彩配置列表
                const catListCard = document.createElement('div');
                catListCard.style.cssText = 'background:#2d2f31; border:1px solid #5f6368; padding:12px; border-radius:6px; display:flex; flex-direction:column; gap:10px;';


                const catListHeader = document.createElement('div');
                catListHeader.style.cssText = 'font-weight:bold; font-size:14px; color:#8ab4f8;';
                catListHeader.textContent = '🏷️ 逐分類軌道與色彩配置列表';
                nativeAppend.call(catListCard, catListHeader);


                const catListTip = document.createElement('p');
                catListTip.style.cssText = 'color:#9aa0a6; font-size:12px; margin:0; line-height:1.4;';
                catListTip.textContent = '設定各分類點擊時的預設軌道，並可自由指定 #RRGGBB 或 3 碼 Hex 色碼（亮色底將自動切換深色字以確保對比度）：';
                nativeAppend.call(catListCard, catListTip);


                const categories = extractCategories().filter(c => c !== '全部');
                if (categories.length === 0) {
                    const noCat = document.createElement('span');
                    noCat.style.cssText = 'font-size:12px; color:#9aa0a6;';
                    noCat.textContent = '(目前無自訂分類標籤)';
                    nativeAppend.call(catListCard, noCat);
                } else {
                    const grid = document.createElement('div');
                    grid.style.cssText = 'display:flex; flex-direction:column; gap:6px; max-height:210px; overflow-y:auto; padding:6px; border:1px solid #5f6368; border-radius:4px; background:#1e1f20;';


                    categories.forEach((cat) => {
                        const row = document.createElement('div');
                        row.style.cssText = 'display:flex; align-items:center; gap:6px; padding:4px 4px; border-bottom:1px solid rgba(255,255,255,0.05);';


                        const catLbl = document.createElement('span');
                        catLbl.textContent = cat;
                        catLbl.title = cat;
                        catLbl.style.cssText = 'flex:1; min-width:70px; font-size:13px; color:#fff; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;';


                        const catTrackSel = document.createElement('select');
                        catTrackSel.className = 'gas-select';
                        catTrackSel.style.cssText = 'width:92px; height:26px !important; min-height:26px !important; font-size:11px !important; padding:1px 20px 1px 6px; flex-shrink:0;';
                        const optFollow = document.createElement('option');
                        optFollow.value = '';
                        optFollow.textContent = '跟隨當前';
                        const optLoc = document.createElement('option');
                        optLoc.value = 'local';
                        optLoc.textContent = '本機';
                        const optCld = document.createElement('option');
                        optCld.value = 'cloud';
                        optCld.textContent = '雲端';
                        nativeAppend.call(catTrackSel, optFollow);
                        nativeAppend.call(catTrackSel, optLoc);
                        nativeAppend.call(catTrackSel, optCld);
                        catTrackSel.value = localCategoryDefaultTracks[cat] || '';
                        catTrackSel.onchange = (e) => {
                            const val = e.target.value;
                            if (val === 'local' || val === 'cloud') {
                                localCategoryDefaultTracks[cat] = val;
                            } else {
                                delete localCategoryDefaultTracks[cat];
                            }
                            persistConfigPatch({ categoryDefaultTracks: localCategoryDefaultTracks });
                        };


                        const currentHex = normalizeHexColor(localCategoryColors[cat]) || '';
                        const catPicker = document.createElement('input');
                        catPicker.type = 'color';
                        catPicker.value = currentHex || '#1a73e8';
                        catPicker.style.cssText = 'width:28px; height:26px; padding:0; border:1px solid #5f6368; border-radius:4px; background:#2d2f31; cursor:pointer; flex-shrink:0;';


                        const catHexInput = document.createElement('input');
                        catHexInput.type = 'text';
                        catHexInput.placeholder = '#RRGGBB';
                        catHexInput.value = currentHex;
                        catHexInput.style.cssText = 'width:76px; background:#2d2f31; border:1px solid #5f6368; color:#fff; padding:3px 5px; border-radius:4px; font-size:11px; font-family:monospace; outline:none; flex-shrink:0;';


                        const applyCatColor = (hex) => {
                            localCategoryColors[cat] = hex;
                            catPicker.value = hex;
                            catHexInput.value = hex;
                            persistConfigPatch({ categoryColors: localCategoryColors });
                            injectUI(true);
                        };


                        catPicker.oninput = () => {
                            catHexInput.value = catPicker.value;
                        };
                        catPicker.onchange = () => {
                            applyCatColor(catPicker.value);
                        };


                        const commitHexInput = () => {
                            const rawVal = catHexInput.value.trim();
                            if (rawVal === '') {
                                delete localCategoryColors[cat];
                                catPicker.value = '#1a73e8';
                                catHexInput.value = '';
                                persistConfigPatch({ categoryColors: localCategoryColors });
                                injectUI(true);
                                return;
                            }
                            const norm = normalizeHexColor(rawVal);
                            if (!norm) {
                                showToast('無效的 Hex 色碼格式（例：#1a73e8）', 'error');
                                catHexInput.value = localCategoryColors[cat] || '';
                                return;
                            }
                            applyCatColor(norm);
                        };
                        catHexInput.onchange = commitHexInput;
                        catHexInput.addEventListener('keydown', (ev) => {
                            if (ev.key === 'Enter') {
                                ev.preventDefault();
                                commitHexInput();
                            }
                        });


                        const applySharedBtn = document.createElement('button');
                        applySharedBtn.className = 'gas-capsule-mini-btn';
                        applySharedBtn.textContent = '↙ 套用共用色';
                        applySharedBtn.title = '將頂部共用色票套用至此分類';
                        applySharedBtn.onclick = () => applyCatColor(sharedPaletteHex);


                        const clearBtn = document.createElement('button');
                        clearBtn.className = 'gas-capsule-mini-btn';
                        clearBtn.textContent = '清除';
                        clearBtn.title = '移除此分類自訂色';
                        clearBtn.onclick = () => {
                            delete localCategoryColors[cat];
                            catHexInput.value = '';
                            catPicker.value = '#1a73e8';
                            persistConfigPatch({ categoryColors: localCategoryColors });
                            injectUI(true);
                        };


                        nativeAppend.call(row, catLbl);
                        nativeAppend.call(row, catTrackSel);
                        nativeAppend.call(row, catPicker);
                        nativeAppend.call(row, catHexInput);
                        nativeAppend.call(row, applySharedBtn);
                        nativeAppend.call(row, clearBtn);
                        nativeAppend.call(grid, row);
                    });


                    nativeAppend.call(catListCard, grid);
                }
                nativeAppend.call(container, catListCard);
                nativeAppend.call(paneCapsule, container);
            }


            // --- Tab 5: 🎨 介面設定 (已移除重複之分類色彩卡片，所有控制項全面單鍵 Patch 化) ---
            function renderPaneInterface() {
                paneInterface.textContent = '';
                const paneInterfaceContainer = document.createElement('div');
                paneInterfaceContainer.style.cssText = 'display:flex; flex-direction:column; gap:12px;';


                const globSection = document.createElement('div');
                globSection.style.cssText = 'background:#2d2f31; border:1px solid #5f6368; padding:12px; border-radius:6px; display:flex; flex-direction:column; gap:10px;';


                const globTitle = document.createElement('div');
                globTitle.style.cssText = 'font-weight:bold; font-size:14px; color:#8ab4f8;';
                globTitle.textContent = '⚙️ 全域定位與收納設定';
                nativeAppend.call(globSection, globTitle);


                // 位置模式 (三態) + [📍 歸位] 按鈕
                const posRow = document.createElement('div');
                posRow.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:8px;';
                
                const posLabel = document.createElement('span');
                posLabel.textContent = '工具按鈕位置：';
                posLabel.style.cssText = 'font-size:13px; font-weight:bold;';


                const posControls = document.createElement('div');
                posControls.style.cssText = 'display:flex; align-items:center; gap:6px;';


                const posSelect = document.createElement('select');
                posSelect.className = 'gas-select';
                posSelect.style.width = '160px';
                const optFooter = document.createElement('option');
                optFooter.value = 'footer';
                optFooter.textContent = '底部輸入框旁';
                const optSidebar = document.createElement('option');
                optSidebar.value = 'sidebar';
                optSidebar.textContent = '左側導覽列';
                const optFloating = document.createElement('option');
                optFloating.value = 'floating';
                optFloating.textContent = '自由懸浮 (Floating)';


                nativeAppend.call(posSelect, optFooter);
                nativeAppend.call(posSelect, optSidebar);
                nativeAppend.call(posSelect, optFloating);
                posSelect.value = localPosition;
                posSelect.onchange = (e) => {
                    localPosition = e.target.value;
                    runtimeFallbackFloatingHost = null;
                    mountRetryMap[currentHost] = 0;
                    persistSiteDictPatch('sitePositions', currentHost, localPosition);
                    injectUI(true);
                };


                const resetPosBtn = document.createElement('button');
                resetPosBtn.className = 'gas-btn-action-outline';
                resetPosBtn.style.cssText = 'width:auto !important; padding:4px 8px !important; font-size:12px !important;';
                resetPosBtn.textContent = '📍 歸位';
                resetPosBtn.title = '重置當前站點位置偏好至預設位置並展開';
                resetPosBtn.onclick = () => {
                    resetUiPosition();
                    localPosition = getEffectivePosition();
                    posSelect.value = localPosition;
                };


                nativeAppend.call(posControls, posSelect);
                nativeAppend.call(posControls, resetPosBtn);
                nativeAppend.call(posRow, posLabel);
                nativeAppend.call(posRow, posControls);
                nativeAppend.call(globSection, posRow);


                // 懸浮收納態外觀
                const collapseModeRow = document.createElement('div');
                collapseModeRow.style.cssText = 'display:flex; align-items:center; justify-content:space-between;';
                const collapseLabel = document.createElement('span');
                collapseLabel.textContent = '懸浮收納態外觀：';
                collapseLabel.style.cssText = 'font-size:13px; font-weight:bold;';


                const collapseSelect = document.createElement('select');
                collapseSelect.className = 'gas-select';
                collapseSelect.style.width = '160px';
                const optOrb = document.createElement('option');
                optOrb.value = 'orb';
                optOrb.textContent = '🎯 發光小光球 (Orb)';
                const optDock = document.createElement('option');
                optDock.value = 'dock';
                optDock.textContent = '側邊貼邊把手 (Dock)';
                const optDis = document.createElement('option');
                optDis.value = 'disabled';
                optDis.textContent = '完全停用收納';
                nativeAppend.call(collapseSelect, optOrb);
                nativeAppend.call(collapseSelect, optDock);
                nativeAppend.call(collapseSelect, optDis);
                collapseSelect.value = localCollapseMode;
                collapseSelect.onchange = (e) => {
                    localCollapseMode = e.target.value;
                    persistConfigPatch({ collapseMode: localCollapseMode });
                    injectUI(true);
                };
                nativeAppend.call(collapseModeRow, collapseLabel);
                nativeAppend.call(collapseModeRow, collapseSelect);
                nativeAppend.call(globSection, collapseModeRow);


                // 貼邊把手預設側
                const dockSideRow = document.createElement('div');
                dockSideRow.style.cssText = 'display:flex; align-items:center; justify-content:space-between;';
                const dockSideLabel = document.createElement('span');
                dockSideLabel.textContent = '貼邊把手預設側：';
                dockSideLabel.style.cssText = 'font-size:13px; font-weight:bold;';


                const dockSideSelect = document.createElement('select');
                dockSideSelect.className = 'gas-select';
                dockSideSelect.style.width = '160px';
                const optLeft = document.createElement('option');
                optLeft.value = 'left';
                optLeft.textContent = '螢幕左壁';
                const optRight = document.createElement('option');
                optRight.value = 'right';
                optRight.textContent = '螢幕右壁';
                nativeAppend.call(dockSideSelect, optLeft);
                nativeAppend.call(dockSideSelect, optRight);
                dockSideSelect.value = localDockSide;
                dockSideSelect.onchange = (e) => {
                    localDockSide = e.target.value;
                    persistConfigPatch({ dockSide: localDockSide });
                    injectUI(true);
                };
                nativeAppend.call(dockSideRow, dockSideLabel);
                nativeAppend.call(dockSideRow, dockSideSelect);
                nativeAppend.call(globSection, dockSideRow);


                // 分類膠囊排列佈局模式
                const catLayoutRow = document.createElement('div');
                catLayoutRow.style.cssText = 'display:flex; align-items:center; justify-content:space-between;';
                const catLayoutLabel = document.createElement('span');
                catLayoutLabel.textContent = '分類膠囊排列佈局：';
                catLayoutLabel.style.cssText = 'font-size:13px; font-weight:bold;';


                const catLayoutSelect = document.createElement('select');
                catLayoutSelect.className = 'gas-select';
                catLayoutSelect.style.width = '160px';
                const optWrap = document.createElement('option');
                optWrap.value = 'wrap';
                optWrap.textContent = '多排流動折行 [推薦]';
                const optScroll = document.createElement('option');
                optScroll.value = 'scroll';
                optScroll.textContent = '單排水平滑動';
                nativeAppend.call(catLayoutSelect, optWrap);
                nativeAppend.call(catLayoutSelect, optScroll);
                catLayoutSelect.value = localCategoryLayoutMode;
                catLayoutSelect.onchange = (e) => {
                    localCategoryLayoutMode = e.target.value;
                    persistConfigPatch({ categoryLayoutMode: localCategoryLayoutMode });
                    injectUI(true);
                };
                nativeAppend.call(catLayoutRow, catLayoutLabel);
                nativeAppend.call(catLayoutRow, catLayoutSelect);
                nativeAppend.call(globSection, catLayoutRow);


                // 自動收納與全域連動 Checkbox
                const autoCollapseRow = document.createElement('div');
                autoCollapseRow.style.cssText = 'display:flex; align-items:center; gap:8px;';
                const autoCollapseCb = document.createElement('input');
                autoCollapseCb.type = 'checkbox';
                autoCollapseCb.id = 'gas-chk-auto-collapse';
                autoCollapseCb.checked = localAutoCollapseOnInsert;
                autoCollapseCb.onchange = (e) => {
                    localAutoCollapseOnInsert = e.target.checked;
                    persistConfigPatch({ autoCollapseOnInsert: localAutoCollapseOnInsert });
                    injectUI(true);
                };
                const autoCollapseLbl = document.createElement('label');
                autoCollapseLbl.htmlFor = 'gas-chk-auto-collapse';
                autoCollapseLbl.textContent = '點擊插入按鈕後自動收納（節省可視空間）';
                autoCollapseLbl.style.cssText = 'font-size:13px; cursor:pointer;';
                nativeAppend.call(autoCollapseRow, autoCollapseCb);
                nativeAppend.call(autoCollapseRow, autoCollapseLbl);
                nativeAppend.call(globSection, autoCollapseRow);


                const globalSyncRow = document.createElement('div');
                globalSyncRow.style.cssText = 'display:flex; align-items:center; gap:8px;';
                const globalSyncCb = document.createElement('input');
                globalSyncCb.type = 'checkbox';
                globalSyncCb.id = 'gas-chk-global-sync';
                globalSyncCb.checked = localGlobalCollapseSync;
                globalSyncCb.onchange = (e) => {
                    localGlobalCollapseSync = e.target.checked;
                    persistConfigPatch({ globalCollapseSync: localGlobalCollapseSync });
                    injectUI(true);
                };
                const globalSyncLbl = document.createElement('label');
                globalSyncLbl.htmlFor = 'gas-chk-global-sync';
                globalSyncLbl.textContent = '全域跨站連動收納態（一處收納，所有分頁同步）';
                globalSyncLbl.style.cssText = 'font-size:13px; cursor:pointer;';
                nativeAppend.call(globalSyncRow, globalSyncCb);
                nativeAppend.call(globalSyncRow, globalSyncLbl);
                nativeAppend.call(globSection, globalSyncRow);


                // 前綴開關
                const prefixRow = document.createElement('div');
                prefixRow.style.cssText = 'display:flex; align-items:center; gap:8px;';
                const prefixCheckbox = document.createElement('input');
                prefixCheckbox.type = 'checkbox';
                prefixCheckbox.id = 'gas-checkbox-prefix';
                prefixCheckbox.checked = localShowPrefix;
                prefixCheckbox.onchange = (e) => { 
                    localShowPrefix = e.target.checked; 
                    persistConfigPatch({ showPrefix: localShowPrefix });
                    injectUI(true);
                };
                const prefixLabel = document.createElement('label');
                prefixLabel.htmlFor = 'gas-checkbox-prefix';
                prefixLabel.textContent = '顯示選單選項前綴（如 [本機]、[雲端]）';
                prefixLabel.style.cssText = 'font-size:13px; cursor:pointer;';
                nativeAppend.call(prefixRow, prefixCheckbox);
                nativeAppend.call(prefixRow, prefixLabel);
                nativeAppend.call(globSection, prefixRow);


                // 分類膠囊數量統計開關
                const catCountRow = document.createElement('div');
                catCountRow.style.cssText = 'display:flex; align-items:center; gap:8px;';
                const catCountCb = document.createElement('input');
                catCountCb.type = 'checkbox';
                catCountCb.id = 'gas-chk-cat-count';
                catCountCb.checked = localShowCategoryCount;
                catCountCb.onchange = (e) => {
                    localShowCategoryCount = e.target.checked;
                    persistConfigPatch({ showCategoryCount: localShowCategoryCount });
                    injectUI(true);
                };
                const catCountLbl = document.createElement('label');
                catCountLbl.htmlFor = 'gas-chk-cat-count';
                catCountLbl.textContent = '顯示分類膠囊數量統計（如 [全部 (10)]）';
                catCountLbl.style.cssText = 'font-size:13px; cursor:pointer;';
                nativeAppend.call(catCountRow, catCountCb);
                nativeAppend.call(catCountRow, catCountLbl);
                nativeAppend.call(globSection, catCountRow);


                // 下拉選單滑鼠滾輪循環選取開關
                const selectLoopRow = document.createElement('div');
                selectLoopRow.style.cssText = 'display:flex; align-items:center; gap:8px;';
                const selectLoopCb = document.createElement('input');
                selectLoopCb.type = 'checkbox';
                selectLoopCb.id = 'gas-chk-select-loop';
                selectLoopCb.checked = localEnableSelectLoop;
                selectLoopCb.onchange = (e) => {
                    localEnableSelectLoop = e.target.checked;
                    persistConfigPatch({ enableSelectLoop: localEnableSelectLoop });
                    injectUI(true);
                };
                const selectLoopLbl = document.createElement('label');
                selectLoopLbl.htmlFor = 'gas-chk-select-loop';
                selectLoopLbl.textContent = '啟用選單滑鼠滾輪循環選取 (預設開啟)';
                selectLoopLbl.style.cssText = 'font-size:13px; cursor:pointer;';
                nativeAppend.call(selectLoopRow, selectLoopCb);
                nativeAppend.call(selectLoopRow, selectLoopLbl);
                nativeAppend.call(globSection, selectLoopRow);


                nativeAppend.call(paneInterfaceContainer, globSection);


                // 大 UI 與內層字型設定
                const scaleSection = document.createElement('div');
                scaleSection.style.cssText = 'background:#2d2f31; border:1px solid #5f6368; padding:12px; border-radius:6px; display:flex; flex-direction:column; gap:10px;';
                
                const scaleTitle = document.createElement('div');
                scaleTitle.style.cssText = 'font-weight:bold; font-size:14px; color:#aecbfa;';
                scaleTitle.textContent = '🎨 大 UI 面板比例與字型微調設定';
                nativeAppend.call(scaleSection, scaleTitle);


                const outerSizeRow = document.createElement('div');
                outerSizeRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center;';
                const outerSizeLabel = document.createElement('span');
                outerSizeLabel.textContent = '大 UI 介面大小 (px)：';
                outerSizeLabel.style.cssText = 'font-size:13px;';
                
                modalSizeInput = document.createElement('input');
                modalSizeInput.type = 'number';
                modalSizeInput.style.cssText = 'width:70px; background:#1e1f20; border:1px solid #5f6368; color:#fff; padding:4px; border-radius:4px; text-align:center; font-size:13px; outline:none;';
                modalSizeInput.value = getSiteModalFontSize();
                modalSizeInput.oninput = (e) => previewModalFontSize(e.target.value);
                modalSizeInput.onchange = (e) => saveModalFontSize(e.target.value);


                nativeAppend.call(outerSizeRow, outerSizeLabel);
                nativeAppend.call(outerSizeRow, modalSizeInput);
                nativeAppend.call(scaleSection, outerSizeRow);


                // 小 UI 膠囊與按鈕字型 (9 ~ 24px)
                const miniBtnSizeRow = document.createElement('div');
                miniBtnSizeRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center;';
                const miniBtnSizeLabel = document.createElement('span');
                miniBtnSizeLabel.textContent = '小 UI 膠囊與按鈕字型 (px)：';
                miniBtnSizeLabel.style.cssText = 'font-size:13px;';
                const miniBtnSizeInput = document.createElement('input');
                miniBtnSizeInput.type = 'number';
                miniBtnSizeInput.style.cssText = 'width:70px; background:#1e1f20; border:1px solid #5f6368; color:#fff; padding:4px; border-radius:4px; text-align:center; font-size:13px; outline:none;';
                miniBtnSizeInput.value = localMiniBtnFontSize;
                miniBtnSizeInput.min = '9';
                miniBtnSizeInput.max = '24';
                miniBtnSizeInput.step = '1';
                miniBtnSizeInput.onchange = (e) => {
                    const parsed = parseInt(e.target.value);
                    if (!isNaN(parsed) && parsed >= 9 && parsed <= 24) {
                        localMiniBtnFontSize = parsed;
                        mutateAndPersistConfig((latest) => {
                            if (!latest.siteMiniBtnFontSizes || typeof latest.siteMiniBtnFontSizes !== 'object') latest.siteMiniBtnFontSizes = {};
                            latest.siteMiniBtnFontSizes[currentHost] = parsed;
                            latest.miniBtnFontSize = parsed;
                        });
                        injectUI(true);
                    } else {
                        miniBtnSizeInput.value = localMiniBtnFontSize;
                    }
                };
                nativeAppend.call(miniBtnSizeRow, miniBtnSizeLabel);
                nativeAppend.call(miniBtnSizeRow, miniBtnSizeInput);
                nativeAppend.call(scaleSection, miniBtnSizeRow);


                const innerSizeRow = document.createElement('div');
                innerSizeRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center;';
                const innerSizeLabel = document.createElement('span');
                innerSizeLabel.textContent = '內嵌滑軌窗口字型大小 (px)：';
                innerSizeLabel.style.cssText = 'font-size:13px;';
                const innerSizeInput = document.createElement('input');
                innerSizeInput.type = 'number';
                innerSizeInput.style.cssText = 'width:70px; background:#1e1f20; border:1px solid #5f6368; color:#fff; padding:4px; border-radius:4px; text-align:center; font-size:13px; outline:none;';
                innerSizeInput.value = getSiteInnerFontSize();
                innerSizeInput.onchange = (e) => {
                    const parsed = parseInt(e.target.value);
                    if (!parsed || parsed <= 0) return;
                    persistSiteDictPatch('siteInnerFontSizes', currentHost, parsed);
                    modalContainer.style.setProperty('--gas-modal-inner-fs', `${parsed}px`);
                };


                nativeAppend.call(innerSizeRow, innerSizeLabel);
                nativeAppend.call(innerSizeRow, innerSizeInput);
                nativeAppend.call(scaleSection, innerSizeRow);


                nativeAppend.call(paneInterfaceContainer, scaleSection);
                nativeAppend.call(paneInterface, paneInterfaceContainer);
            }


            renderPaneInterface();


            // 共用純內容匯出 (BACKLOG-01：全面導出全域基準字級，徹底隔離單站微調)
            function buildCleanPayload() {
                return {
                    templates: config.templates,
                    cloudTemplates: config.cloudTemplates,
                    customLinks: config.customLinks,
                    sheetUrl: config.sheetUrl,
                    showPrefix: config.showPrefix !== false,
                    showCategoryCount: !!config.showCategoryCount,
                    categoryLayoutMode: config.categoryLayoutMode,
                    categoryColors: config.categoryColors,
                    defaultTrack: config.defaultTrack || 'local',
                    categoryDefaultTracks: config.categoryDefaultTracks || {},
                    fontSize: config.fontSize || 17,
                    siteModalFontSize: config.siteModalFontSize || 20,
                    miniBtnFontSize: config.miniBtnFontSize || 11,
                    siteInnerFontSize: getSiteInnerFontSize(),
                    enableSelectLoop: config.enableSelectLoop !== false,
                    autoCollapseOnInsert: !!config.autoCollapseOnInsert,
                    globalCollapseSync: !!config.globalCollapseSync,
                    collapseMode: config.collapseMode || 'orb',
                    dockSide: config.dockSide || 'left'
                };
            }


            // --- Tab 6: 📤 雙向匯出 ---
            function renderPaneExport() {
                paneExport.textContent = '';
                const paneExportContainer = document.createElement('div');
                paneExportContainer.style.cssText = 'display:flex; flex-direction:column; gap:12px;';


                const topGrid = document.createElement('div');
                topGrid.className = 'gas-export-top-grid';


                const syncCard = document.createElement('div');
                syncCard.className = 'gas-sync-card';


                const syncCardHeader = document.createElement('div');
                syncCardHeader.className = 'gas-card-header';
                const syncTitleText = document.createElement('span');
                syncTitleText.textContent = '🌐 雲端 JSON 同步';
                nativeAppend.call(syncCardHeader, syncTitleText);


                const jsonSyncLink = document.createElement('a');
                jsonSyncLink.className = 'gas-floating-link-btn disabled';
                jsonSyncLink.target = '_blank';
                jsonSyncLink.rel = 'noopener noreferrer';
                jsonSyncLink.href = '#';
                jsonSyncLink.textContent = '🔗 雲端 Doc ↗';


                const updateDocLinkHref = () => {
                    const candidate = (localJsonSyncUrl || '').trim();
                    if (isSafeHttpUrl(candidate)) {
                        jsonSyncLink.href = candidate;
                        jsonSyncLink.classList.remove('disabled');
                    } else {
                        jsonSyncLink.href = '#';
                        jsonSyncLink.classList.add('disabled');
                    }
                };
                updateDocLinkHref();


                nativeAppend.call(syncCardHeader, jsonSyncLink);
                nativeAppend.call(syncCard, syncCardHeader);


                const jsonSyncInput = document.createElement('input');
                jsonSyncInput.id = 'gas-json-sync-input';
                jsonSyncInput.type = 'text';
                jsonSyncInput.placeholder = '貼上 JSON Doc 連結...';
                jsonSyncInput.value = localJsonSyncUrl;
                jsonSyncInput.oninput = (e) => {
                    localJsonSyncUrl = e.target.value.trim();
                    updateDocLinkHref();
                };
                jsonSyncInput.onchange = (e) => {
                    localJsonSyncUrl = e.target.value.trim();
                    updateDocLinkHref();
                    persistConfigPatch({ jsonSyncUrl: localJsonSyncUrl });
                };
                nativeAppend.call(syncCard, jsonSyncInput);


                const jsonSyncBtn = document.createElement('button');
                jsonSyncBtn.id = 'gas-btn-sync-doc';
                jsonSyncBtn.className = 'gas-btn-action-green';
                jsonSyncBtn.textContent = '🔄 一鍵從雲端同步配置 (覆蓋)';
                jsonSyncBtn.onclick = () => syncFromJsonDoc();
                nativeAppend.call(syncCard, jsonSyncBtn);


                const exportCard = document.createElement('div');
                exportCard.className = 'gas-export-card';


                const exportCardHeader = document.createElement('div');
                exportCardHeader.className = 'gas-card-header';
                const exportTitle = document.createElement('span');
                exportTitle.textContent = '📤 匯出目前純內容';
                nativeAppend.call(exportCardHeader, exportTitle);
                nativeAppend.call(exportCard, exportCardHeader);


                const stackedBtns = document.createElement('div');
                stackedBtns.className = 'gas-export-stacked-btns';


                const copyClipboardBtn = document.createElement('button');
                copyClipboardBtn.className = 'gas-btn-copy-json';
                copyClipboardBtn.textContent = '📋 複製純內容 JSON (供雲端同步)';
                copyClipboardBtn.onclick = () => {
                    copyToClipboard(JSON.stringify(buildCleanPayload(), null, 2));
                };


                const downloadCleanBtn = document.createElement('button');
                downloadCleanBtn.className = 'gas-btn-download-json';
                downloadCleanBtn.textContent = '💾 下載純內容檔案 (.json)';
                downloadCleanBtn.onclick = () => {
                    downloadJsonFile(JSON.stringify(buildCleanPayload(), null, 2), 'gas_quick_insert_clean.json');
                };
                nativeAppend.call(stackedBtns, copyClipboardBtn);
                nativeAppend.call(stackedBtns, downloadCleanBtn);
                nativeAppend.call(exportCard, stackedBtns);


                nativeAppend.call(topGrid, syncCard);
                nativeAppend.call(topGrid, exportCard);
                nativeAppend.call(paneExportContainer, topGrid);


                const customLinksCard = document.createElement('div');
                customLinksCard.className = 'gas-custom-links-card';


                const customLinksHeader = document.createElement('div');
                customLinksHeader.className = 'gas-card-header';
                const customLinksTitle = document.createElement('span');
                customLinksTitle.textContent = '🔗 常用雲端連結快捷列';
                nativeAppend.call(customLinksHeader, customLinksTitle);


                let isExpanded = false;
                const toggleAccordionBtn = document.createElement('button');
                toggleAccordionBtn.className = 'gas-accordion-toggle-btn';
                toggleAccordionBtn.textContent = '⚙️ 編輯網址 ▾';
                nativeAppend.call(customLinksHeader, toggleAccordionBtn);
                nativeAppend.call(customLinksCard, customLinksHeader);


                const slotUrlRows = [];
                for (let i = 0; i < 3; i++) {
                    const linkSlot = localCustomLinks[i] || { name: `自訂連結 ${i + 1}`, url: '' };
                    const slotDiv = document.createElement('div');
                    slotDiv.className = 'gas-custom-link-slot';


                    const slotHeaderRow = document.createElement('div');
                    slotHeaderRow.className = 'gas-slot-header-row';


                    const nameInput = document.createElement('input');
                    nameInput.type = 'text';
                    nameInput.className = 'gas-link-name-input';
                    nameInput.placeholder = `連結名稱 ${i + 1}`;
                    nameInput.value = linkSlot.name;
                    nameInput.onchange = (e) => {
                        localCustomLinks[i].name = e.target.value.trim();
                        persistConfigPatch({ customLinks: localCustomLinks.slice(0, 3) });
                    };


                    const openBtn = document.createElement('a');
                    openBtn.className = 'gas-floating-link-btn disabled';
                    openBtn.target = '_blank';
                    openBtn.rel = 'noopener noreferrer';
                    openBtn.href = '#';
                    openBtn.textContent = '🔗 開啟 ↗';


                    nativeAppend.call(slotHeaderRow, nameInput);
                    nativeAppend.call(slotHeaderRow, openBtn);
                    nativeAppend.call(slotDiv, slotHeaderRow);


                    const slotUrlRow = document.createElement('div');
                    slotUrlRow.className = 'gas-slot-url-row';
                    slotUrlRow.style.display = 'none';


                    const urlInput = document.createElement('input');
                    urlInput.type = 'text';
                    urlInput.className = 'gas-link-url-input';
                    urlInput.placeholder = '貼上 Google Doc / Drive 或自訂網址...';
                    urlInput.value = linkSlot.url;


                    const updateSlotBtn = () => {
                        const currentUrl = urlInput.value.trim();
                        if (isSafeHttpUrl(currentUrl)) {
                            openBtn.href = currentUrl;
                            openBtn.classList.remove('disabled');
                        } else {
                            openBtn.href = '#';
                            openBtn.classList.add('disabled');
                        }
                    };
                    updateSlotBtn();


                    urlInput.oninput = () => {
                        localCustomLinks[i].url = urlInput.value.trim();
                        updateSlotBtn();
                    };
                    urlInput.onchange = (e) => {
                        localCustomLinks[i].url = e.target.value.trim();
                        updateSlotBtn();
                        persistConfigPatch({ customLinks: localCustomLinks.slice(0, 3) });
                    };


                    nativeAppend.call(slotUrlRow, urlInput);
                    nativeAppend.call(slotDiv, slotUrlRow);
                    nativeAppend.call(customLinksCard, slotDiv);
                    slotUrlRows.push(slotUrlRow);
                }


                toggleAccordionBtn.onclick = (e) => {
                    e.preventDefault();
                    isExpanded = !isExpanded;
                    toggleAccordionBtn.textContent = isExpanded ? '收合 ▴' : '⚙️ 編輯網址 ▾';
                    slotUrlRows.forEach(row => { row.style.display = isExpanded ? 'block' : 'none'; });
                };


                nativeAppend.call(paneExportContainer, customLinksCard);


                const wizardCard = document.createElement('div');
                wizardCard.className = 'gas-wizard-card';


                const wizardCardHeader = document.createElement('div');
                wizardCardHeader.className = 'gas-card-header';
                const wizardCardTitle = document.createElement('span');
                wizardCardTitle.textContent = '📦 完整環境遷移與備份精靈';
                nativeAppend.call(wizardCardHeader, wizardCardTitle);
                nativeAppend.call(wizardCard, wizardCardHeader);


                const wizardCardDesc = document.createElement('p');
                wizardCardDesc.style.cssText = 'color:#9aa0a6; font-size:12px; margin:0 0 8px 0; line-height:1.4;';
                wizardCardDesc.textContent = '當您購買新電腦或更換主要瀏覽器，欲將「既有視窗排版、懸浮座標與字型偏好」1:1 完整打包遷移時，請使用此精靈。';
                nativeAppend.call(wizardCard, wizardCardDesc);


                const wizardBtn = document.createElement('button');
                wizardBtn.className = 'gas-btn-action-amber';
                wizardBtn.textContent = '🚀 開啟模組化配置匯出精靈...';
                wizardBtn.onclick = () => openBackupWizard();
                nativeAppend.call(wizardCard, wizardBtn);


                nativeAppend.call(paneExportContainer, wizardCard);
                nativeAppend.call(paneExport, paneExportContainer);
            }


            // Footer
            const modalFooter = document.createElement('div');
            modalFooter.className = 'gas-modal-footer';
            modalFooter.style.cssText = 'padding:12px 16px; display:flex; justify-content:flex-end; background:#1e1f20; border-top:1px solid #5f6368;';
            const closeBtn = document.createElement('button');
            closeBtn.className = 'gas-btn-action-primary';
            closeBtn.style.cssText = 'width:auto !important; min-width:120px;';
            closeBtn.textContent = '完成並關閉';
            closeBtn.onclick = closeModalWithBlurGuard;
            nativeAppend.call(modalFooter, closeBtn);


            nativeAppend.call(modalContainer, modalFooter);
            nativeAppend.call(modalOverlay, modalContainer);
            nativeAppend.call(document.body, modalOverlay);


            // 清單渲染函式
            function renderListA() {
                listA.textContent = '';
                if (localTemplates.length === 0) {
                    const el = document.createElement('div');
                    el.style.cssText = 'color:#9aa0a6; text-align:center; padding:10px;';
                    el.textContent = '本機無資料';
                    nativeAppend.call(listA, el);
                    return;
                }
                localTemplates.forEach((item, index) => {
                    const row = document.createElement('div');
                    row.style.cssText = 'display:flex; justify-content:space-between; padding:4px 0; border-bottom:1px solid rgba(255,255,255,0.05); align-items:center; gap:8px;';
                    
                    const catBadge = document.createElement('span');
                    catBadge.style.cssText = 'background: #1e1f20; border: 1px solid #5f6368; color: #aecbfa; padding: 1px 4px; border-radius: 4px; font-size: 10px; flex-shrink: 0;';
                    catBadge.textContent = item.category || '一般';
                    nativeAppend.call(row, catBadge);


                    const name = document.createElement('span');
                    name.textContent = `${index + 1}. ${item.title}`;
                    name.style.cssText = 'flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left;';
                    nativeAppend.call(row, name);


                    const btnGroup = document.createElement('div');
                    btnGroup.style.cssText = 'display:flex; gap:3px; align-items:center; flex-shrink:0;';


                    const topBtn = document.createElement('button');
                    topBtn.textContent = '🔝';
                    topBtn.disabled = index === 0;
                    topBtn.style.cssText = 'background:none; border:none; color:#8ab4f8; cursor:pointer; font-size:11px; padding:0 2px;';
                    topBtn.onclick = () => {
                        localTemplates.unshift(localTemplates.splice(index, 1)[0]);
                        saveAllData({ updateLocal: true, siteOrder: localTemplates.map(t => t.id) });
                        renderListA();
                    };


                    const up = document.createElement('button');
                    up.textContent = '▲';
                    up.disabled = index === 0;
                    up.style.cssText = 'background:none; border:none; color:#8ab4f8; cursor:pointer; font-size:11px;';
                    up.onclick = () => {
                        const temp = localTemplates[index];
                        localTemplates[index] = localTemplates[index - 1];
                        localTemplates[index - 1] = temp;
                        saveAllData({ updateLocal: true, siteOrder: localTemplates.map(t => t.id) });
                        renderListA();
                    };


                    const dn = document.createElement('button');
                    dn.textContent = '▼';
                    dn.disabled = index === localTemplates.length - 1;
                    dn.style.cssText = 'background:none; border:none; color:#8ab4f8; cursor:pointer; font-size:11px;';
                    dn.onclick = () => {
                        const temp = localTemplates[index];
                        localTemplates[index] = localTemplates[index + 1];
                        localTemplates[index + 1] = temp;
                        saveAllData({ updateLocal: true, siteOrder: localTemplates.map(t => t.id) });
                        renderListA();
                    };


                    const btmBtn = document.createElement('button');
                    btmBtn.textContent = '🔚';
                    btmBtn.disabled = index === localTemplates.length - 1;
                    btmBtn.style.cssText = 'background:none; border:none; color:#8ab4f8; cursor:pointer; font-size:11px; padding:0 2px;';
                    btmBtn.onclick = () => {
                        localTemplates.push(localTemplates.splice(index, 1)[0]);
                        saveAllData({ updateLocal: true, siteOrder: localTemplates.map(t => t.id) });
                        renderListA();
                    };


                    const edit = document.createElement('button');
                    edit.textContent = '修';
                    edit.style.cssText = 'background:#3c4043; border:none; color:#8ab4f8; font-size:11px; padding:2px 4px; border-radius:3px; cursor:pointer;';
                    edit.onclick = () => {
                        editingIdxA = index;
                        formTitleA.value = item.title;
                        formCategoryA.value = item.category || '一般';
                        formContentA.value = item.content;
                        submitA.textContent = '更新此短語';
                    };


                    const del = document.createElement('button');
                    del.textContent = '刪';
                    del.style.cssText = 'background:#c5221f; border:none; color:#fff; font-size:11px; padding:2px 4px; border-radius:3px; cursor:pointer;';
                    del.onclick = () => {
                        localTemplates.splice(index, 1);
                        saveAllData({ updateLocal: true, siteOrder: localTemplates.map(t => t.id) });
                        renderListA();
                    };


                    nativeAppend.call(btnGroup, topBtn);
                    nativeAppend.call(btnGroup, up);
                    nativeAppend.call(btnGroup, dn);
                    nativeAppend.call(btnGroup, btmBtn);
                    nativeAppend.call(btnGroup, edit);
                    nativeAppend.call(btnGroup, del);
                    nativeAppend.call(row, btnGroup);
                    nativeAppend.call(listA, row);
                });
            }


            function renderListB() {
                listB.textContent = '';
                if (cloudTemplates.length === 0) {
                    const el = document.createElement('div');
                    el.style.cssText = 'color:#9aa0a6; text-align:center; padding:10px;';
                    el.textContent = '雲端無對照';
                    nativeAppend.call(listB, el);
                    return;
                }
                cloudTemplates.forEach((item, index) => {
                    const row = document.createElement('div');
                    row.style.cssText = 'display:flex; justify-content:space-between; padding:4px 0; border-bottom:1px solid rgba(255,255,255,0.05); align-items:center; gap:8px;';


                    const catBadge = document.createElement('span');
                    catBadge.style.cssText = 'background: #1e1f20; border: 1px solid #5f6368; color: #aecbfa; padding: 1px 4px; border-radius: 4px; font-size: 10px; flex-shrink: 0;';
                    catBadge.textContent = item.category || '一般';
                    nativeAppend.call(row, catBadge);


                    const prefixText = item.mode === 'text' ? '下載' : '網址';
                    const displayText = localShowPrefix ? `[${prefixText}] ${item.title}` : item.title;


                    const name = document.createElement('span');
                    name.textContent = `${index + 1}. ${displayText}`;
                    name.style.cssText = 'flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left;';
                    nativeAppend.call(row, name);


                    const btnGroup = document.createElement('div');
                    btnGroup.style.cssText = 'display:flex; gap:4px; align-items:center; flex-shrink:0;';


                    const modeIcon = document.createElement('span');
                    modeIcon.style.cssText = 'font-size: 12px; margin-right: 2px; user-select: none;';
                    modeIcon.textContent = item.mode === 'url_context' ? '🔗' : '📥';
                    modeIcon.title = item.mode === 'url_context' ? '網址模式' : '文字下載模式';


                    const topBtn = document.createElement('button');
                    topBtn.textContent = '🔝';
                    topBtn.disabled = index === 0;
                    topBtn.style.cssText = 'background:none; border:none; color:#8ab4f8; cursor:pointer; font-size:11px; padding:0 2px;';
                    topBtn.onclick = () => {
                        cloudTemplates.unshift(cloudTemplates.splice(index, 1)[0]);
                        saveAllData({ updateCloud: true });
                        renderListB();
                    };


                    const up = document.createElement('button');
                    up.textContent = '▲';
                    up.disabled = index === 0;
                    up.style.cssText = 'background:none; border:none; color:#8ab4f8; cursor:pointer; font-size:11px;';
                    up.onclick = () => {
                        const temp = cloudTemplates[index];
                        cloudTemplates[index] = cloudTemplates[index - 1];
                        cloudTemplates[index - 1] = temp;
                        saveAllData({ updateCloud: true });
                        renderListB();
                    };


                    const dn = document.createElement('button');
                    dn.textContent = '▼';
                    dn.disabled = index === cloudTemplates.length - 1;
                    dn.style.cssText = 'background:none; border:none; color:#8ab4f8; cursor:pointer; font-size:11px;';
                    dn.onclick = () => {
                        const temp = cloudTemplates[index];
                        cloudTemplates[index] = cloudTemplates[index + 1];
                        cloudTemplates[index + 1] = temp;
                        saveAllData({ updateCloud: true });
                        renderListB();
                    };


                    const btmBtn = document.createElement('button');
                    btmBtn.textContent = '🔚';
                    btmBtn.disabled = index === cloudTemplates.length - 1;
                    btmBtn.style.cssText = 'background:none; border:none; color:#8ab4f8; cursor:pointer; font-size:11px; padding:0 2px;';
                    btmBtn.onclick = () => {
                        cloudTemplates.push(cloudTemplates.splice(index, 1)[0]);
                        saveAllData({ updateCloud: true });
                        renderListB();
                    };


                    // [達] 按鈕：一鍵直達雲端文件 (白名單協定校驗)
                    const btnReach = document.createElement('button');
                    btnReach.textContent = '達';
                    const rawReachUrl = (item.url || '').trim();
                    const hasSafeReachUrl = isSafeHttpUrl(rawReachUrl);
                    btnReach.title = '達 (左鍵/中鍵: 新分頁開啟雲端文件)';
                    if (hasSafeReachUrl) {
                        btnReach.style.cssText = 'background: #1a73e8; border: none; color: #fff; font-size: 11px; padding: 2px 4px; border-radius: 3px; cursor: pointer;';
                        const handleSafeOpen = (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!isSafeHttpUrl(item.url)) {
                                showToast('網址協定不安全，已攔截開啟！', 'error');
                                return;
                            }
                            window.open(item.url.trim(), '_blank', 'noopener,noreferrer');
                        };
                        btnReach.onclick = handleSafeOpen;
                        btnReach.addEventListener('auxclick', (e) => {
                            if (e.button === 1) handleSafeOpen(e);
                        });
                    } else {
                        btnReach.style.cssText = 'background: #1a73e8; border: none; color: #fff; font-size: 11px; padding: 2px 4px; border-radius: 3px; opacity: 0.4; cursor: not-allowed;';
                        const handleInvalidUrl = (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            showToast(rawReachUrl ? '網址協定不安全，已攔截開啟！' : '該項目無有效網址！', 'error');
                        };
                        btnReach.onclick = handleInvalidUrl;
                        btnReach.addEventListener('auxclick', (e) => {
                            if (e.button === 1) handleInvalidUrl(e);
                        });
                    }


                    // [修] 按鈕：左鍵編輯 / 中鍵直達 (白名單協定校驗)
                    const edit = document.createElement('button');
                    edit.textContent = '修';
                    edit.style.cssText = 'background:#3c4043; border:none; color:#8ab4f8; font-size:11px; padding:2px 4px; border-radius:3px; cursor:pointer;';
                    edit.title = '修 (左鍵: 編輯內容 / 中鍵: 新分頁開啟雲端文件)';
                    edit.onclick = (e) => {
                        if (e.button === 0) {
                            editingIdxB = index;
                            formTitleB.value = item.title;
                            formCategoryB.value = item.category || '一般';
                            formUrlB.value = item.url;
                            formModeB.value = item.mode || 'text';
                            submitB.textContent = '更新此雲端對照';
                            updateCloudDirectLink();
                        }
                    };
                    edit.addEventListener('auxclick', (e) => {
                        if (e.button === 1) {
                            e.preventDefault();
                            e.stopPropagation();
                            const targetUrl = (item.url || '').trim();
                            if (!targetUrl) {
                                showToast('該項目無有效網址！', 'error');
                            } else if (!isSafeHttpUrl(targetUrl)) {
                                showToast('網址協定不安全，已攔截開啟！', 'error');
                            } else {
                                window.open(targetUrl, '_blank', 'noopener,noreferrer');
                            }
                        }
                    });


                    const del = document.createElement('button');
                    del.textContent = '刪';
                    del.style.cssText = 'background:#c5221f; border:none; color:#fff; font-size:11px; padding:2px 4px; border-radius:3px; cursor:pointer;';
                    del.onclick = () => {
                        cloudTemplates.splice(index, 1);
                        saveAllData({ updateCloud: true });
                        renderListB();
                    };


                    nativeAppend.call(btnGroup, modeIcon);
                    nativeAppend.call(btnGroup, topBtn);
                    nativeAppend.call(btnGroup, up);
                    nativeAppend.call(btnGroup, dn);
                    nativeAppend.call(btnGroup, btmBtn);
                    nativeAppend.call(btnGroup, btnReach);
                    nativeAppend.call(btnGroup, edit);
                    nativeAppend.call(btnGroup, del);
                    nativeAppend.call(row, btnGroup);
                    nativeAppend.call(listB, row);
                });
            }


            // 遠端水合閉包無損同步 (刷新未處於編輯鎖定態之列表快照與 DOM，嚴禁重置或覆蓋聚焦中輸入框)
            onRemoteConfigHydrated = () => {
                if (!document.getElementById('gas-modal-overlay')) return;


                if (editingIdxA === -1) {
                    localTemplates = JSON.parse(JSON.stringify(config.templates || []));
                    renderListA();
                    renderListSite();
                }
                if (editingIdxB === -1) {
                    cloudTemplates = JSON.parse(JSON.stringify(config.cloudTemplates || []));
                    cloudTemplates.forEach(t => {
                        if (!t.mode) t.mode = 'text';
                        if (!t.category) t.category = '一般';
                    });
                    renderListB();
                }


                localShowPrefix = config.showPrefix !== false;
                localCollapseMode = config.collapseMode || 'orb';
                localDockSide = config.dockSide || 'left';
                localGlobalCollapseSync = !!config.globalCollapseSync;
                localAutoCollapseOnInsert = !!config.autoCollapseOnInsert;
                localShowCategoryCount = !!config.showCategoryCount;
                localMiniBtnFontSize = getMiniBtnFontSize();
                localEnableSelectLoop = config.enableSelectLoop !== false;
                localCategoryLayoutMode = config.categoryLayoutMode || 'wrap';
                localCategoryColors = JSON.parse(JSON.stringify(config.categoryColors || {}));
                localDefaultTrack = config.defaultTrack === 'cloud' ? 'cloud' : 'local';
                localCategoryDefaultTracks = JSON.parse(JSON.stringify(config.categoryDefaultTracks || {}));
                localPosition = getEffectivePosition();


                if (paneCapsule.style.display !== 'none' && !paneCapsule.contains(document.activeElement)) {
                    renderPaneCapsule();
                }


                if (document.activeElement !== sheetInput) {
                    localSheetUrl = config.sheetUrl || '';
                    sheetInput.value = localSheetUrl;
                    updateSyncLink();
                }
                if (!document.activeElement || document.activeElement.id !== 'gas-json-sync-input') {
                    localJsonSyncUrl = config.jsonSyncUrl || '';
                    const jsonSyncInputEl = document.getElementById('gas-json-sync-input');
                    if (jsonSyncInputEl && jsonSyncInputEl !== document.activeElement) {
                        jsonSyncInputEl.value = localJsonSyncUrl;
                    }
                }
                if (!paneExport.contains(document.activeElement)) {
                    localCustomLinks = JSON.parse(JSON.stringify(config.customLinks || DEFAULT_CONFIG.customLinks)).slice(0, 3);
                }
            };


            // 試算表 CSV 下載同步
            async function syncFromSheets(isAppend = false) {
                try {
                    const targetUrl = getGoogleSheetsCsvUrl(localSheetUrl || DEFAULT_CONFIG.sheetUrl);
                    if (!targetUrl) throw new Error('試算表網址無效');
                    const text = await fetchCloudData(targetUrl);
                    if (isHtmlResponse(text)) {
                        showToast('此字串於雲端非共享狀態，請至雲端確認檔案狀態。', 'error');
                        alert('⚠️ 同步失敗！\n此試算表處於非共享狀態，請檢查共用設定。');
                        return;
                    }


                    const fetched = parseCSV(text.trim());
                    if (!fetched || fetched.length === 0) throw new Error('未能讀取到合法 CSV 資料');


                    if (isAppend) {
                        localTemplates = [...localTemplates, ...fetched];
                        showToast(`成功追加 ${fetched.length} 個雲端短語！`);
                    } else {
                        if (confirm(`確認使用雲端 ${fetched.length} 個短語覆蓋目前本機短語嗎？\n(無法還原)`)) {
                            localTemplates = fetched;
                            showToast(`成功覆蓋並同步 ${fetched.length} 個短語！`);
                        } else {
                            return;
                        }
                    }
                    saveAllData({ updateLocal: true, siteOrder: localTemplates.map(t => t.id) });
                    renderListA();
                } catch (err) {
                    console.error(err);
                    alert(`雲端同步失敗：\n${err.message}`);
                    showToast('同步失敗！', 'error');
                }
            }


            // Google Docs 一鍵 JSON 配置同步
            async function syncFromJsonDoc() {
                if (!localJsonSyncUrl) {
                    showToast('請先填入 Google Doc 連結。', 'error');
                    return;
                }
                showToast('正在從 Google Docs 下載 JSON 配置...', 'success');
                try {
                    const targetUrl = getGoogleDocRawUrl(localJsonSyncUrl);
                    const rawText = await fetchCloudData(targetUrl);


                    if (isHtmlResponse(rawText)) {
                        showToast('此字串於雲端非共享狀態，請至雲端確認檔案狀態。', 'error');
                        alert('⚠️ 同步失敗！\n此 Google Docs 處於非共享狀態。');
                        return;
                    }


                    let parsed = null;
                    try {
                        parsed = JSON.parse(rawText);
                    } catch (err) {
                        const cleaned = sanitizeJsonString(rawText);
                        parsed = JSON.parse(cleaned);
                    }


                    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                        throw new Error('解析結果非有效的 JSON 物件格式。');
                    }


                    if (confirm('確定使用此雲端 JSON 配置「覆蓋」目前資料嗎？\n(若備份包含站點座標與分站字典，亦將一併精準還原)')) {
                        const isValidDict = (obj) => !!(obj && typeof obj === 'object' && !Array.isArray(obj));


                        if (parsed.templates && Array.isArray(parsed.templates)) {
                            localTemplates = JSON.parse(JSON.stringify(parsed.templates.filter(isPlainObject)));
                            localTemplates.forEach(t => {
                                if (!t.id) t.id = generateId();
                                if (typeof t.title !== 'string') t.title = t.title != null ? String(t.title) : '';
                                if (typeof t.content !== 'string') t.content = t.content != null ? String(t.content) : '';
                                if (!t.category || typeof t.category !== 'string' || !t.category.trim()) t.category = '一般';
                                else t.category = t.category.trim();
                            });
                        }
                        if (parsed.cloudTemplates && Array.isArray(parsed.cloudTemplates)) {
                            cloudTemplates = JSON.parse(JSON.stringify(parsed.cloudTemplates.filter(isPlainObject)));
                            cloudTemplates.forEach(t => {
                                if (typeof t.title !== 'string') t.title = t.title != null ? String(t.title) : '';
                                if (typeof t.url !== 'string') t.url = t.url != null ? String(t.url) : '';
                                if (!t.mode) t.mode = 'text';
                                if (!t.category || typeof t.category !== 'string' || !t.category.trim()) t.category = '一般';
                                else t.category = t.category.trim();
                            });
                        }
                        if (parsed.customLinks && Array.isArray(parsed.customLinks)) {
                            localCustomLinks = JSON.parse(JSON.stringify(parsed.customLinks.filter(isPlainObject).slice(0, 3)));
                            localCustomLinks.forEach(l => {
                                if (typeof l.name !== 'string') l.name = l.name != null ? String(l.name) : '';
                                if (typeof l.url !== 'string') l.url = l.url != null ? String(l.url) : '';
                            });
                            while (localCustomLinks.length < 3) {
                                localCustomLinks.push({ name: `自訂連結 ${localCustomLinks.length + 1}`, url: "" });
                            }
                        }
                        if (typeof parsed.sheetUrl === 'string') {
                            localSheetUrl = parsed.sheetUrl;
                            sheetInput.value = localSheetUrl;
                            updateSyncLink();
                        }
                        const hasImportedJsonSyncUrl = typeof parsed.jsonSyncUrl === 'string';
                        if (hasImportedJsonSyncUrl) {
                            localJsonSyncUrl = parsed.jsonSyncUrl;
                        }
                        if (typeof parsed.showCategoryCount === 'boolean') {
                            localShowCategoryCount = parsed.showCategoryCount;
                        }
                        if (typeof parsed.showPrefix === 'boolean') {
                            localShowPrefix = parsed.showPrefix;
                        }
                        if (typeof parsed.autoCollapseOnInsert === 'boolean') {
                            localAutoCollapseOnInsert = parsed.autoCollapseOnInsert;
                        }
                        if (typeof parsed.globalCollapseSync === 'boolean') {
                            localGlobalCollapseSync = parsed.globalCollapseSync;
                        }
                        if (typeof parsed.enableSelectLoop === 'boolean') {
                            localEnableSelectLoop = parsed.enableSelectLoop;
                        }
                        if (['orb', 'dock', 'disabled'].includes(parsed.collapseMode)) {
                            localCollapseMode = parsed.collapseMode;
                        }
                        if (['left', 'right'].includes(parsed.dockSide)) {
                            localDockSide = parsed.dockSide;
                        }
                        if (parsed.categoryLayoutMode && ['wrap', 'scroll'].includes(parsed.categoryLayoutMode)) {
                            localCategoryLayoutMode = parsed.categoryLayoutMode;
                        }
                        if (isValidDict(parsed.categoryColors)) {
                            const normColors = {};
                            Object.keys(parsed.categoryColors).forEach(k => {
                                const norm = normalizeHexColor(parsed.categoryColors[k]);
                                if (norm) normColors[k] = norm;
                            });
                            localCategoryColors = normColors;
                        }
                        if (parsed.defaultTrack === 'local' || parsed.defaultTrack === 'cloud') {
                            localDefaultTrack = parsed.defaultTrack;
                        }
                        if (isValidDict(parsed.categoryDefaultTracks)) {
                            const normTracks = {};
                            Object.keys(parsed.categoryDefaultTracks).forEach(k => {
                                const v = parsed.categoryDefaultTracks[k];
                                if (v === 'local' || v === 'cloud') normTracks[k] = v;
                            });
                            localCategoryDefaultTracks = normTracks;
                        }


                        const hasImportedSiteFontSizes = isValidDict(parsed.siteFontSizes);
                        const hasImportedSiteModalFontSizes = isValidDict(parsed.siteModalFontSizes);
                        const hasImportedSiteInnerFontSizes = isValidDict(parsed.siteInnerFontSizes);
                        const hasImportedSiteMiniBtnFontSizes = isValidDict(parsed.siteMiniBtnFontSizes);


                        const siteDictKeys = [
                            'sitePositions', 'siteOrders', 'siteFontSizes',
                            'siteModalFontSizes', 'siteInnerFontSizes', 'siteMiniBtnFontSizes',
                            'siteCardWidths', 'siteFloatingPositions', 'siteCollapsed'
                        ];


                        mutateAndPersistConfig((latest) => {
                            const hadHostFontSize = !!(latest.siteFontSizes && typeof latest.siteFontSizes[currentHost] === 'number' && latest.siteFontSizes[currentHost] > 0);
                            const hadHostModalFontSize = !!(latest.siteModalFontSizes && typeof latest.siteModalFontSizes[currentHost] === 'number' && latest.siteModalFontSizes[currentHost] > 0);
                            const hadHostInnerFontSize = !!(latest.siteInnerFontSizes && typeof latest.siteInnerFontSizes[currentHost] === 'number' && latest.siteInnerFontSizes[currentHost] > 0);
                            const hadHostMiniBtnFontSize = !!(latest.siteMiniBtnFontSizes && typeof latest.siteMiniBtnFontSizes[currentHost] === 'number' && latest.siteMiniBtnFontSizes[currentHost] > 0);


                            if (hasImportedJsonSyncUrl) {
                                latest.jsonSyncUrl = parsed.jsonSyncUrl;
                            }
                            if (['footer', 'sidebar', 'floating'].includes(parsed.position)) {
                                latest.position = parsed.position;
                            }
                            if (typeof parsed.globalIsCollapsed === 'boolean') {
                                latest.globalIsCollapsed = parsed.globalIsCollapsed;
                            }


                            // 還原 9 大分站字典 (涵蓋 Grok 等 10 大分站)
                            siteDictKeys.forEach(dictKey => {
                                if (isValidDict(parsed[dictKey])) {
                                    latest[dictKey] = JSON.parse(JSON.stringify(parsed[dictKey]));
                                    if (dictKey === 'sitePositions' && ('perplexity.ai' in latest.sitePositions)) {
                                        delete latest.sitePositions['perplexity.ai'];
                                    }
                                }
                            });


                            // 字級防傳染還原策略
                            if (typeof parsed.fontSize === 'number' && parsed.fontSize > 0) {
                                latest.fontSize = parsed.fontSize;
                                if (!hasImportedSiteFontSizes && !hadHostFontSize) {
                                    delete latest.siteFontSizes[currentHost];
                                }
                            }
                            if (typeof parsed.siteModalFontSize === 'number' && parsed.siteModalFontSize > 0) {
                                latest.siteModalFontSize = parsed.siteModalFontSize;
                                if (!hasImportedSiteModalFontSizes && !hadHostModalFontSize) {
                                    delete latest.siteModalFontSizes[currentHost];
                                }
                            }
                            if (typeof parsed.miniBtnFontSize === 'number' && parsed.miniBtnFontSize >= 9 && parsed.miniBtnFontSize <= 24) {
                                latest.miniBtnFontSize = parsed.miniBtnFontSize;
                                if (!hasImportedSiteMiniBtnFontSizes && !hadHostMiniBtnFontSize) {
                                    delete latest.siteMiniBtnFontSizes[currentHost];
                                }
                            }
                            if (typeof parsed.siteInnerFontSize === 'number' && parsed.siteInnerFontSize > 0) {
                                if (!hasImportedSiteInnerFontSizes && !hadHostInnerFontSize) {
                                    latest.siteInnerFontSizes[currentHost] = parsed.siteInnerFontSize;
                                }
                            }
                        });


                        // 同步管理面板閉包暫存變數與分頁記憶體軌道
                        runtimeFallbackFloatingHost = null;
                        localPosition = getEffectivePosition();
                        localMiniBtnFontSize = getMiniBtnFontSize();
                        if (!hasManualTrackSwitch) {
                            sessionActiveTrack = localDefaultTrack;
                        }


                        const syncInputEl = document.getElementById('gas-json-sync-input');
                        if (syncInputEl) syncInputEl.value = localJsonSyncUrl;


                        saveAllData({ updateLocal: true, updateCloud: true, updateMeta: true });


                        const activeModalFs = getSiteModalFontSize();
                        modalContainer.style.setProperty('--gas-modal-fs', `${activeModalFs}px`);
                        modalContainer.style.setProperty('--gas-modal-inner-fs', `${getSiteInnerFontSize()}px`);
                        bigUiInput.value = activeModalFs;
                        if (modalSizeInput) modalSizeInput.value = activeModalFs;


                        renderListA();
                        renderListB();
                        renderListSite();
                        renderPaneCapsule();
                        renderPaneInterface();
                        renderPaneExport();
                        showToast('雲端 JSON 配置同步成功！', 'success');
                        alert('🎉 雲端 JSON 內容與分站配置已成功同步還原！');
                    }
                } catch (err) {
                    console.error(err);
                    alert(`❌ 雲端 JSON 同步失敗：\n${err.message}`);
                    showToast('JSON 解析或同步失敗！', 'error');
                }
            }


            // 模組化備份精靈彈窗
            function openBackupWizard() {
                const wizardOverlay = document.createElement('div');
                wizardOverlay.id = 'gas-backup-wizard-overlay';


                const wizardModal = document.createElement('div');
                wizardModal.id = 'gas-backup-wizard-modal';


                const wizHeader = document.createElement('div');
                wizHeader.className = 'gas-modal-header';
                wizHeader.textContent = '📦 模組化配置匯出精靈 (整機遷移)';


                const wizClose = document.createElement('button');
                wizClose.className = 'gas-close-x';
                wizClose.textContent = '×';
                wizClose.onclick = () => safeRemove(wizardOverlay);
                nativeAppend.call(wizHeader, wizClose);
                nativeAppend.call(wizardModal, wizHeader);


                const wizBody = document.createElement('div');
                wizBody.className = 'gas-wizard-body';


                const wizTip = document.createElement('p');
                wizTip.className = 'gas-wizard-tip';
                wizTip.textContent = '請勾選您希望匯出的模組。若要跨電腦遷移全量環境，建議勾選全部選項；若僅供備份短語，建議僅保留預設項。';
                nativeAppend.call(wizBody, wizTip);


                const row1 = document.createElement('label');
                row1.className = 'gas-checkbox-row';
                const chk1 = document.createElement('input');
                chk1.type = 'checkbox';
                chk1.checked = true;
                chk1.disabled = true;
                const txt1 = document.createElement('span');
                txt1.textContent = '短語與雲端長篇資料 (Templates & Links) [核心短語與長篇資料 - 強制包含]';
                nativeAppend.call(row1, chk1);
                nativeAppend.call(row1, txt1);
                nativeAppend.call(wizBody, row1);


                const row2 = document.createElement('label');
                row2.className = 'gas-checkbox-row';
                const chk2 = document.createElement('input');
                chk2.type = 'checkbox';
                chk2.checked = false;
                const txt2 = document.createElement('span');
                txt2.textContent = '包含視窗定位模式、懸浮座標與拉伸寬度 (Floating Positions & Widths)';
                nativeAppend.call(row2, chk2);
                nativeAppend.call(row2, txt2);
                nativeAppend.call(wizBody, row2);


                const row3 = document.createElement('label');
                row3.className = 'gas-checkbox-row';
                const chk3 = document.createElement('input');
                chk3.type = 'checkbox';
                chk3.checked = false;
                const txt3 = document.createElement('span');
                txt3.textContent = '包含各站點專屬排序與全系列字型偏好 (Site Orders & Font Preferences)';
                nativeAppend.call(row3, chk3);
                nativeAppend.call(row3, txt3);
                nativeAppend.call(wizBody, row3);


                nativeAppend.call(wizardModal, wizBody);


                function generateWizardPayload() {
                    const payload = {
                        templates: config.templates,
                        cloudTemplates: config.cloudTemplates,
                        customLinks: config.customLinks,
                        sheetUrl: config.sheetUrl,
                        jsonSyncUrl: config.jsonSyncUrl,
                        showPrefix: config.showPrefix !== false,
                        showCategoryCount: !!config.showCategoryCount,
                        categoryLayoutMode: config.categoryLayoutMode,
                        categoryColors: config.categoryColors,
                        defaultTrack: config.defaultTrack || 'local',
                        categoryDefaultTracks: config.categoryDefaultTracks || {},
                        enableSelectLoop: config.enableSelectLoop !== false,
                        autoCollapseOnInsert: !!config.autoCollapseOnInsert,
                        globalCollapseSync: !!config.globalCollapseSync
                    };
                    if (chk2.checked) {
                        payload.position = config.position;
                        payload.collapseMode = config.collapseMode;
                        payload.dockSide = config.dockSide;
                        payload.globalIsCollapsed = !!config.globalIsCollapsed;
                        payload.siteFloatingPositions = config.siteFloatingPositions;
                        payload.siteCollapsed = config.siteCollapsed;
                        payload.siteCardWidths = config.siteCardWidths;
                        payload.sitePositions = config.sitePositions;
                    }
                    if (chk3.checked) {
                        payload.fontSize = config.fontSize;
                        payload.miniBtnFontSize = config.miniBtnFontSize;
                        payload.siteOrders = config.siteOrders;
                        payload.siteFontSizes = config.siteFontSizes;
                        payload.siteModalFontSize = config.siteModalFontSize || 20;
                        payload.siteModalFontSizes = config.siteModalFontSizes;
                        payload.siteInnerFontSizes = config.siteInnerFontSizes;
                        payload.siteMiniBtnFontSizes = config.siteMiniBtnFontSizes;
                    }
                    return JSON.stringify(payload, null, 2);
                }


                const wizFooter = document.createElement('div');
                wizFooter.className = 'gas-wizard-footer';


                const copyWizBtn = document.createElement('button');
                copyWizBtn.className = 'gas-btn-copy-json';
                copyWizBtn.textContent = '📋 複製自訂 JSON';
                copyWizBtn.onclick = () => {
                    copyToClipboard(generateWizardPayload());
                    safeRemove(wizardOverlay);
                };


                const downloadWizBtn = document.createElement('button');
                downloadWizBtn.className = 'gas-btn-download-json';
                downloadWizBtn.textContent = '💾 下載自訂檔案 (.json)';
                downloadWizBtn.onclick = () => {
                    downloadJsonFile(generateWizardPayload(), 'gas_quick_insert_backup.json');
                    safeRemove(wizardOverlay);
                };


                nativeAppend.call(wizFooter, copyWizBtn);
                nativeAppend.call(wizFooter, downloadWizBtn);
                nativeAppend.call(wizardModal, wizFooter);


                nativeAppend.call(wizardOverlay, wizardModal);
                nativeAppend.call(document.body, wizardOverlay);
            }


            renderListSite();
            renderListA();
            renderListB();
            renderPaneCapsule();
        }


        // --- 剪貼簿與檔案下載工具 (GM_setClipboard 特權優先 + 失敗檢驗) ---
        function copyToClipboard(text) {
            if (typeof GM_setClipboard !== 'undefined') {
                try {
                    GM_setClipboard(text, 'text');
                    showToast('配置已成功複製到剪貼簿！');
                    return;
                } catch (e) {}
            }


            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text)
                    .then(() => showToast('配置已成功複製到剪貼簿！'))
                    .catch(err => {
                        console.error(err);
                        fallbackCopy(text);
                    });
            } else {
                fallbackCopy(text);
            }
        }


        function fallbackCopy(text) {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            nativeAppend.call(document.body, ta);
            ta.select();
            try {
                const ok = document.execCommand('copy');
                if (!ok) {
                    throw new Error('document.execCommand("copy") returned false');
                }
                showToast('配置已成功複製到剪貼簿！ (備用)');
            } catch (err) {
                console.error('[GAS Quick Insert] 備用剪貼簿複製失敗:', err);
                showToast('複製失敗，請在瀏覽器主控台(F12)手動複製。', 'error');
                console.log("== 快速插字工具 JSON 配置 ==\n", text);
            } finally {
                safeRemove(ta);
            }
        }


        function downloadJsonFile(text, filename = 'gas_quick_insert_clean.json') {
            const blob = new Blob([text], { type: 'application/json;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.style.display = 'none';
            nativeAppend.call(document.body, a);
            a.click();
            setTimeout(() => {
                safeRemove(a);
                URL.revokeObjectURL(url);
                showToast('配置檔案下載成功！');
            }, 100);
        }


        // 跨分頁即時水合監聽器 (無損通知管理面板更新列表 DOM)
        if (typeof GM_addValueChangeListener === 'function') {
            GM_addValueChangeListener('gas_quick_insert_config', (name, oldVal, newVal, remote) => {
                if (!remote || !newVal || typeof newVal !== 'object') return;
                try {
                    const hydrated = sanitizeConfig(JSON.parse(JSON.stringify(newVal)));
                    ensureIdsAndOrdersOnConfig(hydrated);
                    config = hydrated;


                    const availableCats = extractCategories();
                    if (!availableCats.includes(currentSelectedCategory)) {
                        currentSelectedCategory = '全部';
                    }


                    injectUI(true);


                    // 若管理面板正開啟中，透過回呼同步刷新未編輯鎖定之清單 DOM，絕不重置輸入表單
                    if (typeof onRemoteConfigHydrated === 'function') {
                        onRemoteConfigHydrated();
                    }
                } catch (err) {
                    console.warn('[GAS Quick Insert] 跨分頁遠端水合異常:', err);
                }
            });
        }


        // SPA 頁面防護 (1500ms 定時輪詢掛載哨兵)
        setInterval(injectUI, 1500);


    } catch (initErr) {
        console.error("腳本初始化崩潰:", initErr);
        alert("快速字串插入工具載入失敗：\n" + initErr.stack);
    }
})();