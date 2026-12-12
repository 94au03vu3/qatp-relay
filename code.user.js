// ==UserScript==
// @name         股市爆料同學會-輔助工具
// @namespace    http://tampermonkey.net/
// @version      3.10.2
// @description  架構躍進版：智慧零點擊Profile路由、Google試算表雲端同步、雙欄拓寬佈局、失焦複製防禦、批次防踩踏與FinMind/MOPS雙源財報補件校驗
// @author       AI Helper & Architect
// @match        *://www.cmoney.tw/forum/watchlist*
// @match        *://www.cmoney.tw/forum/stock/*
// @match        *://www.cmoney.tw/forum/market*
// @icon         https://pic.imgdd.cc/item/698340fcd9c88c98816d3f74.png
// @homepage     https://greasyfork.org/zh-TW/scripts/570486
// @updateURL    https://update.greasyfork.org/scripts/570486/%E8%82%A1%E5%B8%82%E7%88%86%E6%96%99%E5%90%8C%E5%AD%B8%E6%9C%83-%E8%BC%94%E5%8A%A9%E5%B7%A5%E5%85%B7.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/570486/%E8%82%A1%E5%B8%82%E7%88%86%E6%96%99%E5%90%8C%E5%AD%B8%E6%9C%83-%E8%BC%94%E5%8A%A9%E5%B7%A5%E5%85%B7.user.js
// @license      MIT
// @grant        GM_addStyle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_setClipboard
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      docs.google.com
// @connect      googleusercontent.com
// @connect      google.com
// @connect      api.finmindtrade.com
// @connect      mopsov.twse.com.tw
// @connect      openapi.twse.com.tw
// @connect      www.tpex.org.tw
// @run-at       document-start
// ==/UserScript==


// --- 0. 資料攔截層 (XHR & Fetch 雙軌攔截器) ---
window.__cm_kline_data_cache = null;
(function setupNetworkInterceptor() {
    const targetWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;


    // [1] XHR 攔截 (相容舊版與部分框架)
    const origOpen = targetWindow.XMLHttpRequest.prototype.open;
    const origSend = targetWindow.XMLHttpRequest.prototype.send;


    targetWindow.XMLHttpRequest.prototype.open = function(method, url) {
        this._reqUrl = url;
        const targetUrl = String(url || "");
        if (targetUrl.includes('GetDtnoData.ashx') || targetUrl.includes('/dtno/JsonCsv')) {
            window.__cm_kline_data_cache = null;
        }
        return origOpen.apply(this, arguments);
    };


    targetWindow.XMLHttpRequest.prototype.send = function() {
        this.addEventListener('load', function() {
            const targetUrl = String(this._reqUrl || "");
            if ((targetUrl.includes('GetDtnoData.ashx') || targetUrl.includes('/dtno/JsonCsv')) && this.status === 200) {
                try {
                    let res = null;
                    if (this.responseType === 'json') {
                        res = this.response;
                    } else if (this.responseType === '' || this.responseType === 'text') {
                        const text = this.responseText;
                        if (text && typeof text === 'string') { res = JSON.parse(text); }
                    }
                    processInterceptedData(res);
                } catch (e) {
                    console.warn('CM Scraper XHR Parse Error:', e);
                }
            }
        });
        return origSend.apply(this, arguments);
    };


    // [2] Fetch 攔截 (防禦框架現代化轉移，串流 clone 僅於網址命中時執行)
    const origFetch = targetWindow.fetch;
    if (origFetch) {
        targetWindow.fetch = async function() {
            let requestUrl = "";
            if (typeof arguments[0] === "string" || arguments[0] instanceof URL) {
                requestUrl = String(arguments[0]);
            } else if (arguments[0] && typeof arguments[0].url === "string") {
                requestUrl = arguments[0].url;
            }


            const isTargetUrl = requestUrl.includes('GetDtnoData.ashx') || requestUrl.includes('/dtno/JsonCsv');
            if (isTargetUrl) {
                window.__cm_kline_data_cache = null;
            }


            const response = await origFetch.apply(this, arguments);


            if (isTargetUrl) {
                const clone = response.clone();
                clone.text().then(text => {
                    try {
                        const res = JSON.parse(text);
                        processInterceptedData(res);
                    } catch(e) {}
                }).catch(() => {});
            }
            return response;
        };
    }


    // BN-FIX-03: 驗證表頭必須同時包含「日期」與「收盤」或「開盤」，濾除同頁副圖表 API 幹擾
    function isValidKlineHeaders(headers) {
        if (!Array.isArray(headers) || headers.length === 0) return false;
        const hasDate = headers.some(k => typeof k === 'string' && k.includes("日期"));
        const hasPrice = headers.some(k => typeof k === 'string' && (k.includes("收盤") || k.includes("開盤")));
        return hasDate && hasPrice;
    }


    // [3] 資料降級轉換引擎 (自動適配新舊版 API 給底層 Parser)
    function processInterceptedData(res) {
        if (!res) return;


        // 舊版格式 (純陣列)
        if (Array.isArray(res.Data) && Array.isArray(res.Title)) {
            if (!isValidKlineHeaders(res.Title)) return;
            window.__cm_kline_data_cache = res;
        }
        // 新版格式 (JsonCsv)
        else if (res.columns && res.rows && Array.isArray(res.rows)) {
            const titleKeys = Object.keys(res.columns);
            if (!isValidKlineHeaders(titleKeys)) return;
            const dateIdx = titleKeys.findIndex(k => k.includes("日期"));
            window.__cm_kline_data_cache = {
                Title: titleKeys,
                Data: res.rows.map(row => {
                    let newRow = [...row];
                    if (dateIdx !== -1 && newRow[dateIdx] != null) {
                        let dStr = String(newRow[dateIdx]);
                        // 將 20260611 自動補上斜線變為 2026/06/11
                        if (dStr.length === 8 && !dStr.includes('/') && !dStr.includes('-')) {
                            newRow[dateIdx] = dStr.substring(0,4) + '/' + dStr.substring(4,6) + '/' + dStr.substring(6,8);
                        } else if (dStr.length === 7 && !dStr.includes('/') && !dStr.includes('-')) {
                            newRow[dateIdx] = dStr.substring(0,3) + '/' + dStr.substring(3,5) + '/' + dStr.substring(5,7);
                        }
                    }
                    return newRow;
                })
            };
        }
    }
})();


// --- 主程式封裝 ---
function initMainApp() {
    'use strict';


    const MODULE_KEY_REGEX = /^[A-Za-z0-9_-]+$/;
    const FM_CACHE_TTL_MS = 30 * 60 * 1000;
    const FM_CACHE_VERSION = '3.10.2';
    const fmMemoryCache = new Map();
    const marketMetaCache = new Map();
    const marketMetaInFlight = new Map();
    const KTYPE_ORDER = ['week', 'month', 'day'];
    const KTYPE_LABELS = { week: '週K', month: '月K', day: '日K' };
    const EMPTY_DATA_FAIL = ["【抓取失敗】", "(頁面未回傳有效數據，可能為維護或網路超時)", ""];
    const FINANCIAL_INDUSTRY_REGEX = /(?:金融|銀行|保險|金控|台中銀)/;
    const MAJOR_ALERT_REGEX = /(?:自結|注意交易|現增|減資|停牌|處分|裁罰|搜索|檢調|停工)/;


    function safeInt(val, fallback) {
        const parsed = parseInt(val, 10);
        return isNaN(parsed) ? fallback : parsed;
    }


    function escapeHtml(str) {
        if (str == null) return "";
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }


    const DEFAULT_SHEET_URL = "https://docs.google.com/spreadsheets/d/1UzJHDONTLNPJiH2nQ_Wau50hLQSf2jV6Fe_RexTWU_I/edit?usp=sharing";


    // P3-01 (OBS-A): CONFIG.panel_pos 啟動讀取兜底
    const rawPanelPos = GM_getValue("panel_pos", {top: 150, left: 200});
    const safePanelPos = (rawPanelPos && typeof rawPanelPos === 'object' && Number.isFinite(rawPanelPos.top) && Number.isFinite(rawPanelPos.left))
        ? { top: rawPanelPos.top, left: rawPanelPos.left }
        : { top: 150, left: 200 };


    const rawFinMindToken = GM_getValue("cm_finmind_token", "");
    const safeFinMindToken = typeof rawFinMindToken === 'string' ? rawFinMindToken.trim() : "";


    // cm_div_whitelist 雙向讀取相容
    const rawWhiteList = GM_getValue("white_list", undefined);
    const rawDivWhiteList = GM_getValue("cm_div_whitelist", null);
    const safeWhiteList = rawWhiteList !== undefined
        ? rawWhiteList
        : ((Array.isArray(rawDivWhiteList) && rawDivWhiteList.length > 0) ? rawDivWhiteList.join(',') : "2330,2317");


    const CONFIG = {
        eps: safeInt(GM_getValue("limit_eps", 12), 12),
        revenue: safeInt(GM_getValue("limit_rev", 12), 12),
        income: safeInt(GM_getValue("limit_income", 8), 8),
        balance: safeInt(GM_getValue("limit_balance", 8), 8),
        cashflow: safeInt(GM_getValue("limit_cashflow", 12), 12),
        div_stock: safeInt(GM_getValue("limit_div_stock", 7), 7),
        div_etf: safeInt(GM_getValue("limit_div_etf", 24), 24),
        pepb: safeInt(GM_getValue("limit_pepb", 60), 60),
        constituents: safeInt(GM_getValue("limit_const", 10), 10),
        discount: safeInt(GM_getValue("limit_discount", 10), 10),
        drawdown: safeInt(GM_getValue("limit_drawdown", 10), 10),
        shareholding: safeInt(GM_getValue("limit_share", 20), 20),
        stockfindetail: safeInt(GM_getValue("limit_fin", 12), 12),
        div_comp: safeInt(GM_getValue("limit_divcomp", 12), 12),
        kline_days: safeInt(GM_getValue("limit_kline", 60), 60),
        market_kline_days: safeInt(GM_getValue("limit_market_kline", 60), 60),
        kline_type: GM_getValue("cm_kline_type", "week"),
        kline_sort: GM_getValue("cm_kline_sort", "desc"),
        white_list: safeWhiteList,
        black_list: GM_getValue("black_list", "0050,006208"),
        font_offset: safeInt(GM_getValue("font_offset", 0), 0),
        drawer_top: safeInt(GM_getValue("drawer_top", 200), 200),
        drawer_side: GM_getValue("cm_drawer_side", "right"),
        panel_pos: safePanelPos,
        is_panel_open: GM_getValue("is_panel_open", false),
        left_open: GM_getValue("cm_left_open", false),
        right_open: GM_getValue("cm_right_open", false),
        current_cat_id: safeInt(GM_getValue("cm_current_cat_id", 0), 0),
        current_profile_id: safeInt(GM_getValue("cm_current_profile_id", 4), 4),
        hotkey_single: GM_getValue("cm_hk_single", "F7"),
        hotkey_batch: GM_getValue("cm_hk_batch", "F8"),
        hotkey_recopy: GM_getValue("cm_hk_recopy", "F9"),
        sync_sheet_url: GM_getValue("cm_sync_sheet_url", DEFAULT_SHEET_URL),
        default_stock_prof: safeInt(GM_getValue("cm_default_stock_prof", 4), 4),
        default_etf_prof: safeInt(GM_getValue("cm_default_etf_prof", 10), 10),
        finmind_token: safeFinMindToken
    };


    const DEFAULT_ACC_STATE = {
        'acc-basic': true, 'acc-finance': true, 'acc-chip': true, 'acc-etf': true, 'acc-tech': true,
        'acc-cfg-fin': true, 'acc-cfg-etf': true, 'acc-cfg-chip': true
    };
    const storedAccState = GM_getValue("cm_acc_state", null);
    const ACC_STATE = (storedAccState && typeof storedAccState === 'object' && !Array.isArray(storedAccState))
        ? { ...DEFAULT_ACC_STATE, ...storedAccState }
        : { ...DEFAULT_ACC_STATE };


    // 出廠真理源定錨：v3.9.4 ~ v3.10.2 配置
    const DEFAULT_CATEGORIES = [
        {
            catId: 0,
            catName: "存股",
            profiles: [
                {
                    id: 4,
                    name: "全方位財報掃描",
                    modules: ["finmind_supp", "profile", "realtime", "kline", "market_kline", "eps", "revenue", "income-statement", "balance-sheet", "stockfindetail", "revenue-source", "cash-flow", "financial-ratio", "pe", "pb", "dividend", "shareholding", "institutional-target"],
                    kline_cfg: { stock_type: "week", stock_limit: 60, market_type: "week", market_limit: 60 }
                },
                {
                    id: 0,
                    name: "營收成長健檢",
                    modules: ["finmind_supp", "profile", "realtime", "kline", "market_kline", "eps", "revenue", "income-statement", "stockfindetail", "revenue-source", "dividend", "pe", "institutional-target"],
                    kline_cfg: { stock_type: "week", stock_limit: 24, market_type: "week", market_limit: 24 }
                },
                {
                    id: 1,
                    name: "存股領息防護網",
                    modules: ["finmind_supp", "profile", "realtime", "kline", "market_kline", "dividend", "eps", "balance-sheet", "cash-flow", "financial-ratio", "pb", "revenue-source"],
                    kline_cfg: { stock_type: "week", stock_limit: 52, market_type: "week", market_limit: 52 }
                },
                {
                    id: 2,
                    name: "高股息/REITs專用",
                    modules: ["profile", "realtime", "kline", "market_kline", "dividend", "pb", "balance-sheet", "cash-flow", "financial-ratio", "revenue-source"],
                    kline_cfg: { stock_type: "month", stock_limit: 36, market_type: "week", market_limit: 52 }
                },
                {
                    id: 3,
                    name: "睡夢狙擊/底部尋寶",
                    modules: ["realtime", "kline", "market_kline", "pb", "pe", "balance-sheet", "stockfindetail", "cash-flow", "revenue-source", "shareholding", "institutional-target"],
                    kline_cfg: { stock_type: "month", stock_limit: 60, market_type: "week", market_limit: 60 }
                }
            ]
        },
        {
            catId: 1,
            catName: "衛星",
            profiles: [
                { "id": 5, "name": "波段群組 1 (動能突破)", "modules": ["realtime", "kline", "market_kline", "revenue", "eps", "stockfindetail", "shareholding", "pe", "revenue-source"], "kline_cfg": { "stock_type": "day", "stock_limit": 60, "market_type": "day", "market_limit": 60 } },
                { "id": 6, "name": "波段群組 2 (籌碼狙擊)", "modules": ["realtime", "kline", "market_kline", "shareholding", "revenue", "eps"], "kline_cfg": { "stock_type": "day", "stock_limit": 40, "market_type": "day", "market_limit": 40 } },
                { "id": 7, "name": "波段群組 3", "modules": ["realtime", "kline", "market_kline", "revenue", "eps", "stockfindetail", "shareholding", "revenue-source"], "kline_cfg": { "stock_type": "day", "stock_limit": 60, "market_type": "day", "market_limit": 60 } },
                { "id": 8, "name": "波段群組 4", "modules": ["realtime", "kline", "market_kline", "revenue", "eps", "stockfindetail", "shareholding", "revenue-source"], "kline_cfg": { "stock_type": "day", "stock_limit": 60, "market_type": "day", "market_limit": 60 } },
                { "id": 9, "name": "波段群組 5", "modules": ["realtime", "kline", "market_kline", "revenue", "eps", "stockfindetail", "shareholding", "revenue-source"], "kline_cfg": { "stock_type": "day", "stock_limit": 60, "market_type": "day", "market_limit": 60 } }
            ]
        },
        {
            catId: 2,
            catName: "ETF專區",
            profiles: [
                { "id": 10, "name": "市值型 ETF 分析", "modules": ["profile", "realtime", "kline", "market_kline", "constituent", "discount", "trading-fee", "risk", "drawdown", "dividend"], "kline_cfg": { "stock_type": "week", "stock_limit": 52, "market_type": "week", "market_limit": 52 } },
                { "id": 11, "name": "高股息 ETF 分析", "modules": ["profile", "realtime", "kline", "market_kline", "constituent", "discount", "div_comp", "trading-fee", "risk", "drawdown", "dividend"], "kline_cfg": { "stock_type": "week", "stock_limit": 52, "market_type": "week", "market_limit": 52 } },
                { "id": 12, "name": "債券型 ETF 分析", "modules": ["profile", "realtime", "kline", "market_kline", "constituent", "discount", "div_comp", "trading-fee", "risk", "drawdown", "dividend"], "kline_cfg": { "stock_type": "week", "stock_limit": 52, "market_type": "week", "market_limit": 52 } },
                { "id": 13, "name": "主動式 / 產業 ETF", "modules": ["profile", "realtime", "kline", "market_kline", "constituent", "discount", "trading-fee", "risk", "drawdown", "dividend"], "kline_cfg": { "stock_type": "week", "stock_limit": 52, "market_type": "week", "market_limit": 52 } },
                { "id": 14, "name": "自訂 ETF 組合", "modules": ["profile", "realtime", "kline", "market_kline", "constituent", "discount", "div_comp", "trading-fee", "risk", "drawdown", "dividend"], "kline_cfg": { "stock_type": "week", "stock_limit": 52, "market_type": "week", "market_limit": 52 } }
            ]
        }
    ];


    // DEF-04 & OBS-06: 深度結構校驗與模組鍵值洗滌函式
    function isValidCategoriesStructure(cats) {
        return Array.isArray(cats) && cats.length > 0 && cats.every(c =>
            c && typeof c === 'object' &&
            Array.isArray(c.profiles) && c.profiles.length > 0 &&
            c.profiles.every(p =>
                p && typeof p === 'object' &&
                p.id !== undefined && p.id !== null &&
                (p.modules === undefined || Array.isArray(p.modules))
            )
        );
    }


    function sanitizeCategoryModules(cats) {
        let modified = false;
        cats.forEach(c => {
            c.profiles.forEach(p => {
                if (Array.isArray(p.modules)) {
                    const filtered = Array.from(new Set(
                        p.modules.filter(m => typeof m === 'string' && MODULE_KEY_REGEX.test(m))
                    ));
                    if (filtered.length !== p.modules.length || filtered.some((val, idx) => val !== p.modules[idx])) {
                        p.modules = filtered;
                        modified = true;
                    }
                }
            });
        });
        return modified;
    }


    const storedCategories = GM_getValue("cm_scrape_categories", undefined);
    let CATEGORIES;
    if (storedCategories === undefined) {
        CATEGORIES = JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
    } else if (!isValidCategoriesStructure(storedCategories)) {
        console.warn("CM Scraper: 初始化偵測到 cm_scrape_categories 結構異常，已自動以預設配置覆寫自癒");
        CATEGORIES = JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
        GM_setValue("cm_scrape_categories", CATEGORIES);
    } else {
        CATEGORIES = storedCategories;
        if (sanitizeCategoryModules(CATEGORIES)) {
            GM_setValue("cm_scrape_categories", CATEGORIES);
        }
    }


    // 原子化儲存 CATEGORIES 守衛函式 (FIX-03)
    function saveCategories(mutatorFn) {
        let currentCats = GM_getValue("cm_scrape_categories", undefined);
        if (!isValidCategoriesStructure(currentCats)) {
            currentCats = JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
        } else {
            sanitizeCategoryModules(currentCats);
        }
        if (typeof mutatorFn === 'function') {
            mutatorFn(currentCats);
        }
        sanitizeCategoryModules(currentCats);
        CATEGORIES = currentCats;
        GM_setValue("cm_scrape_categories", currentCats);
    }


    let isExpanded = GM_getValue("isExpanded", true);
    let lastUrl = location.href;
    let batchMonitorTimer = null;
    let singleScrapePoller = null;
    let lastSniffedStockId = "";
    let userManuallySelectedProfile = false;
    let activeBatchRunId = "";
    let activeStandaloneFmRunId = "";
    let activeQuickKlineRunId = "";
    let isStandaloneFinMindRunning = false;
    let isFinMindSingleBtnRunning = false;
    let isQuickKlineRunning = false;


    function getDynamicUIParams() {
        const off = CONFIG.font_offset;
        return {
            f11: 11 + 2 + off,
            f12: 12 + 2 + off,
            f13: 13 + 2 + off,
            f14: 14 + 2 + off,
            f18: 18 + 2 + off,
            f24: 24 + 2 + off,
            centerW: 480 + (off * 20),
            drawerW: 260 + (off * 12),
            cbSize: 14 + off
        };
    }


    function setKlineBtnValue(btn, ktype) {
        if (!btn) return;
        const fallback = KTYPE_ORDER.includes(CONFIG.kline_type) ? CONFIG.kline_type : 'week';
        const valid = KTYPE_ORDER.includes(ktype) ? ktype : fallback;
        btn.dataset.ktype = valid;
        btn.innerText = KTYPE_LABELS[valid] || '週K';
    }


    function injectStyles() {
        const ui = getDynamicUIParams();
        const drawerPosCss = CONFIG.drawer_side === 'left' ? 'left: 0; border-radius: 0 12px 12px 0;' : 'right: 0; border-radius: 12px 0 0 12px;';
        const selectMaxW = Math.round(ui.drawerW * 0.52);


        GM_addStyle(`
            :root { --cm-fs: ${ui.f14}px; --cm-hfs: ${ui.f18}px; }
            .selectBar__options, .selectBar__menu { z-index: 999999 !important; }
            body.cm-liberator-active #StockRevPanel { max-width: none !important; width: 100% !important; }
            body.cm-liberator-active main > div > div:nth-child(2) { max-width: 96vw !important; width: auto !important; flex: 1 0 auto !important; }
            body.cm-liberator-active .dividend__wrapper--table, body.cm-liberator-active .reinvestment__table, body.cm-liberator-active .legalPerson__table, body.cm-liberator-active .revenueSource__table, body.cm-liberator-active #StockRevPanel section > div > section, body.cm-liberator-active .stockPanel__view section, body.cm-liberator-active .stockPanel__view section > div > section { overflow-x: visible !important; overflow-y: visible !important; max-width: none !important; display: block !important; position: relative !important; width: auto !important; }
            body.cm-liberator-active thead { position: sticky !important; top: 0 !important; z-index: 110 !important; transform: none !important; background-color: #1a1a1a !important; }
            body.cm-liberator-active thead th, body.cm-liberator-active thead tr { background-color: #262626 !important; color: #fff !important; transform: none !important; border-bottom: 2px solid #444 !important; }
            body.cm-liberator-active table { width: max-content !important; min-width: 100% !important; border-collapse: separate !important; }

            #cm-drawer-btn { position: fixed; ${drawerPosCss} top: ${CONFIG.drawer_top}px; width: 45px; height: 55px; background: #fcc111; color: #000; display: ${CONFIG.is_panel_open ? 'none' : 'flex'}; align-items: center; justify-content: center; cursor: move; z-index: 999999; user-select: none; font-size: ${ui.f24}px; box-shadow: -2px 0 10px rgba(0,0,0,0.5); }

            #cm-main-panel { position: fixed; top: ${CONFIG.panel_pos.top}px; left: ${CONFIG.panel_pos.left}px; background: #262626; color: #fcc111; border: 2px solid #fcc111; z-index: 999998; border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,0.7); display: ${CONFIG.is_panel_open ? 'flex' : 'none'}; flex-direction: column; overflow: hidden; }
            #cm-panel-head { background: #333; padding: 10px 15px; cursor: move; display: flex; justify-content: space-between; align-items: center; font-size: var(--cm-hfs); font-weight: bold; border-bottom: 1px solid #444; flex-shrink: 0 !important; }

            .cc-drawer-row { display: flex; align-items: flex-start; justify-content: center; background: #262626; }
            .cc-center-stage {
                flex-shrink: 0;
                width: ${ui.centerW}px;
                display: flex;
                flex-direction: column;
                padding: 12px;
                max-height: 92vh !important;
                overflow-y: auto !important;
                overflow-x: hidden !important;
                box-sizing: border-box !important;
            }
            .cc-center-stage::-webkit-scrollbar { width: 6px; }
            .cc-center-stage::-webkit-scrollbar-track { background: #262626; }
            .cc-center-stage::-webkit-scrollbar-thumb { background: #555; border-radius: 3px; }
            .cc-center-stage::-webkit-scrollbar-thumb:hover { background: #777; }

            .cc-drawer { width: 0px; opacity: 0; overflow: hidden; transition: width 0.3s ease, opacity 0.2s ease, margin 0.3s ease; background: #1f1f1f; }
            .cc-drawer.open { width: ${ui.drawerW}px; opacity: 1; border-left: 1px solid #444; border-right: 1px solid #444; }
            .cc-drawer-content { width: ${ui.drawerW}px; box-sizing: border-box; padding: 12px; max-height: 88vh; overflow-y: auto; overflow-x: hidden; }

            .cm-conf-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; color: #aaa; font-size: ${ui.f13}px; }
            .cm-conf-input { width: 3.4em; min-width: 3.4em; background: #444; color: #fff; border: 1px solid #666; text-align: center; border-radius: 4px; font-size: ${ui.f13}px; padding: 2px; box-sizing: border-box; }
            .cm-conf-select { flex:1; background: #444; color: #fff; border: 1px solid #666; border-radius: 4px; font-size: ${ui.f13}px; padding: 2px; max-width: ${selectMaxW}px; text-align:right; }
            .cm-list-area { width: 100%; min-height: 40px; background: #333; color: #ccc; border: 1px solid #555; font-size: ${ui.f12}px; margin-top: 3px; resize: vertical; padding: 5px; border-radius: 4px; box-sizing: border-box; font-family: monospace; }

            .cm-json-title { font-size: ${ui.f14}px; font-weight:bold; color:#fcc111; margin-top:12px; border-bottom:1px solid #444; padding-bottom:3px; }

            .cm-profile-area { background: #333; padding: 10px; border-radius: 8px; border: 1px solid #555; margin-bottom: 10px; flex-shrink: 0 !important; }

            .cm-profile-header { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
            .cm-header-row { display: flex; gap: 6px; align-items: center; height: 30px; }
            .cm-header-row select { flex: 1; background: #444; color: #fff; border: 1px solid #666; border-radius: 4px; font-size: ${ui.f13}px; padding: 0 6px; box-sizing: border-box; height: 100%; min-width: 0; }
            .cm-btn-rename { background: #444; color: #fcc111; border: 1px solid #666; border-radius: 4px; font-size: ${ui.f12}px; cursor: pointer; height: 100%; padding: 0 8px; box-sizing: border-box; transition: 0.2s; display: flex; align-items: center; justify-content: center; font-weight: bold; white-space: nowrap; flex-shrink: 0; }
            .cm-btn-rename:hover { background: #555; color: #fff; }
            .cm-btn-rename:disabled { filter: grayscale(0.8); cursor: not-allowed; }

            /* 雙欄 Grid 佈局 + 通欄財務矩陣 */
            .cm-checkbox-area-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
            .cm-grid-full { grid-column: span 2; }
            .cm-grid-left { grid-column: 1; }
            .cm-grid-right { grid-column: 2; }

            .cm-checkbox-grid { display: grid; grid-template-columns: 1fr; gap: 6px; }
            .cm-cb-label { font-size: ${ui.f13}px; color: #ddd; display: flex; align-items: center; gap: 4px; cursor: pointer; user-select: none; }
            .cm-cb-input { accent-color: #fcc111; width: ${ui.cbSize}px; height: ${ui.cbSize}px; cursor: pointer; }

            .cm-btn { width: 100%; padding: 8px; border: none; border-radius: 6px; cursor: pointer; font-weight: bold; font-size: ${ui.f14}px; margin-bottom: 8px; transition: filter 0.2s; flex-shrink: 0 !important; }
            .cm-btn:hover { filter: brightness(1.1); }
            .cm-btn:disabled { filter: grayscale(0.8); cursor: not-allowed; }
            .cm-btn-save { background: #28a745; color: #fff; font-size: ${ui.f13}px; }
            .cm-btn-batch { background: #007bff; color: #fff; font-size: ${ui.f14}px; }
            .cm-btn-single { background: #fcc111; color: #000; }

            .cm-json-btn-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin-top: 5px; }
            .cm-json-btn { padding: 4px 0; background: #555; color: #fff; border: none; border-radius: 4px; cursor: pointer; font-size: ${ui.f12}px; font-weight: bold; }
            .cm-json-btn:hover { background: #777; }

            .cm-toggle-btn { background: transparent; border: 1px solid #fcc111; color: #fcc111; border-radius: 4px; cursor: pointer; padding: 2px 8px; font-size: ${ui.f12}px; font-weight: bold; transition: 0.2s; }
            .cm-toggle-btn:hover { background: #fcc111; color: #000; }

            .cm-toast { position: fixed; bottom: 50px; left: 50%; transform: translateX(-50%); background: rgba(0, 180, 0, 0.9); color: white; padding: 12px 24px; border-radius: 50px; z-index: 1000000; font-weight: bold; box-shadow: 0 4px 15px rgba(0,0,0,0.5); transition: opacity 0.5s; font-size: ${ui.f14}px;}
            #cm-status-bar { font-size: ${ui.f13}px; color: #fcc111; text-align: center; font-weight: bold; margin-top: 5px; flex-shrink: 0 !important; }

            #cm-single-wrapper { flex-shrink: 0 !important; }

            #cm-worker-overlay { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.8); z-index: 9999999; display: flex; align-items: center; justify-content: center; flex-direction: column; color: #fff; font-size: ${ui.f14}px;}
            .cm-spinner { border: 8px solid #333; border-top: 8px solid #fcc111; border-radius: 50%; width: 60px; height: 60px; animation: cm-spin 1s linear infinite; margin-bottom: 20px; }
            @keyframes cm-spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }

            /* 呼吸燈動畫 */
            @keyframes cm-flash-pulse {
                0% { transform: scale(1); box-shadow: 0 0 0 rgba(23, 162, 184, 0); }
                50% { transform: scale(1.03); box-shadow: 0 0 12px rgba(23, 162, 184, 0.8); }
                100% { transform: scale(1); box-shadow: 0 0 0 rgba(23, 162, 184, 0); }
            }
            .cm-btn-pulse {
                animation: cm-flash-pulse 1.2s infinite ease-in-out !important;
                border: 2px solid #fff !important;
            }

            /* HTML5 Accordion UI Specs */
            details { background: #333; margin-bottom: 5px; border-radius: 6px; border: 1px solid #555; }
            summary { padding: 8px; cursor: pointer; font-weight: bold; color: #fcc111; user-select: none; outline: none; list-style: none; }
            summary::-webkit-details-marker { display: none; }
            summary::before { content: '▶ '; font-size: 12px; display: inline-block; transition: 0.3s; }
            details[open] summary::before { transform: rotate(90deg); }
            details > div { padding: 8px; border-top: 1px solid #555; background: #262626; border-radius: 0 0 6px 6px; }
        `);
    }


    function showToast(msg, type = "success") {
        const t = document.createElement('div'); t.className = 'cm-toast';
        if (msg.includes('⚠️') || type === 'error') t.style.background = 'rgba(220, 53, 69, 0.9)';
        t.innerText = msg;
        document.body.appendChild(t);
        setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 2500); }, 2500);
    }


    function getMetaHeader(doc, reportName) {
        let name = doc.querySelector('.stockData__name')?.innerText.trim();
        if (!name) name = window.location.pathname.includes('/market') ? "加權指數" : "未知名稱";
        const id = doc.querySelector('.stockData__id')?.innerText.trim() || (window.location.pathname.includes('/market') ? "TAIEX" : "");
        const time = doc.querySelector('.stockData__update span')?.innerText.trim() || "未知";
        return `【${name} (${id}) | ${reportName} | ${time}】`;
    }


    // 共用二維網格展平引擎 (FIX-06 ~ FIX-09)
    function flattenTableGrid(table) {
        if (!table) return { headers: [], rows: [], subRows: new Set() };


        const expand = (trs) => {
            const grid = [];
            const subRows = new Set();
            for (let r = 0; r < trs.length; r++) {
                if (!grid[r]) grid[r] = [];
                if (grid[r][0] !== undefined) {
                    subRows.add(r);
                }
                let c = 0;
                const cells = trs[r].querySelectorAll('th, td');
                for (let i = 0; i < cells.length; i++) {
                    const cell = cells[i];
                    while (grid[r][c] !== undefined) {
                        c++;
                    }
                    const rs = cell.rowSpan || 1;
                    const cs = cell.colSpan || 1;
                    const txt = (cell.innerText || '')
                        .replace(/[\n\r\t]+/g, ' ')
                        .replace(/[^\S\r\n]+/g, ' ')
                        .trim();
                    for (let dr = 0; dr < rs; dr++) {
                        if (!grid[r + dr]) grid[r + dr] = [];
                        for (let dc = 0; dc < cs; dc++) {
                            grid[r + dr][c + dc] = txt;
                        }
                    }
                    c += cs;
                }
            }
            return { grid, subRows };
        };


        const bodyTrs = Array.from(table.querySelectorAll('tbody tr'));
        const headTrs = Array.from(table.querySelectorAll('thead tr'));
        const { grid: bodyGrid, subRows } = expand(bodyTrs);
        const { grid: headGrid } = expand(headTrs);


        const maxBodyLen = bodyGrid.reduce((max, row) => Math.max(max, row.length), 0);
        const headerLen = maxBodyLen > 0
            ? maxBodyLen
            : (headGrid.length > 0 ? headGrid[headGrid.length - 1].length : 0);


        const headers = [];
        for (let c = 0; c < headerLen; c++) {
            const parts = [];
            for (let r = 0; r < headGrid.length; r++) {
                const val = headGrid[r][c];
                if (val && parts[parts.length - 1] !== val) {
                    parts.push(val);
                }
            }
            headers.push(parts.join('-'));
        }


        const rows = bodyGrid.map(row => {
            const padded = [];
            for (let c = 0; c < headerLen; c++) {
                padded.push(row[c] !== undefined ? row[c] : '-');
            }
            return padded;
        });


        return { headers, rows, subRows };
    }


    function getAutoLimit(moduleKey, forceCode = null, ignoreOverride = false, taskSnapshot = null) {
        if (!ignoreOverride) {
            const overrideInput = document.getElementById('cm-override-limit');
            if (overrideInput && overrideInput.value) {
                const overrideValue = parseInt(overrideInput.value, 10);
                if (!isNaN(overrideValue) && overrideValue > 0) {
                    return overrideValue;
                }
            }
        }


        if (moduleKey === "market_kline") {
            if (taskSnapshot && taskSnapshot.kline_cfg && taskSnapshot.kline_cfg.market_limit !== undefined) {
                return safeInt(taskSnapshot.kline_cfg.market_limit, CONFIG.market_kline_days);
            }
            const mkEl = document.getElementById('cfg-prof-market-kdays');
            return mkEl ? safeInt(mkEl.value, CONFIG.market_kline_days) : CONFIG.market_kline_days;
        }


        if (moduleKey === "kline") {
            if (taskSnapshot && taskSnapshot.kline_cfg && taskSnapshot.kline_cfg.stock_limit !== undefined) {
                return safeInt(taskSnapshot.kline_cfg.stock_limit, CONFIG.kline_days);
            }
            const skEl = document.getElementById('cfg-prof-stock-kdays');
            return skEl ? safeInt(skEl.value, CONFIG.kline_days) : CONFIG.kline_days;
        }


        const code = forceCode || (window.location.pathname.match(/\/stock\/(\w+)/) || [])[1] || "";
        if (moduleKey === "eps") return CONFIG.eps;
        if (moduleKey === "revenue") return CONFIG.revenue;
        if (moduleKey === "income-statement") return CONFIG.income;
        if (moduleKey === "balance-sheet") return CONFIG.balance;
        if (moduleKey === "cash-flow") return CONFIG.cashflow;
        if (moduleKey === "pe" || moduleKey === "pb") return CONFIG.pepb;
        if (moduleKey === "discount") return CONFIG.discount;
        if (moduleKey === "drawdown") return CONFIG.drawdown;
        if (moduleKey === "constituent") return CONFIG.constituents;
        if (moduleKey === "shareholding") return CONFIG.shareholding;
        if (moduleKey === "stockfindetail") return CONFIG.stockfindetail;
        if (moduleKey === "div_comp") return CONFIG.div_comp;
        if (moduleKey === "dividend") {
            // 8th OBS-P3-04: 顯式 == null 判斷後再轉型字串
            const safeWhite = String(CONFIG.white_list == null ? "" : CONFIG.white_list);
            const safeBlack = String(CONFIG.black_list == null ? "" : CONFIG.black_list);
            const wList = safeWhite.split(',').map(s => s.trim()).filter(Boolean);
            const bList = safeBlack.split(',').map(s => s.trim()).filter(Boolean);
            const isETF = code.startsWith('00') || wList.includes(code);
            const isAnnual = bList.includes(code);
            return (isETF && !isAnnual) ? CONFIG.div_etf : CONFIG.div_stock;
        }
        return 12;
    }


    function getCurrentPageModule() {
        const path = window.location.pathname;
        const s = new URLSearchParams(window.location.search).get('s');
        if (path.includes('watchlist')) return "watchlist";
        if (path.includes('/market') && (s === 'technical-analysis' || !s)) return "market_kline";
        if (s === 'constituent') return "constituent";
        if (s === 'discount-premium') return "discount";
        if (s === 'trading-fee') return "trading-fee";
        if (s === 'risk') return "risk";
        if (s === 'drawdown') return "drawdown";
        if (s === 'dividend') return "dividend";
        if (s === 'eps') return "eps";
        if (s === 'revenue') return "revenue";
        if (s === 'profile') return "profile";
        if (s === 'income-statement') return "income-statement";
        if (s === 'balance-sheet') return "balance-sheet";
        if (s === 'shareholding-distribution') return "shareholding";
        if (s === 'stockfindetail') return "stockfindetail";
        if (s === 'dividend-composition') return "div_comp";
        if (s === 'revenue-source') return "revenue-source";
        if (s === 'cash-flow') return "cash-flow";
        if (s === 'financial-ratio') return "financial-ratio";
        if (s === 'technical-analysis') return "kline";
        if (s === 'institutional-target') return "institutional-target";
        if (s && s.startsWith('pe')) return "pe";
        if (s && s.startsWith('pb')) return "pb";
        if (/\/stock\/\w+\/?$/.test(path) && !s) return "realtime";
        return null;
    }


    function writeClipboardWithFocusGuard(finalString, defaultSuccessMsg) {
        const recopyBtn = document.getElementById('cm-btn-recopy');
        const statusBar = document.getElementById('cm-status-bar');


        try { window.focus(); } catch (e) {}
        GM_setClipboard(finalString);
        if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(finalString).catch(() => {});
        }


        let toastMsg = defaultSuccessMsg;
        if (!document.hasFocus()) {
            toastMsg = "✅ 批次已完成！視窗未聚焦，請按 F9 或點擊按鈕複製";
            if (recopyBtn) recopyBtn.classList.add('cm-btn-pulse');
        } else {
            if (recopyBtn) recopyBtn.classList.remove('cm-btn-pulse');
        }


        showToast(toastMsg);
        if (statusBar && defaultSuccessMsg) {
            statusBar.innerText = defaultSuccessMsg.includes("⚠️") ? "⚠️ 批次彙整 (部分失敗)" : "✅ 批次彙整已複製";
        }
    }


    function finishScrape(resArray, successMsg) {
        const statusBar = document.getElementById('cm-status-bar');
        const recopyBtn = document.getElementById('cm-btn-recopy');
        const currentStockMatch = window.location.pathname.match(/\/stock\/([A-Za-z0-9]+)(?:[\/\?#]|$)/);
        const currentStockId = currentStockMatch ? currentStockMatch[1].toUpperCase() : "";


        if (resArray && resArray.length > 1) {
            const finalString = resArray.join('\n');
            GM_setValue("cm_last_scraped_data", finalString);
            if (currentStockId) {
                GM_setValue("cm_last_scraped_stock_id", currentStockId);
            }


            try { window.focus(); } catch (e) {}
            GM_setClipboard(finalString);
            if (navigator.clipboard?.writeText) {
                navigator.clipboard.writeText(finalString).catch(() => {});
            }


            const isErrorSpoof = finalString.includes("【抓取失敗】");
            let msg = isErrorSpoof ? "⚠️ 抓取中斷：詳情請見剪貼簿內容" : (successMsg || `✅ 數據已複製`);


            if (!document.hasFocus()) {
                msg = "✅ 批次已完成！視窗未聚焦，請按 F9 或點擊按鈕複製";
                if (recopyBtn) recopyBtn.classList.add('cm-btn-pulse');
            } else {
                if (recopyBtn) recopyBtn.classList.remove('cm-btn-pulse');
            }


            showToast(msg);
            if (statusBar) statusBar.innerText = isErrorSpoof ? "⚠️ 抓取中斷" : msg;
        } else {
            showToast("⚠️ 抓取失敗或無數據", "error");
            if (statusBar) statusBar.innerText = "⚠️ 抓取失敗";
        }
    }


    function clickShowMoreAndExecute(callback, delayMs, requireExpand = true) {
        const actualDelay = delayMs || 1000;
        if (!requireExpand) {
            setTimeout(callback, actualDelay);
            return;
        }
        const targetBtn = Array.from(document.querySelectorAll('.showMore__text, .showMore__button, .table__unfold')).find(el => el.innerText && el.innerText.includes("查看更多") && el.offsetParent !== null);
        if (targetBtn) {
            showToast(`⏳ 正在強制展開表格...`);
            targetBtn.click();
            setTimeout(callback, actualDelay);
        } else {
            setTimeout(callback, actualDelay);
        }
    }


    // --- 核心 K 線解析引擎 ---
    function parseKlineDataEngine(doc, limit, isMarket = false, taskSnapshot = null) {
        const cache = window.__cm_kline_data_cache;
        if (!cache || !cache.Data || cache.Data.length === 0) {
            showToast("⚠️ 請先在網頁上等待 K 線資料載入");
            return ["【抓取失敗】", "(無K線資料)", "請手動點擊網頁 K 線圖區域，載入完成後再重新抓取"];
        }


        // HF-394-03 & BN-UI-03: 白名單對稱兜底驗證 kType 與 kSort (讀取按鈕 dataset.ktype)
        const VALID_KTYPES = ['day', 'week', 'month'];
        const VALID_KSORTS = ['asc', 'desc'];
        const fallbackKType = VALID_KTYPES.includes(CONFIG.kline_type) ? CONFIG.kline_type : "week";


        let rawKType = fallbackKType;
        if (taskSnapshot && taskSnapshot.kline_cfg) {
            rawKType = isMarket
                ? taskSnapshot.kline_cfg.market_type
                : taskSnapshot.kline_cfg.stock_type;
        } else {
            const kTypeEl = isMarket ? document.getElementById('cfg-prof-market-ktype') : document.getElementById('cfg-prof-stock-ktype');
            if (kTypeEl) rawKType = kTypeEl.dataset.ktype;
        }
        const kType = VALID_KTYPES.includes(rawKType) ? rawKType : fallbackKType;


        let rawKSort = CONFIG.kline_sort;
        if (taskSnapshot && typeof taskSnapshot.kline_sort === 'string') {
            rawKSort = taskSnapshot.kline_sort;
        } else {
            const kSortEl = document.getElementById('cfg-kline-sort');
            if (kSortEl) rawKSort = kSortEl.value;
        }
        const kSort = VALID_KSORTS.includes(rawKSort) ? rawKSort : "desc";


        const title = cache.Title;
        const data = cache.Data;


        const getIdx = (name) => title.findIndex(t => t.includes(name));
        const idxDate = getIdx("日期");
        const idxOpen = getIdx("開盤");
        const idxHigh = getIdx("最高");
        const idxLow = getIdx("最低");
        const idxClose = getIdx("收盤");


        let idxVol = isMarket ? getIdx("成交金額") : getIdx("成交量");
        if (idxVol === -1) idxVol = isMarket ? getIdx("成交量") : getIdx("成交金額");


        const idxBias20 = getIdx("乖離率(20");
        const idxBias60 = getIdx("乖離率(60");


        if (idxDate === -1 || idxClose === -1) return ["【抓取失敗】", "(K線資料格式解析失敗，欄位不符)", ""];


        let fullDataChronological = [...data];
        if (fullDataChronological.length > 1) {
            // HF-395-03: 強制轉字串防禦數字型別日期
            let firstDate = String(fullDataChronological[0][idxDate] ?? "");
            let lastDate = String(fullDataChronological[fullDataChronological.length - 1][idxDate] ?? "");
            if (firstDate && lastDate) {
                let d1 = parseInt(firstDate.replace(/[\/\-]/g, ''), 10);
                let d2 = parseInt(lastDate.replace(/[\/\-]/g, ''), 10);
                if (d1 > d2) {
                    fullDataChronological.reverse();
                }
            }
        }


        let aggregatedData = [];


        if (kType === "day") {
            aggregatedData = fullDataChronological.map(row => {
                const tClose = parseFloat(row[idxClose]);
                const tOpenRaw = parseFloat(row[idxOpen]);
                const tHighRaw = parseFloat(row[idxHigh]);
                const tLowRaw = parseFloat(row[idxLow]);
                const tVolRaw = parseFloat(row[idxVol]);


                return {
                    date: row[idxDate],
                    open: isNaN(tOpenRaw) ? tClose : tOpenRaw,
                    high: isNaN(tHighRaw) ? tClose : tHighRaw,
                    low: isNaN(tLowRaw) ? tClose : tLowRaw,
                    close: tClose,
                    vol: isNaN(tVolRaw) ? 0 : tVolRaw,
                    b20: row[idxBias20] || "-",
                    b60: row[idxBias60] || "-"
                };
            });
        } else {
            let currentPeriodKey = null;
            let periodData = null;


            for (let i = 0; i < fullDataChronological.length; i++) {
                const row = fullDataChronological[i];
                // HF-395-03: 強制轉字串防禦數字型別日期
                let rawDateStr = String(row[idxDate] ?? "");


                let y, m, d;
                let cleanDate = rawDateStr.replace(/[\/\-]/g, '');
                if (cleanDate.length === 7) {
                    y = parseInt(cleanDate.substring(0, 3), 10) + 1911;
                    m = parseInt(cleanDate.substring(3, 5), 10) - 1;
                    d = parseInt(cleanDate.substring(5, 7), 10);
                } else if (cleanDate.length === 8) {
                    y = parseInt(cleanDate.substring(0, 4), 10);
                    m = parseInt(cleanDate.substring(4, 6), 10) - 1;
                    d = parseInt(cleanDate.substring(6, 8), 10);
                } else {
                    continue;
                }


                const dObj = new Date(y, m, d);
                if (isNaN(dObj.getTime())) continue;


                let pKey = "";
                if (kType === "month") {
                    pKey = `M_${y}_${String(m+1).padStart(2, '0')}`;
                } else if (kType === "week") {
                    let dow = dObj.getDay();
                    let diffToMonday = dow === 0 ? -6 : 1 - dow;
                    let monday = new Date(dObj);
                    monday.setDate(dObj.getDate() + diffToMonday);
                    pKey = `W_${monday.getFullYear()}_${String(monday.getMonth()+1).padStart(2,'0')}_${String(monday.getDate()).padStart(2,'0')}`;
                }


                const tClose = parseFloat(row[idxClose]);
                const tOpenRaw = parseFloat(row[idxOpen]);
                const tHighRaw = parseFloat(row[idxHigh]);
                const tLowRaw = parseFloat(row[idxLow]);
                const tVolRaw = parseFloat(row[idxVol]);


                const tOpen = isNaN(tOpenRaw) ? tClose : tOpenRaw;
                const tHigh = isNaN(tHighRaw) ? tClose : tHighRaw;
                const tLow = isNaN(tLowRaw) ? tClose : tLowRaw;
                const tVol = isNaN(tVolRaw) ? 0 : tVolRaw;


                if (currentPeriodKey !== pKey) {
                    if (periodData) aggregatedData.push(periodData);
                    currentPeriodKey = pKey;
                    periodData = {
                        date: row[idxDate],
                        open: tOpen,
                        high: tHigh,
                        low: tLow,
                        close: tClose,
                        vol: tVol,
                        b20: row[idxBias20] || "-",
                        b60: row[idxBias60] || "-"
                    };
                } else {
                    periodData.date = row[idxDate];
                    periodData.high = Math.max(periodData.high, tHigh);
                    periodData.low = Math.min(periodData.low, tLow);
                    periodData.close = tClose;
                    periodData.vol = Math.round((periodData.vol + tVol) * 100) / 100;
                    // BN-FIX-02: 同步更新最新交易日之 b20 / b60
                    periodData.b20 = row[idxBias20] || "-";
                    periodData.b60 = row[idxBias60] || "-";
                }
            }
            if (periodData) aggregatedData.push(periodData);
        }


        let targetData = aggregatedData.slice(-limit);
        if (targetData.length === 0) return ["【抓取失敗】", "(無足夠K線資料)", ""];


        let maxHigh = -Infinity, maxDate = "";
        let minLow = Infinity, minDate = "";
        targetData.forEach(p => {
            if (!isNaN(p.high) && p.high !== -Infinity && p.high >= maxHigh) { maxHigh = p.high; maxDate = p.date; }
            if (!isNaN(p.low) && p.low !== Infinity && p.low <= minLow) { minLow = p.low; minDate = p.date; }
        });


        const latestBar = targetData[targetData.length - 1];
        const startDate = targetData[0].date || "未知";
        const endDate = targetData[targetData.length - 1].date || "未知";
        const typeLabel = kType === 'day' ? "日K" : (kType === 'week' ? "週K" : "月K");
        const reportTitle = isMarket ? `技術分析(大盤${typeLabel})` : `技術分析(${typeLabel})`;


        const fmtNum = (num) => {
            if (num === Infinity || num === -Infinity || isNaN(num)) return "-";
            return Number.isInteger(num) ? num.toString() : parseFloat(num.toFixed(2)).toString();
        };


        let out = [];
        out.push(getMetaHeader(doc, reportTitle));
        out.push(`【深海狙擊雷達】(基準：近 ${targetData.length} 個交易${typeLabel.replace('K','')})`);
        out.push(`📊 統計期間：${startDate} ~ ${endDate}`);
        out.push(`🚨 區間最高點：${fmtNum(maxHigh)} (發生於 ${maxDate || "未知"})`);
        out.push(`🚨 區間最低點：${fmtNum(minLow)} (發生於 ${minDate || "未知"})`);
        // BN-FIX-02: 週K/月K 雷達標籤正名為 日20MA乖離 / 日60MA乖離
        const biasText = (kType === "day")
            ? `月乖離(20)：${latestBar.b20} | 季乖離(60)：${latestBar.b60}`
            : `日20MA乖離：${latestBar.b20} | 日60MA乖離：${latestBar.b60}`;
        out.push(`📍 最新收盤：${fmtNum(latestBar.close)} | ${biasText}`);


        // 大盤輸出精簡：直接回傳雷達摘要，不輸出流水帳
        if (isMarket) {
            return out;
        }


        if (kSort === "desc") {
            targetData.reverse();
        }


        const rows = [];
        const volLabel = "成交量";


        targetData.forEach(p => {
            if (kType === "day") {
                rows.push(`${p.date},${fmtNum(p.open)},${fmtNum(p.high)},${fmtNum(p.low)},${fmtNum(p.close)},${fmtNum(p.vol)},${p.b20},${p.b60}`);
            } else {
                rows.push(`${p.date},${fmtNum(p.open)},${fmtNum(p.high)},${fmtNum(p.low)},${fmtNum(p.close)},${fmtNum(p.vol)}`);
            }
        });


        out.push("");
        out.push(`--- 原始 ${typeLabel} 數據 ---`);
        if (kType === "day") {
            out.push(`日期,開盤,最高,最低,收盤,${volLabel},月乖離(20),季乖離(60)`);
        } else {
            out.push(`最後交易日,開盤,最高,最低,收盤,區間累計${volLabel}`);
        }
        out.push(...rows);


        return out;
    }


    // --- FinMind / MOPS / TWSE / TPEx 官方 API 引擎與雙源交叉校驗 ---
    function getActiveFinMindToken() {
        const el = document.getElementById('cfg-finmind-token');
        const raw = el ? el.value : CONFIG.finmind_token;
        return typeof raw === 'string' ? raw.replace(/[\r\n]+/g, '').trim() : "";
    }


    function getTokenSig(token) {
        if (!token) return "anon";
        let h = 2166136261;
        for (let i = 0; i < token.length; i++) {
            h ^= token.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return "tok_" + (h >>> 0).toString(36) + "_" + token.length;
    }


    function getCstNowDate() {
        const now = new Date();
        const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
        return new Date(utcMs + 8 * 3600000);
    }


    function isFinMindMaintenanceWindow() {
        const cstDate = getCstNowDate();
        return cstDate.getDay() === 0 && cstDate.getHours() < 7;
    }


    function getFinMindCache(stockId, tokenSig) {
        const now = Date.now();
        const memEntry = fmMemoryCache.get(stockId);
        if (memEntry && memEntry.cacheVer === FM_CACHE_VERSION && memEntry.tokenSig === tokenSig && (now - memEntry.ts) < FM_CACHE_TTL_MS) {
            return memEntry.datasets;
        }
        try {
            const raw = sessionStorage.getItem(`cm_fm_cache_${stockId}`);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.cacheVer === FM_CACHE_VERSION && parsed.tokenSig === tokenSig && (now - parsed.ts) < FM_CACHE_TTL_MS && parsed.datasets) {
                    fmMemoryCache.set(stockId, parsed);
                    return parsed.datasets;
                }
            }
        } catch (e) {}
        return null;
    }


    function setFinMindCache(stockId, tokenSig, datasets) {
        const entry = { cacheVer: FM_CACHE_VERSION, ts: Date.now(), tokenSig, datasets };
        fmMemoryCache.set(stockId, entry);
        try {
            sessionStorage.setItem(`cm_fm_cache_${stockId}`, JSON.stringify(entry));
        } catch (e) {}
    }


    function fetchFinMindDataset(dataset, stockId, startDate, token) {
        return new Promise((resolve) => {
            const query = `dataset=${encodeURIComponent(dataset)}&data_id=${encodeURIComponent(stockId)}&start_date=${encodeURIComponent(startDate)}`;
            const url = `https://api.finmindtrade.com/api/v4/data?${query}`;
            const safeToken = typeof token === 'string' ? token.replace(/[\r\n]+/g, '').trim() : "";
            const headers = {};
            if (safeToken) {
                headers["Authorization"] = `Bearer ${safeToken}`;
            }
            GM_xmlhttpRequest({
                method: "GET",
                url: url,
                headers: headers,
                timeout: 8000,
                onload: function(response) {
                    if (response.status !== 200) {
                        resolve({ ok: false, status: response.status, reason: `HTTP ${response.status}` });
                        return;
                    }
                    try {
                        const json = JSON.parse(response.responseText || "");
                        if (!json || json.status !== 200 || !Array.isArray(json.data)) {
                            resolve({ ok: false, status: json?.status || 0, reason: json?.msg || "API status error" });
                            return;
                        }
                        resolve({ ok: true, data: json.data });
                    } catch (e) {
                        resolve({ ok: false, status: 0, reason: "JSON parse error" });
                    }
                },
                ontimeout: function() {
                    resolve({ ok: false, status: 0, reason: "timeout" });
                },
                onerror: function() {
                    resolve({ ok: false, status: 0, reason: "network error" });
                }
            });
        });
    }


    // 記憶體專用全市場 OpenAPI 請求與快取 (嚴禁寫入 sessionStorage，TTL = 30 分鐘)
    function fetchMarketOpenApi(cacheKey, url, parserFn) {
        const now = Date.now();
        const cached = marketMetaCache.get(cacheKey);
        if (cached && (now - cached.ts) < FM_CACHE_TTL_MS) {
            return Promise.resolve({ ok: true, data: cached.data });
        }
        if (marketMetaInFlight.has(cacheKey)) {
            return marketMetaInFlight.get(cacheKey);
        }


        const p = new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: "GET",
                url: url,
                timeout: 10000,
                onload: function(response) {
                    if (response.status !== 200) {
                        resolve({ ok: false, data: null, reason: `HTTP ${response.status}` });
                        return;
                    }
                    try {
                        const json = JSON.parse(response.responseText || "");
                        if (!Array.isArray(json)) {
                            resolve({ ok: false, data: null, reason: "Non-array response" });
                            return;
                        }
                        const parsed = parserFn(json);
                        marketMetaCache.set(cacheKey, { ts: Date.now(), data: parsed });
                        resolve({ ok: true, data: parsed });
                    } catch (e) {
                        resolve({ ok: false, data: null, reason: "JSON parse error" });
                    }
                },
                ontimeout: function() {
                    resolve({ ok: false, data: null, reason: "timeout" });
                },
                onerror: function() {
                    resolve({ ok: false, data: null, reason: "network error" });
                }
            });
        }).finally(() => {
            marketMetaInFlight.delete(cacheKey);
        });


        marketMetaInFlight.set(cacheKey, p);
        return p;
    }


    function parseOpenApiDateToYmd(rawDate) {
        if (!rawDate) return "";
        const s = String(rawDate).replace(/[\u00A0\t]+/g, ' ').replace(/[^\S\r\n]+/g, '').trim();
        const m8 = s.match(/^(\d{4})(\d{2})(\d{2})$/);
        if (m8) return `${m8[1]}/${m8[2]}/${m8[3]}`;
        const mSlash8 = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
        if (mSlash8) return `${mSlash8[1]}/${mSlash8[2].padStart(2, '0')}/${mSlash8[3].padStart(2, '0')}`;
        const mRoc = s.match(/^(\d{2,3})\/(\d{1,2})\/(\d{1,2})$/);
        if (mRoc) {
            const yr = parseInt(mRoc[1], 10) + 1911;
            return `${yr}/${mRoc[2].padStart(2, '0')}/${mRoc[3].padStart(2, '0')}`;
        }
        const mRocPlain = s.match(/^(\d{3})(\d{2})(\d{2})$/);
        if (mRocPlain) {
            const yr = parseInt(mRocPlain[1], 10) + 1911;
            return `${yr}/${mRocPlain[2]}/${mRocPlain[3]}`;
        }
        const mRoc6 = s.match(/^(\d{2})(\d{2})(\d{2})$/);
        if (mRoc6) {
            const yrNum = parseInt(mRoc6[1], 10);
            const moNum = parseInt(mRoc6[2], 10);
            const daNum = parseInt(mRoc6[3], 10);
            if (yrNum >= 40 && moNum >= 1 && moNum <= 12 && daNum >= 1 && daNum <= 31) {
                return `${yrNum + 1911}/${mRoc6[2]}/${mRoc6[3]}`;
            }
        }
        return "";
    }


    function computeListingYears(ymdStr) {
        if (!ymdStr) return null;
        const m = String(ymdStr).match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
        if (!m) return null;
        const ly = parseInt(m[1], 10), lm = parseInt(m[2], 10), ld = parseInt(m[3], 10);
        const cst = getCstNowDate();
        let years = cst.getFullYear() - ly;
        const cm = cst.getMonth() + 1;
        const cd = cst.getDate();
        if (cm < lm || (cm === lm && cd < ld)) {
            years -= 1;
        }
        return years >= 0 ? years : 0;
    }


    function parseShareThousands(rawVal) {
        const n = parseCmNumericCell(rawVal);
        if (n === null || n < 0) return null;
        return Math.round(n / 1000);
    }


    function parseParValueInfo(rawVal) {
        if (rawVal === null || rawVal === undefined) {
            return { parValue: null, parValueRaw: "" };
        }
        const cleaned = String(rawVal).replace(/[\u00A0\t\r\n]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
        if (cleaned === "" || cleaned === "-") {
            return { parValue: null, parValueRaw: "" };
        }
        if (cleaned.includes("無面額")) {
            return { parValue: null, parValueRaw: "無面額" };
        }
        const m = cleaned.match(/^(?:新台幣|NTD)?[^\S\r\n]*(\d+(?:\.\d+)?)[^\S\r\n]*元?$/i);
        if (m) {
            const num = Number(m[1]);
            if (Number.isFinite(num) && num > 0) {
                return { parValue: num, parValueRaw: cleaned };
            }
        }
        return { parValue: null, parValueRaw: cleaned };
    }


    function parseTwseCompanyMap(rows) {
        const map = new Map();
        rows.forEach(r => {
            if (!r || typeof r !== 'object') return;
            const code = String(r['公司代號'] || '').trim().toUpperCase();
            if (!code) return;
            const indCode = String(r['產業別'] || '').trim();
            const companyName = String(r['公司簡稱'] || r['公司名稱'] || '').trim();
            const listingDate = parseOpenApiDateToYmd(r['上市日期']);
            const ordinarySharesK = parseShareThousands(r['已發行普通股數或TDR原股發行股數']);
            const prefRaw = parseShareThousands(r['特別股']);
            const preferredSharesK = prefRaw !== null ? prefRaw : 0;
            const parInfo = parseParValueInfo(r['普通股每股面額']);
            map.set(code, {
                companyName,
                industryCode: indCode,
                listingDate,
                ordinarySharesK,
                preferredSharesK,
                parValue: parInfo.parValue,
                parValueRaw: parInfo.parValueRaw,
                isFinancialIndustry: indCode === '17' || FINANCIAL_INDUSTRY_REGEX.test(indCode) || FINANCIAL_INDUSTRY_REGEX.test(companyName)
            });
        });
        return map;
    }


    function parseTpexCompanyMap(rows) {
        const map = new Map();
        rows.forEach(r => {
            if (!r || typeof r !== 'object') return;
            const code = String(r['SecuritiesCompanyCode'] || r['公司代號'] || '').trim().toUpperCase();
            if (!code) return;
            const indCode = String(r['SecuritiesIndustryCode'] || r['產業別'] || '').trim();
            const companyName = String(r['CompanyAbbreviation'] || r['公司簡稱'] || r['CompanyName'] || '').trim();
            const listingDate = parseOpenApiDateToYmd(r['DateOfListing'] || r['上櫃日期'] || r['上市日期']);
            const ordinarySharesK = parseShareThousands(r['IssueShares'] ?? r['IssuedCommonStockShares'] ?? r['已發行普通股數或TDR原股發行股數']);
            const prefSource = r['PreferredStock.shares'] ?? (r.PreferredStock && r.PreferredStock.shares) ?? r['SpecialShares'] ?? r['特別股'];
            const prefRaw = parseShareThousands(prefSource);
            const preferredSharesK = prefRaw !== null ? prefRaw : 0;
            const parInfo = parseParValueInfo(r['ParValueOfCommonStock'] ?? r['普通股每股面額']);
            map.set(code, {
                companyName,
                industryCode: indCode,
                listingDate,
                ordinarySharesK,
                preferredSharesK,
                parValue: parInfo.parValue,
                parValueRaw: parInfo.parValueRaw,
                isFinancialIndustry: indCode === '17' || FINANCIAL_INDUSTRY_REGEX.test(indCode) || FINANCIAL_INDUSTRY_REGEX.test(companyName)
            });
        });
        return map;
    }


    function parseTwsePenaltyList(rows) {
        const list = [];
        rows.forEach(r => {
            if (!r || typeof r !== 'object') return;
            const code = String(r['股票代號'] || r['公司代號'] || r['證券代號'] || '').trim().toUpperCase();
            if (!code) return;
            const date = parseOpenApiDateToYmd(r['發函日期'] || r['處分日期'] || r['發文日期'] || r['日期']) || "-";
            const reasonRaw = String(r['違規事由'] || r['主旨'] || r['處分事由'] || r['違反法令及事實'] || '').trim();
            const penaltyRaw = String(r['裁處情形'] || r['處分內容'] || '').trim();
            const combinedText = (reasonRaw && penaltyRaw && !reasonRaw.includes(penaltyRaw))
                ? `${reasonRaw}（裁處：${penaltyRaw}）`
                : (reasonRaw || penaltyRaw);
            const subject = combinedText.replace(/[\n\r\t\u00A0]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
            if (subject) {
                list.push({ code, date, time: "", subject: `[證期局裁罰] ${subject}`, source: 'TWSE裁罰' });
            }
        });
        return list;
    }


    function parseTwseNewsList(rows) {
        const list = [];
        rows.forEach(r => {
            if (!r || typeof r !== 'object') return;
            const code = String(r['公司代號'] || '').trim().toUpperCase();
            if (!code) return;
            const date = parseOpenApiDateToYmd(r['發言日期'] || r['出表日期']) || "";
            const time = String(r['發言時間'] || '').trim();
            const subject = String(r['主旨'] || '').replace(/[\n\r\t\u00A0]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
            if (date && subject) {
                list.push({ code, date, time, subject, source: 'TWSE重訊' });
            }
        });
        return list;
    }


    function parseTpexNewsList(rows) {
        const list = [];
        rows.forEach(r => {
            if (!r || typeof r !== 'object') return;
            const code = String(r['SecuritiesCompanyCode'] || r['公司代號'] || '').trim().toUpperCase();
            if (!code) return;
            const date = parseOpenApiDateToYmd(r['Date'] || r['發言日期']) || "";
            const time = String(r['Time'] || r['發言時間'] || '').trim();
            const subject = String(r['Subject'] || r['主旨'] || '').replace(/[\n\r\t\u00A0]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
            if (date && subject) {
                list.push({ code, date, time, subject, source: 'TPEx重訊' });
            }
        });
        return list;
    }


    function getCachedIsFinancialFromMarket(stockId) {
        const id = String(stockId || "").toUpperCase();
        if (!id) return false;
        const twse = marketMetaCache.get('twse');
        if (twse && twse.data instanceof Map && twse.data.has(id)) {
            return Boolean(twse.data.get(id).isFinancialIndustry);
        }
        const tpex = marketMetaCache.get('tpex');
        if (tpex && tpex.data instanceof Map && tpex.data.has(id)) {
            return Boolean(tpex.data.get(id).isFinancialIndustry);
        }
        return false;
    }


    // SCRIPT-FIX-07: 合併 TWSE 與 TPEx 雙市場最早掛牌日以回溯櫃轉市標的年資
    async function fetchCompanyMarketMeta(stockId) {
        const [twseRes, tpexRes] = await Promise.all([
            fetchMarketOpenApi('twse', 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L', parseTwseCompanyMap),
            fetchMarketOpenApi('tpex', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O', parseTpexCompanyMap)
        ]);
        const id = String(stockId || "").toUpperCase();
        const twseMeta = (twseRes.ok && twseRes.data instanceof Map && twseRes.data.has(id)) ? twseRes.data.get(id) : null;
        const tpexMeta = (tpexRes.ok && tpexRes.data instanceof Map && tpexRes.data.has(id)) ? tpexRes.data.get(id) : null;


        if (twseMeta && tpexMeta) {
            const isValidYmd = (d) => typeof d === 'string' && /^\d{4}\/\d{2}\/\d{2}$/.test(d);
            let earliestDate = twseMeta.listingDate;
            if (isValidYmd(tpexMeta.listingDate)) {
                if (!isValidYmd(earliestDate) || tpexMeta.listingDate < earliestDate) {
                    earliestDate = tpexMeta.listingDate;
                }
            }
            const useTpexPar = twseMeta.parValue === null && !twseMeta.parValueRaw;
            return {
                ...twseMeta,
                listingDate: earliestDate,
                isFinancialIndustry: Boolean(twseMeta.isFinancialIndustry || tpexMeta.isFinancialIndustry),
                parValue: useTpexPar ? tpexMeta.parValue : twseMeta.parValue,
                parValueRaw: useTpexPar ? tpexMeta.parValueRaw : twseMeta.parValueRaw
            };
        }
        if (twseMeta) return twseMeta;
        if (tpexMeta) return tpexMeta;
        return null;
    }


    function postMopsFormHtml(url, paramsObj) {
        return new Promise((resolve) => {
            const bodyStr = Object.entries(paramsObj)
                .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
                .join('&');
            GM_xmlhttpRequest({
                method: "POST",
                url: url,
                headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
                data: bodyStr,
                timeout: 10000,
                onload: function(response) {
                    if (response.status !== 200 || !response.responseText) {
                        resolve({ ok: false, html: "", reason: `HTTP ${response.status}` });
                        return;
                    }
                    resolve({ ok: true, html: response.responseText });
                },
                ontimeout: function() {
                    resolve({ ok: false, html: "", reason: "timeout" });
                },
                onerror: function() {
                    resolve({ ok: false, html: "", reason: "network error" });
                }
            });
        });
    }


    function parseMopsNumericCell(rawStr) {
        if (rawStr === null || rawStr === undefined) return null;
        const cleaned = String(rawStr).trim().replace(/[\u00A0\t ,]+/g, '');
        if (!cleaned || cleaned === '-' || cleaned === '--') return null;
        const parenMatch = cleaned.match(/^\(([\d.]+)\)$/);
        if (parenMatch) {
            const num = Number(parenMatch[1]);
            return Number.isFinite(num) ? -num : null;
        }
        const num = Number(cleaned);
        return Number.isFinite(num) ? num : null;
    }


    function resolveMopsCurrentColIdx(table) {
        if (!table) return 1;
        let headTrs = Array.from(table.querySelectorAll('thead tr'));
        if (headTrs.length === 0) {
            const firstTr = table.querySelector('tr');
            if (firstTr && firstTr.querySelectorAll('th').length > 1) {
                headTrs = [firstTr];
            }
        }
        if (headTrs.length === 0) return 1;


        const headGrid = [];
        for (let r = 0; r < headTrs.length; r++) {
            if (!headGrid[r]) headGrid[r] = [];
            let c = 0;
            const cells = headTrs[r].querySelectorAll('th, td');
            for (let i = 0; i < cells.length; i++) {
                const cell = cells[i];
                while (headGrid[r][c] !== undefined) c++;
                const rs = cell.rowSpan || 1;
                const cs = cell.colSpan || 1;
                const txt = (cell.textContent || '').replace(/[\n\r\t\u00A0]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
                for (let dr = 0; dr < rs; dr++) {
                    if (!headGrid[r + dr]) headGrid[r + dr] = [];
                    for (let dc = 0; dc < cs; dc++) {
                        headGrid[r + dr][c + dc] = txt;
                    }
                }
                c += cs;
            }
        }


        const maxCols = headGrid.reduce((m, row) => Math.max(m, row.length), 0);
        if (maxCols <= 1) return 1;


        const colLabels = [];
        for (let c = 0; c < maxCols; c++) {
            const parts = [];
            for (let r = 0; r < headGrid.length; r++) {
                const val = headGrid[r][c];
                if (val && parts[parts.length - 1] !== val) parts.push(val);
            }
            colLabels.push(parts.join(' '));
        }


        const amountIdx = colLabels.findIndex((lbl, idx) =>
            idx >= 1 && lbl.includes('金額') && !lbl.includes('%') && !lbl.includes('比重') && !lbl.includes('佔比')
        );
        if (amountIdx !== -1) return amountIdx;


        const firstNonPctIdx = colLabels.findIndex((lbl, idx) =>
            idx >= 1 && lbl && !lbl.includes('%') && !lbl.includes('比重') && !lbl.includes('佔比') && !lbl.includes('代碼') && !lbl.includes('代號') && !lbl.includes('附註')
        );
        return firstNonPctIdx !== -1 ? firstNonPctIdx : 1;
    }


    function qKeyToMopsParams(qKey) {
        const m = String(qKey || "").match(/^(\d{4})\/Q([1-4])$/);
        if (!m) return null;
        const rocYear = String(parseInt(m[1], 10) - 1911);
        const season = `0${m[2]}`;
        return { yearNum: parseInt(m[1], 10), qNum: parseInt(m[2], 10), rocYear, season };
    }


    function parseMopsCashFlowHtml(html) {
        try {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const tables = Array.from(doc.querySelectorAll('table'));
            if (tables.length === 0) return { ok: false, data: null };


            const result = {
                shortInc: null, shortDec: null,
                longInc: null, longDec: null,
                bondInc: null, bondDec: null,
                notesInc: null, notesDec: null,
                capInc: null, divPaid: null
            };
            let matchedCount = 0;


            const applySignRule = (name, val) => {
                if (val === null) return null;
                if ((name.includes('減少') || name.includes('償還') || name.includes('發放')) && val > 0) {
                    return -Math.abs(val);
                }
                return val;
            };


            const cfKwList = ['短期借款', '長期借款', '長期債務', '公司債', '短期票券', '現金增資', '現金股利'];


            // MV-05: 鎖定首張具備有效科目之主表並提早終止掃描，嚴禁向下污染附表
            for (let tIdx = 0; tIdx < tables.length; tIdx++) {
                const tbl = tables[tIdx];
                const trs = Array.from(tbl.querySelectorAll('tr'));
                const tblText = tbl.textContent || '';
                const hasCfKw = cfKwList.some(k => tblText.includes(k));
                if (trs.length <= 5 && !hasCfKw) continue;


                const curColIdx = resolveMopsCurrentColIdx(tbl);
                for (let rIdx = 0; rIdx < trs.length; rIdx++) {
                    const cells = Array.from(trs[rIdx].querySelectorAll('th, td'));
                    if (cells.length <= curColIdx) continue;
                    const itemName = (cells[0].textContent || '').replace(/[\u00A0\u3000\t\n\r]+/g, '').replace(/[^\S\r\n]+/g, '').trim();
                    if (!itemName) continue;
                    const val = parseMopsNumericCell(cells[curColIdx].textContent);
                    if (val === null) continue;


                    if (itemName.includes('短期借款增加')) { result.shortInc = (result.shortInc || 0) + val; matchedCount++; }
                    else if (itemName.includes('短期借款減少')) { result.shortDec = (result.shortDec || 0) + applySignRule(itemName, val); matchedCount++; }
                    else if (itemName.includes('舉借長期債務') || itemName.includes('舉借長期借款')) { result.longInc = (result.longInc || 0) + val; matchedCount++; }
                    else if (itemName.includes('償還長期債務') || itemName.includes('償還長期借款')) { result.longDec = (result.longDec || 0) + applySignRule(itemName, val); matchedCount++; }
                    else if (itemName.includes('發行公司債')) { result.bondInc = (result.bondInc || 0) + val; matchedCount++; }
                    else if (itemName.includes('償還公司債')) { result.bondDec = (result.bondDec || 0) + applySignRule(itemName, val); matchedCount++; }
                    else if (itemName.includes('應付短期票券增加')) { result.notesInc = (result.notesInc || 0) + val; matchedCount++; }
                    else if (itemName.includes('應付短期票券減少')) { result.notesDec = (result.notesDec || 0) + applySignRule(itemName, val); matchedCount++; }
                    else if (itemName.includes('現金增資') && !itemName.includes('手續費') && !itemName.includes('費用')) { result.capInc = (result.capInc || 0) + val; matchedCount++; }
                    else if (itemName.includes('發放現金股利')) { result.divPaid = (result.divPaid || 0) + applySignRule(itemName, val); matchedCount++; }
                }


                if (matchedCount > 0) break;
            }


            if (matchedCount === 0) return { ok: false, data: null };
            return { ok: true, data: result };
        } catch (e) {
            return { ok: false, data: null };
        }
    }


    function parseMopsLeaseLiabHtml(html) {
        try {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const tables = Array.from(doc.querySelectorAll('table'));
            if (tables.length === 0) return { ok: false, leaseLiabTotal: null };


            let leaseCur = null;
            let leaseNonCur = null;
            let hasAnyLeaseRow = false;


            // MV-05: 鎖定首張具備有效租賃負債列之主表並提早終止掃描
            for (let tIdx = 0; tIdx < tables.length; tIdx++) {
                const tbl = tables[tIdx];
                const curColIdx = resolveMopsCurrentColIdx(tbl);
                const trs = Array.from(tbl.querySelectorAll('tr'));
                for (let rIdx = 0; rIdx < trs.length; rIdx++) {
                    const cells = Array.from(trs[rIdx].querySelectorAll('th, td'));
                    if (cells.length <= curColIdx) continue;
                    const itemName = (cells[0].textContent || '').replace(/[\u00A0\u3000\t\n\r]+/g, '').replace(/[^\S\r\n]+/g, '').trim();
                    if (!itemName.includes('租賃負債')) continue;
                    const val = parseMopsNumericCell(cells[curColIdx].textContent);
                    if (val === null) continue;
                    if (itemName.includes('非流動')) {
                        leaseNonCur = (leaseNonCur || 0) + val;
                        hasAnyLeaseRow = true;
                    } else if (itemName.includes('流動')) {
                        leaseCur = (leaseCur || 0) + val;
                        hasAnyLeaseRow = true;
                    }
                }
                if (hasAnyLeaseRow) break;
            }


            if (!hasAnyLeaseRow) return { ok: false, leaseLiabTotal: null };
            return { ok: true, leaseLiabTotal: (leaseCur || 0) + (leaseNonCur || 0) };
        } catch (e) {
            return { ok: false, leaseLiabTotal: null };
        }
    }


    function parseMopsMajorEventsHtml(html, stockId) {
        try {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const trs = Array.from(doc.querySelectorAll('table tr'));
            if (trs.length === 0) return { ok: false, events: [] };


            const events = [];
            trs.forEach(tr => {
                const cells = Array.from(tr.querySelectorAll('td'));
                if (cells.length < 3) return;
                const texts = cells.map(c => (c.textContent || '').replace(/[\n\r\t\u00A0]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim());
                if (texts.some(t => t.includes('發言日期') || t.includes('公司代號'))) return;


                let dateStr = "";
                let timeStr = "";
                let subjectStr = "";
                let rowCode = "";


                texts.forEach(t => {
                    if (!rowCode && /^[0-9A-Z]{4,6}$/i.test(t) && t.toUpperCase() === stockId.toUpperCase()) {
                        rowCode = t.toUpperCase();
                    } else if (!dateStr) {
                        const parsed = parseOpenApiDateToYmd(t);
                        if (parsed) dateStr = parsed;
                    }
                    if (!timeStr && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(t)) {
                        timeStr = t;
                    }
                });


                // 主旨為排除代碼、日期、時間與「詳細資料」按鈕文字後最長字串
                const candidates = texts.filter(t =>
                    t &&
                    t !== '詳細資料' &&
                    t.toUpperCase() !== stockId.toUpperCase() &&
                    !parseOpenApiDateToYmd(t) &&
                    !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(t) &&
                    !/^\d{1,3}$/.test(t)
                );
                if (candidates.length > 0) {
                    subjectStr = candidates.sort((a, b) => b.length - a.length)[0];
                }


                if (dateStr && subjectStr && (!rowCode || rowCode === stockId.toUpperCase())) {
                    events.push({ date: dateStr, time: timeStr, subject: subjectStr, source: 'MOPS重訊' });
                }
            });
            return { ok: true, events };
        } catch (e) {
            return { ok: false, events: [] };
        }
    }


    async function fetchRecentMajorEvents(stockId) {
        const cstNow = getCstNowDate();
        // NEW-07: 月份請求擴增為 [0, -1, -2, -3]，並以 cstNow 固定回溯 90 天
        const months = [0, -1, -2, -3].map(offset => {
            const d = new Date(cstNow.getFullYear(), cstNow.getMonth() + offset, 1);
            return {
                rocYear: String(d.getFullYear() - 1911),
                month: String(d.getMonth() + 1).padStart(2, '0')
            };
        });


        const cutoffDate = new Date(cstNow.getTime() - (90 * 86400000));
        const cutoffYmd = `${cutoffDate.getFullYear()}/${String(cutoffDate.getMonth() + 1).padStart(2, '0')}/${String(cutoffDate.getDate()).padStart(2, '0')}`;


        const mopsPromises = months.map(m =>
            postMopsFormHtml('https://mopsov.twse.com.tw/mops/web/ajax_t05st01', {
                encodeURIComponent: '1',
                step: '1',
                firstin: '1',
                off: '1',
                TYPEK: 'all',
                queryName: 'co_id',
                inpuType: 'co_id',
                isnew: 'false',
                co_id: stockId,
                year: m.rocYear,
                month: m.month
            })
        );


        const [m0, m1, m2, m3, penRes, twseNewsRes, tpexNewsRes] = await Promise.all([
            ...mopsPromises,
            fetchMarketOpenApi('twse_penalty', 'https://openapi.twse.com.tw/v1/opendata/t187ap22_L', parseTwsePenaltyList),
            fetchMarketOpenApi('twse_news', 'https://openapi.twse.com.tw/v1/opendata/t187ap04_L', parseTwseNewsList),
            fetchMarketOpenApi('tpex_news', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap04_O', parseTpexNewsList)
        ]);


        const mopsResList = [m0, m1, m2, m3];
        const anyMopsOk = mopsResList.some(r => r.ok);
        const combined = [];
        const idUpper = String(stockId || "").toUpperCase();


        mopsResList.forEach(r => {
            if (r.ok && r.html) {
                const parsed = parseMopsMajorEventsHtml(r.html, idUpper);
                if (parsed.ok) {
                    parsed.events.forEach(item => {
                        if (item.date >= cutoffYmd) combined.push(item);
                    });
                }
            }
        });


        if (twseNewsRes.ok && Array.isArray(twseNewsRes.data)) {
            twseNewsRes.data.forEach(item => {
                if (item.code === idUpper && item.date >= cutoffYmd) combined.push(item);
            });
        }
        if (tpexNewsRes.ok && Array.isArray(tpexNewsRes.data)) {
            tpexNewsRes.data.forEach(item => {
                if (item.code === idUpper && item.date >= cutoffYmd) combined.push(item);
            });
        }
        if (penRes.ok && Array.isArray(penRes.data)) {
            penRes.data.forEach(item => {
                if (item.code === idUpper && (item.date === "-" || item.date >= cutoffYmd)) combined.push(item);
            });
        }


        const dedupMap = new Map();
        combined.forEach(ev => {
            const cleanSubj = String(ev.subject || "").replace(/[\u00A0\t]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
            if (!cleanSubj) return;
            const key = `${ev.date}|${cleanSubj}`;
            if (!dedupMap.has(key)) {
                dedupMap.set(key, {
                    date: ev.date,
                    time: ev.time || "",
                    subject: cleanSubj,
                    isAlert: MAJOR_ALERT_REGEX.test(cleanSubj),
                    source: ev.source || ""
                });
            }
        });


        const sorted = Array.from(dedupMap.values())
            .sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')))
            .slice(0, 15);


        return {
            mopsTimedOutAll: !anyMopsOk && sorted.length === 0,
            events: sorted
        };
    }


    function dateToQuarterKey(dateStr) {
        if (!dateStr) return null;
        const m = String(dateStr).match(/(\d{4})[\/\-](\d{2})[\/\-]\d{2}/);
        if (!m) return null;
        const yr = m[1];
        const mo = parseInt(m[2], 10);
        const q = mo <= 3 ? 1 : (mo <= 6 ? 2 : (mo <= 9 ? 3 : 4));
        return `${yr}/Q${q}`;
    }


    function quarterKeyToSortNum(qk) {
        const m = String(qk || "").match(/(\d{4})[\/\-]?Q([1-4])/i);
        if (!m) return 0;
        return parseInt(m[1], 10) * 10 + parseInt(m[2], 10);
    }


    function normalizeQuarterLabel(rawStr) {
        if (!rawStr) return null;
        const s = String(rawStr).trim();
        const qMatch = s.match(/(\d{3,4})[\/\- ]?Q([1-4])/i);
        if (qMatch) {
            const yrNum = parseInt(qMatch[1], 10);
            const western = yrNum < 1911 ? yrNum + 1911 : yrNum;
            return `${western}/Q${qMatch[2]}`;
        }
        return dateToQuarterKey(s);
    }


    // HF-394-01: 修復西元 "YYYY年" 誤判為 "1935"
    function normalizeDividendYear(rawStr) {
        if (!rawStr) return null;
        const s = String(rawStr).trim();
        if (!s || s === '-' || s === '不適用') return null;


        // 第一順位：4 碼西元年份優先匹配
        const westernYearMatch = s.match(/(\d{4})年/);
        if (westernYearMatch) return westernYearMatch[1];


        const fourDigit = s.match(/^(\d{4})(?:[\/\-]?Q[1-4])?/i);
        if (fourDigit) return fourDigit[1];


        // 第二順位：帶左邊界之民國年匹配
        const rocMatch = s.match(/(?:^|[^\d\r\n])(\d{2,3})年/);
        if (rocMatch) {
            const y = parseInt(rocMatch[1], 10);
            return y < 1911 ? String(y + 1911) : String(y);
        }


        // 第三順位：純 2～3 碼民國數字與其餘 4 碼年份兜底
        const rocPlain = s.match(/^(\d{2,3})(?:[\/\-]?Q[1-4])?$/i);
        if (rocPlain) {
            const y = parseInt(rocPlain[1], 10);
            if (y >= 50 && y <= 300) return String(y + 1911);
        }
        const anyFour = s.match(/(\d{4})/);
        if (anyFour) return anyFour[1];
        return null;
    }


    function parseCmNumericCell(cellStr) {
        if (cellStr === null || cellStr === undefined) return null;
        const trimmed = String(cellStr).trim();
        if (!trimmed || trimmed === '-' || trimmed === '--' || trimmed.toUpperCase() === 'N/A') return null;
        const cleaned = trimmed.replace(/[,\u00A0\t ]+/g, '');
        if (!cleaned || cleaned === '-') return null;
        const num = Number(cleaned);
        return Number.isFinite(num) ? num : null;
    }


    function toThousandVal(rawVal) {
        if (rawVal === null || rawVal === undefined || rawVal === "") return null;
        const n = Number(rawVal);
        if (!Number.isFinite(n)) return null;
        return Math.round(n / 1000);
    }


    function fmtThousand(val) {
        if (val === null || val === undefined || !Number.isFinite(val)) return "-";
        return val.toLocaleString('en-US');
    }


    function fmtDividendVal(val) {
        if (val === null || val === undefined || !Number.isFinite(val)) return "-";
        return parseFloat(val.toFixed(4)).toString();
    }


    function groupRowsByDate(rows) {
        const map = new Map();
        (rows || []).forEach(row => {
            if (!row || !row.date) return;
            if (typeof row.type === 'string' && row.type.endsWith('_per')) return;
            if (!map.has(row.date)) map.set(row.date, []);
            map.get(row.date).push(row);
        });
        return map;
    }


    function pickRowNumericValue(rows, matcher) {
        if (!rows || rows.length === 0) return null;
        const { exactTypes = [], exactNames = [], nameIncludes = [], nameExcludes = [] } = matcher;
        for (let i = 0; i < exactTypes.length; i++) {
            const hit = rows.find(r => r.type === exactTypes[i] && r.value !== null && r.value !== undefined && r.value !== "" && Number.isFinite(Number(r.value)));
            if (hit) return Number(hit.value);
        }
        for (let i = 0; i < exactNames.length; i++) {
            const hit = rows.find(r => String(r.origin_name || "").trim() === exactNames[i] && r.value !== null && r.value !== undefined && r.value !== "" && Number.isFinite(Number(r.value)));
            if (hit) return Number(hit.value);
        }
        if (nameIncludes.length > 0) {
            const hit = rows.find(r => {
                const orig = String(r.origin_name || "").trim();
                const inc = nameIncludes.some(kw => orig.includes(kw));
                const exc = nameExcludes.some(kw => orig.includes(kw));
                return inc && !exc && r.value !== null && r.value !== undefined && r.value !== "" && Number.isFinite(Number(r.value));
            });
            if (hit) return Number(hit.value);
        }
        return null;
    }


    function normalizeFinStatements(rawRows) {
        const dateMap = groupRowsByDate(rawRows);
        const list = [];
        dateMap.forEach((rows, date) => {
            const qKey = dateToQuarterKey(date);
            if (!qKey) return;


            const revenue = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['Revenue'],
                exactNames: ['營業收入', '營業收入合計', '營業收入淨額'],
                nameIncludes: ['營業收入']
            }));


            let isFinancialFormat = false;
            let netRevenue = null;
            if (revenue === null) {
                const netInterest = toThousandVal(pickRowNumericValue(rows, {
                    exactTypes: ['NetInterestIncome'],
                    nameIncludes: ['利息淨收益']
                }));
                const netNonInterest = toThousandVal(pickRowNumericValue(rows, {
                    exactTypes: ['NetNonInterestIncome'],
                    nameIncludes: ['利息以外淨損益', '手續費淨收益']
                }));
                if (netInterest !== null || netNonInterest !== null) {
                    isFinancialFormat = true;
                    netRevenue = (netInterest || 0) + (netNonInterest || 0);
                }
            }


            list.push({
                date,
                qKey,
                sortNum: quarterKeyToSortNum(qKey),
                revenue,
                isFinancialFormat,
                netRevenue,
                costOfGoodsSold: toThousandVal(pickRowNumericValue(rows, {
                    exactTypes: ['CostOfGoodsSold', 'OperatingCosts'],
                    exactNames: ['營業成本', '營業成本合計'],
                    nameIncludes: ['營業成本']
                })),
                grossProfit: toThousandVal(pickRowNumericValue(rows, {
                    exactTypes: ['GrossProfit', 'GrossProfitLossFromOperations'],
                    exactNames: ['營業毛利', '營業毛利（毛損）', '營業毛利淨額'],
                    nameIncludes: ['營業毛利']
                })),
                interestExpense: toThousandVal(pickRowNumericValue(rows, {
                    exactTypes: ['FinancialCost', 'InterestExpense', 'FinanceCosts'],
                    exactNames: ['利息費用', '財務成本'],
                    nameIncludes: ['利息費用', '財務成本'],
                    nameExcludes: ['收入', '給付', '資本化']
                })),
                opIncome: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['OperatingIncome'], nameIncludes: ['營業利益', '營業淨利'] })),
                preTax: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['PreTaxIncome'], nameIncludes: ['稅前淨利', '稅前純益', '繼續營業單位稅前'] })),
                tax: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['TAX', 'Tax', 'IncomeTaxExpense'], nameIncludes: ['所得稅費用', '所得稅利益'] })),
                netIncome: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['IncomeAfterTaxes', 'IncomeAfterTax'], nameIncludes: ['本期淨利', '稅後淨利'] })),
                parentNetIncome: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['IncomeAttributableToOwnersOfParent'], nameIncludes: ['母公司業主'], nameExcludes: ['綜合損益'] })),
                nciNetIncome: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['NonControllingInterests'], nameIncludes: ['非控制權益'], nameExcludes: ['綜合損益'] }))
            });
        });
        list.sort((a, b) => b.sortNum - a.sortNum);
        return list;
    }


    function normalizeBalanceSheet(rawRows) {
        const dateMap = groupRowsByDate(rawRows);
        const list = [];
        dateMap.forEach((rows, date) => {
            const qKey = dateToQuarterKey(date);
            if (!qKey) return;


            // 合約負債：僅匹配 ContractLiabilities / 合約負債，嚴禁誤抓 OtherCurrentLiabilities
            let contractLiabRaw = pickRowNumericValue(rows, { exactTypes: ['ContractLiabilities'], exactNames: ['合約負債'] });
            if (contractLiabRaw === null) {
                const clRows = rows.filter(r => {
                    const t = String(r.type || "");
                    const o = String(r.origin_name || "");
                    return (t.includes('ContractLiabilities') || o.includes('合約負債')) && r.value !== null && r.value !== undefined && r.value !== "" && Number.isFinite(Number(r.value));
                });
                if (clRows.length > 0) {
                    contractLiabRaw = clRows.reduce((sum, r) => sum + Number(r.value), 0);
                }
            }


            // 按攤銷後成本衡量之金融資產：優先取流動或合併合計 (HF-3101-BS-01 OFF-02: 移除無排除非流動保護的二次 fallback)
            const amortizedRaw = pickRowNumericValue(rows, {
                exactTypes: ['FinancialAssetsAtAmortizedCost', 'FinancialAssetsAtAmortizedCostCurrent'],
                nameIncludes: ['按攤銷後成本衡量之金融資產'],
                nameExcludes: ['非流動']
            });


            const shortBorrow = toThousandVal(pickRowNumericValue(rows, { exactTypes: ['ShorttermBorrowings', 'ShortTermBorrowings'], exactNames: ['短期借款'], nameIncludes: ['短期借款'] }));
            const shortNotes = toThousandVal(pickRowNumericValue(rows, { exactTypes: ['ShortTermNotesAndBillsPayable', 'ShorttermNotesAndBillsPayable'], nameIncludes: ['應付短期票券'] }));
            const oneYearLongDebt = toThousandVal(pickRowNumericValue(rows, { exactTypes: ['LongtermLiabilitiesCurrentPortion', 'LongTermLiabilitiesCurrentPortion'], nameIncludes: ['一年內到期長期負債', '一年或一營業週期內到期長期負債'] }));
            const longDebt = toThousandVal(pickRowNumericValue(rows, { exactTypes: ['LongtermBorrowings', 'LongTermBorrowings'], exactNames: ['長期借款'], nameIncludes: ['長期借款'], nameExcludes: ['一年內'] }));
            const bondsPayable = toThousandVal(pickRowNumericValue(rows, { exactTypes: ['BondsPayable'], exactNames: ['應付公司債'], nameIncludes: ['應付公司債'], nameExcludes: ['一年內'] }));
            const otherReceivable = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['OtherReceivable', 'OtherReceivables'],
                exactNames: ['其他應收款', '其他應收款項'],
                nameIncludes: ['其他應收款'],
                nameExcludes: ['關係人', '非流動']
            }));


            // v3.10.1 資負白箱補充細項 (非流動科目嚴禁設定 nameExcludes: ['流動'])
            const otherFinAssetCurr = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['OtherCurrentFinancialAssets'],
                exactNames: ['其他金融資產－流動', '其他金融資產-流動'],
                nameIncludes: ['其他金融資產'],
                nameExcludes: ['非流動']
            }));
            const fvociNonCurr = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['FinancialAssetsAtFairvalueThroughOtherComprehensiveIncomeNonCurrent'],
                nameIncludes: ['透過其他綜合損益按公允價值衡量之金融資產－非流動', '透過其他綜合損益按公允價值衡量之金融資產-非流動']
            }));
            const fvtplNonCurr = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['NonCurrentFinancialAssetsAtFairvalueThroughProfitOrLoss', 'FinancialAssetsAtFairvalueThroughProfitOrLossNonCurrent'],
                nameIncludes: ['透過損益按公允價值衡量之金融資產－非流動', '透過損益按公允價值衡量之金融資產-非流動']
            }));
            const acFinAssetNonCurr = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['FinancialAssetsAtAmortizedCostNonCurrent'],
                nameIncludes: ['按攤銷後成本衡量之金融資產－非流動', '按攤銷後成本衡量之金融資產-非流動']
            }));
            const otherNoncurrentAssets = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['OtherNoncurrentAssets', 'OtherNonCurrentAssets'],
                exactNames: ['其他非流動資產'],
                nameIncludes: ['其他非流動資產']
            }));


            let apNotesPayable = null;
            const combinedAp = pickRowNumericValue(rows, {
                exactTypes: ['NotesAndAccountsPayable'],
                exactNames: ['應付帳款及票據', '應付票據及帳款']
            });
            if (combinedAp !== null) {
                apNotesPayable = toThousandVal(combinedAp);
            } else {
                const pNotes = pickRowNumericValue(rows, { exactTypes: ['NotesPayable'], exactNames: ['應付票據'] });
                const pAp = pickRowNumericValue(rows, { exactTypes: ['AccountsPayable'], exactNames: ['應付帳款'] });
                const pApRel = pickRowNumericValue(rows, { exactTypes: ['AccountsPayableToRelatedParties'], exactNames: ['應付帳款－關係人', '應付帳款-關係人'] });
                const apParts = [pNotes, pAp, pApRel].filter(v => v !== null && Number.isFinite(v));
                if (apParts.length > 0) {
                    apNotesPayable = toThousandVal(apParts.reduce((a, b) => a + b, 0));
                }
            }


            const goodwill = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['Goodwill'],
                exactNames: ['商譽'],
                nameIncludes: ['商譽']
            }));
            const rouAssets = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['RightOfUseAsset', 'RightOfUseAssets'],
                exactNames: ['使用權資產', '使用權資產淨額'],
                nameIncludes: ['使用權資產']
            }));
            const dtaAssets = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['DeferredTaxAssets'],
                exactNames: ['遞延所得稅資產'],
                nameIncludes: ['遞延所得稅資產']
            }));
            const equityMethodInv = toThousandVal(pickRowNumericValue(rows, {
                exactTypes: ['InvestmentAccountedForUsingEquityMethod', 'InvestmentsAccountedForUsingEquityMethod'],
                exactNames: ['採用權益法之投資'],
                nameIncludes: ['採用權益法之投資']
            }));


            // SCRIPT-FIX-06: 庫藏股股數 (原始單位為「股」，透過 parseShareThousands 換算為仟股)
            const treasurySharesRaw = pickRowNumericValue(rows, {
                exactTypes: ['NumberOfSharesInEntityHeldByEntityAndByItsSubsidiaries'],
                nameIncludes: ['母公司暨子公司所持有之母公司庫藏股股數', '庫藏股股數']
            });
            const treasurySharesK = treasurySharesRaw !== null ? parseShareThousands(treasurySharesRaw) : null;


            const debtFields = [shortBorrow, shortNotes, oneYearLongDebt, longDebt, bondsPayable].filter(v => v !== null && Number.isFinite(v));
            const totalInterestDebt = debtFields.length > 0 ? debtFields.reduce((a, b) => a + b, 0) : null;


            list.push({
                date,
                qKey,
                sortNum: quarterKeyToSortNum(qKey),
                equityParent: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['EquityAttributableToOwnersOfParent'], nameIncludes: ['歸屬於母公司業主之權益'] })),
                intangible: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['IntangibleAssets'], nameIncludes: ['無形資產'], nameExcludes: ['其他'] })),
                capitalSurplus: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['CapitalSurplus'], nameIncludes: ['資本公積'] })),
                legalReserve: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['LegalReserve'], nameIncludes: ['法定盈餘公積'] })),
                retainedEarnings: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['RetainedEarnings', 'UnappropriatedEarnings'], nameIncludes: ['未分配盈餘'] })),
                contractLiab: toThousandVal(contractLiabRaw),
                cash: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['CashAndCashEquivalents'], nameIncludes: ['現金及約當現金'] })),
                amortizedAsset: toThousandVal(amortizedRaw),
                otherReceivable,
                otherFinAssetCurr,
                fvociNonCurr,
                fvtplNonCurr,
                acFinAssetNonCurr,
                otherNoncurrentAssets,
                apNotesPayable,
                goodwill,
                rouAssets,
                dtaAssets,
                equityMethodInv,
                treasurySharesK,
                shortBorrow,
                shortNotes,
                oneYearLongDebt,
                longDebt,
                bondsPayable,
                totalInterestDebt,
                deltaDebt: null,
                totalAssets: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['TotalAssets'], exactNames: ['資產總額', '資產總計'] })),
                totalLiab: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['TotalLiabilities', 'Liabilities'], exactNames: ['負債總額', '負債總計', '負債總'] })),
                totalEquity: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['Equity'], exactNames: ['權益總額', '權益總計'] }))
            });
        });
        list.sort((a, b) => b.sortNum - a.sortNum);


        // 計算連續季有息負債淨變動 ΔDebt
        for (let i = 0; i < list.length - 1; i++) {
            const cur = list[i];
            const prev = list[i + 1];
            const curY = Math.floor(cur.sortNum / 10), curQ = cur.sortNum % 10;
            const prevY = Math.floor(prev.sortNum / 10), prevQ = prev.sortNum % 10;
            const isContinuous = (curY === prevY && curQ - prevQ === 1) || (curY - prevY === 1 && curQ === 1 && prevQ === 4);
            if (isContinuous && cur.totalInterestDebt !== null && prev.totalInterestDebt !== null) {
                cur.deltaDebt = cur.totalInterestDebt - prev.totalInterestDebt;
            }
        }


        return list;
    }


    function normalizeCashFlow(rawRows) {
        const dateMap = groupRowsByDate(rawRows);
        const yearGroups = new Map();
        const annualCfMap = new Map();


        const DEBT_EXACT_TYPES = [
            'ProceedsFromLongTermDebt',
            'RepaymentOfLongTermDebt',
            'IncreaseInShortTermLoans',
            'DecreaseInShortTermLoans',
            'ProceedsFromIssuingBonds',
            'RedemptionOfBonds',
            'IncreaseInShortTermNotesAndBillsPayable',
            'DecreaseInShortTermNotesAndBillsPayable'
        ];
        const DEBT_INCREASE_TYPES = [
            'ProceedsFromLongTermDebt',
            'IncreaseInShortTermLoans',
            'ProceedsFromIssuingBonds',
            'IncreaseInShortTermNotesAndBillsPayable'
        ];
        const DEBT_NAME_KWS = ['短期借款', '長期借款', '公司債', '短期票券'];
        const DEBT_EXCLUDE_KWS = ['利息', '租賃', '股利', '籌資活動', '營業活動', '投資活動'];


        dateMap.forEach((rows, date) => {
            const qKey = dateToQuarterKey(date);
            if (!qKey) return;
            const year = date.slice(0, 4);
            if (!yearGroups.has(year)) yearGroups.set(year, []);


            const debtRows = rows.filter(r => {
                if (!r || r.value === null || r.value === undefined || r.value === "" || !Number.isFinite(Number(r.value))) return false;
                if (DEBT_EXACT_TYPES.includes(r.type)) return true;
                const orig = String(r.origin_name || "");
                const hasBaseKw = DEBT_NAME_KWS.some(k => orig.includes(k))
                    || ((orig.includes('舉借') || orig.includes('償還')) && (orig.includes('借款') || orig.includes('債務')));
                return hasBaseKw && !DEBT_EXCLUDE_KWS.some(k => orig.includes(k));
            });
            const hasBorrowIncrease = debtRows.some(r => {
                const orig = String(r.origin_name || "");
                return DEBT_INCREASE_TYPES.includes(r.type) || orig.includes('增加') || orig.includes('舉借') || orig.includes('發行');
            });
            const debtNetYtd = debtRows.length > 0 ? debtRows.reduce((s, r) => s + Number(r.value), 0) : null;


            const entry = {
                date,
                qKey,
                sortNum: quarterKeyToSortNum(qKey),
                ocfYtd: pickRowNumericValue(rows, { exactTypes: ['CashFlowsFromOperatingActivities'], nameIncludes: ['營業活動之淨現金'] }),
                icfYtd: pickRowNumericValue(rows, { exactTypes: ['CashProvidedByInvestingActivities'], exactNames: ['投資活動之淨現金流入（流出）', '投資活動之淨現金流量'], nameIncludes: ['投資活動之淨現金'] }),
                interestExpYtd: pickRowNumericValue(rows, { exactTypes: ['InterestExpense'], exactNames: ['利息費用'], nameIncludes: ['利息費用'], nameExcludes: ['支付', '給付', '收入', '資本化'] }),
                ppeYtd: pickRowNumericValue(rows, { exactTypes: ['PropertyAndPlantAndEquipment'], nameIncludes: ['取得不動產、廠房及設備', '購置不動產'] }),
                depYtd: pickRowNumericValue(rows, { exactTypes: ['Depreciation'], nameIncludes: ['折舊費用'] }),
                cffYtd: pickRowNumericValue(rows, { exactTypes: ['CashFlowsProvidedFromFinancingActivities'], nameIncludes: ['籌資活動之淨現金'] }),
                leasePrincipalYtd: pickRowNumericValue(rows, { exactTypes: ['RentalPrincipalRepayments'], nameIncludes: ['租賃本金償還', '租賃負債本金償還'] }),
                capIncYtd: pickRowNumericValue(rows, { exactTypes: ['CashCapitalIncrease', 'ProceedsFromIssuingShares'], nameIncludes: ['現金增資'] }),
                divPaidYtd: pickRowNumericValue(rows, { exactTypes: ['CashDividendsPaid', 'PayCashDividends'], nameIncludes: ['發放現金股利'] }),
                debtNetYtd,
                hasBorrowIncrease,
                cashBegin: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['CashBalancesBeginningOfPeriod'], nameIncludes: ['期初現金及約當現金'] })),
                cashEnd: toThousandVal(pickRowNumericValue(rows, { exactTypes: ['CashBalancesEndOfPeriod'], nameIncludes: ['期末現金及約當現金'] }))
            };
            yearGroups.get(year).push(entry);


            if (qKey.endsWith('/Q4') || date.endsWith('12-31')) {
                const ocfY = toThousandVal(entry.ocfYtd);
                // SCRIPT-FIX-01: 年度彙總若 ocfY 有效但上游未回傳零資本支出鍵值時補 0
                let capexY = entry.ppeYtd !== null ? toThousandVal(Math.abs(entry.ppeYtd)) : null;
                if (ocfY !== null && capexY === null) {
                    capexY = 0;
                }
                const fcfY = (ocfY !== null && capexY !== null) ? (ocfY - capexY) : null;
                const cffY = toThousandVal(entry.cffYtd);
                const divPaidY = entry.divPaidYtd !== null ? toThousandVal(Math.abs(entry.divPaidYtd)) : null;
                annualCfMap.set(year, { ocf: ocfY, capex: capexY, fcf: fcfY, cff: cffY, divPaidAbs: divPaidY });
            }
        });


        // DEF-02: 檢查全域歷史是否曾經申報 Q1/Q3，嚴格區分季報股與純半年報股
        let hasQuarterlyHistory = false;
        yearGroups.forEach((arr) => {
            if (arr.some(item => item.date.endsWith('03-31') || item.date.endsWith('09-30'))) {
                hasQuarterlyHistory = true;
            }
        });


        const singleQuarters = [];
        yearGroups.forEach((arr) => {
            arr.sort((a, b) => a.sortNum - b.sortNum);
            for (let i = 0; i < arr.length; i++) {
                const cur = arr[i];
                const prev = i > 0 ? arr[i - 1] : null;
                const isFirstPeriod = hasQuarterlyHistory
                    ? (i === 0) && cur.date.endsWith('03-31')
                    : (i === 0) && (cur.date.endsWith('03-31') || cur.date.endsWith('06-30'));
                const curQ = cur.sortNum % 10;
                const prevQ = prev ? (prev.sortNum % 10) : null;
                const isContinuousPrev = prev !== null && (curQ - prevQ === 1);


                // 3rd OBS-05: 非首期必須滿足同年度相鄰季度連續性 (curQ - prevQ === 1)，跳季缺期一律回傳 null
                const calcDelta = (fieldKey, allowMissingPrevZero) => {
                    const curVal = cur[fieldKey];
                    if (curVal === null) return null;
                    if (isFirstPeriod) return curVal;
                    if (!isContinuousPrev) return null;
                    const prevVal = prev[fieldKey];
                    if (prevVal === null) {
                        return allowMissingPrevZero ? curVal : null;
                    }
                    return curVal - prevVal;
                };


                const ocfSingle = toThousandVal(calcDelta('ocfYtd', false));
                const icfSingle = toThousandVal(calcDelta('icfYtd', false));
                const ppeSingle = toThousandVal(calcDelta('ppeYtd', true));
                // SCRIPT-FIX-01: 僅當 ocfSingle !== null (具連續有效財報) 且 capexSingle === null 時補 0，跳季缺報維持 null
                let capexSingle = ppeSingle !== null ? Math.abs(ppeSingle) : null;
                if (ocfSingle !== null && capexSingle === null) {
                    capexSingle = 0;
                }
                const fcfSingle = (ocfSingle !== null && capexSingle !== null) ? (ocfSingle - capexSingle) : null;
                const otherIcfSingle = (icfSingle !== null && capexSingle !== null) ? (icfSingle + capexSingle) : null;
                const interestExpSingle = toThousandVal(calcDelta('interestExpYtd', true));
                const cffSingle = toThousandVal(calcDelta('cffYtd', false));
                const leaseSingle = toThousandVal(calcDelta('leasePrincipalYtd', true));
                const divPaidSingle = toThousandVal(calcDelta('divPaidYtd', true));


                singleQuarters.push({
                    date: cur.date,
                    qKey: cur.qKey,
                    sortNum: cur.sortNum,
                    ocf: ocfSingle,
                    icfNet: icfSingle,
                    capex: capexSingle,
                    fcf: fcfSingle,
                    otherIcfNet: otherIcfSingle,
                    interestExpense: interestExpSingle,
                    depreciation: toThousandVal(calcDelta('depYtd', true)),
                    cff: cffSingle,
                    leasePrincipal: leaseSingle,
                    capInc: toThousandVal(calcDelta('capIncYtd', true)),
                    capIncEstimated: false,
                    debtNet: toThousandVal(calcDelta('debtNetYtd', true)),
                    divPaid: divPaidSingle !== null ? (divPaidSingle > 0 ? -divPaidSingle : divPaidSingle) : null,
                    hasBorrowIncrease: cur.hasBorrowIncrease,
                    mopsSupplemented: false,
                    isDebtItemIncomplete: false,
                    divPaidOmittedHint: false,
                    debtNote: "",
                    cashBegin: cur.cashBegin,
                    cashEnd: cur.cashEnd
                });
            }
        });


        singleQuarters.sort((a, b) => b.sortNum - a.sortNum);
        const recent8 = singleQuarters.slice(0, 8);


        const recent4 = recent8.slice(0, 4);
        const ltmQuartersCount = recent4.filter(q => q.ocf !== null && Number.isFinite(q.ocf)).length;
        const sumField = (key) => {
            const vals = recent4.map(q => q[key]).filter(v => v !== null && Number.isFinite(v));
            return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) : null;
        };
        const ltmOcf = sumField('ocf');
        const ltmCapex = sumField('capex');
        // HF-394-04: 統一由近 4 季單季真實 FCF 欄位加總，避免跨不同季數相減
        const ltmFcf = sumField('fcf');
        const ltmCff = sumField('cff');
        const ltmLeasePrincipal = sumField('leasePrincipal');
        const ltmIcfNet = sumField('icfNet');
        const ltmOtherIcfNet = sumField('otherIcfNet');


        return {
            quarters: recent8,
            annualCfMap,
            ltmCount: recent4.length,
            ltmQuartersCount,
            ltm: { ocf: ltmOcf, capex: ltmCapex, fcf: ltmFcf, cff: ltmCff, leasePrincipal: ltmLeasePrincipal, icfNet: ltmIcfNet, otherIcfNet: ltmOtherIcfNet },
            cffCheckWarning: ""
        };
    }


    // SCRIPT-FIX-02 & SCRIPT-FIX-08: 資本公積配息納計 + TaiwanStockDividendResult 斷代補齊 (5 日除重與非零主表保護)
    function normalizeDividend(rawRows, divResultRows = []) {
        const currentYear = getCstNowDate().getFullYear();
        const yearMap = new Map();
        const coveredExMsList = [];
        let lagGe1Count = 0;
        let lagZeroCount = 0;


        const safeFinite = (v) => {
            if (v === null || v === undefined || v === "") return 0;
            const n = Number(v);
            return Number.isFinite(n) ? n : 0;
        };


        const parseDateUtcMs = (dateStr) => {
            if (!dateStr) return null;
            const m = String(dateStr).trim().match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
            if (!m) return null;
            return Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
        };


        (rawRows || []).forEach(r => {
            if (!r) return;
            const ce = safeFinite(r.CashEarningsDistribution);
            const cashSurplusDelta = safeFinite(r.CashStatutorySurplus) + safeFinite(r.CashCapitalSurplus);
            const se = safeFinite(r.StockEarningsDistribution);
            const stockSurplusDelta = safeFinite(r.StockStatutorySurplus) + safeFinite(r.StockCapitalSurplus);
            const divSum = ce + cashSurplusDelta + se + stockSurplusDelta;


            const rawYrStr = r.year === null || r.year === undefined ? "" : String(r.year).trim();
            const isEmptyOrNaYear = (!rawYrStr || rawYrStr === '不適用' || rawYrStr === '-');


            // BN-DATA-03: 純現增或無效年度且 0 元配息列直接跳過，嚴禁回退 r.date 冒充股利年度
            if (isEmptyOrNaYear && divSum === 0) {
                return;
            }


            const normYear = isEmptyOrNaYear
                ? normalizeDividendYear(r.date)
                : (normalizeDividendYear(rawYrStr) || normalizeDividendYear(r.date));
            if (!normYear) return;


            const hasExDate = Boolean(r.CashExDividendTradingDate && String(r.CashExDividendTradingDate).trim());
            const hasStockExDate = Boolean(r.StockExDividendTradingDate && String(r.StockExDividendTradingDate).trim());
            const hasPayDate = Boolean(r.CashDividendPaymentDate && String(r.CashDividendPaymentDate).trim());
            if (parseInt(normYear, 10) > currentYear && divSum === 0 && !hasExDate && !hasPayDate) {
                return;
            }


            if (hasExDate) {
                const ms = parseDateUtcMs(r.CashExDividendTradingDate);
                if (ms !== null) coveredExMsList.push(ms);
            }
            if (hasStockExDate) {
                const ms = parseDateUtcMs(r.StockExDividendTradingDate);
                if (ms !== null) coveredExMsList.push(ms);
            }
            const exDateForLag = hasExDate
                ? String(r.CashExDividendTradingDate).trim()
                : (hasStockExDate ? String(r.StockExDividendTradingDate).trim() : "");
            if (exDateForLag) {
                const exYear = parseInt(exDateForLag.slice(0, 4), 10);
                const normYearNum = parseInt(normYear, 10);
                if (Number.isFinite(exYear) && Number.isFinite(normYearNum)) {
                    if (exYear - normYearNum >= 1) lagGe1Count++;
                    else lagZeroCount++;
                }
            }


            if (!yearMap.has(normYear)) {
                yearMap.set(normYear, {
                    year: normYear,
                    cashEarnings: 0,
                    cashSurplus: 0,
                    stockEarnings: 0,
                    stockSurplus: 0,
                    exDates: [],
                    payDates: []
                });
            }
            const entry = yearMap.get(normYear);
            entry.cashEarnings += ce;
            entry.cashSurplus += cashSurplusDelta;
            entry.stockEarnings += se;
            entry.stockSurplus += stockSurplusDelta;
            if (hasExDate) {
                entry.exDates.push(String(r.CashExDividendTradingDate).trim());
            }
            if (hasPayDate) {
                entry.payDates.push(String(r.CashDividendPaymentDate).trim());
            }
        });


        // 鎖定主表已有非零股利之年度，絕不覆蓋或疊加
        const lockedMainYears = new Set();
        yearMap.forEach((entry, yr) => {
            const total = entry.cashEarnings + entry.cashSurplus + entry.stockEarnings + entry.stockSurplus;
            if (total > 0) {
                lockedMainYears.add(yr);
            }
        });


        const defaultLagYears = (lagGe1Count + lagZeroCount === 0)
            ? 1
            : (lagGe1Count >= lagZeroCount ? 1 : 0);


        if (Array.isArray(divResultRows) && divResultRows.length > 0) {
            divResultRows.forEach(dr => {
                if (!dr || !dr.date) return;
                const drDate = String(dr.date).trim();
                const drMs = parseDateUtcMs(drDate);
                if (drMs === null) return;


                const isCovered = coveredExMsList.some(exMs => Math.abs(drMs - exMs) <= 5 * 86400000);
                if (isCovered) return;


                const val = Number(dr.stock_and_cache_dividend);
                const kind = String(dr.stock_or_cache_dividend || "").trim();
                if (!Number.isFinite(val) || val <= 0) return;


                const exYearNum = parseInt(drDate.slice(0, 4), 10);
                if (!Number.isFinite(exYearNum)) return;
                const targetYearNum = exYearNum - defaultLagYears;
                const targetYear = String(targetYearNum);


                if (lockedMainYears.has(targetYear)) return;


                const existing = yearMap.get(targetYear);
                if (existing) {
                    const curSum = existing.cashEarnings + existing.cashSurplus + existing.stockEarnings + existing.stockSurplus;
                    if (curSum > 0 && lockedMainYears.has(targetYear)) return;
                } else {
                    yearMap.set(targetYear, {
                        year: targetYear,
                        cashEarnings: 0,
                        cashSurplus: 0,
                        stockEarnings: 0,
                        stockSurplus: 0,
                        exDates: [],
                        payDates: []
                    });
                }


                const entry = yearMap.get(targetYear);
                if (kind === "權") {
                    entry.stockEarnings += val;
                    entry.payDates.push("(DividendResult補件)");
                } else if (kind === "權息") {
                    entry.cashEarnings += val;
                    entry.payDates.push("(DividendResult權息合計補件)");
                } else {
                    entry.cashEarnings += val;
                    entry.payDates.push("(DividendResult補件)");
                }
                entry.exDates.push(drDate);
                coveredExMsList.push(drMs);
            });
        }


        const list = Array.from(yearMap.values()).map(item => ({
            year: item.year,
            yearLabel: `${item.year}年度`,
            cashEarnings: item.cashEarnings,
            cashSurplus: item.cashSurplus,
            cashTotal: item.cashEarnings + item.cashSurplus,
            stockEarnings: item.stockEarnings,
            stockSurplus: item.stockSurplus,
            stockTotal: item.stockEarnings + item.stockSurplus,
            hasSurplusDiv: item.cashSurplus > 0 || item.stockSurplus > 0,
            exDateDesc: item.exDates.length > 0 ? Array.from(new Set(item.exDates)).join(', ') : "-",
            payDateDesc: item.payDates.length > 0 ? Array.from(new Set(item.payDates)).join(', ') : "-"
        }));
        list.sort((a, b) => parseInt(b.year, 10) - parseInt(a.year, 10));
        return list;
    }


    function normalizeCapReduction(rawRows) {
        if (!Array.isArray(rawRows) || rawRows.length === 0) return [];
        const mapped = rawRows.map(r => {
            const date = r.date ? String(r.date).trim() : "-";
            const rawBefore = r.ClosingPriceonTheLastTradingDay ?? r.before_price;
            const rawAfter = r.PostReductionReferencePrice ?? r.after_price;
            const rawRef = r.OpeningReferencePrice ?? r.reference_price;
            const rawReason = r.ReasonforCapitalReduction ?? r.cause ?? r.reason ?? r.type ?? "-";


            const beforePrice = rawBefore !== undefined && rawBefore !== null && rawBefore !== "" ? String(rawBefore) : "-";
            const afterPrice = rawAfter !== undefined && rawAfter !== null && rawAfter !== "" ? String(rawAfter) : "-";
            const refPrice = rawRef !== undefined && rawRef !== null && rawRef !== "" ? String(rawRef) : "-";
            return {
                date,
                beforePrice,
                afterPrice,
                refPrice,
                reason: String(rawReason || "-").replace(/[^\S\r\n]+/g, ' ').trim() || "-"
            };
        });
        mapped.sort((a, b) => b.date.localeCompare(a.date));
        return mapped;
    }


    function buildAnnualSummary(allFinRows, cfAnnualMap, divList, mopsQ4DivMap, ordinarySharesK) {
        const currentYear = getCstNowDate().getFullYear();
        const finByYear = new Map();
        (allFinRows || []).forEach(r => {
            const yr = String(r.qKey || "").slice(0, 4);
            if (!yr) return;
            if (!finByYear.has(yr)) finByYear.set(yr, []);
            finByYear.get(yr).push(r);
        });


        const divByYear = new Map((divList || []).map(d => [String(d.year), d]));
        const allYearsSet = new Set([...finByYear.keys(), ...cfAnnualMap.keys()]);
        const candidateYears = Array.from(allYearsSet)
            .filter(y => /^\d{4}$/.test(y))
            .filter(y => {
                const yNum = parseInt(y, 10);
                if (yNum < currentYear) return true;
                const qList = finByYear.get(y) || [];
                return qList.length === 4;
            })
            .sort((a, b) => parseInt(b, 10) - parseInt(a, 10))
            .slice(0, 5);


        return candidateYears.map(yr => {
            const qList = finByYear.get(yr) || [];
            const hasFull4Fin = qList.length === 4;


            let revenue = null;
            let isFinancialFormat = false;
            let netRevenue = null;
            let opIncome = null;
            let parentNetIncome = null;


            if (hasFull4Fin) {
                isFinancialFormat = qList.some(q => q.isFinancialFormat);
                if (isFinancialFormat) {
                    const netVals = qList.map(q => q.netRevenue).filter(v => v !== null);
                    if (netVals.length === 4) netRevenue = netVals.reduce((a, b) => a + b, 0);
                } else {
                    const revVals = qList.map(q => q.revenue).filter(v => v !== null);
                    if (revVals.length === 4) revenue = revVals.reduce((a, b) => a + b, 0);
                }
                const opVals = qList.map(q => q.opIncome).filter(v => v !== null);
                if (opVals.length === 4) opIncome = opVals.reduce((a, b) => a + b, 0);


                const pNetVals = qList.map(q => q.parentNetIncome).filter(v => v !== null);
                if (pNetVals.length === 4) {
                    parentNetIncome = pNetVals.reduce((a, b) => a + b, 0);
                } else {
                    const nVals = qList.map(q => q.netIncome).filter(v => v !== null);
                    if (nVals.length === 4) parentNetIncome = nVals.reduce((a, b) => a + b, 0);
                }
            }


            const cfY = cfAnnualMap.get(yr) || {};
            let divCashTotal = null;
            let divEstimated = false;


            if (mopsQ4DivMap && mopsQ4DivMap.has(yr)) {
                divCashTotal = mopsQ4DivMap.get(yr);
            } else if (cfY.divPaidAbs !== undefined && cfY.divPaidAbs !== null) {
                divCashTotal = cfY.divPaidAbs;
            } else if (divByYear.has(yr)) {
                const d = divByYear.get(yr);
                if (d.cashTotal === 0) {
                    divCashTotal = 0;
                } else if (ordinarySharesK !== null && ordinarySharesK > 0) {
                    divCashTotal = Math.round(d.cashTotal * ordinarySharesK);
                    divEstimated = true;
                }
            }


            return {
                year: yr,
                revenue,
                isFinancialFormat,
                netRevenue,
                opIncome,
                parentNetIncome,
                ocf: cfY.ocf ?? null,
                capex: cfY.capex ?? null,
                fcf: cfY.fcf ?? null,
                cff: cfY.cff ?? null,
                divCashTotal,
                divEstimated
            };
        });
    }


    async function fetchAllFinMindData(stockId) {
        const token = getActiveFinMindToken();
        const tokenSig = getTokenSig(token);
        const cached = getFinMindCache(stockId, tokenSig);
        if (cached) {
            return { ok: true, fromCache: true, ...cached };
        }


        const cstNow = getCstNowDate();
        const currentYear = cstNow.getFullYear();
        const start11Y = `${currentYear - 11}-01-01`;
        const start6Y = `${currentYear - 6}-01-01`;
        const start3Y = `${currentYear - 3}-01-01`;
        const start5Y = `${currentYear - 5}-01-01`;


        const [resFin, resBs, resCf, resDiv, resCap, resDivResult, marketMeta, majorEventsRes] = await Promise.all([
            fetchFinMindDataset("TaiwanStockFinancialStatements", stockId, start6Y, token),
            fetchFinMindDataset("TaiwanStockBalanceSheet", stockId, start3Y, token),
            fetchFinMindDataset("TaiwanStockCashFlowsStatement", stockId, start6Y, token),
            fetchFinMindDataset("TaiwanStockDividend", stockId, start11Y, token),
            fetchFinMindDataset("TaiwanStockCapitalReductionReferencePrice", stockId, start5Y, token),
            fetchFinMindDataset("TaiwanStockDividendResult", stockId, start11Y, token).catch(() => ({ ok: false, data: [] })),
            fetchCompanyMarketMeta(stockId).catch(() => null),
            fetchRecentMajorEvents(stockId).catch(() => ({ mopsTimedOutAll: true, events: [] }))
        ]);


        // 嚴格維持核心 5 表為 HARD_DEPENDENCY；TaiwanStockDividendResult 為 SOFT_DEGRADATION
        const allResults = [resFin, resBs, resCf, resDiv, resCap];
        const failed = allResults.find(r => !r.ok);
        if (failed) {
            const maintHint = isFinMindMaintenanceWindow() ? "（週日 CST 00:00~07:00 例行維護時段）" : "";
            console.warn("CM Scraper FinMind degraded:", failed.status, failed.reason, maintHint);
            return {
                ok: false,
                errorMsg: "(FinMind 維護中、額度已達上限或暫無回應，本次略過雙源校驗，維持人工/AI 聯網補件)"
            };
        }


        const divResultRows = (resDivResult && resDivResult.ok && Array.isArray(resDivResult.data)) ? resDivResult.data : [];


        const allFinRows = normalizeFinStatements(resFin.data);
        const allBsRows = normalizeBalanceSheet(resBs.data);
        const cashFlow = normalizeCashFlow(resCf.data);
        const dividend = normalizeDividend(resDiv.data, divResultRows);
        const capReduction = normalizeCapReduction(resCap.data);


        const bsMap = new Map(allBsRows.map(b => [b.qKey, b]));
        const mopsQ4DivMap = new Map();


        // BN-DATA-01 & BN-DATA-02: 針對最新 2 季發起最多 2 支 ajax_t164sb05 與 Q_latest 1 支 ajax_t164sb03
        const q0 = cashFlow.quarters[0] || null;
        const q1 = cashFlow.quarters[1] || null;
        const q0Params = q0 ? qKeyToMopsParams(q0.qKey) : null;
        const q1Params = q1 ? qKeyToMopsParams(q1.qKey) : null;
        const needQ1MopsCf = Boolean(q0Params && q1Params && q0Params.qNum > 1 && q0Params.yearNum === q1Params.yearNum);
        const needQ1AsQ4Div = Boolean(!needQ1MopsCf && q1Params && q1Params.qNum === 4);


        const mopsTasks = [];
        mopsTasks.push(q0Params
            ? postMopsFormHtml('https://mopsov.twse.com.tw/mops/web/ajax_t164sb05', {
                encodeURIComponent: '1', step: '1', firstin: '1', off: '1', isnew: 'false',
                co_id: stockId, year: q0Params.rocYear, season: q0Params.season
            })
            : Promise.resolve({ ok: false, html: "" }));


        mopsTasks.push((needQ1MopsCf || needQ1AsQ4Div) && q1Params
            ? postMopsFormHtml('https://mopsov.twse.com.tw/mops/web/ajax_t164sb05', {
                encodeURIComponent: '1', step: '1', firstin: '1', off: '1', isnew: 'false',
                co_id: stockId, year: q1Params.rocYear, season: q1Params.season
            })
            : Promise.resolve({ ok: false, html: "" }));


        mopsTasks.push(q0Params
            ? postMopsFormHtml('https://mopsov.twse.com.tw/mops/web/ajax_t164sb03', {
                encodeURIComponent: '1', step: '1', firstin: '1', off: '1', isnew: 'false',
                co_id: stockId, year: q0Params.rocYear, season: q0Params.season
            })
            : Promise.resolve({ ok: false, html: "" }));


        const [mopsCf0Raw, mopsCf1Raw, mopsBs0Raw] = await Promise.all(mopsTasks);
        const mopsCf0 = mopsCf0Raw.ok ? parseMopsCashFlowHtml(mopsCf0Raw.html) : { ok: false, data: null };
        const mopsCf1 = mopsCf1Raw.ok ? parseMopsCashFlowHtml(mopsCf1Raw.html) : { ok: false, data: null };
        const mopsBs0 = mopsBs0Raw.ok ? parseMopsLeaseLiabHtml(mopsBs0Raw.html) : { ok: false, leaseLiabTotal: null };


        if (q0Params && q0Params.qNum === 4 && mopsCf0.ok && mopsCf0.data && mopsCf0.data.divPaid !== null) {
            mopsQ4DivMap.set(String(q0Params.yearNum), Math.abs(mopsCf0.data.divPaid));
        }
        if (q1Params && q1Params.qNum === 4 && mopsCf1.ok && mopsCf1.data && mopsCf1.data.divPaid !== null) {
            mopsQ4DivMap.set(String(q1Params.yearNum), Math.abs(mopsCf1.data.divPaid));
        }


        // 拆算 Q_latest MOPS 單季現金流補全
        if (q0 && mopsCf0.ok && mopsCf0.data) {
            const canSingle = (q0Params.qNum === 1) || (needQ1MopsCf && mopsCf1.ok && mopsCf1.data);
            if (canSingle) {
                const d0 = mopsCf0.data;
                const d1 = (q0Params.qNum === 1) ? {} : mopsCf1.data;
                const calcMopsSingle = (k) => {
                    const v0 = d0[k] !== undefined ? d0[k] : null;
                    if (q0Params.qNum === 1) return v0;
                    const v1 = (d1 && d1[k] !== undefined) ? d1[k] : null;
                    if (v0 === null && v1 === null) return null;
                    return (v0 || 0) - (v1 || 0);
                };


                const debtKeys = ['shortInc', 'shortDec', 'longInc', 'longDec', 'bondInc', 'bondDec', 'notesInc', 'notesDec'];
                const debtSingleParts = debtKeys.map(calcMopsSingle).filter(v => v !== null && Number.isFinite(v));
                if (debtSingleParts.length > 0) {
                    q0.debtNet = debtSingleParts.reduce((a, b) => a + b, 0);
                }
                const mopsCapInc = calcMopsSingle('capInc');
                if (mopsCapInc !== null) {
                    q0.capInc = mopsCapInc;
                    q0.capIncEstimated = false;
                }
                const mopsDivPaid = calcMopsSingle('divPaid');
                if (mopsDivPaid !== null) {
                    q0.divPaid = mopsDivPaid > 0 ? -mopsDivPaid : mopsDivPaid;
                }
                q0.mopsSupplemented = true;
            }
        }


        // NEW-08: Q2 MOPS 累計現金流實測回補挽救 FinMind Q2 漏列
        if (q1 && q1Params && q1Params.qNum === 2 && mopsCf1.ok && mopsCf1.data) {
            const d1 = mopsCf1.data;
            let q1Patched = false;
            if (q1.divPaid === null && d1.divPaid !== null) {
                q1.divPaid = d1.divPaid > 0 ? -d1.divPaid : d1.divPaid;
                q1Patched = true;
            }
            if (q1.debtNet === null) {
                const debtKeys = ['shortInc', 'shortDec', 'longInc', 'longDec', 'bondInc', 'bondDec', 'notesInc', 'notesDec'];
                const debtParts = debtKeys.map(k => d1[k]).filter(v => v !== null && v !== undefined && Number.isFinite(v));
                if (debtParts.length > 0) {
                    q1.debtNet = debtParts.reduce((a, b) => a + b, 0);
                    q1Patched = true;
                }
            }
            if (q1Patched) {
                q1.mopsSupplemented = true;
            }
        }


        const mopsStatus = {
            cfRequestFailed: Boolean(q0Params && (!mopsCf0Raw.ok || ((needQ1MopsCf || needQ1AsQ4Div) && q1Params && !mopsCf1Raw.ok))),
            bsRequestFailed: Boolean(q0Params && !mopsBs0Raw.ok)
        };


        // 備援現金增資推算（依 TaiwanStockDividend 之現增股數與認購價）
        (resDiv.data || []).forEach(r => {
            if (!r) return;
            const shares = Number(r.TotalNumberOfCashCapitalIncrease);
            const price = Number(r.CashIncreaseSubscriptionpRrice ?? r.CashIncreaseSubscriptionPrice);
            if (!Number.isFinite(shares) || !Number.isFinite(price) || shares <= 0 || price <= 0) return;
            const refDate = r.AnnouncementDate || r.CashExDividendTradingDate || r.date;
            const qk = dateToQuarterKey(refDate);
            if (!qk) return;
            const targetQ = cashFlow.quarters.find(q => q.qKey === qk);
            if (targetQ && targetQ.capInc === null) {
                targetQ.capInc = Math.round(shares * price / 1000);
                targetQ.capIncEstimated = true;
            }
        });


        // SCRIPT-FIX-04: 標記非 MOPS 季之股利發放日上游缺漏備援提示
        const paidDividendQuarters = new Set();
        (resDiv.data || []).forEach(r => {
            if (!r || !r.CashDividendPaymentDate) return;
            const ce = Number(r.CashEarningsDistribution);
            const cs = Number(r.CashStatutorySurplus);
            const cc = Number(r.CashCapitalSurplus);
            const cashAmt = (Number.isFinite(ce) ? ce : 0) + (Number.isFinite(cs) ? cs : 0) + (Number.isFinite(cc) ? cc : 0);
            if (cashAmt > 0) {
                const qk = dateToQuarterKey(String(r.CashDividendPaymentDate).trim());
                if (qk) paidDividendQuarters.add(qk);
            }
        });


        // SCRIPT-FIX-03 & SCRIPT-FIX-05 + NEW-03: 資負表有息負債 ΔDebt 交叉防呆（正籌資假警報抑制，保留負籌資真警報）
        cashFlow.quarters.forEach(q => {
            if (!q.mopsSupplemented && q.divPaid === null && paidDividendQuarters.has(q.qKey)) {
                q.divPaidOmittedHint = true;
            }
            if (q.cff !== null && q.cff > 0 && q.debtNet !== null && q.debtNet < 0) {
                q.isDebtItemIncomplete = true;
                q.debtNote = "";
                return;
            }
            const bsRow = bsMap.get(q.qKey);
            if (!bsRow || bsRow.deltaDebt === null) return;
            const isCondA = !q.mopsSupplemented && q.debtNet !== null && q.debtNet < 0 && !q.hasBorrowIncrease;
            const isCondB = q.debtNet !== null
                && Math.abs(q.debtNet) > Math.max(Math.abs(q.cff || 0), Math.abs(bsRow.deltaDebt)) * 1.5
                && Math.abs(q.debtNet - bsRow.deltaDebt) > 100000;
            if (isCondB) {
                q.debtNote = `(借款償還與CFF/資負變動顯著背離，資負表有息負債淨變動=${fmtThousand(bsRow.deltaDebt)})`;
            } else if (isCondA) {
                q.debtNote = `(FinMind缺舉借項，資負表有息負債淨變動=${fmtThousand(bsRow.deltaDebt)})`;
            }
        });


        if (q0 && q0.mopsSupplemented && q0.cff !== null) {
            const leaseSigned = q0.leasePrincipal !== null ? (q0.leasePrincipal > 0 ? -q0.leasePrincipal : q0.leasePrincipal) : 0;
            const sumCffParts = (q0.debtNet || 0) + (q0.capInc || 0) + (q0.divPaid || 0) + leaseSigned;
            const cffDiff = Math.abs(sumCffParts - q0.cff);
            if (cffDiff > Math.max(1000, Math.abs(q0.cff) * 0.10)) {
                cashFlow.cffCheckWarning = `ℹ️ ${q0.qKey} 籌資現金流勾稽差額 ${fmtThousand(Math.round(cffDiff))} 仟元（可能含庫藏股或其他籌資項目）`;
            }
        }


        // NEW-01: 計算股利 X / Z / Y 元數據（以最新完整年度錨定並檢查年份嚴格遞減）
        const listingYearsY = marketMeta && marketMeta.listingDate ? computeListingYears(marketMeta.listingDate) : null;
        const curMonth = cstNow.getMonth() + 1;
        const expectedLatestYear = (curMonth >= 7) ? (currentYear - 1) : (currentYear - 2);
        let consecutiveYearsX = 0;
        if (dividend.length > 0) {
            const firstYear = parseInt(dividend[0].year, 10);
            const firstTotal = dividend[0].cashTotal + dividend[0].stockTotal;
            if (!Number.isNaN(firstYear) && firstYear >= expectedLatestYear && firstTotal > 0) {
                consecutiveYearsX = 1;
                for (let i = 1; i < dividend.length; i++) {
                    const prevYear = parseInt(dividend[i - 1].year, 10);
                    const curYear = parseInt(dividend[i].year, 10);
                    const curTotal = dividend[i].cashTotal + dividend[i].stockTotal;
                    if (curTotal > 0 && (prevYear - curYear === 1)) {
                        consecutiveYearsX++;
                    } else {
                        break;
                    }
                }
            }
        }
        const dividendMeta = {
            listingYearsY,
            consecutiveYearsX,
            totalCountZ: dividend.length
        };


        const ordinarySharesK = marketMeta ? marketMeta.ordinarySharesK : null;
        const preferredSharesK = marketMeta ? marketMeta.preferredSharesK : null;
        // SCRIPT-FIX-06: 提取最新季庫藏股股數並計算扣除庫藏股流通股數
        const latestBs = allBsRows[0] || null;
        const treasurySharesK = (latestBs && latestBs.treasurySharesK !== null && latestBs.treasurySharesK !== undefined)
            ? latestBs.treasurySharesK
            : 0;
        const effectiveOrdinarySharesK = (ordinarySharesK !== null && ordinarySharesK > 0)
            ? Math.max(0, ordinarySharesK - treasurySharesK)
            : null;
        const balanceSheetMeta = {
            ordinarySharesK,
            preferredSharesK,
            treasurySharesK,
            effectiveOrdinarySharesK,
            leaseLiabTotal: mopsBs0.ok ? mopsBs0.leaseLiabTotal : null,
            parValue: (marketMeta && marketMeta.parValue !== undefined) ? marketMeta.parValue : null,
            parValueRaw: (marketMeta && typeof marketMeta.parValueRaw === 'string') ? marketMeta.parValueRaw : ""
        };


        const annualSummary = buildAnnualSummary(allFinRows, cashFlow.annualCfMap, dividend, mopsQ4DivMap, ordinarySharesK);


        // 近 1 年股本變動判斷 (減資 / 現金增資 / 股票股利)
        const cutoff1YDate = new Date(cstNow.getTime() - 365 * 86400000);
        const cutoff1YYmd = `${cutoff1YDate.getFullYear()}-${String(cutoff1YDate.getMonth() + 1).padStart(2, '0')}-${String(cutoff1YDate.getDate()).padStart(2, '0')}`;
        const hasRecentCapRed = capReduction.some(c => c.date && c.date >= cutoff1YYmd);
        const hasRecentCapInc = cashFlow.quarters.slice(0, 4).some(q => q.capInc !== null && q.capInc > 0);
        const minDivYr = currentYear - 1;
        const hasRecentStockDiv = dividend.some(d => parseInt(d.year, 10) >= minDivYr && d.stockTotal > 0);
        const hasRecentShareChange = hasRecentCapRed || hasRecentCapInc || hasRecentStockDiv;


        const isFinIndustry = Boolean(
            (marketMeta && marketMeta.isFinancialIndustry) ||
            allFinRows.slice(0, 8).some(r => r.isFinancialFormat)
        );


        const datasets = {
            finStatements: allFinRows.slice(0, 8),
            balanceSheet: allBsRows.slice(0, 8),
            balanceSheetMeta,
            cashFlow: {
                quarters: cashFlow.quarters,
                ltmCount: cashFlow.ltmCount,
                ltmQuartersCount: cashFlow.ltmQuartersCount,
                ltm: cashFlow.ltm,
                cffCheckWarning: cashFlow.cffCheckWarning
            },
            annualSummary,
            dividend,
            dividendMeta,
            capReduction,
            majorEvents: majorEventsRes,
            mopsStatus,
            marketMeta: {
                companyName: marketMeta?.companyName || "",
                isFinancialIndustry: isFinIndustry
            },
            hasRecentShareChange
        };


        setFinMindCache(stockId, tokenSig, datasets);
        return { ok: true, fromCache: false, ...datasets };
    }


    function parseCmTableRows(lines) {
        if (!Array.isArray(lines) || lines.length < 2) return null;
        const headerIdx = lines.findIndex(l =>
            typeof l === 'string' && l.includes('\t') && (l.includes('日期') || l.includes('季度') || l.includes('年度') || l.includes('期間') || l.includes('除息'))
        );
        if (headerIdx === -1) return null;
        const headers = lines[headerIdx].split('\t').map(h => h.trim());
        const rows = [];
        for (let i = headerIdx + 1; i < lines.length; i++) {
            const line = lines[i];
            if (!line || !line.includes('\t')) continue;
            rows.push(line.split('\t').map(c => c.trim()));
        }
        return { headers, rows };
    }


    function collectFinMindQualityWarnings(fmData) {
        const warnings = [];
        if (!fmData || typeof fmData !== 'object') return warnings;


        const isFin = Boolean(fmData.marketMeta && fmData.marketMeta.isFinancialIndustry);
        const finSub5 = (fmData.finStatements || []).slice(0, 5);
        const cfByQKey = new Map(((fmData.cashFlow && fmData.cashFlow.quarters) || []).map(q => [q.qKey, q]));


        if (!isFin && finSub5.length > 0) {
            const hasInterestFallback = finSub5.some(r => {
                if (r.interestExpense !== null && r.interestExpense !== undefined) return false;
                const cfRow = cfByQKey.get(r.qKey);
                return Boolean(cfRow && cfRow.interestExpense !== null && cfRow.interestExpense !== undefined);
            });
            if (hasInterestFallback) {
                warnings.push("⚠️ 【數據品質警示】：損益表財務成本實值缺漏，已由現流表單季支付利息補位（不含資本化利息）。");
            }
        }


        if (fmData.cashFlow && typeof fmData.cashFlow.cffCheckWarning === 'string' && fmData.cashFlow.cffCheckWarning.trim() !== "") {
            const cleanedCff = fmData.cashFlow.cffCheckWarning.replace(/^(?:ℹ️|⚠️)[^\S\r\n]*/, '').trim();
            if (cleanedCff) {
                warnings.push(`⚠️ 【籌資勾稽提醒】：${cleanedCff}`);
            }
        }


        const q0 = (fmData.cashFlow && Array.isArray(fmData.cashFlow.quarters) && fmData.cashFlow.quarters[0]) || null;
        const bsMeta = fmData.balanceSheetMeta || {};
        const mStatus = fmData.mopsStatus || null;


        if (
            (q0 !== null && !q0.mopsSupplemented) ||
            (q0 !== null && (bsMeta.leaseLiabTotal === null || bsMeta.leaseLiabTotal === undefined)) ||
            Boolean(mStatus && (mStatus.cfRequestFailed || mStatus.bsRequestFailed))
        ) {
            warnings.push("⚠️ 【MOPS 端點降級】：租賃負債或單季借償細項未取得，維持估算口徑。");
        }


        if (Boolean(fmData.majorEvents && fmData.majorEvents.mopsTimedOutAll)) {
            warnings.push("⚠️ 【MOPS 重訊降級】：近3個月 MOPS 重訊端點逾時，本次略過歷史重訊。");
        }


        return warnings;
    }


    function runStandaloneFinMindValidation(fmData) {
        let hasAnomalies = false;
        const anomalyLines = [];


        const coreTables = [
            { arr: fmData?.finStatements, label: "損益表" },
            { arr: fmData?.balanceSheet, label: "資負表" },
            { arr: fmData?.cashFlow?.quarters, label: "現金流量表" },
            { arr: fmData?.dividend, label: "股利政策" }
        ];
        const emptyList = coreTables
            .filter(t => !Array.isArray(t.arr) || t.arr.length === 0)
            .map(t => t.label);
        if (emptyList.length > 0) {
            hasAnomalies = true;
            anomalyLines.push(`🚨 【單源數據缺漏】：FinMind 核心表單回傳為空（${emptyList.join('、')}），請人工核查！`);
        }


        const bs0 = fmData?.balanceSheet?.[0];
        if (
            bs0 &&
            bs0.totalAssets !== null && bs0.totalAssets !== undefined && Number.isFinite(bs0.totalAssets) &&
            bs0.totalLiab !== null && bs0.totalLiab !== undefined && Number.isFinite(bs0.totalLiab) &&
            bs0.totalEquity !== null && bs0.totalEquity !== undefined && Number.isFinite(bs0.totalEquity)
        ) {
            const sumLiabEquity = bs0.totalLiab + bs0.totalEquity;
            const diff = Math.abs(bs0.totalAssets - sumLiabEquity);
            if (diff > Math.max(5, Math.abs(bs0.totalAssets) * 0.01)) {
                hasAnomalies = true;
                anomalyLines.push(`🚨 【單源自洽異常】：${bs0.qKey} 總資產 (${fmtThousand(bs0.totalAssets)}) ≠ 總負債 + 總權益 (${fmtThousand(sumLiabEquity)})，請人工核查！`);
            }
        }


        const qualityWarnings = collectFinMindQualityWarnings(fmData);
        const hasWarnings = qualityWarnings.length > 0;


        let firstLine = "";
        if (hasAnomalies) {
            firstLine = "🚨 【單源自洽與品質檢驗】：發現數據缺漏或會計自洽異常，請依下方警告進行人工核查（未勾選 CMoney 模組，無跨源比對）";
        } else if (hasWarnings) {
            firstLine = "⚠️ 【單源自洽與品質檢驗】：核心表單會計自洽 PASS，但偵測到補位、勾稽或 MOPS 端點降級項目（未勾選 CMoney 模組，無跨源比對）";
        } else {
            firstLine = "🛡️ 【單源自洽與品質檢驗】：PASS（未勾選 CMoney 模組，已完成 FinMind 單源自洽與 MOPS 端點完整性檢查）";
        }


        return {
            hasAnomalies,
            hasWarnings,
            lines: [firstLine, ...anomalyLines]
        };
    }


    function runDualSourceValidation(cmResults, fmData) {
        const isCmSuccess = (key) => {
            const arr = cmResults && cmResults[key];
            return Array.isArray(arr) && arr.length > 1 && !arr.join('\n').includes("【抓取失敗】");
        };


        const anomalies = [];
        const passedItems = [];
        const notes = [];


        const checkField = (moduleLabel, period, fieldName, cmVal, fmVal, isDividend) => {
            if (cmVal === null && fmVal === null) return;
            if (cmVal !== null && fmVal === null) {
                anomalies.push({ moduleLabel, period, field: fieldName, cmDisplay: String(cmVal), fmDisplay: "-", reason: "CMoney 有值但 FinMind 缺值" });
                return;
            }
            if (cmVal === null && fmVal !== null) {
                anomalies.push({ moduleLabel, period, field: fieldName, cmDisplay: "-", fmDisplay: String(fmVal), reason: "FinMind 有值但 CMoney 缺值" });
                return;
            }
            if ((cmVal > 0 && fmVal < 0) || (cmVal < 0 && fmVal > 0)) {
                anomalies.push({ moduleLabel, period, field: fieldName, cmDisplay: cmVal.toLocaleString('en-US'), fmDisplay: fmVal.toLocaleString('en-US'), reason: "正負號相反" });
                return;
            }
            const absDiff = Math.abs(cmVal - fmVal);
            const relDiff = absDiff / Math.max(Math.abs(fmVal), 1);
            const absThreshold = isDividend ? 0.01 : 5;
            if (relDiff > 0.02 && absDiff > absThreshold) {
                anomalies.push({
                    moduleLabel,
                    period,
                    field: fieldName,
                    cmDisplay: cmVal.toLocaleString('en-US'),
                    fmDisplay: fmVal.toLocaleString('en-US'),
                    reason: `差異 ${(relDiff * 100).toFixed(2)}% > 2%`
                });
            }
        };


        // 錨點 1：損益表 (income-statement) — BN-DATA-03 擴展檢核近 4 季共同期
        if (isCmSuccess('income-statement')) {
            const parsed = parseCmTableRows(cmResults['income-statement']);
            const fmList = fmData.finStatements || [];
            if (parsed && parsed.rows.length > 0 && fmList.length > 0) {
                const cmMap = new Map();
                parsed.rows.forEach(r => {
                    const qk = normalizeQuarterLabel(r[0]);
                    if (qk && !cmMap.has(qk)) {
                        cmMap.set(qk, {
                            revenue: parseCmNumericCell(r[1]),
                            opIncome: parseCmNumericCell(r[4]),
                            netIncome: parseCmNumericCell(r[6])
                        });
                    }
                });
                const fmMap = new Map(fmList.map(item => [item.qKey, item]));
                const cmLatest = Array.from(cmMap.keys()).sort((a, b) => quarterKeyToSortNum(b) - quarterKeyToSortNum(a))[0];
                const fmLatest = fmList[0].qKey;
                const commonKeys = Array.from(cmMap.keys()).filter(k => fmMap.has(k)).sort((a, b) => quarterKeyToSortNum(b) - quarterKeyToSortNum(a));
                if (commonKeys.length > 0) {
                    const targetQuarters = commonKeys.slice(0, 4);
                    let anyFinFormat = false;
                    targetQuarters.forEach(targetQ => {
                        const cmRow = cmMap.get(targetQ);
                        const fmRow = fmMap.get(targetQ);
                        if (fmRow.isFinancialFormat || (fmRow.revenue === null && fmRow.opIncome === null)) {
                            anyFinFormat = true;
                            const fmNet = fmRow.netIncome !== null ? fmRow.netIncome : fmRow.parentNetIncome;
                            checkField("損益", targetQ, "稅後淨利", cmRow.netIncome, fmNet, false);
                        } else {
                            checkField("損益", targetQ, "營業收入", cmRow.revenue, fmRow.revenue, false);
                            checkField("損益", targetQ, "營業利益", cmRow.opIncome, fmRow.opIncome, false);
                            checkField("損益", targetQ, "稅後淨利", cmRow.netIncome, fmRow.netIncome, false);
                        }
                    });
                    if (anyFinFormat) notes.push("金融業損益略過營收/營益口徑，僅核對稅後淨利");
                    passedItems.push(`損益 ${targetQuarters.join(',')}`);
                    if (cmLatest && fmLatest && cmLatest !== fmLatest) {
                        notes.push(`損益最新期別差異(CM:${cmLatest}/FM:${fmLatest}，已對齊${targetQuarters[0]})`);
                    }
                } else {
                    notes.push(`損益無共同期別可核對(CM:${cmLatest || '-'}/FM:${fmLatest || '-'})`);
                }
            }
        }


        // 錨點 2：資產負債表 (balance-sheet) — 擴充有息負債合計專項比對 (v3.10.2)
        if (isCmSuccess('balance-sheet')) {
            const parsed = parseCmTableRows(cmResults['balance-sheet']);
            const fmList = fmData.balanceSheet || [];
            if (parsed && parsed.rows.length > 0 && fmList.length > 0) {
                const cmMap = new Map();
                parsed.rows.forEach(r => {
                    const qk = normalizeQuarterLabel(r[0]);
                    if (qk && !cmMap.has(qk)) {
                        const debtParts = [r[7], r[8], r[9], r[10]]
                            .map(parseCmNumericCell)
                            .filter(v => v !== null && Number.isFinite(v));
                        const debtTotal = debtParts.length > 0 ? debtParts.reduce((a, b) => a + b, 0) : null;
                        cmMap.set(qk, {
                            cash: parseCmNumericCell(r[1]),
                            totalAssets: parseCmNumericCell(r[6]),
                            totalLiab: parseCmNumericCell(r[11]),
                            equity: parseCmNumericCell(r[12]),
                            debtTotal
                        });
                    }
                });
                const fmMap = new Map(fmList.map(item => [item.qKey, item]));
                const cmLatest = Array.from(cmMap.keys()).sort((a, b) => quarterKeyToSortNum(b) - quarterKeyToSortNum(a))[0];
                const fmLatest = fmList[0].qKey;
                const commonKeys = Array.from(cmMap.keys()).filter(k => fmMap.has(k)).sort((a, b) => quarterKeyToSortNum(b) - quarterKeyToSortNum(a));
                if (commonKeys.length > 0) {
                    const targetQ = commonKeys[0];
                    const cmRow = cmMap.get(targetQ);
                    const fmRow = fmMap.get(targetQ);
                    const fmEquity = fmRow.totalEquity !== null ? fmRow.totalEquity : fmRow.equityParent;
                    checkField("資負", targetQ, "現金及約當現金", cmRow.cash, fmRow.cash, false);
                    checkField("資負", targetQ, "總資產", cmRow.totalAssets, fmRow.totalAssets, false);
                    checkField("資負", targetQ, "總負債", cmRow.totalLiab, fmRow.totalLiab, false);
                    checkField("資負", targetQ, "股東權益總額", cmRow.equity, fmEquity, false);


                    const isFinIndustry = Boolean(
                        (fmData.marketMeta && fmData.marketMeta.isFinancialIndustry) ||
                        (fmData.finStatements && fmData.finStatements.some(r => r.isFinancialFormat))
                    );
                    if (isFinIndustry) {
                        notes.push("金融業略過有息負債合計口徑比對");
                    } else {
                        const cmDebt = cmRow.debtTotal;
                        const fmDebt = fmRow.totalInterestDebt;
                        if (cmDebt !== null && fmDebt === null) {
                            anomalies.push({
                                moduleLabel: "資負",
                                period: targetQ,
                                field: "有息負債合計",
                                cmDisplay: cmDebt.toLocaleString('en-US'),
                                fmDisplay: "-",
                                reason: "一有值一缺值，疑似漏計應付短期票券或口徑不一"
                            });
                        } else if (cmDebt === null && fmDebt !== null) {
                            anomalies.push({
                                moduleLabel: "資負",
                                period: targetQ,
                                field: "有息負債合計",
                                cmDisplay: "-",
                                fmDisplay: fmDebt.toLocaleString('en-US'),
                                reason: "一有值一缺值，疑似漏計應付短期票券或口徑不一"
                            });
                        } else if (cmDebt !== null && fmDebt !== null) {
                            if ((cmDebt > 0 && fmDebt < 0) || (cmDebt < 0 && fmDebt > 0)) {
                                anomalies.push({
                                    moduleLabel: "資負",
                                    period: targetQ,
                                    field: "有息負債合計",
                                    cmDisplay: cmDebt.toLocaleString('en-US'),
                                    fmDisplay: fmDebt.toLocaleString('en-US'),
                                    reason: "正負號相反"
                                });
                            } else {
                                const absDiff = Math.abs(cmDebt - fmDebt);
                                const relDiff = absDiff / Math.max(Math.abs(fmDebt), 1);
                                if (relDiff > 0.05 && absDiff > 5) {
                                    anomalies.push({
                                        moduleLabel: "資負",
                                        period: targetQ,
                                        field: "有息負債合計",
                                        cmDisplay: cmDebt.toLocaleString('en-US'),
                                        fmDisplay: fmDebt.toLocaleString('en-US'),
                                        reason: `差異 > 5%（${(relDiff * 100).toFixed(2)}%），疑似漏計應付短期票券或口徑不一`
                                    });
                                }
                            }
                        }
                    }


                    passedItems.push(`資負 ${targetQ}`);
                    if (cmLatest && fmLatest && cmLatest !== fmLatest) {
                        notes.push(`資負最新期別差異(CM:${cmLatest}/FM:${fmLatest}，已對齊${targetQ})`);
                    }
                } else {
                    notes.push(`資負無共同期別可核對(CM:${cmLatest || '-'}/FM:${fmLatest || '-'})`);
                }
            }
        }


        // 錨點 3：現金流量表 OCF (cash-flow) — BN-DATA-03 擴展檢核近 4 季共同期，嚴禁比對自由現金流
        if (isCmSuccess('cash-flow')) {
            const parsed = parseCmTableRows(cmResults['cash-flow']);
            const fmQuarters = (fmData.cashFlow && fmData.cashFlow.quarters) || [];
            if (parsed && parsed.rows.length > 0 && fmQuarters.length > 0) {
                const dateIdx = Math.max(0, parsed.headers.findIndex(h => h.includes('日期') || h.includes('季度') || h.includes('年度')));
                const ocfIdx = parsed.headers.findIndex(h => (h.includes('營業活動') || h.includes('營業現金')) && !h.includes('自由'));
                if (ocfIdx !== -1) {
                    const cmMap = new Map();
                    parsed.rows.forEach(r => {
                        const qk = normalizeQuarterLabel(r[dateIdx]);
                        if (qk && !cmMap.has(qk)) {
                            cmMap.set(qk, { ocf: parseCmNumericCell(r[ocfIdx]) });
                        }
                    });
                    const fmMap = new Map(fmQuarters.map(item => [item.qKey, item]));
                    const cmLatest = Array.from(cmMap.keys()).sort((a, b) => quarterKeyToSortNum(b) - quarterKeyToSortNum(a))[0];
                    const fmLatest = fmQuarters[0].qKey;
                    const commonKeys = Array.from(cmMap.keys()).filter(k => fmMap.has(k)).sort((a, b) => quarterKeyToSortNum(b) - quarterKeyToSortNum(a));
                    if (commonKeys.length > 0) {
                        const targetQuarters = commonKeys.slice(0, 4);
                        targetQuarters.forEach(targetQ => {
                            checkField("現流", targetQ, "營業活動現金流(OCF)", cmMap.get(targetQ).ocf, fmMap.get(targetQ).ocf, false);
                        });
                        passedItems.push(`現流 ${targetQuarters.join(',')}`);
                        if (cmLatest && fmLatest && cmLatest !== fmLatest) {
                            notes.push(`現流最新期別差異(CM:${cmLatest}/FM:${fmLatest}，已對齊${targetQuarters[0]})`);
                        }
                    } else {
                        notes.push(`現流無共同期別可核對(CM:${cmLatest || '-'}/FM:${fmLatest || '-'})`);
                    }
                }
            }
        }


        // 錨點 4：股利政策 (dividend)
        if (isCmSuccess('dividend')) {
            const parsed = parseCmTableRows(cmResults['dividend']);
            const fmDivList = fmData.dividend || [];
            if (parsed && parsed.rows.length > 0 && fmDivList.length > 0) {
                const hdrs = parsed.headers;
                let yearIdx = hdrs.findIndex(h => h.includes('股利所屬期間') || h.includes('所屬期間') || h.includes('所屬年度'));
                let hasValidPeriodCol = false;
                if (yearIdx !== -1) {
                    hasValidPeriodCol = parsed.rows.some(r => normalizeDividendYear(r[yearIdx]) !== null);
                }
                if (yearIdx === -1 || !hasValidPeriodCol) {
                    yearIdx = hdrs.findIndex(h => h.includes('除權息年度') || h.includes('年度'));
                }


                const findDivValIdx = (kw) => {
                    let idx = hdrs.findIndex(h => {
                        const clean = h.replace(/-/g, '');
                        return clean === kw || (clean.includes(kw) && (clean.includes('合計') || clean.includes('總計')));
                    });
                    if (idx === -1) {
                        idx = hdrs.findIndex(h => {
                            const clean = h.replace(/-/g, '');
                            return clean.includes(kw) && !clean.includes('殖利率') && !clean.includes('發放') && !clean.includes('盈餘') && !clean.includes('公積');
                        });
                    }
                    if (idx === -1) {
                        idx = hdrs.findIndex(h => {
                            const clean = h.replace(/-/g, '');
                            return clean.includes(kw) && !clean.includes('殖利率') && !clean.includes('發放');
                        });
                    }
                    return idx;
                };


                const cashIdx = findDivValIdx('現金股利');
                const stkIdx = findDivValIdx('股票股利');


                if (yearIdx !== -1 && (cashIdx !== -1 || stkIdx !== -1)) {
                    const cmYearMap = new Map();
                    parsed.rows.forEach(r => {
                        const yr = normalizeDividendYear(r[yearIdx]);
                        if (!yr) return;
                        if (!cmYearMap.has(yr)) {
                            cmYearMap.set(yr, { cashSum: 0, cashHasVal: false, stkSum: 0, stkHasVal: false });
                        }
                        const agg = cmYearMap.get(yr);
                        if (cashIdx !== -1) {
                            const cv = parseCmNumericCell(r[cashIdx]);
                            if (cv !== null) { agg.cashSum += cv; agg.cashHasVal = true; }
                        }
                        if (stkIdx !== -1) {
                            const sv = parseCmNumericCell(r[stkIdx]);
                            if (sv !== null) { agg.stkSum += sv; agg.stkHasVal = true; }
                        }
                    });


                    const fmMap = new Map(fmDivList.map(item => [item.year, item]));
                    const cmLatest = Array.from(cmYearMap.keys()).sort((a, b) => parseInt(b, 10) - parseInt(a, 10))[0];
                    const fmLatest = fmDivList[0].year;
                    const commonYears = Array.from(cmYearMap.keys()).filter(y => fmMap.has(y)).sort((a, b) => parseInt(b, 10) - parseInt(a, 10));


                    if (commonYears.length > 0) {
                        const targetYr = commonYears[0];
                        const cmAgg = cmYearMap.get(targetYr);
                        const fmRow = fmMap.get(targetYr);
                        if (cashIdx !== -1) {
                            const cmCash = cmAgg.cashHasVal ? parseFloat(cmAgg.cashSum.toFixed(4)) : null;
                            const fmCash = parseFloat(fmRow.cashTotal.toFixed(4));
                            checkField("股利", `${targetYr}年度`, "每股現金股利", cmCash, fmCash, true);
                        }
                        if (stkIdx !== -1) {
                            const cmStk = cmAgg.stkHasVal ? parseFloat(cmAgg.stkSum.toFixed(4)) : null;
                            const fmStk = parseFloat(fmRow.stockTotal.toFixed(4));
                            checkField("股利", `${targetYr}年度`, "每股股票股利", cmStk, fmStk, true);
                        }
                        passedItems.push(`股利 ${targetYr}年度`);
                        if (cmLatest && fmLatest && cmLatest !== fmLatest) {
                            notes.push(`股利最新年度差異(CM:${cmLatest}/FM:${fmLatest}，已對齊${targetYr})`);
                        }
                    } else {
                        notes.push(`股利無共同年度可核對(CM:${cmLatest || '-'}/FM:${fmLatest || '-'})`);
                    }
                }
            }
        }


        const outLines = [];
        if (anomalies.length > 0) {
            outLines.push("🚨 【雙源校驗異常警告 — 請 AI 主動於報告最前方提醒用戶人工核查】");
            anomalies.forEach(a => {
                outLines.push(`- [${a.moduleLabel} ${a.period}] ${a.field}：CMoney = ${a.cmDisplay} vs FinMind = ${a.fmDisplay}（${a.reason}）`);
            });
            if (notes.length > 0) {
                outLines.push(`ℹ️ 期別說明：${notes.join('；')}`);
            }
        } else if (passedItems.length > 0) {
            const noteStr = notes.length > 0 ? `；${notes.join('；')}` : "";
            outLines.push(`🛡️ 【雙源自動校驗】：PASS（CMoney 與 FinMind MOPS 近4季/最新共同期 ${passedItems.join('、')} 核對一致，誤差 < 2%${noteStr}）`);
        } else {
            const noteStr = notes.length > 0 ? `（${notes.join('；')}）` : "（無可核對之 CMoney 財報/股利模組）";
            outLines.push(`ℹ️ 【雙源自動校驗】：已略過${noteStr}`);
        }


        return { hasAnomalies: anomalies.length > 0, lines: outLines };
    }


    function buildFinMindDegradedEndLine(stockId, fmData, stockNameSnapshot = "") {
        const resolvedName = ((fmData && fmData.marketMeta && fmData.marketMeta.companyName) || stockNameSnapshot || "").trim();
        return `【${stockId}${resolvedName ? " " + resolvedName : ""} | ⚠️ FinMind 異常降級，以上為結尾】`;
    }


    function formatFinMindSection(stockId, fmData, validationLines, stockNameSnapshot = "", profileListingYears = null) {
        const out = [];
        const resolvedName = (stockNameSnapshot || (fmData.marketMeta && fmData.marketMeta.companyName) || "").trim();
        const isFin = Boolean(fmData.marketMeta && fmData.marketMeta.isFinancialIndustry);


        out.push(`【${stockId}${resolvedName ? " " + resolvedName : ""} | FinMind MOPS 官方財報補件與雙源校驗${fmData.fromCache ? " (30分鐘快取)" : ""}】`);
        if (Array.isArray(validationLines) && validationLines.length > 0) {
            out.push(...validationLines);
        }


        // v3.10.2 全域表頭三大品質警示彙整（單抓與雙引擎批次皆適用）
        const headerQualityWarnings = collectFinMindQualityWarnings(fmData);
        if (headerQualityWarnings.length > 0) {
            out.push(...headerQualityWarnings);
        }


        // 0. 近 5 年年度彙總簡表 (BN-DATA-02 & NEW-05 + 金融業 Capex/FCF 遮罩)
        out.push("");
        out.push("[MOPS 近5年年度彙總簡表 (單位: 仟元)]");
        out.push("年度\t年度營收\t營業利益\t歸母淨利\t真實OCF\t真實Capex\t真實FCF\tCFF\t發放現金股利總額(仟元，推算)");
        if (fmData.annualSummary && fmData.annualSummary.length > 0) {
            fmData.annualSummary.forEach(ann => {
                const revCell = (ann.isFinancialFormat && ann.revenue === null && ann.netRevenue !== null)
                    ? `${fmtThousand(ann.netRevenue)}(淨收益口徑)`
                    : fmtThousand(ann.revenue);
                const divCell = ann.divCashTotal !== null
                    ? `${fmtThousand(ann.divCashTotal)}${ann.divEstimated ? "(推估)" : ""}`
                    : "-";
                const annCapexTxt = isFin ? "- (金融業不適用)" : fmtThousand(ann.capex);
                const annFcfTxt = isFin ? "- (金融業不適用)" : fmtThousand(ann.fcf);
                out.push(`${ann.year}\t${revCell}\t${fmtThousand(ann.opIncome)}\t${fmtThousand(ann.parentNetIncome)}\t${fmtThousand(ann.ocf)}\t${annCapexTxt}\t${annFcfTxt}\t${fmtThousand(ann.cff)}\t${divCell}`);
            });
            out.push("ℹ️ 提示：現金股利總額推算採當期配息×最新股本，若近年曾辦理現增或配股，往年推算總額略偏高。");
        } else {
            out.push("(查無完整年度彙總資料)");
        }


        // 1. 損益表 (最近 8 季)
        out.push("");
        out.push("[MOPS 損益表 (單季 | 單位: 仟元)]");
        out.push("季度\t營業收入\t營業利益\t稅前淨利\t所得稅費用\t稅後淨利\t歸屬母公司淨利\t非控制權益淨利");
        if (fmData.finStatements && fmData.finStatements.length > 0) {
            fmData.finStatements.forEach(r => {
                const revCell = (r.isFinancialFormat && r.revenue === null && r.netRevenue !== null)
                    ? `${fmtThousand(r.netRevenue)}(淨收益口徑)`
                    : fmtThousand(r.revenue);
                out.push(`${r.qKey}\t${revCell}\t${fmtThousand(r.opIncome)}\t${fmtThousand(r.preTax)}\t${fmtThousand(r.tax)}\t${fmtThousand(r.netIncome)}\t${fmtThousand(r.parentNetIncome)}\t${fmtThousand(r.nciNetIncome)}`);
            });
        } else {
            out.push("(查無 FinMind 損益表資料)");
        }


        // 1.1 損益表白箱補充細項 (近5季)
        out.push("");
        out.push("[MOPS 損益表白箱補充細項 (近5季單季 | 單位: 仟元)]");
        out.push("季度\t營業成本\t營業毛利\t利息費用");
        const finSub5 = (fmData.finStatements || []).slice(0, 5);
        const cfByQKey = new Map(((fmData.cashFlow && fmData.cashFlow.quarters) || []).map(q => [q.qKey, q]));
        if (finSub5.length > 0) {
            finSub5.forEach(r => {
                if (isFin) {
                    out.push(`${r.qKey}\t-\t-\t-`);
                } else {
                    const cogsTxt = fmtThousand(r.costOfGoodsSold);
                    const gpTxt = fmtThousand(r.grossProfit);
                    let intTxt = "-";
                    if (r.interestExpense !== null && r.interestExpense !== undefined) {
                        intTxt = fmtThousand(r.interestExpense);
                    } else {
                        const cfRow = cfByQKey.get(r.qKey);
                        if (cfRow && cfRow.interestExpense !== null && cfRow.interestExpense !== undefined) {
                            intTxt = `${fmtThousand(cfRow.interestExpense)}(現流補位)`;
                        }
                    }
                    out.push(`${r.qKey}\t${cogsTxt}\t${gpTxt}\t${intTxt}`);
                }
            });
            out.push("ℹ️ 註：所得稅費用與歸母淨利已列於上方損益表（已相容上游 TAX 鍵名）。");
        } else {
            out.push("(查無損益表白箱補充細項資料)");
        }


        // 2. 資產負債表 (最近 8 季 + 股數/庫藏股/租賃負債/股票面額摘要 + 其他應收款 + 季差 + 金融業遮罩 + 法定公積備援)
        out.push("");
        out.push("[MOPS 資產負債表關鍵細項 (季末 | 單位: 仟元)]");
        const bsMeta = fmData.balanceSheetMeta || {};
        const ordSharesTxt = bsMeta.ordinarySharesK !== null && bsMeta.ordinarySharesK !== undefined ? fmtThousand(bsMeta.ordinarySharesK) + " 仟股" : "-";
        const treasuryTxt = bsMeta.treasurySharesK !== null && bsMeta.treasurySharesK !== undefined ? fmtThousand(bsMeta.treasurySharesK) + " 仟股" : "0 仟股";
        const effOrdTxt = bsMeta.effectiveOrdinarySharesK !== null && bsMeta.effectiveOrdinarySharesK !== undefined ? fmtThousand(bsMeta.effectiveOrdinarySharesK) + " 仟股" : "-";
        const prefSharesTxt = bsMeta.preferredSharesK !== null && bsMeta.preferredSharesK !== undefined ? fmtThousand(bsMeta.preferredSharesK) + " 仟股" : "-";
        const leaseTxt = bsMeta.leaseLiabTotal !== null && bsMeta.leaseLiabTotal !== undefined ? fmtThousand(bsMeta.leaseLiabTotal) + " 仟元" : "-";
        const parValueTxt = (bsMeta.parValue !== null && bsMeta.parValue !== undefined && Number.isFinite(bsMeta.parValue))
            ? `${parseFloat(bsMeta.parValue.toFixed(4))}元`
            : (bsMeta.parValueRaw || "-");
        out.push(`股本與租賃摘要：期末普通股股數 = ${ordSharesTxt} | 庫藏股股數 = ${treasuryTxt} | 扣除庫藏股流通股數 = ${effOrdTxt} | 特別股股數 = ${prefSharesTxt} | 最新季MOPS租賃負債合計(流動+非流動) = ${leaseTxt} | 股票面額 = ${parValueTxt}`);
        out.push("季度\t現金及約當現金\t按攤銷後成本衡量之金融資產\t其他應收款\t無形資產\t總資產\t合約負債\t有息負債合計(季變動)\t總負債\t資本公積\t法定盈餘公積\t未分配盈餘\t歸屬母公司業主權益\t權益總計");
        if (fmData.balanceSheet && fmData.balanceSheet.length > 0) {
            fmData.balanceSheet.forEach(r => {
                const debtCell = isFin
                    ? "- (金融業不適用，含存款負債)"
                    : (r.totalInterestDebt !== null
                        ? `${fmtThousand(r.totalInterestDebt)}${r.deltaDebt !== null ? ` (${r.deltaDebt >= 0 ? "+" : ""}${fmtThousand(r.deltaDebt)})` : ""}`
                        : "-");
                const legalReserveCell = (r.legalReserve === null && r.retainedEarnings !== null)
                    ? `保留盈餘:${fmtThousand(r.retainedEarnings)}`
                    : fmtThousand(r.legalReserve);
                out.push(`${r.qKey}\t${fmtThousand(r.cash)}\t${fmtThousand(r.amortizedAsset)}\t${fmtThousand(r.otherReceivable)}\t${fmtThousand(r.intangible)}\t${fmtThousand(r.totalAssets)}\t${fmtThousand(r.contractLiab)}\t${debtCell}\t${fmtThousand(r.totalLiab)}\t${fmtThousand(r.capitalSurplus)}\t${legalReserveCell}\t${fmtThousand(r.retainedEarnings)}\t${fmtThousand(r.equityParent)}\t${fmtThousand(r.totalEquity)}`);
            });
        } else {
            out.push("(查無 FinMind 資產負債表資料)");
        }


        // 2.1 資產負債表白箱補充細項 (近5季)
        out.push("");
        out.push("[MOPS 資產負債表白箱補充細項 (近5季季末 | 單位: 仟元)]");
        out.push("季度\t其他金融資產-流動\tFVOCI非流動\tFVTPL非流動\tAC非流動\t其他非流動資產\t應付票據及帳款\t商譽\t使用權資產\t遞延所得稅資產\t採用權益法之投資");
        const bsSub5 = (fmData.balanceSheet || []).slice(0, 5);
        if (bsSub5.length > 0) {
            bsSub5.forEach(r => {
                out.push(`${r.qKey}\t${fmtThousand(r.otherFinAssetCurr)}\t${fmtThousand(r.fvociNonCurr)}\t${fmtThousand(r.fvtplNonCurr)}\t${fmtThousand(r.acFinAssetNonCurr)}\t${fmtThousand(r.otherNoncurrentAssets)}\t${fmtThousand(r.apNotesPayable)}\t${fmtThousand(r.goodwill)}\t${fmtThousand(r.rouAssets)}\t${fmtThousand(r.dtaAssets)}\t${fmtThousand(r.equityMethodInv)}`);
            });
        } else {
            out.push("(查無資產負債表白箱補充細項資料)");
        }
        out.push("ℹ️ 註：AC 流動（按攤銷後成本衡量之金融資產）、其他應收款與無形資產請見上方 14 欄主表；投資性不動產與預付設備款 FinMind 上游未單獨收錄，若有需要請以 MOPS 或聯網人工補件。");
        out.push('ℹ️ 符號說明："0" 代表財報列報為零；"-" 代表該端點未單獨收錄或無資料。');


        // 3. 現金流量表 (最近 8 季單季拆算 + LTM + MOPS 雙源補齊 + ΔDebt 防呆 + 假警報抑制 + 發息備援)
        out.push("");
        out.push("[MOPS 現金流量表單季拆算與真實FCF (單位: 仟元)]");
        const cf = fmData.cashFlow;
        if (cf && cf.quarters && cf.quarters.length > 0) {
            const validLtmQ = Number.isFinite(cf.ltmQuartersCount)
                ? cf.ltmQuartersCount
                : cf.quarters.slice(0, 4).filter(q => q.ocf !== null && Number.isFinite(q.ocf)).length;
            const ltmCovTag = validLtmQ === 4 ? "(4季完整)" : `(覆蓋 ${validLtmQ} 季)`;
            const ltmCapexTxt = isFin ? "- (金融業不適用)" : fmtThousand(cf.ltm.capex);
            const ltmFcfTxt = isFin ? "- (金融業不適用)" : fmtThousand(cf.ltm.fcf);
            out.push(`近${cf.ltmCount}季(LTM)彙總 ${ltmCovTag}：真實OCF = ${fmtThousand(cf.ltm.ocf)} | 真實Capex = ${ltmCapexTxt} | 真實FCF = ${ltmFcfTxt} | 籌資現金流(CFF) = ${fmtThousand(cf.ltm.cff)} | 租賃本金償還 = ${fmtThousand(cf.ltm.leasePrincipal)}`);
            if (cf.cffCheckWarning) {
                out.push(cf.cffCheckWarning);
            }
            out.push("季度\t單季OCF\t單季真實Capex\t單季真實FCF\t折舊費用\t籌資現金流(CFF)\t租賃本金償還\t現金增資\t發放現金股利\t舉借/償還借款淨額\t年初約當現金\t期末約當現金");
            const cfNotes = [];
            cf.quarters.forEach(r => {
                const capIncCell = r.capInc !== null
                    ? `${fmtThousand(r.capInc)}${r.capIncEstimated ? "(推算)" : ""}`
                    : "-";
                const divPaidCell = r.divPaidOmittedHint
                    ? "- (上游未收錄，當季有發息)"
                    : fmtThousand(r.divPaid);
                const debtCell = r.isDebtItemIncomplete
                    ? `${fmtThousand(r.debtNet)}[借款細項缺漏]`
                    : `${fmtThousand(r.debtNet)}${r.mopsSupplemented ? "(MOPS實測)" : ""}`;
                const qCapexTxt = isFin ? "- (金融業不適用)" : fmtThousand(r.capex);
                const qFcfTxt = isFin ? "- (金融業不適用)" : fmtThousand(r.fcf);
                if (r.debtNote) cfNotes.push(`${r.qKey}: ${r.debtNote}`);
                out.push(`${r.qKey}\t${fmtThousand(r.ocf)}\t${qCapexTxt}\t${qFcfTxt}\t${fmtThousand(r.depreciation)}\t${fmtThousand(r.cff)}\t${fmtThousand(r.leasePrincipal)}\t${capIncCell}\t${divPaidCell}\t${debtCell}\t${fmtThousand(r.cashBegin)}\t${fmtThousand(r.cashEnd)}`);
            });
            if (cfNotes.length > 0) {
                out.push(`ℹ️ 有息負債交叉防呆提示：${cfNotes.join('；')}`);
            }
            const hasEarlyOmittedCf = cf.quarters.some(q => !q.mopsSupplemented && q.divPaid === null && q.capInc === null && q.cff !== null);
            if (hasEarlyOmittedCf) {
                out.push("ℹ️ 註：較早期季度受 MOPS 兩季節流限制且若上游未收錄現金股利/現增細項，請併同核對股利發放日與 CFF 變動。");
            }
        } else {
            out.push("(查無 FinMind 現金流量表資料)");
        }


        // 3.1 投資活動現金流 (ICF) 白箱檢核 (近5季)
        out.push("");
        out.push("[MOPS 投資活動現金流 (ICF) 白箱檢核 (近5季 | 單位: 仟元)]");
        if (cf && cf.quarters && cf.quarters.length > 0) {
            const validLtmQ = Number.isFinite(cf.ltmQuartersCount)
                ? cf.ltmQuartersCount
                : cf.quarters.slice(0, 4).filter(q => q.ocf !== null && Number.isFinite(q.ocf)).length;
            const ltmCovTag = validLtmQ === 4 ? "(4季完整)" : `(覆蓋 ${validLtmQ} 季)`;
            const ltmIcfTxt = isFin ? "- (金融業不適用)" : fmtThousand(cf.ltm.icfNet);
            const ltmOtherIcfTxt = isFin ? "- (金融業不適用)" : fmtThousand(cf.ltm.otherIcfNet);
            out.push(`近${cf.ltmCount}季(LTM) ICF 彙總 ${ltmCovTag}：真實ICF淨額 = ${ltmIcfTxt} | 其他投資淨流(ICF+Capex) = ${ltmOtherIcfTxt}`);
            out.push("季度\t投資活動淨現金流(ICF)\t真實Capex\t其他投資淨流(ICF+Capex)");
            cf.quarters.slice(0, 5).forEach(r => {
                if (isFin) {
                    out.push(`${r.qKey}\t- (金融業不適用)\t- (金融業不適用)\t- (金融業不適用)`);
                } else {
                    out.push(`${r.qKey}\t${fmtThousand(r.icfNet)}\t${fmtThousand(r.capex)}\t${fmtThousand(r.otherIcfNet)}`);
                }
            });
            out.push("ℹ️ 註：FinMind 現流明細屬裁剪子集，未列處分固定資產/長投/子公司等明細行 ≠ 0，請以 ICF 淨額與其他投資淨流為主檢核；另 Depreciation（折舊費用）混計 PPE 與 IFRS 16 使用權資產折舊無法拆分。");
        } else {
            out.push("(查無投資活動現金流白箱檢核資料)");
        }
        out.push('ℹ️ 符號說明："0" 代表財報列報為零；"-" 代表該端點未單獨收錄或無資料。');


        // 4. 股利政策與公積配息判定 (含 X/Z/Y 摘要與 SCRIPT-FIX-07 櫃轉市年資回退防禦)
        out.push("");
        out.push("[MOPS 股利政策與公積配息判定 (單位: 元/股)]");
        const dMeta = fmData.dividendMeta || { listingYearsY: null, consecutiveYearsX: 0, totalCountZ: 0 };
        const profileYMatch = profileListingYears ? String(profileListingYears).match(/(\d+)/) : null;
        const profileY = profileYMatch ? parseInt(profileYMatch[1], 10) : NaN;
        const effectiveBaseY = Number.isFinite(profileY)
            ? Math.max(dMeta.listingYearsY ?? 0, profileY)
            : dMeta.listingYearsY;
        const hasOtcTransitionEvent = Boolean(
            fmData.majorEvents &&
            Array.isArray(fmData.majorEvents.events) &&
            fmData.majorEvents.events.some(ev => ev && typeof ev.subject === 'string' && ev.subject.includes('終止上櫃'))
        );
        const hasLongDivHistory = Array.isArray(fmData.dividend) && fmData.dividend.length >= 3;


        let effectiveY;
        if (effectiveBaseY !== null && effectiveBaseY !== undefined) {
            if (effectiveBaseY < 2 && (hasLongDivHistory || hasOtcTransitionEvent)) {
                const oldestYear = (Array.isArray(fmData.dividend) && fmData.dividend.length > 0)
                    ? parseInt(fmData.dividend[fmData.dividend.length - 1].year, 10)
                    : NaN;
                const curYr = getCstNowDate().getFullYear();
                const divSpanYears = Number.isFinite(oldestYear) ? Math.max(0, curYr - oldestYear) : 0;
                effectiveY = `${effectiveBaseY} 年(疑似櫃轉市/新掛牌; 股利紀錄已跨 ${divSpanYears} 年)`;
            } else {
                effectiveY = `${effectiveBaseY} 年`;
            }
        } else if (profileListingYears) {
            effectiveY = `${profileListingYears}`;
        } else {
            effectiveY = "未知";
        }
        out.push(`掛牌年資 Y＝${effectiveY}｜連續配息 X＝${dMeta.consecutiveYearsX} 年｜總筆數 Z＝${dMeta.totalCountZ} 筆（含 0 元年度不省略）`);
        out.push("所屬年度\t盈餘配息\t公積配息\t合計現金股利\t股票股利\t公積配息判定\t除息交易日\t現金發放日");
        if (fmData.dividend && fmData.dividend.length > 0) {
            fmData.dividend.forEach(r => {
                const surplusTag = r.hasSurplusDiv ? "含公積配發" : "純盈餘配發";
                out.push(`${r.yearLabel}\t${fmtDividendVal(r.cashEarnings)}\t${fmtDividendVal(r.cashSurplus)}\t${fmtDividendVal(r.cashTotal)}\t${fmtDividendVal(r.stockTotal)}\t${surplusTag}\t${r.exDateDesc}\t${r.payDateDesc}`);
            });
        } else {
            out.push("(查無 FinMind 股利政策資料)");
        }


        // 5. 減資恢復買賣參考價格 + SCRIPT-FIX-09 邊界警語
        out.push("");
        out.push("[MOPS 近5年減資紀錄]");
        if (fmData.capReduction && fmData.capReduction.length > 0) {
            out.push("恢復買賣日\t減資前股價\t減資後股價\t恢復買賣參考價\t減資原因/備註");
            fmData.capReduction.forEach(r => {
                out.push(`${r.date}\t${r.beforePrice}\t${r.afterPrice}\t${r.refPrice}\t${r.reason}`);
            });
        } else {
            out.push("近5年無減資紀錄");
        }
        out.push("ℹ️ 註：本端點僅收錄需停牌換發之現金/彌補虧損減資；不需停牌之庫藏股註銷減資不會列示於此（請併同核對資產負債表普通股期末股數變動）。");


        // 6. 近 3 個月重大訊息與資本日程 (BN-DATA-04)
        out.push("");
        out.push("[MOPS 近3個月重大訊息與資本日程]");
        const me = fmData.majorEvents;
        if (me && me.mopsTimedOutAll) {
            out.push("(MOPS 重訊端點逾時，本次略過)");
        } else if (me && Array.isArray(me.events) && me.events.length > 0) {
            me.events.forEach(ev => {
                const prefix = ev.isAlert ? "⚠️ " : "";
                const timePart = ev.time ? ` ${ev.time}` : "";
                out.push(`${prefix}${ev.date}${timePart}\t${ev.subject}`);
            });
        } else {
            out.push("近3個月無重大訊息或裁罰紀錄");
        }


        if (fmData.hasRecentShareChange) {
            out.push("");
            out.push("ℹ️ 提示：近 1 年內曾發生增資、減資或股票股利配發，比較各期 EPS 時請留意流通在外股數變動對稀釋與口徑之影響。");
        }


        // 契約 F：結尾識別確認行
        out.push("");
        out.push(resolvedName
            ? `【${stockId} ${resolvedName} | 以上為全數據結尾】`
            : `【${stockId} | 以上為 FinMind MOPS 全數據結尾】`);


        return out;
    }


    function applyFinancialRatioMaskToLines(lines) {
        if (!Array.isArray(lines)) return lines;
        return lines.map(line => {
            if (typeof line !== 'string' || !line.includes('\t')) return line;
            const cols = line.split('\t');
            if (cols[0] && (cols[0].includes('流動比率') || cols[0].includes('速動比率'))) {
                for (let i = 1; i < cols.length; i++) {
                    cols[i] = "- (金融業不適用)";
                }
                return cols.join('\t');
            }
            return line;
        });
    }


    function extractListingYearsFromProfileLines(lines) {
        if (!Array.isArray(lines)) return null;
        const line = lines.find(l => typeof l === 'string' && l.startsWith('掛牌年數\t'));
        if (!line) return null;
        const val = line.split('\t')[1]?.trim() || "";
        return (val && val !== '-') ? val : null;
    }


    // --- 模組化註冊表 (Module Registry) ---
    const MODULE_REGISTRY = {
        finmind_supp: {
            label: "FinMind 財報補件",
            urlSuffix: null,
            requiresExpand: false,
            delay: 0,
            isBackgroundApi: true,
            domParserFn: null
        },
        watchlist: { label: "自選股", urlSuffix: null, requiresExpand: true, delay: 600, domParserFn: (doc, limit) => {
            let res = [];
            const groupName = doc.querySelector('nav.groupTabs__nav button[class*="active"] .groupTabs__name')?.innerText.trim()
                || doc.querySelector('.selectBar__desc')?.innerText.trim()
                || "自選股名單";
            const timeBox = doc.querySelector('.selectBar__lastUpdateTime');
            let timeText = (timeBox && timeBox.querySelectorAll('span').length >= 3)
                ? `${timeBox.querySelectorAll('span')[0].innerText} ${timeBox.querySelectorAll('span')[2].innerText}`
                : "時間未知";


            res.push(`【${groupName} | ${timeText}】`);
            res.push("個股名稱\t股價(元)\t漲跌(元)\t漲跌幅(%)\t成交張數\t本益比(倍)");


            const rows = doc.querySelectorAll('tr.watchlistTable__row, tbody .watchlistTable__row, .table__body .table__row');
            let validCount = 0;
            rows.forEach(row => {
                if (row.style.display === 'none' || row.classList.contains('table__row--disable')) return;


                const nameEl = row.querySelector('.stockTitle__name, .stockTitle, td:nth-child(1)');
                const idEl = row.querySelector('.stockTitle__id');
                let stockTitle = nameEl ? nameEl.innerText.replace(/\n/g, ' ').trim() : "";
                if (idEl && !stockTitle.includes(idEl.innerText.trim())) {
                    stockTitle += ` (${idEl.innerText.trim()})`;
                }


                const priceEl = row.querySelector('.textQuote__value, td.watchlistTable__quote, td:nth-child(2)');
                const price = priceEl ? priceEl.innerText.trim() : "-";


                let diffPrice = "-", diffRate = "-";
                const quotePriceEl = row.querySelector('.watchlistTable__quotePrice');
                const quoteRateEl = row.querySelector('.watchlistTable__quoteRate');
                if (quotePriceEl && quoteRateEl) {
                    diffPrice = quotePriceEl.innerText.trim();
                    diffRate = quoteRateEl.innerText.trim();
                } else {
                    const combinedQuote = row.querySelector('td.watchlistTable__quote--up, td.watchlistTable__quote--down, td:nth-child(3)');
                    if (combinedQuote) {
                        const parts = combinedQuote.innerText.trim().split(/[\s\n\r]+/);
                        diffPrice = parts[0] || "-";
                        diffRate = parts[1] || "-";
                    }
                }


                const cols = row.querySelectorAll('td, .table__col');
                let vol = "-", pe = "-";
                if (cols.length >= 6) {
                    vol = cols[cols.length - 2]?.innerText.trim() || "-";
                    pe = cols[cols.length - 1]?.innerText.trim() || "-";
                }


                if (stockTitle && price !== "-") {
                    res.push(`${stockTitle}\t${price}\t${diffPrice}\t${diffRate}\t${vol}\t${pe}`);
                    validCount++;
                }
            });
            if (validCount === 0) return [...EMPTY_DATA_FAIL];
            return res;
        }},
        realtime: { label: "即時五檔", urlSuffix: '', requiresExpand: false, delay: 800, domParserFn: (doc, limit) => {
            const price = doc.querySelector('.stockData__price')?.innerText.trim() || "";
            const qpEl = doc.querySelector('.stockData__quotePrice');
            let quotePrice = qpEl?.innerText.trim() || "";
            const quotePercent = doc.querySelector('.stockData__quote')?.innerText.trim() || "";
            const gridRows = doc.querySelectorAll('.immediate__data .wrapper .row');
            const chartArea = doc.querySelector('.cm-askPriceChart');


            if (price === "" && gridRows.length === 0 && !chartArea) {
                return [...EMPTY_DATA_FAIL];
            }


            if (quotePrice !== "" && quotePrice !== "0" && !quotePrice.startsWith('-') && !quotePrice.startsWith('+') && (qpEl?.classList.contains('text-functional-fall') || quotePercent.includes('-'))) {
                quotePrice = "-" + quotePrice;
            }


            let out = []; out.push(getMetaHeader(doc, "即時報價"));
            out.push(`現價: ${price} | 漲跌: ${quotePrice} ${quotePercent}`); out.push("---------------------------------------");
            let grid = []; gridRows.forEach(r => { const k = r.querySelector('.row__key')?.innerText.trim() || ""; const v = r.querySelector('.row__value')?.innerText.trim() || ""; if (k) grid.push(`${k}: ${v}`); });
            for (let i = 0; i < grid.length; i += 2) out.push(`${grid[i]}\t${grid[i+1] || ""}`);
            out.push(`內盤比: ${doc.querySelector('.cm-askPriceChart__innerPercentage-inner')?.innerText.trim() || ""}\t外盤比: ${doc.querySelector('.cm-askPriceChart__innerPercentage-foreign')?.innerText.trim() || ""}`); out.push("---------------------------------------");
            if (!chartArea) out.push("【無即時五檔數據 (可能為盤後或暫停交易)】");
            else {
                out.push(`【五檔委託】 總買量: ${doc.querySelector('.cm-askPriceChart__info-buy .cm-askPriceChart__infoTotal')?.innerText.trim() || "0"}\t總賣量: ${doc.querySelector('.cm-askPriceChart__info-sell .cm-askPriceChart__infoTotal')?.innerText.trim() || "0"}\n委買量\t買價\t賣價\t委賣量`);
                const bItems = doc.querySelectorAll('.cm-askPriceChart__volume-buy .cm-askPriceChart__volumeItem'), sItems = doc.querySelectorAll('.cm-askPriceChart__volume-sell .cm-askPriceChart__volumeItem');
                for (let i = 0; i < 5; i++) {
                    const bVol = bItems[i]?.querySelector('.cm-askPriceChart__volumeCount')?.innerText.trim() || "-";
                    const bPrice = bItems[i]?.querySelector('.cm-askPriceChart__volumePrice')?.innerText.trim() || "-";
                    const sPrice = sItems[i]?.querySelector('.cm-askPriceChart__volumePrice')?.innerText.trim() || "-";
                    const sVol = sItems[i]?.querySelector('.cm-askPriceChart__volumeCount')?.innerText.trim() || "-";
                    out.push(`${bVol}\t${bPrice}\t${sPrice}\t${sVol}`);
                }
            }
            return out;
        }},
        kline: { label: "K線狙擊", urlSuffix: '?s=technical-analysis', requiresExpand: false, delay: 1000, domParserFn: (doc, limit, taskSnapshot = null) => {
            return parseKlineDataEngine(doc, limit, false, taskSnapshot);
        }},
        market_kline: { label: "大盤 K 線", urlSuffix: null, absoluteUrl: 'https://www.cmoney.tw/forum/market?s=technical-analysis', requiresExpand: false, delay: 1000, domParserFn: (doc, limit, taskSnapshot = null) => {
            return parseKlineDataEngine(doc, limit, true, taskSnapshot);
        }},
        profile: {
            label: "基本資料",
            urlSuffix: '?s=profile',
            requiresExpand: false,
            delay: 800,
            domParserFn: (doc, limit) => {
                let res = [getMetaHeader(doc, "基本資料")];
                const items = doc.querySelectorAll('.profile__item');
                let map = {};
                items.forEach(it => {
                    const titleEl = it.querySelector('.profile__itemTitle');
                    if (titleEl) {
                        const key = (titleEl.innerText || "").replace(/[\u00A0\t\r\n ]+/g, '').trim();
                        const contentEl = it.querySelector('.profile__itemContent');
                        const rawVal = contentEl
                            ? (contentEl.innerText || "")
                            : (it.innerText || "").replace(titleEl.innerText || "", '');
                        const val = rawVal.replace(/[\r\n\t\u00A0]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
                        if (key) map[key] = val;
                    }
                });


                const isETF = !!map['基金名稱'];
                const etfScale = map['資產規模(億)'] || map['規模(億)'] || map['資產規模'] || "-";
                const coreKeys = isETF
                    ? ['基金名稱', '發行公司', '類型', '成立日期', '資產規模(億)', '追蹤指數', '配息頻率', '追蹤方式']
                    : ['上市日期', '上櫃日期', '掛牌年數', '上市上櫃', '成立日期', '產業', '細產業別', '資本額(億)', '股本(億)', '經營項目'];
                const hasCoreValue = coreKeys.some(k => map[k] && map[k] !== '-') || (isETF && etfScale !== "-");
                if (items.length === 0 || !hasCoreValue) {
                    return [...EMPTY_DATA_FAIL];
                }


                if (isETF) {
                    res.push(`基金名稱\t${map['基金名稱'] || "-"}`);
                    res.push(`發行公司\t${map['發行公司'] || "-"}`);
                    res.push(`類型\t${map['類型'] || "-"}`);
                    res.push(`成立日期\t${map['成立日期'] || "-"}`);
                    res.push(`資產規模(億)\t${etfScale}`);
                    res.push(`追蹤指數\t${map['追蹤指數'] || "-"}`);
                    res.push(`配息頻率\t${map['配息頻率'] || "-"}`);
                    res.push(`追蹤方式\t${map['追蹤方式'] || "-"}`);
                } else {
                    res.push(`上市日期\t${map['上市日期'] || map['上櫃日期'] || "-"}`);
                    res.push(`掛牌年數\t${map['掛牌年數'] || "-"}`);
                    res.push(`市場類別\t${map['上市上櫃'] || "-"}`);
                    res.push(`成立日期\t${map['成立日期'] || "-"}`);
                    res.push(`產業類別\t${map['產業'] || "-"}`);
                    res.push(`細產業別\t${map['細產業別'] || "-"}`);
                    res.push(`資本額(億)\t${map['資本額(億)'] || "-"}`);
                    res.push(`股本(億)\t${map['股本(億)'] || "-"}`);
                    res.push(`經營項目\t${map['經營項目'] || "-"}`);


                    const capVal = parseCmNumericCell(map['資本額(億)']);
                    const shareVal = parseCmNumericCell(map['股本(億)']);
                    if (capVal !== null && shareVal !== null && capVal > 0 && shareVal > 0) {
                        if (Math.abs(capVal - shareVal) / Math.max(capVal, shareVal) > 0.10) {
                            res.push("※ 提示：資本額與股本差異逾 10%，可能因增減資公告與實收資本額登記存在時間差，請併同核對減資或股本變動紀錄。");
                        }
                    }
                }
                return res;
            }
        },
        'institutional-target': {
            label: "法人目標",
            urlSuffix: '?s=institutional-target',
            requiresExpand: false,
            delay: 1000,
            domParserFn: (doc, limit) => {
                const stockName = doc.querySelector('.stockData__name')?.innerText.trim() || "未知名稱";
                const stockId = doc.querySelector('.stockData__id')?.innerText.trim() || "";


                const bodyText = doc.body.innerText || "";
                const explicitTimeEl = doc.querySelector('.institutionalTarget__updateTime, .reportSummary__time, .institutionalTarget__header .time');
                let updateTime = explicitTimeEl ? explicitTimeEl.innerText.trim() : "";
                if (!updateTime) {
                    const reportDateMatch = bodyText.match(/更新時間[^\S\r\n]*(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2})/);
                    updateTime = reportDateMatch ? reportDateMatch[1] : (doc.querySelector('.stockData__update span')?.innerText.trim() || "-");
                }


                const hasTargetKeyword = bodyText.includes('法人目標') || bodyText.includes('法人共識');
                const targetTable = doc.querySelector('.institutionalTarget__targetTable');
                const summaryTable = doc.querySelector('.institutionalTarget__reportSummaryTable, [class*="reportSummaryTable"], .institutionalTarget table') ||
                                     Array.from(doc.querySelectorAll('.stockPanel__view table')).find(tbl => !tbl.classList.contains('institutionalTarget__targetTable'));


                if (!hasTargetKeyword && !targetTable && !summaryTable) {
                    return [
                        `【${stockName} (${stockId}) | 法人目標價 | -】`,
                        "(該標的尚無法人券商目標價報告或覆蓋)"
                    ];
                }


                let summaryContent = "";
                let brokers = "-";
                let returnPotential = "-";
                let epsEstimate = "-";


                if (summaryTable) {
                    const rows = summaryTable.querySelectorAll('tr, .row');
                    rows.forEach(r => {
                        const cells = r.querySelectorAll('th, td, .col, .cell');
                        if (cells.length >= 2) {
                            const keyEl = cells[0].cloneNode(true);
                            keyEl.querySelectorAll('.badge, .tag, svg, i, button, span.icon').forEach(el => el.remove());
                            const keyText = keyEl.innerText.replace(/[\n\r\t\u00A0 ]+/g, '').trim();


                            const valEl = cells[1].cloneNode(true);
                            valEl.querySelectorAll('.badge, .tag, svg, i, button, span.icon').forEach(el => el.remove());


                            if (keyText.includes("總評")) {
                                let rawHtml = valEl.innerHTML || "";
                                rawHtml = rawHtml.replace(/<\/(p|div)>/gi, '\n\n')
                                                 .replace(/<br[^\S\r\n]*[\/]?>/gi, '\n')
                                                 .replace(/<[^>]+>/g, '');
                                // DOM-01: 剝除標籤後執行安全 HTML 實體解碼鏈（&amp; 置末）
                                rawHtml = rawHtml.replace(/&nbsp;/g, ' ')
                                                 .replace(/&quot;/g, '"')
                                                 .replace(/&lt;/g, '<')
                                                 .replace(/&gt;/g, '>')
                                                 .replace(/&#39;/g, "'")
                                                 .replace(/&amp;/g, '&');
                                let cleaned = rawHtml.replace(/(?:※|注意|免責聲明|本資料僅供參考)[^\n\r]*/g, '')
                                                     .replace(/[^\S\r\n]+/g, ' ')
                                                     .replace(/\n{3,}/g, '\n\n')
                                                     .trim();
                                summaryContent = cleaned;
                            } else if (keyText.includes("法人") && !keyText.includes("目標價")) {
                                brokers = valEl.innerText.replace(/[\n\r]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
                            } else if (keyText.includes("潛在報酬")) {
                                returnPotential = valEl.innerText.replace(/[\n\r]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
                            } else if (keyText.includes("預估EPS") || keyText.includes("每股盈餘")) {
                                epsEstimate = valEl.innerText.replace(/[\n\r]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
                            }
                        }
                    });
                }


                if (brokers === "-") {
                    const bMatch = bodyText.match(/(?:覆蓋法人|納入機構|研究機構)[：: \t\u00A0]*([^\n\r]+)/i);
                    if (bMatch) brokers = bMatch[1].replace(/[^\S\r\n]+/g, ' ').trim();
                }
                if (returnPotential === "-") {
                    const rMatch = bodyText.match(/(?:潛在報酬|報酬空間)[：: \t\u00A0]*([^\n\r]+)/i);
                    if (rMatch) returnPotential = rMatch[1].replace(/[^\S\r\n]+/g, ' ').trim();
                }
                if (epsEstimate === "-") {
                    const eMatch = bodyText.match(/(?:預估[^\S\r\n]*EPS|每股盈餘預估)[：: \t\u00A0]*([^\n\r]+)/i);
                    if (eMatch) epsEstimate = eMatch[1].replace(/[^\S\r\n]+/g, ' ').trim();
                }


                if (summaryContent === "" && brokers === "-" && returnPotential === "-" && !targetTable) {
                    return [
                        `【${stockName} (${stockId}) | 法人目標價 | -】`,
                        "(該標的尚無法人券商目標價報告或覆蓋)"
                    ];
                }


                // HF-395-01: 消除預設 "看多" 誤判，未命中維持 "-"
                let consensusMain = "-";
                const cMainMatch = bodyText.match(/(?:法人共識|整體共識)[^\S\r\n]*[：:]?[^\S\r\n]*(看多|偏多|多頭|中立|中性|看空|偏空|空頭)/i);
                if (cMainMatch) {
                    consensusMain = cMainMatch[1];
                }


                let consensusRatio = "";
                const cRatioMatch = bodyText.match(/(?:看多|中立|看空)[^\S\r\n]*\d+(?:\.\d+)?%[^\S\r\n]*｜[^\n\r]+/);
                if (cRatioMatch) {
                    consensusRatio = cRatioMatch[0].replace(/[^\S\r\n]+/g, ' ').trim();
                }
                const consensusStr = (consensusMain !== "-" && consensusRatio !== "")
                    ? `${consensusMain} (${consensusRatio})`
                    : (consensusMain !== "-"
                        ? consensusMain
                        : (consensusRatio !== "" ? consensusRatio : "-"));


                let maxTarget = "-";
                let midTarget = "-";
                let minTarget = "-";


                if (targetTable) {
                    const tText = targetTable.innerText || "";


                    const maxMatch = tText.match(/最高目標價[\s\n\r]*([0-9.,]+)(?:[\s\n\r]*(\([+-]?[0-9.]+%\)|[+-]?[0-9.]+%))?/);
                    if (maxMatch) {
                        maxTarget = maxMatch[2] ? `${maxMatch[1]} (${maxMatch[2].replace(/[()]/g, '')})` : maxMatch[1];
                    }


                    const midMatch = tText.match(/中位目標價[\s\n\r]*([0-9.,]+)(?:[\s\n\r]*(\([+-]?[0-9.]+%\)|[+-]?[0-9.]+%))?/);
                    if (midMatch) {
                        midTarget = midMatch[2] ? `${midMatch[1]} (${midMatch[2].replace(/[()]/g, '')})` : midMatch[1];
                    }


                    const minMatch = tText.match(/最低目標價[\s\n\r]*([0-9.,]+)(?:[\s\n\r]*(\([+-]?[0-9.]+%\)|[+-]?[0-9.]+%))?/);
                    if (minMatch) {
                        minTarget = minMatch[2] ? `${midMatch ? minMatch[1] : minMatch[1]} (${minMatch[2].replace(/[()]/g, '')})` : minMatch[1];
                    }
                }


                // HF-395-02: 有表無效空骨架守衛 (targetTable 存在但所有數值與摘要皆空時回傳抓取失敗)
                if (targetTable && maxTarget === "-" && midTarget === "-" && minTarget === "-" && summaryContent === "" && brokers === "-" && returnPotential === "-" && epsEstimate === "-") {
                    return [...EMPTY_DATA_FAIL];
                }


                let out = [];
                out.push(`【${stockName} (${stockId}) | 法人目標價 | ${updateTime}】`);
                out.push(`法人共識: ${consensusStr}`);
                out.push("---------------------------------------");
                out.push(`最高目標價: ${maxTarget}`);
                out.push(`中位目標價: ${midTarget}`);
                out.push(`最低目標價: ${minTarget}`);
                out.push("---------------------------------------");
                out.push(`潛在報酬: ${returnPotential}`);
                out.push(`預估EPS: ${epsEstimate}`);
                out.push(`覆蓋法人: ${brokers}`);


                if (summaryContent) {
                    out.push("---------------------------------------");
                    out.push("【法人總評】");
                    out.push(summaryContent);
                }


                return out;
            }
        },
        constituent: {
            label: "ETF 成分股",
            urlSuffix: '?s=constituent',
            requiresExpand: true,
            delay: 3000,
            domParserFn: (doc, limit) => {
                let res = [getMetaHeader(doc, "成分股權重明細")];
                let hasAnyData = false;


                const industryRows = doc.querySelectorAll('.table-industry tbody tr, .industryDistribution__wrapper--table table tbody tr');
                if (industryRows.length > 0) {
                    let added = false;
                    industryRows.forEach(row => {
                        const indName = row.querySelector('.table__industry, td:nth-child(2)')?.innerText.replace(/[^\S\r\n]+/g, ' ').trim() || "";
                        if (indName) {
                            if (!added) { res.push("\n[產業分布]\n排名\t產業\t佔比"); added = true; }
                            const rank = row.querySelector('.table__rank, td:nth-child(1)')?.innerText.trim() || "";
                            const pct = row.querySelector('.table__percentage, td:nth-child(3)')?.innerText.trim() || "";
                            res.push(`${rank}\t${indName}\t${pct}`);
                            hasAnyData = true;
                        }
                    });
                }


                const assetSection = doc.querySelector('.assetDistribution, [class*="assetDistribution"]');
                if (assetSection) {
                    let assetRows = [];
                    assetSection.querySelectorAll('.assetDistribution__item, [class*="assetItem"]').forEach(item => {
                        const type = item.querySelector('.assetDistribution__text--assetType, [class*="assetType"]')?.innerText.trim() || "";
                        const weight = item.querySelector('.assetDistribution__text--assetWeight, [class*="assetWeight"]')?.innerText.trim() || "";
                        if (type) assetRows.push(`${type}\t${weight}`);
                    });
                    if (assetRows.length > 0) {
                        res.push("\n[資產配置]\n資產種類\t權重");
                        res.push(...assetRows);
                        hasAnyData = true;
                    }
                }


                const holdingTable = doc.querySelector('.stockHolding__wrapper--table table, table.table-stockHolding');
                if (holdingTable) {
                    const theads = Array.from(holdingTable.querySelectorAll('thead th, thead td')).map(th => th.innerText.replace(/[\n\r\t]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim()).filter(Boolean);
                    const headerStr = theads.length >= 4
                        ? theads.slice(0, 4).join('\t')
                        : "標的\t持股規模 (市值) 與前日變動 (張數)\t權重 與前日變動\t季權重增減";


                    let spotHoldings = [];
                    let derivativeHoldings = [];


                    Array.from(holdingTable.querySelectorAll('tbody tr')).forEach(row => {
                        const cols = Array.from(row.querySelectorAll('td, th'));
                        if (cols.length >= 3) {
                            const nameNode = cols[0].cloneNode(true);
                            nameNode.querySelectorAll('.badge, .tag, [class*="tag"], [class*="badge"], [class*="status"], i, svg').forEach(el => el.remove());
                            const attrTitle = cols[0].querySelector('a, span, div')?.getAttribute('title') || cols[0].getAttribute('title') || cols[0].getAttribute('data-name');
                            let hName = attrTitle ? attrTitle.trim() : nameNode.innerText.replace(/[\n\r\t]+/g, ' ').trim();
                            hName = hName.replace(/[^\S\r\n]+/g, ' ');


                            const hScale = cols[1] ? cols[1].innerText.replace(/[\n\r\t]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim() : "-";
                            const hWeight = cols[2] ? cols[2].innerText.replace(/[\n\r\t]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim() : "-";
                            const hChange = cols[3] ? cols[3].innerText.replace(/[\n\r\t]+/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim() : "-";


                            const weightMatch = hWeight.match(/^(\d+(\.\d+)?)/);
                            const weightVal = weightMatch ? parseFloat(weightMatch[1]) : 0;


                            if (hName) {
                                const isDerivative = /(?:期貨|指數期|ETF期|FUT|NOTE|BOND[^\S\r\n]*\(CBT\)|TREASURY[^\S\r\n]*FUT|SWAP|SGX|E-MINI|MINI-SP|小.*指數)/i.test(hName);
                                const itemObj = { hName, hScale, hWeight, hChange, weightVal };


                                if (isDerivative) {
                                    derivativeHoldings.push(itemObj);
                                } else {
                                    spotHoldings.push(itemObj);
                                }
                            }
                        }
                    });


                    if (spotHoldings.length > 0) {
                        spotHoldings.sort((a, b) => b.weightVal - a.weightVal);
                        res.push(`\n[持股明細 (Top ${limit})]\n${headerStr}`);
                        spotHoldings.slice(0, limit).forEach(item => {
                            res.push(`${item.hName}\t${item.hScale}\t${item.hWeight}\t${item.hChange}`);
                        });
                        hasAnyData = true;
                    }


                    if (derivativeHoldings.length > 0) {
                        res.push(`\n[衍生品/避險部位]\n${headerStr}`);
                        derivativeHoldings.forEach(item => {
                            res.push(`${item.hName}\t${item.hScale}\t${item.hWeight}\t${item.hChange}`);
                        });
                        hasAnyData = true;
                    }
                }
                if (!hasAnyData) return [...EMPTY_DATA_FAIL];
                return res;
            }
        },
        dividend: {
            label: "股利政策",
            urlSuffix: '?s=dividend',
            requiresExpand: true,
            delay: 1500,
            domParserFn: (doc, limit) => {
                let res = [getMetaHeader(doc, "股利政策")];
                const descEl = doc.querySelector('.dividend__text--infoDesc');
                const targetTable = doc.querySelector('.dividend__wrapper--table table, .stockPanel__view table');
                if (!targetTable) return [...EMPTY_DATA_FAIL];


                const { headers, rows, subRows } = flattenTableGrid(targetTable);
                const iDate = headers.findIndex(h => h.includes('除息日'));
                const iCash = headers.findIndex(h => h.replace(/-/g, '').includes('現金股利'));
                const iStk = headers.findIndex(h => h.replace(/-/g, '').includes('股票股利'));
                const iExStk = headers.findIndex(h => h.includes('除權日'));


                const kept = [];
                rows.forEach((cells, idx) => {
                    const isSub = subRows.has(idx);
                    // 8th OBS-A: 前置存在性守衛 (iCash >= 0 || iStk >= 0)
                    const isEmptyPlaceholder = isSub
                        && (iDate >= 0 && cells[iDate] === '-')
                        && (iCash >= 0 || iStk >= 0)
                        && (iCash < 0 || parseFloat(cells[iCash]) === 0)
                        && (iStk < 0 || parseFloat(cells[iStk]) === 0)
                        && (iExStk < 0 || cells[iExStk] === '-');
                    if (!isEmptyPlaceholder) {
                        kept.push({ cells, isSub });
                    }
                });


                if (kept.length === 0) return [...EMPTY_DATA_FAIL];


                if (descEl) {
                    res.push(`${descEl.innerText.trim()} (共${kept.length}筆數據)`);
                }
                if (headers.length > 0) {
                    res.push(headers.join('\t'));
                }


                let end = Math.min(limit, kept.length);
                while (end > 0 && end < kept.length && kept[end].isSub) {
                    end++;
                }
                kept.slice(0, end).forEach(item => {
                    res.push(item.cells.join('\t'));
                });
                return res;
            }
        },
        eps: { label: "歷年 EPS", urlSuffix: '?s=eps', requiresExpand: true, delay: 800, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "歷年 EPS")];
            const targetTable = doc.querySelector('table.eps__table, .eps__table table, .stockPanel__view table');
            if (!targetTable) return [...EMPTY_DATA_FAIL];
            const { headers, rows } = flattenTableGrid(targetTable);
            const validRows = rows.slice(0, limit).filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            if (headers.length > 0) res.push(headers.join('\t'));
            else res.push("年度/季別\t每股盈餘(EPS)\t季增率\t年增率");
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        revenue: { label: "月營收", urlSuffix: '?s=revenue', requiresExpand: true, delay: 800, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "營收數據")];
            const targetTable = doc.querySelector('table.revenue__table, .revenue__table table, .stockPanel__view table');
            if (!targetTable) return [...EMPTY_DATA_FAIL];
            const { headers, rows } = flattenTableGrid(targetTable);
            const validRows = rows.slice(0, limit).filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            if (headers.length > 0) res.push(headers.join('\t'));
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        'income-statement': {
            label: "損益表",
            urlSuffix: '?s=income-statement',
            requiresExpand: true,
            delay: 800,
            domParserFn: (doc, limit) => {
                let res = [getMetaHeader(doc, "損益表(季表) | 單位: 仟元")];
                const targetTable = doc.querySelector('.stockPanel__view table, .incomeStatement__table table');
                if (!targetTable) return [...EMPTY_DATA_FAIL];


                const theadCols = Array.from(targetTable.querySelectorAll('thead th, thead td')).map(th => th.innerText.replace(/[\n\r\t]+/g, ' ').trim());


                let dateIdx = theadCols.findIndex(t => t.includes("日期") || t.includes("季度") || t.includes("年度"));
                if (dateIdx === -1) dateIdx = 0;


                const getColIdx = (keywords) => theadCols.findIndex(t => keywords.some(k => t.includes(k)));
                const idxRev = getColIdx(["營業收入", "營收"]);
                const idxGross = getColIdx(["營業毛利", "毛利"]);
                const idxExp = getColIdx(["營業費用", "費用"]);
                const idxOpInc = getColIdx(["營業利益", "營業淨利"]);
                const idxPreTax = getColIdx(["稅前淨利", "稅前盈餘", "稅前利益"]);
                const idxNetInc = getColIdx(["稅後淨利", "本期淨利", "稅後盈餘"]);


                const rows = Array.from(targetTable.querySelectorAll('tbody tr'));
                const validLines = [];
                rows.slice(0, limit).forEach(r => {
                    const cells = Array.from(r.querySelectorAll('td, th')).map(c => c.innerText.replace(/[\n\r\t]+/g, ' ').trim());
                    if (cells.length >= 2) {
                        const dateStr = cells[dateIdx] || "-";
                        const cRev = idxRev !== -1 && cells[idxRev] !== undefined ? cells[idxRev] : "-";
                        const cGross = idxGross !== -1 && cells[idxGross] !== undefined ? cells[idxGross] : "-";
                        const cExp = idxExp !== -1 && cells[idxExp] !== undefined ? cells[idxExp] : "-";
                        const cOpInc = idxOpInc !== -1 && cells[idxOpInc] !== undefined ? cells[idxOpInc] : "-";
                        const cPreTax = idxPreTax !== -1 && cells[idxPreTax] !== undefined ? cells[idxPreTax] : "-";
                        const cNetInc = idxNetInc !== -1 && cells[idxNetInc] !== undefined ? cells[idxNetInc] : "-";


                        validLines.push(`${dateStr}\t${cRev}\t${cGross}\t${cExp}\t${cOpInc}\t${cPreTax}\t${cNetInc}`);
                    }
                });
                if (validLines.length === 0) return [...EMPTY_DATA_FAIL];
                res.push("日期\t營業收入\t營業毛利\t營業費用\t營業利益\t稅前淨利\t稅後淨利");
                res.push(...validLines);
                return res;
            }
        },
        'balance-sheet': {
            label: "資產負債",
            urlSuffix: '?s=balance-sheet',
            requiresExpand: false,
            delay: 1000,
            domParserFn: async (doc, limit) => {
                // BN-BS-DEBT: 擴充為 13 欄 TSV (新增有息負債 4 項)
                let res = [getMetaHeader(doc, "資產負債表(季表) | 單位: 仟元")];
                res.push("日期\t現金及約當現金\t應收帳款及票據\t存貨\t流動資產\t固定資產\t總資產\t短期借款\t應付短期票券\t一年內到期長期負債\t長期負債\t總負債\t股東權益總額");


                const radioGroup = doc.querySelector('.balanceSheet__nav .cm-radioGroup__wrapper');
                const items = radioGroup ? Array.from(radioGroup.querySelectorAll('label, div, span, button')) : [];


                const getTableSnapshot = () => {
                    // 🛡️ 收斂至父容器，杜絕裸露全域 table 誤抓 (FIX-04)
                    const tbl = doc.querySelector('.balanceSheet__table table, .stockPanel__view table');
                    if (!tbl) return { headers: [], rows: [] };
                    // BN-FIX-04: 取最後一列 thead tr（無則取 th），移除 .filter(Boolean) 保留空字串與 td 索引 1 對 1 對齊
                    const theadTrs = tbl.querySelectorAll('thead tr');
                    const headerCells = theadTrs.length > 0
                        ? theadTrs[theadTrs.length - 1].querySelectorAll('th, td')
                        : tbl.querySelectorAll('th');
                    const headers = Array.from(headerCells).map(c => c.innerText.replace(/[\n\r\t]+/g, ' ').trim());
                    // 8th OBS-P3-03: 顯式正整數檢查
                    const safeLimit = (Number.isInteger(limit) && limit > 0) ? limit : 8;
                    const rows = Array.from(tbl.querySelectorAll('tbody tr')).slice(0, safeLimit).map(r => {
                        return Array.from(r.querySelectorAll('td')).map(c => c.innerText.replace(/[\n\r\t]+/g, ' ').trim());
                    });
                    return { headers, rows };
                };


                const clickTab = async (name) => {
                    const target = items.find(el => el.innerText?.trim() === name);
                    if (target) {
                        target.click();
                        await new Promise(r => setTimeout(r, 600));
                    }
                };


                await clickTab('資產');
                const assetData = getTableSnapshot();


                await clickTab('負債');
                const debtData = getTableSnapshot();


                await clickTab('股東權益');
                const equityData = getTableSnapshot();


                await clickTab('資產');


                const mergedMap = new Map();


                const aHeaders = assetData.headers;
                const aDateIdx = aHeaders.findIndex(t => t.includes("日期") || t.includes("季度") || t.includes("年度"));
                const aCashIdx = aHeaders.findIndex(t => t.includes("現金"));
                const aRecIdx = aHeaders.findIndex(t => t.includes("應收"));
                const aInvIdx = aHeaders.findIndex(t => t.includes("存貨"));


                let aCurIdx = aHeaders.findIndex(t => t === "流動資產");
                if (aCurIdx === -1) aCurIdx = aHeaders.findIndex(t => t.includes("流動資產") && !t.includes("其他"));


                const aFixIdx = aHeaders.findIndex(t => t.includes("固定資產") || t.includes("不動產"));
                const aTotalIdx = aHeaders.findIndex(t => t.includes("總資產") || t.includes("資產總計"));


                assetData.rows.forEach(r => {
                    const date = r[aDateIdx !== -1 ? aDateIdx : 0];
                    if (date) {
                        mergedMap.set(date, {
                            date,
                            cash: (aCashIdx !== -1 && r[aCashIdx]) ? r[aCashIdx] : "-",
                            rec: (aRecIdx !== -1 && r[aRecIdx]) ? r[aRecIdx] : "-",
                            inv: (aInvIdx !== -1 && r[aInvIdx]) ? r[aInvIdx] : "-",
                            curAsset: (aCurIdx !== -1 && r[aCurIdx]) ? r[aCurIdx] : "-",
                            fixAsset: (aFixIdx !== -1 && r[aFixIdx]) ? r[aFixIdx] : "-",
                            totalAsset: (aTotalIdx !== -1 && r[aTotalIdx]) ? r[aTotalIdx] : "-",
                            shortBorrow: "-",
                            shortNotes: "-",
                            oneYearLongDebt: "-",
                            longDebt: "-",
                            totalDebt: "-",
                            equity: "-"
                        });
                    }
                });


                if (mergedMap.size === 0) return [...EMPTY_DATA_FAIL];


                // HF-394-05: 負債與股東權益日期欄比對補齊 || t.includes("年度")
                const dHeaders = debtData.headers;
                const dDateIdx = dHeaders.findIndex(t => t.includes("日期") || t.includes("季度") || t.includes("年度"));
                const dShortIdx = dHeaders.findIndex(t => t.includes("短期借款"));
                const dNotesIdx = dHeaders.findIndex(t => t.includes("短期票券") || t.includes("商業本票"));
                const dOneYearIdx = dHeaders.findIndex(t => t.includes("一年內到期"));
                let dLongIdx = dHeaders.findIndex(t => t === "長期負債");
                if (dLongIdx === -1) dLongIdx = dHeaders.findIndex(t => t.includes("長期負債") && !t.includes("一年內"));
                const dTotalIdx = dHeaders.findIndex(t => t.includes("總負債") || t.includes("負債總計"));
                debtData.rows.forEach(r => {
                    const date = r[dDateIdx !== -1 ? dDateIdx : 0];
                    if (mergedMap.has(date)) {
                        const entry = mergedMap.get(date);
                        entry.shortBorrow = (dShortIdx !== -1 && r[dShortIdx]) ? r[dShortIdx] : "-";
                        entry.shortNotes = (dNotesIdx !== -1 && r[dNotesIdx]) ? r[dNotesIdx] : "-";
                        entry.oneYearLongDebt = (dOneYearIdx !== -1 && r[dOneYearIdx]) ? r[dOneYearIdx] : "-";
                        entry.longDebt = (dLongIdx !== -1 && r[dLongIdx]) ? r[dLongIdx] : "-";
                        entry.totalDebt = (dTotalIdx !== -1 && r[dTotalIdx]) ? r[dTotalIdx] : "-";
                    }
                });


                const eHeaders = equityData.headers;
                const eDateIdx = eHeaders.findIndex(t => t.includes("日期") || t.includes("季度") || t.includes("年度"));
                const eTotalIdx = eHeaders.findIndex(t => t.includes("股東權益") || t.includes("權益總計"));
                equityData.rows.forEach(r => {
                    const date = r[eDateIdx !== -1 ? eDateIdx : 0];
                    if (mergedMap.has(date)) {
                        mergedMap.get(date).equity = (eTotalIdx !== -1 && r[eTotalIdx]) ? r[eTotalIdx] : "-";
                    }
                });


                mergedMap.forEach(v => {
                    res.push(`${v.date}\t${v.cash}\t${v.rec}\t${v.inv}\t${v.curAsset}\t${v.fixAsset}\t${v.totalAsset}\t${v.shortBorrow}\t${v.shortNotes}\t${v.oneYearLongDebt}\t${v.longDebt}\t${v.totalDebt}\t${v.equity}`);
                });


                return res;
            }
        },
        discount: { label: "折溢價", urlSuffix: '?s=discount-premium', requiresExpand: true, delay: 1000, domParserFn: (doc, limit) => {
            const validRows = Array.from(doc.querySelectorAll('.discountPremium__wrapper--table table tbody tr, .stockPanel__view table tbody tr'))
                .slice(0, limit)
                .map(r => Array.from(r.querySelectorAll('td')).map(td => td.innerText.trim()))
                .filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            let out = [getMetaHeader(doc, "折溢價紀錄"), "日期\t市價\t淨值\t折溢價\t折溢價%"];
            validRows.forEach(c => out.push(c.join('\t')));
            return out;
        }},
        'trading-fee': {
            label: "ETF 交易費用",
            urlSuffix: '?s=trading-fee',
            requiresExpand: false,
            delay: 1000,
            domParserFn: (doc, limit) => {
                let res = [getMetaHeader(doc, "ETF 交易費用與股務資訊")];
                const stockId = (window.location.pathname.match(/\/stock\/(\w+)/) || [])[1] || "";
                const stockName = doc.querySelector('.stockData__name')?.innerText || "";


                const isBondETF = stockId.toUpperCase().endsWith('B') ||
                                  stockId.toUpperCase().endsWith('D') ||
                                  /債|非投等|公債|公司債|複合收益/i.test(stockName);


                const targetSection = Array.from(doc.querySelectorAll('.stockPanel__section, .stockPanel__view section')).find(sec => {
                    const txt = sec.innerText || "";
                    return txt.includes("管理費") || txt.includes("交易費用") || txt.includes("保管費");
                });


                if (!targetSection) return [...EMPTY_DATA_FAIL];


                let rawText = targetSection.innerText || "";
                // 8th P3-05: 關鍵字索引切片演算法，徹底廢除 ([\s\S]*?) 跨行正則
                const anchors = ['管理費', '保管費', '交易手續費', '證券交易稅', '股務資訊', '保管銀行', '配息頻率'];
                const anchorPositions = anchors
                    .map(word => ({ word, idx: rawText.indexOf(word) }))
                    .filter(item => item.idx !== -1);


                const sliceByAnchor = (anchorWord) => {
                    const cur = anchorPositions.find(a => a.word === anchorWord);
                    if (!cur) return "";
                    const contentStart = cur.idx + cur.word.length;
                    let endIdx = rawText.length;
                    for (let i = 0; i < anchorPositions.length; i++) {
                        const other = anchorPositions[i];
                        if (other.idx > cur.idx && other.idx < endIdx) {
                            endIdx = other.idx;
                        }
                    }
                    return rawText.slice(contentStart, endIdx);
                };


                const cleanStr = (s) => (s || "")
                    .replace(/[\n\r]+/g, ' ')
                    .replace(/[\/]+/g, ' ')
                    .replace(/%([^\S\r\n]*)(?=(?:規模|淨資產|逾|超過|新臺幣|\d+億))/g, '%; ')
                    .replace(/;+/g, ';')
                    .replace(/[^\S\r\n]+/g, ' ')
                    .trim();


                const mgmtStr = cleanStr(sliceByAnchor('管理費'));
                const custStr = cleanStr(sliceByAnchor('保管費'));
                const feeStr = cleanStr(sliceByAnchor('交易手續費'));
                const bankStr = cleanStr(sliceByAnchor('保管銀行'));
                const freqStr = cleanStr(sliceByAnchor('配息頻率'));


                if (!mgmtStr && !custStr && !feeStr && !bankStr && !freqStr) {
                    return [...EMPTY_DATA_FAIL];
                }


                res.push(`管理費: ${mgmtStr || "詳見公開說明書"}`);
                res.push(`保管費: ${custStr || "詳見公開說明書"}`);
                res.push(`交易手續費: ${feeStr || "依券商規定 (買賣時收取)"}`);


                if (isBondETF) {
                    res.push("證券交易稅: 0% (停徵/免徵)");
                } else {
                    res.push("證券交易稅: 1‰ (賣出時由券商代扣)");
                }


                if (bankStr || freqStr) {
                    res.push("---------------------------------------");
                    if (bankStr) res.push(`保管銀行: ${bankStr}`);
                    if (freqStr) res.push(`配息頻率: ${freqStr}`);
                }
                return res;
            }
        },
        risk: { label: "ETF 風險指標", urlSuffix: '?s=risk', requiresExpand: false, delay: 800, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "ETF 風險指標")];
            const table = doc.querySelector('.risk__table table, .stockPanel__view table');
            if (!table) return [...EMPTY_DATA_FAIL];
            const validRows = Array.from(table.querySelectorAll('tbody tr')).slice(0, limit)
                .map(r => Array.from(r.querySelectorAll('td, th')).map(td => td.innerText.trim()))
                .filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            const theads = Array.from(table.querySelectorAll('thead th')).map(th => th.innerText.trim());
            if (theads.length > 0) res.push(theads.join('\t'));
            else res.push("指標\t近一個月\t近三個月\t近一年");
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        drawdown: { label: "ETF 歷史回撤", urlSuffix: '?s=drawdown', requiresExpand: false, delay: 800, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "ETF 歷史回撤")];
            const table = doc.querySelector('.drawdown__table table, .stockPanel__view table');
            if (!table) return [...EMPTY_DATA_FAIL];
            const validRows = Array.from(table.querySelectorAll('tbody tr')).slice(0, limit)
                .map(r => Array.from(r.querySelectorAll('td, th')).map(td => td.innerText.trim()))
                .filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            const theads = Array.from(table.querySelectorAll('thead th')).map(th => th.innerText.trim());
            if (theads.length > 0) res.push(theads.join('\t'));
            else res.push("日期\t市價\t回撤率%");
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        pe: { label: "PE 河流圖", urlSuffix: '?s=pe', requiresExpand: true, delay: 1000, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "本益比(PE)數據")];
            const table = doc.querySelector('.stockPanel__view table');
            if (!table) return [...EMPTY_DATA_FAIL];
            const { headers, rows } = flattenTableGrid(table);
            const validRows = rows.slice(0, limit).filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            if (headers.length > 0) res.push(headers.join('\t'));
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        pb: { label: "PB 河流圖", urlSuffix: '?s=pb', requiresExpand: true, delay: 1000, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "股價淨值比(PB)數據")];
            const table = doc.querySelector('.stockPanel__view table');
            if (!table) return [...EMPTY_DATA_FAIL];
            const { headers, rows } = flattenTableGrid(table);
            const validRows = rows.slice(0, limit).filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            if (headers.length > 0) res.push(headers.join('\t'));
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        shareholding: { label: "大戶散戶", urlSuffix: '?s=shareholding-distribution', requiresExpand: true, delay: 1000, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "大戶散戶持股增減")];
            const table = doc.querySelector('.stockPanel__view table, .shareholdingDistribution__table table');
            if (!table) return [...EMPTY_DATA_FAIL];
            const validRows = Array.from(table.querySelectorAll('tbody tr')).slice(0, limit)
                .map(r => Array.from(r.querySelectorAll('td')).map(td => td.innerText.trim()))
                .filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            const theads = Array.from(table.querySelectorAll('thead th')).map(th => th.innerText.trim());
            if (theads.length > 0) res.push(theads.join('\t'));
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        stockfindetail: { label: "三率趨勢", urlSuffix: '?s=stockfindetail', requiresExpand: true, delay: 1000, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "三率趨勢(毛利/營益/淨利)")];
            const table = doc.querySelector('.stockPanel__view table');
            if (!table) return [...EMPTY_DATA_FAIL];
            const validRows = Array.from(table.querySelectorAll('tbody tr')).slice(0, limit)
                .map(r => Array.from(r.querySelectorAll('td')).map(td => td.innerText.trim()))
                .filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            const theads = Array.from(table.querySelectorAll('thead th')).map(th => th.innerText.trim());
            if (theads.length > 0) res.push(theads.join('\t'));
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        div_comp: { label: "股利組成", urlSuffix: '?s=dividend-composition', requiresExpand: true, delay: 1000, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "ETF 股利組成")];
            const table = doc.querySelector('.dividendComposition__wrapper--table table, .stockPanel__view table');
            if (!table) return [...EMPTY_DATA_FAIL];
            const { headers, rows } = flattenTableGrid(table);
            const validRows = rows.slice(0, limit).filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            if (headers.length > 0) res.push(headers.join('\t'));
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        'revenue-source': { label: "營收組成", urlSuffix: '?s=revenue-source', requiresExpand: false, delay: 800, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "營收組成")];
            const tables = doc.querySelectorAll('.revenueSource__table table, .stockPanel__view table');
            if (tables.length === 0) return [...EMPTY_DATA_FAIL];
            let validTableCount = 0;
            let hasQ4AllDash = false;
            let hasMajorityDash = false;
            let hasQ4Inflation = false;
            const q4DeducedBlocks = [];


            const extractYearPrefix = (hdr) => {
                const m = String(hdr || "").trim().match(/^(\d{2,4})/);
                return m ? m[1] : "";
            };


            tables.forEach((tbl) => {
                const validRows = Array.from(tbl.querySelectorAll('tbody tr'))
                    .map(r => Array.from(r.querySelectorAll('td')).map(td => td.innerText.trim()))
                    .filter(c => c.length >= 2);
                if (validRows.length > 0) {
                    if (validTableCount > 0) res.push("-----------------");
                    const theads = Array.from(tbl.querySelectorAll('thead th')).map(th => th.innerText.trim());
                    if (theads.length > 0) res.push(theads.join('\t'));


                    const isPercentTable = theads.some(h => h.includes('%') || h.includes('比重') || h.includes('佔比'));
                    const q4Indices = [];
                    theads.forEach((h, idx) => {
                        if (h.includes('Q4') || h.includes('第4季')) q4Indices.push(idx);
                    });


                    q4Indices.forEach(qIdx => {
                        if (validRows.every(r => (r[qIdx] === undefined || r[qIdx].trim() === '-'))) {
                            hasQ4AllDash = true;
                        }
                    });


                    let totalDataCells = 0;
                    let dashDataCells = 0;
                    validRows.forEach(c => {
                        for (let ci = 1; ci < c.length; ci++) {
                            totalDataCells++;
                            if (c[ci].trim() === '-') dashDataCells++;
                        }
                        res.push(c.join('\t'));
                    });
                    if (totalDataCells > 0 && (dashDataCells / totalDataCells) > 0.5) {
                        hasMajorityDash = true;
                    }


                    // SCRIPT-FIX-10: 純金額表 Q4 異常膨脹偵測與單季自動反推 (跳過含 % / 比重 / 佔比 之比例表)
                    if (!isPercentTable && q4Indices.length > 0) {
                        const dataRowsForSum = validRows.filter(r => r[0] && !r[0].includes('合計') && !r[0].includes('總計'));
                        const sumTargets = dataRowsForSum.length > 0 ? dataRowsForSum : validRows;


                        q4Indices.forEach(qIdx => {
                            const q4Hdr = theads[qIdx] || "";
                            const yrPrefix = extractYearPrefix(q4Hdr);


                            let q4ColSum = 0;
                            let q4Count = 0;
                            sumTargets.forEach(r => {
                                const v = parseCmNumericCell(r[qIdx]);
                                if (v !== null) {
                                    q4ColSum += v;
                                    q4Count++;
                                }
                            });
                            if (q4Count === 0) return;


                            const q13Indices = [];
                            theads.forEach((h, idx) => {
                                if (idx !== qIdx && /(?:Q[1-3]|第[1-3]季)/.test(h) && (!yrPrefix || extractYearPrefix(h) === yrPrefix)) {
                                    q13Indices.push(idx);
                                }
                            });


                            const q13ColSums = [];
                            q13Indices.forEach(idx => {
                                let s = 0;
                                let cnt = 0;
                                sumTargets.forEach(r => {
                                    const v = parseCmNumericCell(r[idx]);
                                    if (v !== null) { s += v; cnt++; }
                                });
                                if (cnt > 0) q13ColSums.push(s);
                            });


                            const hasNonZeroQ13 = q13ColSums.some(s => s !== 0);
                            if (hasNonZeroQ13 && q13ColSums.length > 0) {
                                const q13AvgSum = q13ColSums.reduce((a, b) => a + b, 0) / q13ColSums.length;
                                if (q13AvgSum > 0 && q4ColSum > q13AvgSum * 2) {
                                    hasQ4Inflation = true;


                                    const fullYearIdx = theads.findIndex((h, idx) =>
                                        idx !== qIdx &&
                                        (h.includes('全年') || h.includes('合計') || h.includes('總計')) &&
                                        (!yrPrefix || extractYearPrefix(h) === yrPrefix)
                                    );
                                    if (fullYearIdx !== -1 && q13Indices.length === 3) {
                                        const deducedLines = [];
                                        sumTargets.forEach(r => {
                                            const fyVal = parseCmNumericCell(r[fullYearIdx]);
                                            const q13Vals = q13Indices.map(idx => parseCmNumericCell(r[idx]));
                                            if (fyVal !== null && q13Vals.every(v => v !== null)) {
                                                const q4Calc = fyVal - q13Vals.reduce((a, b) => a + b, 0);
                                                const q4Fmt = Number.isInteger(q4Calc)
                                                    ? q4Calc.toLocaleString('en-US')
                                                    : parseFloat(q4Calc.toFixed(2)).toLocaleString('en-US');
                                                deducedLines.push(`${r[0]}\t${q4Fmt}`);
                                            }
                                        });
                                        if (deducedLines.length > 0) {
                                            q4DeducedBlocks.push({
                                                header: `[Q4 部門單季反推 (全年 - Q1~Q3)] (${q4Hdr || 'Q4'})`,
                                                lines: deducedLines
                                            });
                                        }
                                    }
                                }
                            }
                        });
                    }
                    validTableCount++;
                }
            });
            if (validTableCount === 0) return [...EMPTY_DATA_FAIL];
            if (hasQ4Inflation) {
                res.push("⚠️ 偵測到 Q4 部門加總異常偏高（疑為全年度累計數或未沖銷內部交易，建議以全年營收扣除 Q1～Q3 反推單季）");
                q4DeducedBlocks.forEach(blk => {
                    res.push(blk.header);
                    res.push(...blk.lines);
                });
            }
            if (hasQ4AllDash) {
                res.push('ℹ️ 偵測到部分年度 Q4 為 "-"（CMoney 部門表常省略 Q4 單季，可依全年總營收扣減 Q1~Q3 反推）');
            }
            if (hasMajorityDash) {
                res.push('⚠️ 偵測到部門營收多數欄位缺漏 ("-")，請留意資料完整度');
            }
            return res;
        }},
        'cash-flow': { label: "現金流量表", urlSuffix: '?s=cash-flow', requiresExpand: true, delay: 800, domParserFn: (doc, limit) => {
            let res = [getMetaHeader(doc, "現金流量表")];
            const table = doc.querySelector('.stockPanel__view table');
            if (!table) return [...EMPTY_DATA_FAIL];
            const validRows = Array.from(table.querySelectorAll('tbody tr')).slice(0, limit)
                .map(r => Array.from(r.querySelectorAll('td')).map(td => td.innerText.trim()))
                .filter(c => c.length >= 2);
            if (validRows.length === 0) return [...EMPTY_DATA_FAIL];
            const theads = Array.from(table.querySelectorAll('thead th')).map(th => th.innerText.trim());
            if (theads.length > 0) res.push(theads.join('\t'));
            validRows.forEach(c => res.push(c.join('\t')));
            return res;
        }},
        'financial-ratio': { label: "財務比率", urlSuffix: '?s=financial-ratio', requiresExpand: true, delay: 800, domParserFn: async (doc, limit) => {
            let res = [getMetaHeader(doc, "財務比率")];
            const tables = doc.querySelectorAll('.stockPanel__view table');
            if (tables.length === 0) return [...EMPTY_DATA_FAIL];


            const codeMatch = window.location.pathname.match(/\/stock\/([A-Za-z0-9]+)(?:[\/\?#]|$)/);
            const curCode = codeMatch ? codeMatch[1].toUpperCase() : "";
            const stockName = doc.querySelector('.stockData__name')?.innerText || "";
            const profileIndustryText = Array.from(doc.querySelectorAll('.profile__item')).map(el => el.innerText || "").join(" ");
            let isFinIndustry = getCachedIsFinancialFromMarket(curCode)
                || FINANCIAL_INDUSTRY_REGEX.test(profileIndustryText)
                || FINANCIAL_INDUSTRY_REGEX.test(stockName);


            // NEW-09: 冷啟動記憶體快取尚未就緒時，主動向 TWSE/TPEx OpenAPI 請求判定金融業
            if (!isFinIndustry && curCode) {
                const meta = await fetchCompanyMarketMeta(curCode).catch(() => null);
                if (meta && (meta.isFinancialIndustry || meta.industryCode === '17')) {
                    isFinIndustry = true;
                }
            }


            let validTableCount = 0;
            tables.forEach((tbl) => {
                const validRows = Array.from(tbl.querySelectorAll('tbody tr'))
                    .map(r => Array.from(r.querySelectorAll('td')).map(td => td.innerText.trim()))
                    .filter(c => c.length >= 2);
                if (validRows.length > 0) {
                    if (validTableCount > 0) res.push("-----------------");
                    const theads = Array.from(tbl.querySelectorAll('thead th')).map(th => th.innerText.trim());
                    if (theads.length > 0) res.push(theads.join('\t'));
                    validRows.forEach(c => {
                        if (c[0] && c[0].includes("週轉率")) {
                            for (let i = 1; i < c.length; i++) {
                                c[i] = c[i].replace(/%$/, '');
                            }
                            if (!c[0].includes('(次)') && !c[0].includes('（次）')) {
                                c[0] = c[0] + '(次)';
                            }
                        }
                        if (isFinIndustry && c[0] && (c[0].includes("流動比率") || c[0].includes("速動比率"))) {
                            for (let i = 1; i < c.length; i++) {
                                c[i] = "- (金融業不適用)";
                            }
                        }
                        res.push(c.join('\t'));
                    });
                    validTableCount++;
                }
            });
            if (validTableCount === 0) return [...EMPTY_DATA_FAIL];
            return res;
        }}
    };


    function executeSinglePageScrape(moduleKey) {
        const mod = MODULE_REGISTRY[moduleKey];
        if (!mod || !mod.domParserFn) return;


        // D-01 / TC-RISK-06 / 8th OBS-C: 任何觸發路徑（含大盤首頁早退委派）前皆無條件清理殘留 singleScrapePoller
        if (singleScrapePoller) {
            clearInterval(singleScrapePoller);
            singleScrapePoller = null;
        }


        // NEW-10: 大盤首頁自動改道委派背景快抓，消滅 20 秒逾時
        if (moduleKey === 'market_kline' && location.pathname.includes('/forum/market') && !location.search.includes('technical-analysis')) {
            showToast("⏳ 大盤首頁自動改走背景快抓...");
            startQuickModuleScrape('market_kline');
            return;
        }


        const isKlineModule = (moduleKey === "kline" || moduleKey === "market_kline");


        const executeAction = () => {
            clickShowMoreAndExecute(async () => {
                let res = null;
                try {
                    res = await mod.domParserFn(document, getAutoLimit(moduleKey, null, false));
                } catch (err) {
                    console.error("Single Scrape Error:", err);
                    res = ["【抓取失敗】", `(解析異常: ${err.message})`, ""];
                }
                finishScrape(res, `✅ 單頁抓取成功：${mod.label}`);
            }, mod.delay, mod.requiresExpand);
        };


        if (isKlineModule) {
            const originalScrollY = window.scrollY;
            window.scrollTo({ top: document.body.scrollHeight / 2, behavior: 'smooth' });
            showToast("⏳ 等待 K 線資料載入中...");


            let checkCount = 0;
            singleScrapePoller = setInterval(() => {
                if (window.__cm_kline_data_cache || checkCount >= 40) {
                    clearInterval(singleScrapePoller);
                    singleScrapePoller = null;
                    window.scrollTo({ top: originalScrollY, behavior: 'smooth' });
                    executeAction();
                }
                checkCount++;
            }, 500);
        } else {
            executeAction();
        }
    }


    // NEW-11: 泛化快速單抓背景 Worker（支援 realtime / kline / market_kline）
    function startQuickModuleScrape(targetModKey) {
        if (GM_getValue("cm_batch_task")?.active || isStandaloneFinMindRunning || isQuickKlineRunning) {
            showToast("⚠️ 已有批次或快捷單抓任務進行中", "error");
            return;
        }


        const mod = MODULE_REGISTRY[targetModKey];
        if (!mod) return;


        let stockId = "TAIEX";
        let targetUrl = mod.absoluteUrl || "";
        if (targetModKey === 'kline' || targetModKey === 'realtime') {
            const match = location.pathname.match(/\/stock\/([A-Za-z0-9]+)(?:[\/\?#]|$)/);
            if (!match) {
                const errLabel = targetModKey === 'kline' ? "個股 K 線單抓" : "即時五檔單抓";
                showToast(`⚠️ ${errLabel}僅支援個股/ETF頁面`, "error");
                return;
            }
            stockId = match[1].toUpperCase();
            targetUrl = `https://www.cmoney.tw/forum/stock/${stockId}${mod.urlSuffix}`;
        }


        if (batchMonitorTimer) {
            clearInterval(batchMonitorTimer);
            batchMonitorTimer = null;
        }
        // D-01 / TC-RISK-06: 雙重保險防禦性清理殘留單頁輪詢
        if (singleScrapePoller) {
            clearInterval(singleScrapePoller);
            singleScrapePoller = null;
        }


        const klineCfgSnapshot = {
            stock_type: document.getElementById('cfg-prof-stock-ktype')?.dataset.ktype || CONFIG.kline_type || "week",
            stock_limit: safeInt(document.getElementById('cfg-prof-stock-kdays')?.value, CONFIG.kline_days),
            market_type: document.getElementById('cfg-prof-market-ktype')?.dataset.ktype || CONFIG.kline_type || "week",
            market_limit: safeInt(document.getElementById('cfg-prof-market-kdays')?.value, CONFIG.market_kline_days)
        };
        const klineSortSnapshot = document.getElementById('cfg-kline-sort')?.value || CONFIG.kline_sort || "desc";


        const taskId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        activeBatchRunId = taskId;
        activeQuickKlineRunId = taskId;
        isQuickKlineRunning = true;


        const batchBtn = document.getElementById('cm-btn-batch-exec');
        const rtSingleBtn = document.getElementById('cm-btn-realtime-single');
        const klineSingleBtn = document.getElementById('cm-btn-kline-single');
        const marketSingleBtn = document.getElementById('cm-btn-market-kline-single');
        const sb = document.getElementById('cm-status-bar');


        const setQuickLockUi = (locked) => {
            if (batchBtn) {
                if (locked) {
                    batchBtn.disabled = true;
                    batchBtn.innerText = `⏳ 快抓 ${mod.label} 中...`;
                } else {
                    batchBtn.innerText = "⚡ 自動開頁彙整勾選資料";
                    batchBtn.disabled = !location.pathname.includes('/stock/');
                }
            }
            if (rtSingleBtn) {
                rtSingleBtn.disabled = locked;
                rtSingleBtn.innerText = (locked && targetModKey === 'realtime') ? "⏳..." : "⚡單抓";
            }
            if (klineSingleBtn) {
                klineSingleBtn.disabled = locked;
                klineSingleBtn.innerText = (locked && targetModKey === 'kline') ? "⏳..." : "⚡單抓";
            }
            if (marketSingleBtn) {
                marketSingleBtn.disabled = locked;
                marketSingleBtn.innerText = (locked && targetModKey === 'market_kline') ? "⏳..." : "⚡單抓";
            }
        };


        setQuickLockUi(true);
        if (sb) sb.innerText = `⏳ 背景快抓 ${mod.label}...`;


        GM_setValue("cm_batch_task", {
            id: taskId,
            active: true,
            startedAt: Date.now(),
            stockId: stockId,
            queue: [targetModKey],
            total: 1,
            results: {},
            kline_cfg: klineCfgSnapshot,
            kline_sort: klineSortSnapshot
        });


        window.open(targetUrl, "CMScrapeWorker");


        // FIX-05 & RISK-O2: 輪詢期對 cm_batch_task 嚴格唯讀，僅於終態(逾時中斷或完賽清空)才寫回 Storage
        let lastQueueLen = 1;
        let lastProgressAt = Date.now();


        batchMonitorTimer = setInterval(() => {
            const task = GM_getValue("cm_batch_task");


            if (!task || task.id !== taskId || activeQuickKlineRunId !== taskId) {
                isQuickKlineRunning = false;
                setQuickLockUi(false);
                clearInterval(batchMonitorTimer);
                batchMonitorTimer = null;
                return;
            }


            if (task.queue.length !== lastQueueLen) {
                lastQueueLen = task.queue.length;
                lastProgressAt = Date.now();
            }


            // 終態 1：進度停滯逾時超過 3 分鐘，中斷任務並寫回 active = false 解鎖
            if (task.active && (Date.now() - lastProgressAt > 180000)) {
                clearInterval(batchMonitorTimer);
                batchMonitorTimer = null;
                isQuickKlineRunning = false;
                setQuickLockUi(false);
                task.active = false;
                GM_setValue("cm_batch_task", task);
                showToast("⚠️ 快抓任務進度超時停滯 (3分鐘)，已自動中斷並解鎖！", "error");
                if (sb) sb.innerText = "⚠️ 任務超時中斷";
                return;
            }


            // 終態 2：Worker 完賽結算並清空 cm_batch_task
            if (!task.active || task.queue.length === 0) {
                clearInterval(batchMonitorTimer);
                batchMonitorTimer = null;
                isQuickKlineRunning = false;
                setQuickLockUi(false);


                const data = task.results ? task.results[targetModKey] : null;
                const bodyText = (data && data.length > 1)
                    ? `=== 【${mod.label}】 ===\n\n${data.join('\n')}`
                    : `=== 【${mod.label}】 ===\n\n${data?.[0] || "(無數據或抓取失敗)"}`;


                GM_setValue("cm_last_scraped_data", bodyText);
                GM_setValue("cm_last_scraped_stock_id", targetModKey === 'market_kline' ? "TAIEX" : task.stockId);


                const hasError = bodyText.includes("【抓取失敗】");
                const toastMsg = hasError
                    ? `⚠️ ${mod.label} 快抓失敗！`
                    : `✅ ${mod.label} 快抓完成已複製！`;
                writeClipboardWithFocusGuard(bodyText, toastMsg);
                if (sb) sb.innerText = hasError ? `⚠️ ${mod.label} 快抓失敗` : `✅ ${mod.label} 已複製`;


                GM_setValue("cm_batch_task", null);
                return;
            }
        }, 1000);
    }


    function startRelayBatchScrape() {
        if (GM_getValue("cm_batch_task")?.active || isStandaloneFinMindRunning || isQuickKlineRunning) {
            showToast("⚠️ 已有批次或快捷單抓任務進行中", "error");
            return;
        }


        const match = location.pathname.match(/\/stock\/([A-Za-z0-9]+)(?:[\/\?#]|$)/);
        if (!match) { showToast("⚠️ 批量抓取僅支援個股/ETF頁面發起"); return; }
        const stockId = match[1].toUpperCase();
        const stockNameSnapshot = (document.querySelector('.stockData__name')?.innerText || "").trim();


        const isStockContext = (CONFIG.current_cat_id !== 2) && (!stockId.startsWith('00'));
        const checkedValues = Array.from(document.querySelectorAll('.cm-module-cb:checked')).map(cb => cb.value);
        const cmoneyModules = checkedValues.filter(k => MODULE_REGISTRY[k] && (MODULE_REGISTRY[k].urlSuffix !== null || MODULE_REGISTRY[k].absoluteUrl));
        const finmindChecked = checkedValues.includes('finmind_supp') && isStockContext;


        // 情境 1：兩者皆無
        if (cmoneyModules.length === 0 && !finmindChecked) {
            showToast("⚠️ 未勾選任何支援批次的模組");
            return;
        }


        if (batchMonitorTimer) {
            clearInterval(batchMonitorTimer);
            batchMonitorTimer = null;
        }


        const setQuickButtonsDisabled = (disabled) => {
            const rtBtn = document.getElementById('cm-btn-realtime-single');
            const kBtn = document.getElementById('cm-btn-kline-single');
            const mBtn = document.getElementById('cm-btn-market-kline-single');
            if (rtBtn) rtBtn.disabled = disabled;
            if (kBtn) kBtn.disabled = disabled;
            if (mBtn) mBtn.disabled = disabled;
        };


        // 情境 2：Standalone FinMind 獨立背景補件 (不寫入 cm_batch_task、不開 Worker 分頁)
        if (cmoneyModules.length === 0 && finmindChecked) {
            const btn = document.getElementById('cm-btn-batch-exec');
            const sb = document.getElementById('cm-status-bar');
            const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            activeBatchRunId = runId;
            isStandaloneFinMindRunning = true;


            if (btn) {
                btn.innerText = "⏳ 背景抓取 FinMind 財報...";
                btn.disabled = true;
            }
            setQuickButtonsDisabled(true);
            if (sb) sb.innerText = "⏳ 背景抓取 FinMind API...";


            fetchAllFinMindData(stockId).then((fmRes) => {
                if (activeBatchRunId !== runId) return;
                isStandaloneFinMindRunning = false;
                if (btn) {
                    btn.innerText = "⚡ 自動開頁彙整勾選資料";
                    btn.disabled = !location.pathname.includes('/stock/');
                }
                setQuickButtonsDisabled(false);


                let bodyText = "";
                let toastMsg = "✅ FinMind 獨立財報補件已複製";
                let statusText = "✅ FinMind 獨立補件已複製";


                if (fmRes && fmRes.ok) {
                    try {
                        const standaloneVal = runStandaloneFinMindValidation(fmRes);
                        const fmLines = formatFinMindSection(stockId, fmRes, standaloneVal.lines, stockNameSnapshot);
                        bodyText = `=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n${fmLines.join('\n')}`;
                        if (standaloneVal.hasAnomalies) {
                            toastMsg = "⚠️ FinMind 單源自洽發現異常或缺漏，請留意警告！";
                            statusText = "⚠️ FinMind 單源自洽異常";
                        } else if (standaloneVal.hasWarnings) {
                            toastMsg = "✅ FinMind 獨立財報補件已複製（含品質提醒）";
                            statusText = "✅ FinMind 補件已複製(含提醒)";
                        }
                    } catch (fmFmtErr) {
                        console.warn("CM Scraper FinMind standalone format error:", fmFmtErr);
                        const fallbackValLine = "🚨 【單源自洽與品質檢驗】：格式化異常，無法完成單源檢核，請人工核查！";
                        bodyText = `=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n${fallbackValLine}\n(FinMind 資料格式化異常，本次略過雙源校驗，不影響 CMoney 主體數據)\n${buildFinMindDegradedEndLine(stockId, fmRes, stockNameSnapshot)}`;
                        toastMsg = "⚠️ FinMind 格式化異常，已輸出降級提示";
                        statusText = "⚠️ FinMind 降級完成";
                    }
                } else {
                    const errText = fmRes?.errorMsg || "(FinMind 維護中、額度已達上限或暫無回應，本次略過雙源校驗，維持人工/AI 聯網補件)";
                    const failValLine = "🚨 【單源自洽與品質檢驗】：FinMind 端點暫無回應，未能執行單源自洽檢查";
                    bodyText = `=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n${failValLine}\n${errText}\n${buildFinMindDegradedEndLine(stockId, fmRes, stockNameSnapshot)}`;
                    toastMsg = "⚠️ FinMind 暫無回應，已輸出降級提示";
                    statusText = "⚠️ FinMind 降級完成";
                }


                GM_setValue("cm_last_scraped_data", bodyText);
                GM_setValue("cm_last_scraped_stock_id", stockId);
                writeClipboardWithFocusGuard(bodyText, toastMsg);
                if (sb) sb.innerText = statusText;
            }).catch(() => {
                if (activeBatchRunId !== runId) return;
                isStandaloneFinMindRunning = false;
                if (btn) {
                    btn.innerText = "⚡ 自動開頁彙整勾選資料";
                    btn.disabled = !location.pathname.includes('/stock/');
                }
                setQuickButtonsDisabled(false);
                const failValLine = "🚨 【單源自洽與品質檢驗】：FinMind 端點暫無回應，未能執行單源自洽檢查";
                const errText = "(FinMind 維護中、額度已達上限或暫無回應，本次略過雙源校驗，維持人工/AI 聯網補件)";
                const bodyText = `=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n${failValLine}\n${errText}\n${buildFinMindDegradedEndLine(stockId, null, stockNameSnapshot)}`;
                GM_setValue("cm_last_scraped_data", bodyText);
                GM_setValue("cm_last_scraped_stock_id", stockId);
                writeClipboardWithFocusGuard(bodyText, "⚠️ FinMind 暫無回應，已輸出降級提示");
                if (sb) sb.innerText = "⚠️ FinMind 降級完成";
            });
            return;
        }


        // 情境 3 & 4：純 CMoney 或 雙引擎平行模式
        isStandaloneFinMindRunning = false;
        const btnInit = document.getElementById('cm-btn-batch-exec');
        if (btnInit) {
            btnInit.innerText = "⏳ 開啟分頁彙整中...";
            btnInit.disabled = true;
        }
        setQuickButtonsDisabled(true);


        // BN-FIX-01 & BN-UI-03: 快照當下 UI 的 kline_cfg (讀取 dataset.ktype) 與 kline_sort 透傳給 Worker
        const klineCfgSnapshot = {
            stock_type: document.getElementById('cfg-prof-stock-ktype')?.dataset.ktype || CONFIG.kline_type || "week",
            stock_limit: safeInt(document.getElementById('cfg-prof-stock-kdays')?.value, CONFIG.kline_days),
            market_type: document.getElementById('cfg-prof-market-ktype')?.dataset.ktype || CONFIG.kline_type || "week",
            market_limit: safeInt(document.getElementById('cfg-prof-market-kdays')?.value, CONFIG.market_kline_days)
        };
        const klineSortSnapshot = document.getElementById('cfg-kline-sort')?.value || CONFIG.kline_sort || "desc";


        // FIX-01 & 8th RISK-01: 注入任務指紋與 startedAt 時間戳
        const taskId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        activeBatchRunId = taskId;


        GM_setValue("cm_batch_task", {
            id: taskId,
            active: true,
            startedAt: Date.now(),
            stockId: stockId,
            queue: cmoneyModules,
            total: cmoneyModules.length,
            results: {},
            kline_cfg: klineCfgSnapshot,
            kline_sort: klineSortSnapshot
        });


        const firstMod = MODULE_REGISTRY[cmoneyModules[0]];
        const targetUrl = firstMod.absoluteUrl ? firstMod.absoluteUrl : `https://www.cmoney.tw/forum/stock/${stockId}${firstMod.urlSuffix}`;
        window.open(targetUrl, "CMScrapeWorker");


        // 妥協案 F: 主分頁閉包維護 fmState，絕不寫入 cm_batch_task
        const fmState = {
            enabled: finmindChecked,
            done: !finmindChecked,
            startedAt: Date.now(),
            data: null,
            errorMsg: null
        };


        if (finmindChecked) {
            fetchAllFinMindData(stockId).then((fmRes) => {
                if (activeBatchRunId !== taskId || fmState.done) return;
                fmState.done = true;
                if (fmRes && fmRes.ok) {
                    fmState.data = fmRes;
                } else {
                    fmState.errorMsg = fmRes?.errorMsg || "(FinMind 維護中、額度已達上限或暫無回應，本次略過雙源校驗，維持人工/AI 聯網補件)";
                }
            }).catch(() => {
                if (activeBatchRunId !== taskId || fmState.done) return;
                fmState.done = true;
                fmState.errorMsg = "(FinMind 維護中、額度已達上限或暫無回應，本次略過雙源校驗，維持人工/AI 聯網補件)";
            });
        }


        // FIX-05 & RISK-O2: 閉包區域變數紀錄進度與最後推進時間，輪詢期對 cm_batch_task 嚴格唯讀，僅於終態(逾時中斷或完賽清空)才寫回 Storage
        let lastQueueLen = cmoneyModules.length;
        let lastProgressAt = Date.now();


        batchMonitorTimer = setInterval(() => {
            const task = GM_getValue("cm_batch_task");
            const btn = document.getElementById('cm-btn-batch-exec');
            const sb = document.getElementById('cm-status-bar');


            // 判定順位 1：任務已清除或被新批次指紋取代
            if (!task || task.id !== taskId) {
                if (btn) { btn.innerText = "⚡ 自動開頁彙整勾選資料"; btn.disabled = !location.pathname.includes('/stock/'); }
                setQuickButtonsDisabled(false);
                clearInterval(batchMonitorTimer);
                batchMonitorTimer = null;
                return;
            }


            // 判定順位 2：Worker 已推進佇列，僅於記憶體更新進度紀錄
            if (task.queue.length !== lastQueueLen) {
                lastQueueLen = task.queue.length;
                lastProgressAt = Date.now();
            }


            // 判定順位 3 (終態 1)：Worker 任務進行中且停滯逾時超過 180,000ms (3分鐘)，僅此終態寫回 active = false 解鎖
            if (task.active && (Date.now() - lastProgressAt > 180000)) {
                clearInterval(batchMonitorTimer);
                batchMonitorTimer = null;
                if (btn) { btn.innerText = "⚡ 自動開頁彙整勾選資料"; btn.disabled = !location.pathname.includes('/stock/'); }
                setQuickButtonsDisabled(false);
                task.active = false;
                GM_setValue("cm_batch_task", task);
                showToast("⚠️ 批次任務進度超時停滯 (3分鐘)，已自動中斷並解鎖！", "error");
                if (sb) sb.innerText = "⚠️ 任務超時中斷";
                return;
            }


            // 判定順位 4 (終態 2)：Worker 正常完賽 (!task.active 或 task.queue.length === 0)
            if (!task.active || task.queue.length === 0) {
                if (fmState.enabled && !fmState.done) {
                    if (Date.now() - fmState.startedAt < 15000) {
                        if (btn) btn.innerText = "⏳ 等待 FinMind/MOPS 補件與校驗...";
                        if (sb) sb.innerText = "⏳ 等待 FinMind/MOPS API 回傳...";
                        return;
                    } else {
                        fmState.done = true;
                        fmState.errorMsg = "(FinMind 維護中、額度已達上限或暫無回應，本次略過雙源校驗，維持人工/AI 聯網補件)";
                    }
                }


                clearInterval(batchMonitorTimer);
                batchMonitorTimer = null;
                if (btn) { btn.innerText = "⚡ 自動開頁彙整勾選資料"; btn.disabled = !location.pathname.includes('/stock/'); }
                setQuickButtonsDisabled(false);


                // 批次金融業識別保底遮罩與基本資料掛牌年數擷取
                const profileLines = task.results ? task.results['profile'] : null;
                const profileListingYears = extractListingYearsFromProfileLines(profileLines);
                const profileText = Array.isArray(profileLines) ? profileLines.join('\n') : "";
                const isBatchFinIndustry = Boolean(
                    (fmState.data && fmState.data.ok && fmState.data.marketMeta && fmState.data.marketMeta.isFinancialIndustry) ||
                    (fmState.data && fmState.data.ok && Array.isArray(fmState.data.finStatements) && fmState.data.finStatements.some(r => r.isFinancialFormat)) ||
                    FINANCIAL_INDUSTRY_REGEX.test(profileText) ||
                    FINANCIAL_INDUSTRY_REGEX.test(stockNameSnapshot) ||
                    getCachedIsFinancialFromMarket(task.stockId)
                );


                // SCRIPT-FIX-10: 批次模式下部門營收 vs 單季合併營收交叉勾稽計算
                const revSourceRaw = task.results ? task.results['revenue-source'] : null;
                const revSourceValid = Array.isArray(revSourceRaw) && revSourceRaw.length > 1 && !revSourceRaw.join('\n').includes("【抓取失敗】");
                const incStmtRaw = task.results ? task.results['income-statement'] : null;
                const incStmtValid = Array.isArray(incStmtRaw) && incStmtRaw.length > 1 && !incStmtRaw.join('\n').includes("【抓取失敗】");
                const hasFmFin = Boolean(fmState.data && fmState.data.ok && Array.isArray(fmState.data.finStatements) && fmState.data.finStatements.length > 0);
                let shouldAppendQ4CrossCheck = false;


                if (revSourceValid && (incStmtValid || hasFmFin)) {
                    const revJoined = revSourceRaw.join('\n');
                    if (revJoined.includes("偵測到 Q4 部門加總異常偏高")) {
                        shouldAppendQ4CrossCheck = true;
                    } else if (!revJoined.includes("百萬") && !revJoined.includes("億元")) {
                        // 萃取各金額表 (排除 %/比重/佔比 與表尾附註) 之 Q4 部門加總
                        const q4DeptByQuarter = new Map();
                        const q4NoYearSums = [];
                        let curHeaders = null;
                        let isPctTbl = false;
                        let q4Cols = [];
                        let curSumByCol = new Map();
                        const flushCurTable = () => {
                            if (curHeaders && !isPctTbl && q4Cols.length > 0) {
                                q4Cols.forEach(ci => {
                                    const s = curSumByCol.get(ci);
                                    if (s && s > 0) {
                                        const hdr = curHeaders[ci] || "";
                                        const qk = normalizeQuarterLabel(hdr);
                                        if (qk) q4DeptByQuarter.set(qk, s);
                                        else q4NoYearSums.push(s);
                                    }
                                });
                            }
                            curHeaders = null;
                            isPctTbl = false;
                            q4Cols = [];
                            curSumByCol = new Map();
                        };


                        revSourceRaw.slice(1).forEach(line => {
                            if (!line || line === "-----------------") {
                                flushCurTable();
                                return;
                            }
                            if (line.startsWith("[") || line.startsWith("⚠️") || line.startsWith("ℹ️")) return;
                            if (!line.includes('\t')) return;
                            const cols = line.split('\t').map(c => c.trim());
                            if (!curHeaders) {
                                curHeaders = cols;
                                isPctTbl = cols.some(h => h.includes('%') || h.includes('比重') || h.includes('佔比'));
                                cols.forEach((h, idx) => {
                                    if (h.includes('Q4') || h.includes('第4季')) q4Cols.push(idx);
                                });
                                return;
                            }
                            if (!isPctTbl && q4Cols.length > 0 && cols[0] && !cols[0].includes('合計') && !cols[0].includes('總計')) {
                                q4Cols.forEach(ci => {
                                    const v = parseCmNumericCell(cols[ci]);
                                    if (v !== null) {
                                        curSumByCol.set(ci, (curSumByCol.get(ci) || 0) + v);
                                    }
                                });
                            }
                        });
                        flushCurTable();


                        const q4ConsolByQuarter = new Map();
                        if (incStmtValid) {
                            const parsedInc = parseCmTableRows(incStmtRaw);
                            if (parsedInc && parsedInc.rows) {
                                parsedInc.rows.forEach(r => {
                                    const qk = normalizeQuarterLabel(r[0]);
                                    const rev = parseCmNumericCell(r[1]);
                                    if (qk && qk.endsWith('/Q4') && rev !== null && rev > 0 && !q4ConsolByQuarter.has(qk)) {
                                        q4ConsolByQuarter.set(qk, rev);
                                    }
                                });
                            }
                        }
                        if (hasFmFin) {
                            fmState.data.finStatements.forEach(r => {
                                if (r.qKey && r.qKey.endsWith('/Q4') && r.revenue !== null && r.revenue > 0 && !q4ConsolByQuarter.has(r.qKey)) {
                                    q4ConsolByQuarter.set(r.qKey, r.revenue);
                                }
                            });
                        }


                        q4DeptByQuarter.forEach((deptSum, qk) => {
                            const consolRev = q4ConsolByQuarter.get(qk);
                            if (consolRev && consolRev > 0 && deptSum > consolRev * 2) {
                                shouldAppendQ4CrossCheck = true;
                            }
                        });
                        if (!shouldAppendQ4CrossCheck && q4NoYearSums.length > 0 && q4ConsolByQuarter.size > 0) {
                            const latestConsolQ4Key = Array.from(q4ConsolByQuarter.keys()).sort((a, b) => quarterKeyToSortNum(b) - quarterKeyToSortNum(a))[0];
                            const latestConsolRev = q4ConsolByQuarter.get(latestConsolQ4Key);
                            if (latestConsolRev && latestConsolRev > 0 && q4NoYearSums.some(s => s > latestConsolRev * 2)) {
                                shouldAppendQ4CrossCheck = true;
                            }
                        }
                    }
                }


                let finalOut = [];
                for (let k in task.results) {
                    if (!MODULE_REGISTRY[k]) continue;
                    let data = task.results[k];
                    if (k === 'financial-ratio' && isBatchFinIndustry && Array.isArray(data)) {
                        data = applyFinancialRatioMaskToLines(data);
                    }
                    if (k === 'revenue-source' && shouldAppendQ4CrossCheck && Array.isArray(data) && data.length > 1) {
                        data = [
                            ...data,
                            "⚠️ [部門營收 vs 單季合併營收勾稽]：Q4 部門加總顯著高於單季合併營收 2 倍以上，確認含有年度累計或未沖銷內部交易，請採用全年扣除 Q1～Q3 口徑。"
                        ];
                    }
                    if (data && data.length > 1) finalOut.push(`\n\n=== 【${MODULE_REGISTRY[k].label}】 ===\n\n` + data.join('\n'));
                    else finalOut.push(`\n\n=== 【${MODULE_REGISTRY[k].label}】 ===\n\n${data?.[0] || "(無數據或抓取失敗)"}`);
                }


                // HF-394-02, Dola P3-a & 5th P3-01: FinMind 組裝與校驗例外隔離，統一降級旗標與狀態列警示行為
                let hasValidationAnomaly = false;
                let hasFinMindFormatErr = false;
                let hasFinMindDegraded = false;
                if (fmState.enabled) {
                    if (fmState.data && fmState.data.ok) {
                        try {
                            const validation = runDualSourceValidation(task.results, fmState.data);
                            hasValidationAnomaly = validation.hasAnomalies;
                            const fmLines = formatFinMindSection(task.stockId, fmState.data, validation.lines, stockNameSnapshot, profileListingYears);
                            finalOut.push(`\n\n=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n` + fmLines.join('\n'));
                        } catch (fmFmtErr) {
                            hasFinMindFormatErr = true;
                            hasFinMindDegraded = true;
                            console.warn("CM Scraper FinMind format/validation error:", fmFmtErr);
                            hasValidationAnomaly = false;
                            finalOut.push(`\n\n=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n(FinMind 資料格式化異常，本次略過雙源校驗，不影響 CMoney 主體數據)\n${buildFinMindDegradedEndLine(task.stockId, fmState.data, stockNameSnapshot)}`);
                        }
                    } else {
                        hasFinMindDegraded = true;
                        const errText = fmState.errorMsg || "(FinMind 維護中、額度已達上限或暫無回應，本次略過雙源校驗，維持人工/AI 聯網補件)";
                        finalOut.push(`\n\n=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n` + errText + `\n${buildFinMindDegradedEndLine(task.stockId, fmState.data, stockNameSnapshot)}`);
                    }
                }


                if (finalOut.length > 0) {
                    const finalString = finalOut.join('').trim();
                    GM_setValue("cm_last_scraped_data", finalString);
                    GM_setValue("cm_last_scraped_stock_id", task.stockId);


                    const hasError = finalString.includes("【抓取失敗】");
                    const isFmDegraded = hasFinMindFormatErr || hasFinMindDegraded;
                    let toastMsg = hasError
                        ? `⚠️ ${task.total} 個模組已彙整，但部分抓取失敗！`
                        : (isFmDegraded
                            ? `⚠️ 彙整完成，FinMind 暫無回應或異常已降級！`
                            : (hasValidationAnomaly
                                ? `⚠️ 彙整完成，偵測到雙源校驗差異請留意警告！`
                                : `✅ ${task.total} 個模組${fmState.enabled ? " + FinMind 校驗" : ""}彙整完成！`));


                    writeClipboardWithFocusGuard(finalString, toastMsg);
                    if (sb) {
                        sb.innerText = hasError
                            ? "⚠️ 批次彙整 (部分失敗)"
                            : (isFmDegraded
                                ? "⚠️ 批次彙整 (FinMind降級)"
                                : (hasValidationAnomaly ? "⚠️ 雙源校驗發現差異" : "✅ 批次彙整已複製"));
                    }
                }
                GM_setValue("cm_batch_task", null);
                return;
            }


            // 判定順位 5：任務進行中
            let done = task.total - task.queue.length;
            if (btn) btn.innerText = `⏳ 彙整中 (${done}/${task.total})...`;
        }, 1000);
    }


    function checkAndExecuteWorkerTask() {
        // FIX-01: 限制僅在名為 CMScrapeWorker 的視窗內執行 Worker 任務
        if (window.name !== 'CMScrapeWorker') return;


        const task = GM_getValue("cm_batch_task");
        if (!task || !task.active) return;


        const currentModKey = getCurrentPageModule();
        const match = location.pathname.match(/\/stock\/([A-Za-z0-9]+)(?:[\/\?#]|$)/);
        const currentStockId = match ? match[1].toUpperCase() : "";


        const isTargetModule = task.queue.length > 0 && task.queue[0] === currentModKey;
        const isTargetStock = currentModKey === "market_kline" || task.stockId === currentStockId;


        if (isTargetModule && isTargetStock) {
            document.getElementById('cm-worker-overlay')?.remove();


            const overlay = document.createElement('div'); overlay.id = 'cm-worker-overlay';
            overlay.innerHTML = `<div class="cm-spinner"></div><h2>自動彙整系統運作中 (${task.total - task.queue.length + 1}/${task.total})</h2><p>正在抓取：${escapeHtml(MODULE_REGISTRY[currentModKey].label)}...</p><p style="color:#aaa; font-size:14px; margin-top:10px;">請勿操作此視窗，完成後將自動關閉或跳轉</p>`;
            document.body.appendChild(overlay);


            let isWatchdogFired = false;
            // v3.10.0: Watchdog 調升至 30,000ms 以完整涵蓋 1500ms SPA 緩衝 + K 線 25000ms Poller + 安全餘量
            const watchdogTimer = setTimeout(() => {
                isWatchdogFired = true;
                let currentTask = GM_getValue("cm_batch_task");
                if (currentTask && currentTask.active && currentTask.id === task.id && currentTask.queue[0] === currentModKey) {
                    currentTask.results[currentModKey] = ["【抓取失敗】", "(網路超時或頁面卡死，自動略過)", ""];
                    currentTask.queue.shift();
                    if (currentTask.queue.length > 0) {
                        GM_setValue("cm_batch_task", currentTask);
                        const nextMod = MODULE_REGISTRY[currentTask.queue[0]];
                        const nextUrl = nextMod.absoluteUrl ? nextMod.absoluteUrl : `https://www.cmoney.tw/forum/stock/${currentTask.stockId}${nextMod.urlSuffix}`;
                        window.location.href = nextUrl;
                    } else {
                        currentTask.active = false;
                        GM_setValue("cm_batch_task", currentTask);
                        window.close();
                    }
                }
            }, 30000);


            setTimeout(() => {
                const mod = MODULE_REGISTRY[currentModKey];
                const isKlineModule = (currentModKey === "kline" || currentModKey === "market_kline");


                function executeScrapeAndJump() {
                    if (isWatchdogFired) return;
                    clickShowMoreAndExecute(async () => {
                        if (isWatchdogFired) return;
                        let res = null;
                        try {
                            res = await mod.domParserFn(document, getAutoLimit(currentModKey, task.stockId, true, task), task);
                        } catch (err) {
                            console.error("Scrape Error at module:", currentModKey, err);
                            res = ["【抓取失敗】", `(解析異常: ${err.message})`, ""];
                        }
                        clearTimeout(watchdogTimer);


                        let latestTask = GM_getValue("cm_batch_task");
                        // FIX-01: 移轉前驗證任務指紋與佇列頭部
                        if (!latestTask || latestTask.id !== task.id || latestTask.queue[0] !== currentModKey) return;


                        latestTask.results[currentModKey] = res;
                        latestTask.queue.shift();


                        // P3-02: 僅執行單次原子寫回
                        if (latestTask.queue.length > 0) {
                            GM_setValue("cm_batch_task", latestTask);
                            const nextMod = MODULE_REGISTRY[latestTask.queue[0]];
                            const nextUrl = nextMod.absoluteUrl ? nextMod.absoluteUrl : `https://www.cmoney.tw/forum/stock/${latestTask.stockId}${nextMod.urlSuffix}`;
                            window.location.href = nextUrl;
                        } else {
                            latestTask.active = false;
                            GM_setValue("cm_batch_task", latestTask);
                            window.close();
                        }
                    }, mod.delay, mod.requiresExpand);
                }


                if (isKlineModule) {
                    const originalScrollY = window.scrollY;
                    window.scrollTo({ top: document.body.scrollHeight / 2, behavior: 'smooth' });
                    let checkCount = 0;
                    const poller = setInterval(() => {
                        if (window.__cm_kline_data_cache || checkCount >= 50) {
                            clearInterval(poller);
                            window.scrollTo({ top: originalScrollY, behavior: 'smooth' });
                            executeScrapeAndJump();
                        }
                        checkCount++;
                    }, 500);
                } else {
                    executeScrapeAndJump();
                }


            }, 1500);
        }
    }


    function toggleSideDrawer(side) {
        const drawer = document.getElementById(`drawer-${side}`);
        const btn = document.getElementById(`cm-toggle-${side}`);
        const panel = document.getElementById('cm-main-panel');
        if (!drawer || !btn || !panel) return;


        const isOpen = drawer.classList.contains('open');
        const uiParams = getDynamicUIParams();
        const drawerWidth = uiParams.drawerW;


        let rawLeft = parseFloat(panel.style.left);
        let currentLeft = Number.isFinite(rawLeft) ? rawLeft : 200;


        if (!isOpen) {
            if (side === 'left') {
                const newLeft = Math.max(0, currentLeft - drawerWidth);
                panel.style.left = newLeft + 'px';
            }
            drawer.classList.add('open');
            btn.innerText = side === 'left' ? '▶ 收合' : '收合 ◀';
            GM_setValue(`cm_${side}_open`, true);
        } else {
            if (side === 'left') {
                // 6th P3-04: 收合左抽屜時依目標寬度補上視窗右緣上界夾緊保護
                const rightDrawer = document.getElementById('drawer-right');
                const rightIsOpen = rightDrawer ? rightDrawer.classList.contains('open') : false;
                const targetPanelW = uiParams.centerW + (rightIsOpen ? drawerWidth : 0);
                const rawNewLeft = currentLeft + drawerWidth;
                const maxLeft = Math.max(0, window.innerWidth - targetPanelW);
                const newLeft = Math.max(0, Math.min(rawNewLeft, maxLeft));
                panel.style.left = newLeft + 'px';
            }
            drawer.classList.remove('open');
            btn.innerText = side === 'left' ? '◀ 設定' : '參數 ▶';
            GM_setValue(`cm_${side}_open`, false);
        }


        // FIX-02: 夾緊與 NaN 防禦
        const finalTop = Number.isFinite(parseFloat(panel.style.top)) ? parseFloat(panel.style.top) : 150;
        const finalLeft = Number.isFinite(parseFloat(panel.style.left)) ? parseFloat(panel.style.left) : 200;
        GM_setValue("panel_pos", { top: finalTop, left: finalLeft });
    }


    // [SYNC-01] Google 試算表 CSV URL 轉譯與 HTML 防禦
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


    function isHtmlResponse(text) {
        if (!text) return false;
        const lower = text.toLowerCase();
        return lower.includes('<!doctype html>') || lower.includes('<html') || lower.includes('accounts.google.com');
    }


    function syncGoogleSheetLists(targetUrl) {
        const url = getGoogleSheetsCsvUrl(targetUrl || CONFIG.sync_sheet_url);
        if (!url) {
            showToast("⚠️ 試算表網址為空，無法同步！", "error");
            return;
        }


        showToast("⏳ 正在同步 Google 試算表名單...");


        GM_xmlhttpRequest({
            method: "GET",
            url: url,
            timeout: 10000,
            onload: function(response) {
                if (response.status !== 200) {
                    showToast(`⚠️ 雲端名單拉取失敗 (狀態碼 ${response.status})，已保留本機現有名單！`, "error");
                    return;
                }


                const text = response.responseText || "";
                if (isHtmlResponse(text)) {
                    showToast("⚠️ 雲端名單拉取失敗 (需公開檢視權限或遇到登入頁)，已保留本機現有名單！", "error");
                    return;
                }


                const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
                if (lines.length === 0) {
                    showToast("⚠️ 雲端名單為空，已啟動防空熔斷保留現有名單！", "error");
                    return;
                }


                let marketCapList = [];
                let highDivList = [];
                let divWhiteList = [];


                lines.forEach((line, idx) => {
                    const cols = line.split(',').map(c => c.replace(/^["']|["']$/g, '').trim());
                    if (idx === 0) {
                        const headerStr = cols.join('');
                        if (headerStr.includes("市值") || headerStr.includes("高股息") || headerStr.includes("白名單")) {
                            return;
                        }
                    }


                    // A 欄：市值型 ETF (萬能補零)
                    if (cols[0]) {
                        let c0 = cols[0].toUpperCase();
                        if (/^[0-9]+[A-Z]?$/.test(c0) && !c0.startsWith('00')) {
                            c0 = '00' + c0;
                        }
                        if (c0) marketCapList.push(c0);
                    }


                    // B 欄：高股息 ETF (萬能補零)
                    if (cols[1]) {
                        let c1 = cols[1].toUpperCase();
                        if (/^[0-9]+[A-Z]?$/.test(c1) && !c1.startsWith('00')) {
                            c1 = '00' + c1;
                        }
                        if (c1) highDivList.push(c1);
                    }


                    // C 欄：個股白名單 (僅 trim 與大寫，嚴禁補 00)
                    if (cols[2]) {
                        let c2 = cols[2].toUpperCase();
                        if (c2) divWhiteList.push(c2);
                    }
                });


                marketCapList = Array.from(new Set(marketCapList)).filter(Boolean);
                highDivList = Array.from(new Set(highDivList)).filter(Boolean);
                divWhiteList = Array.from(new Set(divWhiteList)).filter(Boolean);


                if (marketCapList.length === 0 && highDivList.length === 0 && divWhiteList.length === 0) {
                    showToast("⚠️ 雲端名單為空，已啟動防空熔斷保留現有名單！", "error");
                    return;
                }


                GM_setValue("cm_etf_market_cap_list", marketCapList);
                GM_setValue("cm_etf_high_dividend_list", highDivList);
                GM_setValue("cm_div_whitelist", divWhiteList);
                GM_setValue("white_list", divWhiteList.join(','));


                const whiteArea = document.getElementById('cfg-white');
                if (whiteArea) whiteArea.value = divWhiteList.join(',');


                showToast(`✅ 雲端名單同步完成！(市值 ${marketCapList.length} / 高股息 ${highDivList.length} / 個股 ${divWhiteList.length})`);
            },
            ontimeout: function() {
                showToast("⚠️ 雲端名單拉取超時，已保留本機現有名單！", "error");
            },
            onerror: function() {
                showToast("⚠️ 雲端名單拉取失敗，已保留本機現有名單！", "error");
            }
        });
    }


    function createUI() {
        if (document.getElementById('cm-drawer-btn')) return;


        const ui = getDynamicUIParams();
        const btnFloat = document.createElement('div'); btnFloat.id = 'cm-drawer-btn'; btnFloat.innerHTML = '⚡'; document.body.appendChild(btnFloat);
        const panel = document.createElement('div'); panel.id = 'cm-main-panel';


        // v3.10.2: 雙欄 + 通欄 3 欄財務矩陣、頂部即時五檔[⚡單抓]、#acc-tech雙[⚡單抓] 與 FinMind獨立單抓按鈕
        const cbHtml = `
            <div class="cm-checkbox-area-grid">
                <!-- 頂部通欄 -->
                <div class="cm-grid-full">
                    <div class="cm-cb-group" style="display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; margin-bottom: 2px; background: #333; border-radius: 6px; border: 1px solid #555;">
                        <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="realtime"> 即時五檔</label>
                        <button type="button" id="cm-btn-realtime-single" class="cm-btn-rename" style="height: auto; padding: 2px 6px; font-size: ${ui.f11}px; background: #17a2b8; color: #fff; border-color: #17a2b8; white-space: nowrap; flex-shrink: 0;" title="立即抓取即時五檔與內外盤比並複製（主頁籤原地抓取，子頁籤背景跳轉抓取）">⚡單抓</button>
                    </div>
                </div>

                <!-- 左欄：技術分析 -->
                <div class="cm-grid-left">
                    <details id="acc-tech" ${ACC_STATE['acc-tech'] ? 'open' : ''}>
                        <summary>技術分析</summary>
                        <div style="padding: 6px; display: flex; flex-direction: column; gap: 6px;">
                            <!-- 個股 K 線 -->
                            <div style="background: #2b2b2b; padding: 5px; border-radius: 4px; border: 1px solid #444;">
                                <label class="cm-cb-label" style="cursor:pointer; margin-bottom: 3px;">
                                    <input type="checkbox" class="cm-cb-input cm-module-cb" value="kline"> 個股 K 線狙擊
                                </label>
                                <div style="display: flex; align-items: center; justify-content: flex-end; gap: 4px; flex-wrap: nowrap;">
                                    <button type="button" id="cm-btn-kline-single" class="cm-btn-rename" style="height: auto; padding: 2px 6px; font-size: ${ui.f11}px; background: #17a2b8; color: #fff; border-color: #17a2b8; white-space: nowrap; flex-shrink: 0;" title="立即開背景分頁快抓個股 K 線並複製">⚡單抓</button>
                                    <button type="button" id="cfg-prof-stock-ktype" class="cm-btn-rename" data-ktype="week" style="min-width: 3.2em; height: auto; padding: 2px 6px; justify-content: center;" title="左鍵切換週期 / 右鍵反向切換">週K</button>
                                    <input type="number" id="cfg-prof-stock-kdays" class="cm-conf-input" value="60">
                                    <span style="font-size: ${ui.f11}px; color: #aaa;">筆</span>
                                </div>
                            </div>
                            <!-- 大盤 K 線 -->
                            <div style="background: #2b2b2b; padding: 5px; border-radius: 4px; border: 1px solid #444;">
                                <label class="cm-cb-label" style="cursor:pointer; color:#5cb85c; margin-bottom: 3px;">
                                    <input type="checkbox" class="cm-cb-input cm-module-cb" value="market_kline"> 大盤加權指數 K 線
                                </label>
                                <div style="display: flex; align-items: center; justify-content: flex-end; gap: 4px; flex-wrap: nowrap;">
                                    <button type="button" id="cm-btn-market-kline-single" class="cm-btn-rename" style="height: auto; padding: 2px 6px; font-size: ${ui.f11}px; background: #17a2b8; color: #fff; border-color: #17a2b8; white-space: nowrap; flex-shrink: 0;" title="立即開背景分頁快抓大盤 K 線並複製">⚡單抓</button>
                                    <button type="button" id="cfg-prof-market-ktype" class="cm-btn-rename" data-ktype="week" style="min-width: 3.2em; height: auto; padding: 2px 6px; justify-content: center;" title="左鍵切換週期 / 右鍵反向切換">週K</button>
                                    <input type="number" id="cfg-prof-market-kdays" class="cm-conf-input" value="60">
                                    <span style="font-size: ${ui.f11}px; color: #aaa;">筆</span>
                                </div>
                            </div>
                        </div>
                    </details>
                </div>

                <!-- 右欄：基本分析 + 籌碼分析 + ETF專區 -->
                <div class="cm-grid-right">
                    <details id="acc-basic" ${ACC_STATE['acc-basic'] ? 'open' : ''}>
                        <summary>基本分析</summary>
                        <div class="cm-checkbox-grid">
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="profile"> 基本資料</label>
                            <label class="cm-cb-label cm-stock-only-cb"><input type="checkbox" class="cm-cb-input cm-module-cb" value="institutional-target"> 法人目標</label>
                            <label class="cm-cb-label cm-stock-only-cb"><input type="checkbox" class="cm-cb-input cm-module-cb" value="pe"> PE 河流圖</label>
                            <label class="cm-cb-label cm-stock-only-cb"><input type="checkbox" class="cm-cb-input cm-module-cb" value="pb"> PB 河流圖</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="dividend"> 股利政策</label>
                        </div>
                    </details>

                    <details id="acc-chip" ${ACC_STATE['acc-chip'] ? 'open' : ''}>
                        <summary>籌碼分析</summary>
                        <div class="cm-checkbox-grid">
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="shareholding"> 大戶散戶</label>
                        </div>
                    </details>

                    <details id="acc-etf" ${ACC_STATE['acc-etf'] ? 'open' : ''}>
                        <summary>ETF 專區</summary>
                        <div class="cm-checkbox-grid">
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="constituent"> ETF 成分股</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="discount"> 折溢價</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="div_comp"> 股利組成</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="trading-fee"> 交易費用</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="risk"> 風險指標</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="drawdown"> 歷史回撤</label>
                        </div>
                    </details>
                </div>

                <!-- 底部通欄：財務分析 3 欄矩陣 (個股顯示 / ETF 隱藏) -->
                <div class="cm-grid-full">
                    <details id="acc-finance" ${ACC_STATE['acc-finance'] ? 'open' : ''}>
                        <summary>財務分析</summary>
                        <div style="padding: 8px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px;">
                            <div style="grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding-bottom: 4px; border-bottom: 1px solid #3a3a3a;">
                                <label class="cm-cb-label cm-stock-only-cb" style="color:#17a2b8; font-weight:bold; flex:1; min-width:0;"><input type="checkbox" class="cm-cb-input cm-module-cb" value="finmind_supp"> FinMind 財報補件與雙源校驗</label>
                                <button type="button" id="cm-btn-finmind-single" class="cm-btn-rename" style="height: auto; padding: 2px 6px; font-size: ${ui.f11}px; background: #17a2b8; color: #fff; border-color: #17a2b8; white-space: nowrap; flex-shrink: 0;" title="立即背景單抓 FinMind MOPS 財報並複製">⚡單抓</button>
                            </div>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="eps"> 歷年 EPS</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="revenue"> 月營收</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="income-statement"> 損益表</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="balance-sheet"> 資產負債</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="stockfindetail"> 三率趨勢</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="revenue-source"> 營收組成</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="cash-flow"> 現金流量表</label>
                            <label class="cm-cb-label"><input type="checkbox" class="cm-cb-input cm-module-cb" value="financial-ratio"> 財務比率</label>
                        </div>
                    </details>
                </div>
            </div>
        `;


        panel.innerHTML = `
            <div id="cm-panel-head">
                <button id="cm-toggle-left" class="cm-toggle-btn">◀ 設定</button>
                <span>數據助手 v3.10.2</span>
                <button id="cm-toggle-right" class="cm-toggle-btn">參數 ▶</button>
            </div>

            <div class="cc-drawer-row">
                <!-- 左抽屜：系統與全域設定 -->
                <div id="drawer-left" class="cc-drawer">
                    <div class="cc-drawer-content">
                        <div class="cm-json-title" style="margin-top:0;">⚙️ 系統設定</div>
                        <div class="cm-conf-row">字體縮放偏移: <input type="number" id="cfg-font" class="cm-conf-input" value="${CONFIG.font_offset}"></div>
                        <div class="cm-conf-row">表格強制展開: <select id="cfg-expanded" class="cm-conf-select"><option value="true" ${isExpanded ? 'selected' : ''}>ON</option><option value="false" ${!isExpanded ? 'selected' : ''}>OFF</option></select></div>
                        <div class="cm-conf-row">側邊吸附位置: <select id="cfg-drawer-side" class="cm-conf-select"><option value="left" ${CONFIG.drawer_side === 'left' ? 'selected' : ''}>左側</option><option value="right" ${CONFIG.drawer_side === 'right' ? 'selected' : ''}>右側</option></select></div>
                        <div class="cm-conf-row">K線數據排序: <select id="cfg-kline-sort" class="cm-conf-select"><option value="desc" ${CONFIG.kline_sort === 'desc' ? 'selected' : ''}>倒序(新➔舊)</option><option value="asc" ${CONFIG.kline_sort === 'asc' ? 'selected' : ''}>正序(舊➔新)</option></select></div>

                        <div class="cm-json-title">🎯 智慧路由預設組合</div>
                        <div class="cm-conf-row">個股預設組合: <select id="cfg-def-stock-prof" class="cm-conf-select"></select></div>
                        <div class="cm-conf-row">ETF 預設組合: <select id="cfg-def-etf-prof" class="cm-conf-select"></select></div>

                        <div class="cm-json-title">☁️ 雲端名單同步</div>
                        <div style="font-size: ${ui.f12}px; color: #aaa;">Google 試算表位址 (CSV):</div>
                        <input type="text" id="cfg-sync-sheet-url" class="cm-conf-input" style="width: 100%; text-align: left; margin-top: 3px; box-sizing: border-box;" value="${escapeHtml(CONFIG.sync_sheet_url)}">
                        <button id="cm-btn-sync-sheet" class="cm-btn" style="background: #17a2b8; color: #fff; margin-top: 6px;">🔄 立即同步雲端名單</button>

                        <div class="cm-json-title">🔑 FinMind API 授權</div>
                        <div style="font-size: ${ui.f12}px; color: #aaa;">免費註冊 finmindtrade.com 可提升額度至 600次/時（留空則以匿名 300次/時執行）<a href="https://finmindtrade.com/" target="_blank" rel="noopener noreferrer" style="color:#17a2b8;">註冊/取得 Token</a></div>
                        <div style="display:flex; gap:4px; align-items:center; margin-top:4px;">
                            <input type="password" id="cfg-finmind-token" class="cm-conf-input" style="flex:1; width:auto; text-align:left;" placeholder="選填：貼上 FinMind Token" value="${escapeHtml(CONFIG.finmind_token)}">
                            <button type="button" id="cm-btn-toggle-fm-token" class="cm-btn-rename" title="顯示/隱藏 Token">👁️</button>
                        </div>

                        <div style="font-size: ${ui.f12}px; color: #aaa; margin: 12px 0 2px 0;">熱鍵組合：^=Ctrl, +=Shift, !=Alt</div>
                        <div class="cm-conf-row">單頁抓取熱鍵: <input type="text" id="cfg-hk-single" class="cm-conf-input" style="width: 5.5em; min-width: 5.5em;" value="${escapeHtml(CONFIG.hotkey_single)}"></div>
                        <div class="cm-conf-row">批量彙整熱鍵: <input type="text" id="cfg-hk-batch" class="cm-conf-input" style="width: 5.5em; min-width: 5.5em;" value="${escapeHtml(CONFIG.hotkey_batch)}"></div>
                        <div class="cm-conf-row">重新複製熱鍵: <input type="text" id="cfg-hk-recopy" class="cm-conf-input" style="width: 5.5em; min-width: 5.5em;" value="${escapeHtml(CONFIG.hotkey_recopy)}"></div>

                        <button id="cm-cfg-save-sys" class="cm-btn cm-btn-save" style="margin-top: 12px;">💾 儲存系統設定並重整</button>

                        <div class="cm-json-title">🔄 雙腳本共用互通</div>
                        <textarea id="cm-json-io-shared" class="cm-list-area" placeholder="貼上共用 JSON..."></textarea>
                        <div class="cm-json-btn-grid">
                            <button id="cm-btn-exp-sh" class="cm-json-btn">匯出</button>
                            <button id="cm-btn-imp-sh" class="cm-json-btn">匯入</button>
                            <button id="cm-btn-exp-cp-sh" class="cm-json-btn">匯出並複製</button>
                            <button id="cm-btn-imp-ap-sh" class="cm-json-btn">匯入並重整</button>
                        </div>

                        <div class="cm-json-title">💾 數據助手全設定備份</div>
                        <textarea id="cm-json-io-full" class="cm-list-area" placeholder="貼上完整備份 JSON..."></textarea>
                        <div class="cm-json-btn-grid">
                            <button id="cm-btn-exp-fl" class="cm-json-btn">匯出完整</button>
                            <button id="cm-btn-imp-fl" class="cm-json-btn">匯入</button>
                            <button id="cm-btn-exp-cp-fl" class="cm-json-btn">匯出並複製</button>
                            <button id="cm-btn-imp-ap-fl" class="cm-json-btn">匯入並重整</button>
                        </div>
                    </div>
                </div>

                <!-- 中央舞台 -->
                <div class="cc-center-stage">
                    <div class="cm-profile-area">
                        <div class="cm-profile-header">
                            <div class="cm-header-row">
                                <select id="cm-cat-select"></select>
                                <button id="cm-btn-rename-cat" class="cm-btn-rename">✏️ 重新命名</button>
                            </div>
                            <div class="cm-header-row">
                                <select id="cm-profile-select"></select>
                                <button id="cm-btn-rename-prof" class="cm-btn-rename">✏️ 重新命名</button>
                            </div>
                        </div>
                        <div class="cm-checkbox-area" style="margin-bottom: 10px;">${cbHtml}</div>
                        <button id="cm-btn-save-profile" class="cm-btn cm-btn-save" style="margin-bottom:0;">💾 儲存組合勾選狀態</button>
                    </div>

                    <button id="cm-btn-batch-exec" class="cm-btn cm-btn-batch">⚡ 自動開頁彙整勾選資料</button>
                    <button id="cm-btn-recopy" class="cm-btn" style="background: #17a2b8; color: #fff; margin-bottom: 8px;">📋 重新複製上次數據</button>

                    <hr style="border: 0.5px solid #444; margin: 5px 0 10px 0; width:100%;">
                    <div id="cm-smart-info" style="color: #00ff00; font-size: ${ui.f12}px; text-align: center; margin-bottom: 8px;"></div>

                    <div id="cm-single-wrapper" style="display: flex; gap: 8px; margin-bottom: 8px;">
                        <input type="number" id="cm-override-limit" placeholder="自訂筆數" style="width: 5.5em; min-width: 5.5em; background:#444; color:#fff; border:1px solid #666; border-radius:4px; text-align:center; font-size: ${ui.f13}px; box-sizing: border-box;">
                        <button id="cm-btn-single-exec" class="cm-btn cm-btn-single" style="margin-bottom:0; flex:1;">🎯 抓取當前單一頁面</button>
                    </div>

                    <button id="cm-panel-close-btn" class="cm-btn" style="background:#444; color:#fff;">✖ 隱藏助手面板</button>
                    <div id="cm-status-bar">Ready</div>
                </div>

                <!-- 右抽屜：抓取筆數與名單參數 (徹底解耦左抽屜 Storage Key) -->
                <div id="drawer-right" class="cc-drawer">
                    <div class="cc-drawer-content">
                        <div class="cm-json-title" style="margin-top:0;">📊 抓取筆數限制</div>
                        <details id="acc-cfg-fin" ${ACC_STATE['acc-cfg-fin'] ? 'open' : ''}>
                            <summary>財報與營收限制</summary>
                            <div>
                                <div class="cm-conf-row">EPS 季/年: <input type="number" id="cfg-eps" class="cm-conf-input" value="${CONFIG.eps}"></div>
                                <div class="cm-conf-row">營收月數: <input type="number" id="cfg-rev" class="cm-conf-input" value="${CONFIG.revenue}"></div>
                                <div class="cm-conf-row">損益表季數: <input type="number" id="cfg-income" class="cm-conf-input" value="${CONFIG.income}"></div>
                                <div class="cm-conf-row">資產負債季數: <input type="number" id="cfg-balance" class="cm-conf-input" value="${CONFIG.balance}"></div>
                                <div class="cm-conf-row">現金流季數: <input type="number" id="cfg-cashflow" class="cm-conf-input" value="${CONFIG.cashflow}"></div>
                                <div class="cm-conf-row">三率趨勢: <input type="number" id="cfg-fin" class="cm-conf-input" value="${CONFIG.stockfindetail}"></div>
                            </div>
                        </details>
                        <details id="acc-cfg-etf" ${ACC_STATE['acc-cfg-etf'] ? 'open' : ''}>
                            <summary>股利與 ETF 限制</summary>
                            <div>
                                <div class="cm-conf-row">股利(年配): <input type="number" id="cfg-div-s" class="cm-conf-input" value="${CONFIG.div_stock}"></div>
                                <div class="cm-conf-row">股利(季月): <input type="number" id="cfg-div-e" class="cm-conf-input" value="${CONFIG.div_etf}"></div>
                                <div class="cm-conf-row">ETF持股(Top): <input type="number" id="cfg-const" class="cm-conf-input" value="${CONFIG.constituents}"></div>
                                <div class="cm-conf-row">股利組成: <input type="number" id="cfg-divcomp" class="cm-conf-input" value="${CONFIG.div_comp}"></div>
                                <div class="cm-conf-row">折溢價天數: <input type="number" id="cfg-disc" class="cm-conf-input" value="${CONFIG.discount}"></div>
                                <div class="cm-conf-row">回撤天數: <input type="number" id="cfg-drawdown" class="cm-conf-input" value="${CONFIG.drawdown}"></div>
                            </div>
                        </details>
                        <details id="acc-cfg-chip" ${ACC_STATE['acc-cfg-chip'] ? 'open' : ''}>
                            <summary>籌碼與評價限制</summary>
                            <div>
                                <div class="cm-conf-row">PE/PB 河流圖: <input type="number" id="cfg-pepb" class="cm-conf-input" value="${CONFIG.pepb}"></div>
                                <div class="cm-conf-row">大戶散戶: <input type="number" id="cfg-share" class="cm-conf-input" value="${CONFIG.shareholding}"></div>
                            </div>
                        </details>

                        <div class="cm-json-title">📋 股利頻率名單</div>
                        <div style="font-size: ${ui.f12}px; color: #aaa;">季/月配白名單 (ETF預設為此):</div><textarea id="cfg-white" class="cm-list-area">${escapeHtml(CONFIG.white_list)}</textarea>
                        <div style="font-size: ${ui.f12}px; color: #aaa; margin-top: 5px;">年配黑名單:</div><textarea id="cfg-black" class="cm-list-area">${escapeHtml(CONFIG.black_list)}</textarea>

                        <button id="cm-cfg-save" class="cm-btn cm-btn-save" style="margin-top: 12px;">💾 儲存抓取參數並重整</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(panel);


        // BN-FIX-04: 明確賦值行內 top / left 座標，並直接以 .open class 與按鈕文案還原左右抽屜展開狀態
        panel.style.top = CONFIG.panel_pos.top + 'px';
        panel.style.left = CONFIG.panel_pos.left + 'px';


        document.getElementById('cm-toggle-left').onclick = () => toggleSideDrawer('left');
        document.getElementById('cm-toggle-right').onclick = () => toggleSideDrawer('right');


        if (CONFIG.left_open) {
            const dl = document.getElementById('drawer-left');
            const tl = document.getElementById('cm-toggle-left');
            if (dl) dl.classList.add('open');
            if (tl) tl.innerText = '▶ 收合';
        }
        if (CONFIG.right_open) {
            const dr = document.getElementById('drawer-right');
            const tr = document.getElementById('cm-toggle-right');
            if (dr) dr.classList.add('open');
            if (tr) tr.innerText = '收合 ◀';
        }


        // BN-UI-03: K 線週期單擊循環按鈕 (僅 click 與 contextmenu，禁止 wheel)
        [document.getElementById('cfg-prof-stock-ktype'), document.getElementById('cfg-prof-market-ktype')].forEach(btn => {
            if (!btn) return;
            btn.addEventListener('click', () => {
                const idx = KTYPE_ORDER.indexOf(btn.dataset.ktype);
                const nextIdx = idx === -1 ? 0 : (idx + 1) % 3;
                setKlineBtnValue(btn, KTYPE_ORDER[nextIdx]);
            });
            btn.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                const idx = KTYPE_ORDER.indexOf(btn.dataset.ktype);
                const prevIdx = idx === -1 ? 0 : (idx + 2) % 3;
                setKlineBtnValue(btn, KTYPE_ORDER[prevIdx]);
            });
        });


        // NEW-11: 即時五檔單抓按鈕 (#cm-btn-realtime-single)，主頁籤原地抓取、子頁籤自動背景 Worker 抓取
        const rtSingleBtn = document.getElementById('cm-btn-realtime-single');
        if (rtSingleBtn) {
            rtSingleBtn.onclick = () => {
                const match = location.pathname.match(/\/stock\/([A-Za-z0-9]+)(?:[\/\?#]|$)/);
                if (!match) {
                    showToast("⚠️ 即時五檔單抓僅支援個股/ETF頁面", "error");
                    return;
                }
                const sParam = new URLSearchParams(location.search).get('s');
                if (sParam) {
                    startQuickModuleScrape('realtime');
                    return;
                }
                executeSinglePageScrape('realtime');
            };
        }


        // 契約 C / NEW-11: 技術分析雙 [⚡單抓] 按鈕 (#cm-btn-kline-single / #cm-btn-market-kline-single)
        const klineSingleBtn = document.getElementById('cm-btn-kline-single');
        if (klineSingleBtn) {
            klineSingleBtn.onclick = () => startQuickModuleScrape('kline');
        }
        const marketKlineSingleBtn = document.getElementById('cm-btn-market-kline-single');
        if (marketKlineSingleBtn) {
            marketKlineSingleBtn.onclick = () => startQuickModuleScrape('market_kline');
        }


        // BN-UI-04 & HF-395-04 & Dola P3-a: #cm-btn-finmind-single 獨立單抓按鈕 (獨立使用 isFinMindSingleBtnRunning，與批次狀態 100% 解耦)
        const fmSingleBtn = document.getElementById('cm-btn-finmind-single');
        if (fmSingleBtn) {
            fmSingleBtn.onclick = () => {
                if (isFinMindSingleBtnRunning) return;
                const match = location.pathname.match(/\/stock\/([A-Za-z0-9]+)(?:[\/\?#]|$)/);
                if (!match) {
                    showToast("⚠️ FinMind 獨立補件僅支援個股頁面", "error");
                    return;
                }
                const stockId = match[1].toUpperCase();
                if (stockId.startsWith('00')) {
                    showToast("⚠️ ETF 標的無 MOPS FinMind 財報補件", "error");
                    return;
                }


                const stockNameSnapshot = (document.querySelector('.stockData__name')?.innerText || "").trim();
                const fmRunId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                activeStandaloneFmRunId = fmRunId;
                isFinMindSingleBtnRunning = true;


                fmSingleBtn.disabled = true;
                fmSingleBtn.innerText = "⏳...";
                const sb = document.getElementById('cm-status-bar');
                if (sb) sb.innerText = "⏳ 背景抓取 FinMind API...";


                fetchAllFinMindData(stockId).then((fmRes) => {
                    if (activeStandaloneFmRunId !== fmRunId) return;
                    isFinMindSingleBtnRunning = false;
                    fmSingleBtn.disabled = false;
                    fmSingleBtn.innerText = "⚡單抓";


                    let bodyText = "";
                    let toastMsg = "✅ FinMind 獨立財報補件已複製";
                    let statusText = "✅ FinMind 獨立補件已複製";


                    if (fmRes && fmRes.ok) {
                        try {
                            const standaloneVal = runStandaloneFinMindValidation(fmRes);
                            const fmLines = formatFinMindSection(stockId, fmRes, standaloneVal.lines, stockNameSnapshot);
                            bodyText = `=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n${fmLines.join('\n')}`;
                            if (standaloneVal.hasAnomalies) {
                                toastMsg = "⚠️ FinMind 單源自洽發現異常或缺漏，請留意警告！";
                                statusText = "⚠️ FinMind 單源自洽異常";
                            } else if (standaloneVal.hasWarnings) {
                                toastMsg = "✅ FinMind 獨立財報補件已複製（含品質提醒）";
                                statusText = "✅ FinMind 補件已複製(含提醒)";
                            }
                        } catch (fmFmtErr) {
                            console.warn("CM Scraper FinMind single format error:", fmFmtErr);
                            const fallbackValLine = "🚨 【單源自洽與品質檢驗】：格式化異常，無法完成單源檢核，請人工核查！";
                            bodyText = `=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n${fallbackValLine}\n(FinMind 資料格式化異常，本次略過雙源校驗，不影響 CMoney 主體數據)\n${buildFinMindDegradedEndLine(stockId, fmRes, stockNameSnapshot)}`;
                            toastMsg = "⚠️ FinMind 格式化異常，已輸出降級提示";
                            statusText = "⚠️ FinMind 降級完成";
                        }
                    } else {
                        const errText = fmRes?.errorMsg || "(FinMind 維護中、額度已達上限或暫無回應，本次略過雙源校驗，維持人工/AI 聯網補件)";
                        const failValLine = "🚨 【單源自洽與品質檢驗】：FinMind 端點暫無回應，未能執行單源自洽檢查";
                        bodyText = `=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n${failValLine}\n${errText}\n${buildFinMindDegradedEndLine(stockId, fmRes, stockNameSnapshot)}`;
                        toastMsg = "⚠️ FinMind 暫無回應，已輸出降級提示";
                        statusText = "⚠️ FinMind 降級完成";
                    }


                    GM_setValue("cm_last_scraped_data", bodyText);
                    GM_setValue("cm_last_scraped_stock_id", stockId);
                    writeClipboardWithFocusGuard(bodyText, toastMsg);
                    if (sb) sb.innerText = statusText;
                }).catch(() => {
                    if (activeStandaloneFmRunId !== fmRunId) return;
                    isFinMindSingleBtnRunning = false;
                    fmSingleBtn.disabled = false;
                    fmSingleBtn.innerText = "⚡單抓";


                    const failValLine = "🚨 【單源自洽與品質檢驗】：FinMind 端點暫無回應，未能執行單源自洽檢查";
                    const errText = "(FinMind 維護中、額度已達上限或暫無回應，本次略過雙源校驗，維持人工/AI 聯網補件)";
                    const bodyText = `=== 【FinMind MOPS 官方財報補件與雙源校驗】 ===\n\n${failValLine}\n${errText}\n${buildFinMindDegradedEndLine(stockId, null, stockNameSnapshot)}`;
                    GM_setValue("cm_last_scraped_data", bodyText);
                    GM_setValue("cm_last_scraped_stock_id", stockId);
                    writeClipboardWithFocusGuard(bodyText, "⚠️ FinMind 暫無回應，已輸出降級提示");
                    if (sb) sb.innerText = "⚠️ FinMind 降級完成";
                });
            };
        }


        const fmToggleBtn = document.getElementById('cm-btn-toggle-fm-token');
        const fmTokenInput = document.getElementById('cfg-finmind-token');
        if (fmToggleBtn && fmTokenInput) {
            fmToggleBtn.onclick = () => {
                if (fmTokenInput.type === 'password') {
                    fmTokenInput.type = 'text';
                    fmToggleBtn.innerText = '🙈';
                } else {
                    fmTokenInput.type = 'password';
                    fmToggleBtn.innerText = '👁️';
                }
            };
        }


        setupDrawerLogic(btnFloat, panel);
        makeDraggable(panel, document.getElementById('cm-panel-head'));


        document.getElementById('cm-panel-close-btn').onclick = () => { panel.style.display = 'none'; btnFloat.style.display = 'flex'; GM_setValue("is_panel_open", false); };


        const selCat = document.getElementById('cm-cat-select');
        const selProf = document.getElementById('cm-profile-select');
        const checkboxes = document.querySelectorAll('.cm-module-cb');
        const defStockProfEl = document.getElementById('cfg-def-stock-prof');
        const defEtfProfEl = document.getElementById('cfg-def-etf-prof');


        function populateDefaultProfileOptions() {
            if (defStockProfEl) {
                const stockCat = CATEGORIES.find(c => c.catId === 0) || CATEGORIES[0];
                defStockProfEl.innerHTML = stockCat.profiles.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === CONFIG.default_stock_prof ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
            }
            if (defEtfProfEl) {
                const etfCat = CATEGORIES.find(c => c.catId === 2) || CATEGORIES[CATEGORIES.length - 1];
                defEtfProfEl.innerHTML = etfCat.profiles.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === CONFIG.default_etf_prof ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
            }
        }


        function loadCategories() {
            selCat.innerHTML = CATEGORIES.map(c => `<option value="${escapeHtml(c.catId)}">${escapeHtml(c.catName)}</option>`).join('');
            const validCat = CATEGORIES.find(c => c.catId === CONFIG.current_cat_id) ? CONFIG.current_cat_id : CATEGORIES[0].catId;
            selCat.value = validCat;
            loadProfilesList(validCat, CONFIG.current_profile_id);
            populateDefaultProfileOptions();
        }


        function loadProfilesList(catId, profIdToSelect) {
            const targetCatId = safeInt(catId, 0);
            const cat = CATEGORIES.find(c => c.catId === targetCatId) || CATEGORIES[0];
            const safeProfiles = (cat && Array.isArray(cat.profiles) && cat.profiles.length > 0) ? cat.profiles : (DEFAULT_CATEGORIES[0].profiles);


            selProf.innerHTML = safeProfiles.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('');


            const profExists = safeProfiles.find(p => p && p.id === profIdToSelect);
            const activeProfId = profExists ? profIdToSelect : safeProfiles[0].id;
            selProf.value = activeProfId;


            loadProfileData(cat.catId, activeProfId);
        }


        function loadProfileData(catId, profId) {
            const cId = safeInt(catId, 0);
            const pId = safeInt(profId, 0);
            const cat = CATEGORIES.find(c => c.catId === cId) || CATEGORIES[0];
            const prof = cat.profiles.find(p => p.id === pId) || cat.profiles[0];


            checkboxes.forEach(cb => { cb.checked = (prof.modules || []).includes(cb.value); });


            const kcfg = prof.kline_cfg || { stock_type: "week", stock_limit: 60, market_type: "week", market_limit: 60 };
            const sType = document.getElementById('cfg-prof-stock-ktype');
            const sDays = document.getElementById('cfg-prof-stock-kdays');
            const mType = document.getElementById('cfg-prof-market-ktype');
            const mDays = document.getElementById('cfg-prof-market-kdays');


            if (sType) setKlineBtnValue(sType, kcfg.stock_type || "week");
            if (sDays) sDays.value = kcfg.stock_limit || 60;
            if (mType) setKlineBtnValue(mType, kcfg.market_type || "week");
            if (mDays) mDays.value = kcfg.market_limit || 60;


            // UI-02: 個股 / ETF 情境感知互斥動態遮罩
            const accEtf = document.getElementById('acc-etf');
            const accFinance = document.getElementById('acc-finance');
            const stockOnlyLabels = document.querySelectorAll('.cm-stock-only-cb');


            if (cId === 2) {
                // ETF 情境
                if (accEtf) accEtf.style.display = 'block';
                if (accFinance) accFinance.style.display = 'none';
                stockOnlyLabels.forEach(el => el.style.display = 'none');
            } else {
                // 個股情境
                if (accEtf) accEtf.style.display = 'none';
                if (accFinance) accFinance.style.display = 'block';
                stockOnlyLabels.forEach(el => el.style.display = 'flex');
            }


            CONFIG.current_cat_id = cat.catId;
            CONFIG.current_profile_id = prof.id;
            GM_setValue("cm_current_cat_id", cat.catId);
            GM_setValue("cm_current_profile_id", prof.id);
        }


        selCat.onchange = (e) => {
            userManuallySelectedProfile = true;
            const nextCatId = safeInt(e.target.value, 0);
            loadProfilesList(nextCatId, -1);
        };
        selProf.onchange = (e) => {
            userManuallySelectedProfile = true;
            const cId = safeInt(selCat.value, 0);
            const pId = safeInt(e.target.value, 0);
            loadProfileData(cId, pId);
        };


        document.getElementById('cm-btn-rename-cat').onclick = () => {
            const catId = parseInt(selCat.value, 10);
            const cat = CATEGORIES.find(c => c.catId === catId);
            if (cat) {
                const newName = prompt("請輸入新的大分類名稱：", cat.catName);
                if (newName && newName.trim() !== "") {
                    saveCategories((cats) => {
                        const target = cats.find(c => c.catId === catId);
                        if (target) target.catName = newName.trim();
                    });
                    selCat.options[selCat.selectedIndex].text = newName.trim();
                    showToast("✅ 名稱已修改");
                }
            }
        };


        document.getElementById('cm-btn-rename-prof').onclick = () => {
            const catId = parseInt(selCat.value, 10);
            const profId = parseInt(selProf.value, 10);
            const cat = CATEGORIES.find(c => c.catId === catId);
            if (cat) {
                const p = cat.profiles.find(x => x.id === profId);
                if (p) {
                    const newName = prompt("請輸入新的群組名稱：", p.name);
                    if (newName && newName.trim() !== "") {
                        saveCategories((cats) => {
                            const c = cats.find(x => x.catId === catId);
                            const item = c ? c.profiles.find(x => x.id === profId) : null;
                            if (item) item.name = newName.trim();
                        });
                        selProf.options[selProf.selectedIndex].text = newName.trim();
                        populateDefaultProfileOptions();
                        showToast("✅ 名稱已修改");
                    }
                }
            }
        };


        document.getElementById('cm-btn-save-profile').onclick = () => {
            const catId = parseInt(selCat.value, 10);
            const profId = parseInt(selProf.value, 10);


            saveCategories((cats) => {
                const cat = cats.find(c => c.catId === catId);
                if (cat) {
                    const p = cat.profiles.find(x => x.id === profId);
                    if (p) {
                        const allModuleCbs = Array.from(document.querySelectorAll('.cm-module-cb'));
                        // HF-394-05: 依情境遮罩規則判斷隱藏狀態，與 details 折疊狀態解耦
                        const isContextHidden = (cb) => {
                            if (catId === 2) {
                                return Boolean(cb.closest('#acc-finance') || cb.closest('.cm-stock-only-cb'));
                            }
                            return Boolean(cb.closest('#acc-etf'));
                        };


                        const visibleChecked = allModuleCbs
                            .filter(cb => !isContextHidden(cb) && cb.checked && MODULE_KEY_REGEX.test(cb.value))
                            .map(cb => cb.value);


                        // OBS-06 + UI-02 防抹殺規範：先驗證鍵值合規再反查隱藏原生記憶，禁止字串拼接選擇器
                        const hiddenExisting = (p.modules || []).filter(modKey => {
                            if (typeof modKey !== 'string' || !MODULE_KEY_REGEX.test(modKey)) return false;
                            const cb = allModuleCbs.find(el => el.value === modKey);
                            return cb && isContextHidden(cb);
                        });


                        p.modules = Array.from(new Set([...visibleChecked, ...hiddenExisting]));
                        p.kline_cfg = {
                            stock_type: document.getElementById('cfg-prof-stock-ktype')?.dataset.ktype || "week",
                            stock_limit: safeInt(document.getElementById('cfg-prof-stock-kdays')?.value, 60),
                            market_type: document.getElementById('cfg-prof-market-ktype')?.dataset.ktype || "week",
                            market_limit: safeInt(document.getElementById('cfg-prof-market-kdays')?.value, 60)
                        };
                    }
                }
            });
            showToast("✅ 組合設定與 K 線配置已儲存");
        };


        loadCategories();


        // 8th OBS-P3-01: 淺拷貝展開 DEFAULT_ACC_STATE 與儲存物件，不直接修改 DEFAULT_ACC_STATE 參照
        document.querySelectorAll('details[id^="acc-"]').forEach(det => {
            det.addEventListener('toggle', (e) => {
                const storedRaw = GM_getValue("cm_acc_state", null);
                const validStoredObj = (storedRaw && typeof storedRaw === 'object' && !Array.isArray(storedRaw)) ? storedRaw : {};
                const currentState = { ...DEFAULT_ACC_STATE, ...validStoredObj };
                currentState[e.target.id] = e.target.open;
                GM_setValue("cm_acc_state", currentState);
            });
        });


        const overrideInput = document.getElementById('cm-override-limit');
        if (overrideInput) {
            overrideInput.addEventListener('input', updateVisibility);
        }


        document.getElementById('cm-btn-batch-exec').onclick = startRelayBatchScrape;
        document.getElementById('cm-btn-single-exec').onclick = () => {
            const modKey = getCurrentPageModule();
            if (modKey) executeSinglePageScrape(modKey); else showToast("⚠️ 此頁面目前不支援單頁抓取");
        };


        document.getElementById('cm-btn-recopy').onclick = () => {
            const recopyBtn = document.getElementById('cm-btn-recopy');
            if (recopyBtn) recopyBtn.classList.remove('cm-btn-pulse');


            const lastData = GM_getValue("cm_last_scraped_data", "");
            if (!lastData) {
                showToast("⚠️ 尚無暫存的歷史數據");
                return;
            }


            const lastStockId = GM_getValue("cm_last_scraped_stock_id", "");
            const currentStockMatch = window.location.pathname.match(/\/stock\/([A-Za-z0-9]+)(?:[\/\?#]|$)/);
            const currentStockId = currentStockMatch ? currentStockMatch[1].toUpperCase() : "";


            GM_setClipboard(lastData);
            if (navigator.clipboard?.writeText) {
                navigator.clipboard.writeText(lastData).catch(() => {});
            }


            if (currentStockId && lastStockId && currentStockId !== lastStockId) {
                showToast(`⚠️ 注意：正在重新複製不同標的 (${lastStockId}) 之數據`);
            } else {
                showToast("✅ 已重新複製上次數據");
            }
        };


        document.getElementById('cm-btn-sync-sheet').onclick = () => {
            const urlInput = document.getElementById('cfg-sync-sheet-url');
            const targetUrl = urlInput ? urlInput.value.trim() : CONFIG.sync_sheet_url;
            if (targetUrl) {
                GM_setValue("cm_sync_sheet_url", targetUrl);
                CONFIG.sync_sheet_url = targetUrl;
            }
            syncGoogleSheetLists(targetUrl);
        };


        // 左抽屜獨立系統設定儲存入口 (儲存全域外觀、熱鍵、預設組合、試算表網址與 FinMind Token)
        document.getElementById('cm-cfg-save-sys').onclick = () => {
            GM_setValue("font_offset", safeInt(document.getElementById('cfg-font').value, 0));
            GM_setValue("isExpanded", document.getElementById('cfg-expanded').value === 'true');
            GM_setValue("cm_drawer_side", document.getElementById('cfg-drawer-side').value);
            GM_setValue("cm_kline_sort", document.getElementById('cfg-kline-sort').value);
            GM_setValue("cm_hk_single", document.getElementById('cfg-hk-single').value.trim());
            GM_setValue("cm_hk_batch", document.getElementById('cfg-hk-batch').value.trim());
            GM_setValue("cm_hk_recopy", document.getElementById('cfg-hk-recopy').value.trim());


            const sheetUrlVal = document.getElementById('cfg-sync-sheet-url')?.value.trim() || DEFAULT_SHEET_URL;
            GM_setValue("cm_sync_sheet_url", sheetUrlVal);


            const fmTokenVal = document.getElementById('cfg-finmind-token')?.value.trim() || "";
            GM_setValue("cm_finmind_token", fmTokenVal);


            const defStockVal = safeInt(document.getElementById('cfg-def-stock-prof')?.value, 4);
            const defEtfVal = safeInt(document.getElementById('cfg-def-etf-prof')?.value, 10);
            GM_setValue("cm_default_stock_prof", defStockVal);
            GM_setValue("cm_default_etf_prof", defEtfVal);


            GM_setValue("is_panel_open", true);
            location.reload();
        };


        // 右抽屜抓取筆數與名單儲存 (徹底解耦，絕不覆蓋左抽屜鍵值與 cm_finmind_token)
        document.getElementById('cm-cfg-save').onclick = () => {
            GM_setValue("limit_eps", safeInt(document.getElementById('cfg-eps').value, 12));
            GM_setValue("limit_rev", safeInt(document.getElementById('cfg-rev').value, 12));
            GM_setValue("limit_income", safeInt(document.getElementById('cfg-income').value, 8));
            GM_setValue("limit_balance", safeInt(document.getElementById('cfg-balance').value, 8));
            GM_setValue("limit_cashflow", safeInt(document.getElementById('cfg-cashflow').value, 12));
            GM_setValue("limit_div_stock", safeInt(document.getElementById('cfg-div-s').value, 7));
            GM_setValue("limit_div_etf", safeInt(document.getElementById('cfg-div-e').value, 24));
            GM_setValue("limit_pepb", safeInt(document.getElementById('cfg-pepb').value, 60));
            GM_setValue("limit_share", safeInt(document.getElementById('cfg-share').value, 20));
            GM_setValue("limit_fin", safeInt(document.getElementById('cfg-fin').value, 12));
            GM_setValue("limit_divcomp", safeInt(document.getElementById('cfg-divcomp').value, 12));
            GM_setValue("limit_const", safeInt(document.getElementById('cfg-const').value, 10));
            GM_setValue("limit_discount", safeInt(document.getElementById('cfg-disc').value, 10));
            GM_setValue("limit_drawdown", safeInt(document.getElementById('cfg-drawdown').value, 10));
            GM_setValue("white_list", document.getElementById('cfg-white').value.trim());
            GM_setValue("black_list", document.getElementById('cfg-black').value.trim());


            GM_setValue("is_panel_open", true);
            location.reload();
        };


        const getSharedJson = () => ({
            limit_div_stock: safeInt(document.getElementById('cfg-div-s').value, 7),
            limit_div_etf: safeInt(document.getElementById('cfg-div-e').value, 24),
            white_list: document.getElementById('cfg-white').value.trim(),
            black_list: document.getElementById('cfg-black').value.trim()
        });


        const getFullJson = () => ({
            font_offset: safeInt(document.getElementById('cfg-font').value, 0),
            kline_sort: document.getElementById('cfg-kline-sort').value,
            sync_sheet_url: document.getElementById('cfg-sync-sheet-url')?.value.trim() || CONFIG.sync_sheet_url,
            finmind_token: document.getElementById('cfg-finmind-token')?.value.trim() || "",
            default_stock_prof: safeInt(document.getElementById('cfg-def-stock-prof')?.value, 4),
            default_etf_prof: safeInt(document.getElementById('cfg-def-etf-prof')?.value, 10),
            limit_eps: safeInt(document.getElementById('cfg-eps').value, 12),
            limit_rev: safeInt(document.getElementById('cfg-rev').value, 12),
            limit_income: safeInt(document.getElementById('cfg-income').value, 8),
            limit_balance: safeInt(document.getElementById('cfg-balance').value, 8),
            limit_cashflow: safeInt(document.getElementById('cfg-cashflow').value, 12),
            limit_div_stock: safeInt(document.getElementById('cfg-div-s').value, 7),
            limit_div_etf: safeInt(document.getElementById('cfg-div-e').value, 24),
            limit_pepb: safeInt(document.getElementById('cfg-pepb').value, 60),
            limit_share: safeInt(document.getElementById('cfg-share').value, 20),
            limit_fin: safeInt(document.getElementById('cfg-fin').value, 12),
            limit_divcomp: safeInt(document.getElementById('cfg-divcomp').value, 12),
            limit_const: safeInt(document.getElementById('cfg-const').value, 10),
            limit_discount: safeInt(document.getElementById('cfg-disc').value, 10),
            limit_drawdown: safeInt(document.getElementById('cfg-drawdown').value, 10),
            white_list: document.getElementById('cfg-white').value.trim(),
            black_list: document.getElementById('cfg-black').value.trim(),
            hotkey_single: document.getElementById('cfg-hk-single').value.trim(),
            hotkey_batch: document.getElementById('cfg-hk-batch').value.trim(),
            hotkey_recopy: document.getElementById('cfg-hk-recopy').value.trim(),
            categories: CATEGORIES
        });


        // 3rd OBS-07: 兩階段原子寫入（階段一全量預檢與暫存 ➔ 階段二統一批次提交）
        const applyJsonData = (data, isFull = false) => {
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                return { ok: false, errorHandled: false };
            }


            let pendingClonedCats = null;
            if (isFull && data.categories !== undefined) {
                if (isValidCategoriesStructure(data.categories)) {
                    pendingClonedCats = JSON.parse(JSON.stringify(data.categories));
                    sanitizeCategoryModules(pendingClonedCats);
                } else {
                    console.warn("CM Scraper: 匯入之 categories 結構異常，已略過分類還原");
                    showToast("⚠️ 分類群組結構異常，已略過分類還原", "error");
                    return { ok: false, errorHandled: true };
                }
            }


            const pendingGmWrites = [];
            const pendingDomUpdates = [];


            const queueInt = (dataVal, gmKey, domId, fallback) => {
                if (dataVal !== undefined) {
                    const val = safeInt(dataVal, fallback);
                    pendingGmWrites.push([gmKey, val]);
                    pendingDomUpdates.push([domId, val]);
                }
            };
            const queueStr = (dataVal, gmKey, domId) => {
                if (typeof dataVal === 'string') {
                    const val = dataVal.trim();
                    pendingGmWrites.push([gmKey, val]);
                    pendingDomUpdates.push([domId, val]);
                }
            };


            queueInt(data.limit_div_stock, "limit_div_stock", 'cfg-div-s', 7);
            queueInt(data.limit_div_etf, "limit_div_etf", 'cfg-div-e', 24);
            queueStr(data.white_list, "white_list", 'cfg-white');
            queueStr(data.black_list, "black_list", 'cfg-black');


            if (isFull) {
                queueInt(data.font_offset, "font_offset", 'cfg-font', 0);
                queueStr(data.kline_sort, "cm_kline_sort", 'cfg-kline-sort');
                queueStr(data.sync_sheet_url, "cm_sync_sheet_url", 'cfg-sync-sheet-url');
                queueStr(data.finmind_token, "cm_finmind_token", 'cfg-finmind-token');
                queueInt(data.default_stock_prof, "cm_default_stock_prof", 'cfg-def-stock-prof', 4);
                queueInt(data.default_etf_prof, "cm_default_etf_prof", 'cfg-def-etf-prof', 10);
                queueInt(data.limit_eps, "limit_eps", 'cfg-eps', 12);
                queueInt(data.limit_rev, "limit_rev", 'cfg-rev', 12);
                queueInt(data.limit_income, "limit_income", 'cfg-income', 8);
                queueInt(data.limit_balance, "limit_balance", 'cfg-balance', 8);
                queueInt(data.limit_cashflow, "limit_cashflow", 'cfg-cashflow', 12);
                queueInt(data.limit_pepb, "limit_pepb", 'cfg-pepb', 60);
                queueInt(data.limit_share, "limit_share", 'cfg-share', 20);
                queueInt(data.limit_fin, "limit_fin", 'cfg-fin', 12);
                queueInt(data.limit_divcomp, "limit_divcomp", 'cfg-divcomp', 12);
                queueInt(data.limit_const, "limit_const", 'cfg-const', 10);
                queueInt(data.limit_discount, "limit_discount", 'cfg-disc', 10);
                queueInt(data.limit_drawdown, "limit_drawdown", 'cfg-drawdown', 10);
                queueStr(data.hotkey_single, "cm_hk_single", 'cfg-hk-single');
                queueStr(data.hotkey_batch, "cm_hk_batch", 'cfg-hk-batch');
                queueStr(data.hotkey_recopy, "cm_hk_recopy", 'cfg-hk-recopy');
            }


            const gmToConfigMap = {
                limit_eps: 'eps', limit_rev: 'revenue', limit_income: 'income', limit_balance: 'balance',
                limit_cashflow: 'cashflow', limit_div_stock: 'div_stock', limit_div_etf: 'div_etf',
                limit_pepb: 'pepb', limit_const: 'constituents', limit_discount: 'discount',
                limit_drawdown: 'drawdown', limit_share: 'shareholding', limit_fin: 'stockfindetail',
                limit_divcomp: 'div_comp', cm_kline_sort: 'kline_sort', white_list: 'white_list',
                black_list: 'black_list', font_offset: 'font_offset', cm_hk_single: 'hotkey_single',
                cm_hk_batch: 'hotkey_batch', cm_hk_recopy: 'hotkey_recopy',
                cm_sync_sheet_url: 'sync_sheet_url', cm_default_stock_prof: 'default_stock_prof',
                cm_default_etf_prof: 'default_etf_prof', cm_finmind_token: 'finmind_token'
            };


            pendingGmWrites.forEach(([k, v]) => {
                GM_setValue(k, v);
                if (gmToConfigMap[k]) CONFIG[gmToConfigMap[k]] = v;
            });


            pendingDomUpdates.forEach(([domId, val]) => {
                const el = document.getElementById(domId);
                if (el) el.value = val;
            });


            if (pendingClonedCats) {
                saveCategories((cats) => {
                    cats.length = 0;
                    cats.push(...pendingClonedCats);
                });
                loadCategories();
            }


            return { ok: true, errorHandled: false };
        };


        document.getElementById('cm-btn-exp-sh').onclick = () => { const str = JSON.stringify(getSharedJson(), null, 2); document.getElementById('cm-json-io-shared').value = str; showToast("✅ 共用設定已匯出"); };
        document.getElementById('cm-btn-exp-cp-sh').onclick = () => { const str = JSON.stringify(getSharedJson(), null, 2); document.getElementById('cm-json-io-shared').value = str; GM_setClipboard(str); showToast("✅ 共用設定已匯出並複製"); };
        document.getElementById('cm-btn-imp-sh').onclick = () => {
            try {
                const str = document.getElementById('cm-json-io-shared').value;
                if(!str) return showToast("⚠️ 請先貼上 JSON");
                const res = applyJsonData(JSON.parse(str), false);
                if (res && res.ok) showToast("✅ 匯入成功");
                else if (!res || !res.errorHandled) showToast("⚠️ 格式錯誤");
            } catch(e) { showToast("⚠️ 格式錯誤"); }
        };
        document.getElementById('cm-btn-imp-ap-sh').onclick = () => {
            try {
                const str = document.getElementById('cm-json-io-shared').value;
                if(!str) return showToast("⚠️ 請先貼上 JSON");
                const res = applyJsonData(JSON.parse(str), false);
                if (res && res.ok) setTimeout(()=>location.reload(), 500);
                else if (!res || !res.errorHandled) showToast("⚠️ 格式錯誤");
            } catch(e) { showToast("⚠️ 格式錯誤"); }
        };


        document.getElementById('cm-btn-exp-fl').onclick = () => { const str = JSON.stringify(getFullJson(), null, 2); document.getElementById('cm-json-io-full').value = str; showToast("✅ 完整設定已匯出"); };
        document.getElementById('cm-btn-exp-cp-fl').onclick = () => { const str = JSON.stringify(getFullJson(), null, 2); document.getElementById('cm-json-io-full').value = str; GM_setClipboard(str); showToast("✅ 完整設定已匯出並複製"); };
        document.getElementById('cm-btn-imp-fl').onclick = () => {
            try {
                const str = document.getElementById('cm-json-io-full').value;
                if(!str) return showToast("⚠️ 請先貼上 JSON");
                const res = applyJsonData(JSON.parse(str), true);
                if (res && res.ok) showToast("✅ 匯入成功");
                else if (!res || !res.errorHandled) showToast("⚠️ 格式錯誤");
            } catch(e) { showToast("⚠️ 格式錯誤"); }
        };
        document.getElementById('cm-btn-imp-ap-fl').onclick = () => {
            try {
                const str = document.getElementById('cm-json-io-full').value;
                if(!str) return showToast("⚠️ 請先貼上 JSON");
                const res = applyJsonData(JSON.parse(str), true);
                if (res && res.ok) setTimeout(()=>location.reload(), 500);
                else if (!res || !res.errorHandled) showToast("⚠️ 格式錯誤");
            } catch(e) { showToast("⚠️ 格式錯誤"); }
        };
    }


    function setupDrawerLogic(btn, panel) {
        let startY = 0, startTop = 0, hasMoved = false;
        btn.onmousedown = (e) => { e.preventDefault(); hasMoved = false; startY = e.clientY; startTop = btn.offsetTop; document.onmousemove = (ev) => { hasMoved = true; btn.style.top = Math.max(0, Math.min(startTop + (ev.clientY - startY), window.innerHeight - 55)) + 'px'; }; document.onmouseup = () => { document.onmousemove = null; document.onmouseup = null; GM_setValue("drawer_top", btn.offsetTop); }; };
        btn.onclick = () => { if (!hasMoved) { btn.style.display = 'none'; panel.style.display = 'flex'; GM_setValue("is_panel_open", true); } };
    }


    function makeDraggable(element, handle) {
        let p1=0, p2=0, p3=0, p4=0;
        handle.onmousedown = (e) => {
            if(e.target.tagName.toLowerCase() === 'button') return;
            e.preventDefault(); p3 = e.clientX; p4 = e.clientY;
            document.onmouseup = () => {
                document.onmousemove = null;
                document.onmouseup = null;
                // FIX-02: 嚴格數值兜底
                const curTop = Number.isFinite(parseFloat(element.style.top)) ? parseFloat(element.style.top) : 150;
                const curLeft = Number.isFinite(parseFloat(element.style.left)) ? parseFloat(element.style.left) : 200;
                GM_setValue("panel_pos", {top: curTop, left: curLeft});
            };
            document.onmousemove = (ev) => {
                p1 = p3 - ev.clientX; p2 = p4 - ev.clientY; p3 = ev.clientX; p4 = ev.clientY;
                let newTop = element.offsetTop - p2;
                let newLeft = element.offsetLeft - p1;


                // 限制 Y 軸與 X 軸夾緊防禦
                const maxTop = window.innerHeight - 40;
                const maxLeft = window.innerWidth - element.offsetWidth;
                element.style.top = Math.max(0, Math.min(newTop, maxTop)) + "px";
                element.style.left = Math.max(0, Math.min(newLeft, Math.max(0, maxLeft))) + "px";
            };
        };
    }


    // [ROUTE-01] URL 智慧嗅探與零點擊自動路由
    function applyAutoRoute() {
        const pathname = window.location.pathname;
        if (pathname.includes('/watchlist') || pathname.includes('/market')) return;


        const stockMatch = pathname.match(/\/stock\/([A-Za-z0-9]+)(?:[\/\?#]|$)/);
        const stockId = stockMatch ? stockMatch[1].toUpperCase() : "";
        if (!stockId) return;


        // 若使用者在同頁面手動點選 Profile 下拉選單，手動優先
        if (stockId === lastSniffedStockId && userManuallySelectedProfile) return;


        if (stockId !== lastSniffedStockId) {
            lastSniffedStockId = stockId;
            userManuallySelectedProfile = false;


            let targetCatId = 0;
            let targetProfId = safeInt(GM_getValue("cm_default_stock_prof", 4), 4);


            if (stockId.startsWith("00")) {
                targetCatId = 2; // ETF專區
                const defaultEtfProf = safeInt(GM_getValue("cm_default_etf_prof", 10), 10);


                if (stockId.endsWith('B') || stockId.endsWith('D') || stockId.endsWith('T')) {
                    targetProfId = 12; // 債券型 ETF 分析
                } else if (stockId.endsWith('A')) {
                    targetProfId = 13; // 主動式 / 產業 ETF
                } else {
                    const highDivList = GM_getValue("cm_etf_high_dividend_list", ["0056", "00878", "00919"]);
                    const marketCapList = GM_getValue("cm_etf_market_cap_list", ["0050", "006208", "009810"]);


                    if (Array.isArray(highDivList) && highDivList.includes(stockId)) {
                        targetProfId = 11; // 高股息 ETF 分析
                    } else if (Array.isArray(marketCapList) && marketCapList.includes(stockId)) {
                        targetProfId = 10; // 市值型 ETF 分析
                    } else {
                        targetProfId = defaultEtfProf;
                    }
                }
            } else {
                targetCatId = 0; // 存股
                targetProfId = safeInt(GM_getValue("cm_default_stock_prof", 4), 4);
            }


            const selCat = document.getElementById('cm-cat-select');
            if (selCat) {
                selCat.value = targetCatId;
                const cat = CATEGORIES.find(c => c.catId === targetCatId) || CATEGORIES[0];
                const selProf = document.getElementById('cm-profile-select');
                if (selProf) {
                    selProf.innerHTML = cat.profiles.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('');
                    const profExists = cat.profiles.find(p => p.id === targetProfId);
                    const activeProfId = profExists ? targetProfId : cat.profiles[0].id;
                    selProf.value = activeProfId;


                    // 執行切換並同步遮罩
                    const checkboxes = document.querySelectorAll('.cm-module-cb');
                    const prof = cat.profiles.find(p => p.id === activeProfId) || cat.profiles[0];
                    checkboxes.forEach(cb => { cb.checked = (prof.modules || []).includes(cb.value); });


                    const kcfg = prof.kline_cfg || { stock_type: "week", stock_limit: 60, market_type: "week", market_limit: 60 };
                    const sType = document.getElementById('cfg-prof-stock-ktype');
                    const sDays = document.getElementById('cfg-prof-stock-kdays');
                    const mType = document.getElementById('cfg-prof-market-ktype');
                    const mDays = document.getElementById('cfg-prof-market-kdays');


                    if (sType) setKlineBtnValue(sType, kcfg.stock_type || "week");
                    if (sDays) sDays.value = kcfg.stock_limit || 60;
                    if (mType) setKlineBtnValue(mType, kcfg.market_type || "week");
                    if (mDays) mDays.value = kcfg.market_limit || 60;


                    const accEtf = document.getElementById('acc-etf');
                    const accFinance = document.getElementById('acc-finance');
                    const stockOnlyLabels = document.querySelectorAll('.cm-stock-only-cb');


                    if (targetCatId === 2) {
                        if (accEtf) accEtf.style.display = 'block';
                        if (accFinance) accFinance.style.display = 'none';
                        stockOnlyLabels.forEach(el => el.style.display = 'none');
                    } else {
                        if (accEtf) accEtf.style.display = 'none';
                        if (accFinance) accFinance.style.display = 'block';
                        stockOnlyLabels.forEach(el => el.style.display = 'flex');
                    }


                    CONFIG.current_cat_id = cat.catId;
                    CONFIG.current_profile_id = prof.id;
                    GM_setValue("cm_current_cat_id", cat.catId);
                    GM_setValue("cm_current_profile_id", prof.id);
                }
            }
        }
    }


    function updateVisibility() {
        const modKey = getCurrentPageModule();
        const singleWrapper = document.getElementById('cm-single-wrapper');
        const singleBtn = document.getElementById('cm-btn-single-exec');
        const batchBtn = document.getElementById('cm-btn-batch-exec');
        const info = document.getElementById('cm-smart-info');


        applyAutoRoute();


        // HF-394-05: DOM 寫入去重，僅於實質變更時賦值，消除 MutationObserver 自觸發迴圈
        if (singleWrapper && singleBtn) {
            if (modKey) {
                if (singleWrapper.style.display !== 'flex') singleWrapper.style.display = 'flex';
                const targetBtnText = `🎯 抓取單頁：${MODULE_REGISTRY[modKey].label}`;
                if (singleBtn.innerText !== targetBtnText) singleBtn.innerText = targetBtnText;


                if (info) {
                    let targetInfoText = "";
                    let targetInfoColor = "";
                    if (MODULE_REGISTRY[modKey].requiresExpand) {
                        const overrideInput = document.getElementById('cm-override-limit');
                        if (overrideInput && overrideInput.value && parseInt(overrideInput.value, 10) > 0) {
                            targetInfoText = `(自訂覆蓋) 單頁將展開抓取：${getAutoLimit(modKey)} 筆`;
                            targetInfoColor = 'rgb(252, 193, 17)';
                        } else {
                            targetInfoText = `單頁預計展開抓取：${getAutoLimit(modKey)} 筆`;
                            targetInfoColor = 'rgb(0, 255, 0)';
                        }
                    }
                    if (info.innerText !== targetInfoText) info.innerText = targetInfoText;
                    if (targetInfoColor && info.style.color !== targetInfoColor) info.style.color = targetInfoColor;
                }
            } else {
                if (singleWrapper.style.display !== 'none') singleWrapper.style.display = 'none';
                if (info && info.innerText !== "") info.innerText = "";
            }
        }


        const isAnyBatchOrQuickRunning = Boolean(GM_getValue("cm_batch_task")?.active || isStandaloneFinMindRunning || isQuickKlineRunning);
        if (batchBtn && !isAnyBatchOrQuickRunning) {
            const shouldDisable = !location.pathname.includes('/stock/');
            if (batchBtn.disabled !== shouldDisable) batchBtn.disabled = shouldDisable;
        }
        const rtSingleBtn = document.getElementById('cm-btn-realtime-single');
        const klineSingleBtn = document.getElementById('cm-btn-kline-single');
        const marketSingleBtn = document.getElementById('cm-btn-market-kline-single');
        if (rtSingleBtn && rtSingleBtn.disabled !== isAnyBatchOrQuickRunning) {
            rtSingleBtn.disabled = isAnyBatchOrQuickRunning;
        }
        if (klineSingleBtn && klineSingleBtn.disabled !== isAnyBatchOrQuickRunning) {
            klineSingleBtn.disabled = isAnyBatchOrQuickRunning;
        }
        if (marketSingleBtn && marketSingleBtn.disabled !== isAnyBatchOrQuickRunning) {
            marketSingleBtn.disabled = isAnyBatchOrQuickRunning;
        }


        if (isExpanded && window.location.href.includes('/stock/') && modKey !== "realtime" && modKey !== null) {
            if (!document.body.classList.contains('cm-liberator-active')) {
                document.body.classList.add('cm-liberator-active');
            }
            document.querySelectorAll('thead').forEach(h => { if (h.style.transform !== 'none') { h.style.transform = 'none'; h.style.top = '0'; } });
        } else {
            if (document.body.classList.contains('cm-liberator-active')) {
                document.body.classList.remove('cm-liberator-active');
            }
        }
    }


    function setupHotkeySystem() {
        document.addEventListener('keydown', function(e) {
            const tag = e.target.tagName.toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) {
                return;
            }


            const matchHotkey = (hkString, ev) => {
                // HF-395-03: 熱鍵型別防禦加固
                if (typeof hkString !== 'string' || !hkString) return false;
                const s = hkString.toUpperCase();
                const requireCtrl = s.includes('^');
                const requireShift = s.includes('+');
                const requireAlt = s.includes('!');
                const targetKey = s.replace(/[\^\+\!]/g, '');


                return (ev.ctrlKey === requireCtrl) && (ev.shiftKey === requireShift) && (ev.altKey === requireAlt) && (!ev.metaKey) && (ev.key.toUpperCase() === targetKey);
            };


            if (matchHotkey(CONFIG.hotkey_single, e)) {
                e.preventDefault();
                const modKey = getCurrentPageModule();
                if (modKey) executeSinglePageScrape(modKey);
                else showToast("⚠️ 此頁面目前不支援單頁抓取");
            } else if (matchHotkey(CONFIG.hotkey_batch, e)) {
                e.preventDefault();
                const btn = document.getElementById('cm-btn-batch-exec');
                if(btn && !btn.disabled) btn.click();
            } else if (matchHotkey(CONFIG.hotkey_recopy, e)) {
                e.preventDefault();
                document.getElementById('cm-btn-recopy')?.click();
            }
        });
    }


    // BN-FIX-01: Worker 分頁僅注入遮罩樣式與執行任務，嚴禁建置 UI、熱鍵、Observer 與 applyAutoRoute
    if (window.name === 'CMScrapeWorker') {
        injectStyles();
        checkAndExecuteWorkerTask();
        return;
    }


    // 8th RISK-01: 主視窗冷啟動自動清理逾 180 秒之孤兒批次任務，並註冊手動解鎖選單命令
    const orphanTask = GM_getValue("cm_batch_task", null);
    if (orphanTask && orphanTask.active && (!orphanTask.startedAt || (Date.now() - orphanTask.startedAt > 180000))) {
        GM_setValue("cm_batch_task", null);
    }


    GM_registerMenuCommand("🔄 重置面板位置 (尋回 UI)", function() {
        const defaultPos = { top: 150, left: 200 };
        GM_setValue("panel_pos", defaultPos);
        GM_setValue("drawer_top", 200);


        const panel = document.getElementById('cm-main-panel');
        if (panel) {
            panel.style.top = defaultPos.top + 'px';
            panel.style.left = defaultPos.left + 'px';
        }
        const btn = document.getElementById('cm-drawer-btn');
        if (btn) btn.style.top = '200px';
        showToast("✅ 面板位置已重置為預設座標");
    });


    GM_registerMenuCommand("🔓 清除卡住的批次任務", function() {
        GM_setValue("cm_batch_task", null);
        if (batchMonitorTimer) {
            clearInterval(batchMonitorTimer);
            batchMonitorTimer = null;
        }
        if (singleScrapePoller) {
            clearInterval(singleScrapePoller);
            singleScrapePoller = null;
        }
        isStandaloneFinMindRunning = false;
        isQuickKlineRunning = false;
        isFinMindSingleBtnRunning = false;
        activeBatchRunId = "";
        activeQuickKlineRunId = "";
        activeStandaloneFmRunId = "";


        const batchBtn = document.getElementById('cm-btn-batch-exec');
        if (batchBtn) batchBtn.innerText = "⚡ 自動開頁彙整勾選資料";
        const rtBtn = document.getElementById('cm-btn-realtime-single');
        if (rtBtn) rtBtn.innerText = "⚡單抓";
        const kBtn = document.getElementById('cm-btn-kline-single');
        if (kBtn) kBtn.innerText = "⚡單抓";
        const mBtn = document.getElementById('cm-btn-market-kline-single');
        if (mBtn) mBtn.innerText = "⚡單抓";
        const fmBtn = document.getElementById('cm-btn-finmind-single');
        if (fmBtn) {
            fmBtn.disabled = false;
            fmBtn.innerText = "⚡單抓";
        }
        updateVisibility();
        showToast("✅ 已清除卡住的批次任務");
    });


    try {
        injectStyles();
        createUI();
        setupHotkeySystem();


        let timer = null;
        const observer = new MutationObserver(() => { if (timer) clearTimeout(timer); timer = setTimeout(updateVisibility, 600); });
        observer.observe(document.body, { childList: true, subtree: true });


        setInterval(() => {
            if (lastUrl !== location.href) {
                lastUrl = location.href;
                updateVisibility();
            }
        }, 1000);
        setTimeout(updateVisibility, 1500);
    } catch (initErr) {
        console.error("CM Scraper initMainApp Error:", initErr);
        if (document.body) {
            showToast("⚠️ 數據助手初始化異常，可從擴充選單嘗試重置面板位置", "error");
        }
    }
}


if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMainApp);
} else {
    initMainApp();
}