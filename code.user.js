// ==UserScript==
// @name         股市爆料同學會-自選股狙擊戰情室
// @namespace    http://tampermonkey.net/
// @version      2.2.8.1
// @description  全群組自選股盤後戰情看板、未除息(未來日程)嚴格過濾、原位微氣泡就近雙軌反饋、雙模視角切換(狙擊目標/殖利率分析)、標題列條件快選常駐與智慧互斥、A/B測試5/6欄多型適配Diff匯入、模組化群組匯出/匯入精靈、自訂群組數值化重排管理與更名、自訂群組批量管理與刪除、條件式智慧勾選器、今日除息時態與後目標自動切換、除息日即時局部刷新(含殖利率即時連動)、CSV報表匯出(RFC4180防禦)、7天快取清理、多行策略筆記全景Markdown雙模系統、全站快捷鍵呼出、純記憶體視覺排序、即時搜尋、零摩擦筆記輸入流、跨分頁互斥鎖與逐檔讀改寫防覆蓋
// @author       AI Helper & Architect
// @match        *://www.cmoney.tw/forum/*
// @icon         https://pic.imgdd.cc/item/698340fcd9c88c98816d3f74.png
// @grant        GM_addStyle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_setClipboard
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// @license      MIT
// @downloadURL https://update.greasyfork.org/scripts/591377/%E8%82%A1%E5%B8%82%E7%88%86%E6%96%99%E5%90%8C%E5%AD%B8%E6%9C%83-%E8%87%AA%E9%81%B8%E8%82%A1%E7%8B%99%E6%93%8A%E6%88%B0%E6%83%85%E5%AE%A4.user.js
// @updateURL https://update.greasyfork.org/scripts/591377/%E8%82%A1%E5%B8%82%E7%88%86%E6%96%99%E5%90%8C%E5%AD%B8%E6%9C%83-%E8%87%AA%E9%81%B8%E8%82%A1%E7%8B%99%E6%93%8A%E6%88%B0%E6%83%85%E5%AE%A4.meta.js
// ==/UserScript==


(function () {
    'use strict';


    /* ==========================================================================
       1. 常數定義、Schema 升級與資料庫初始化 (Schema v2.2.8.1)
       ========================================================================== */
    const DB_KEY = 'ws_sniper_database_v200';
    const DB_BACKUP_KEY = 'ws_sniper_database_backup_v200';
    const EX_CACHE_KEY = 'ws_exdate_cache_v130';
    const POS_KEY = 'ws_btn_pos';
    const VIEW_STATE_KEY = 'ws_view_state_v200';
    const WS_UPDATE_LOCK_KEY = 'ws_update_lock';
    const WS_UPDATE_LOCK_TTL = 60000;
    const CURRENT_TAB_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;


    const DEFAULT_DB = {
        lastUpdateDate: '',
        autoDailyUpdate: false,
        defaultViewMode: 'target', // 'target' | 'yield'
        hotkeyToggle: '!w',        // 全域呼出快捷鍵 (AHK 語法: ^=Ctrl, !=Alt, +=Shift)
        autoOpenNoteOnSingleAdd: false, // 單檔新增標的成功時自動開啟筆記
        showTitleQuickSelect: true, // 於標題列常駐顯示條件快選按鈕
        fontSizeBase: 13,
        fontSizeNote: 14,
        yieldThresholdHigh: 7.0,
        yieldThresholdMid: 5.0,
        yieldColorHigh: '#f43f5e',
        yieldColorMid: '#fbbf24',
        yieldColorNorm: '#38bdf8',
        yieldColorZero: '#64748b',
        yieldPastBrackets: true,
        yieldPastDimming: true,
        customGroups: ['核心存股', '低接觀察', '高股息ETF'],
        customGroupStocks: {
            '核心存股': [],
            '低接觀察': [],
            '高股息ETF': []
        },
        groups: {},
        stocks: {}
    };


    let isScraping = false;
    let isEditMode = false;
    let currentGroupFilter = 'ALL';
    let currentStatusFilter = 'ALL';
    let currentViewMode = 'target'; // 'target' | 'yield'
    let currentSearchKeyword = '';  // 即時搜尋關鍵字 (純記憶體)
    let currentSortColumn = null;   // 單欄視覺即時排序欄位 (純記憶體)
    let currentSortOrder = 'default'; // 'desc' | 'asc' | 'default'
    let activeEditingNoteCode = null;
    let originalNoteText = ''; // 未保存變更防呆比對基準
    let isNotePreviewMode = false; // 大筆記彈窗雙模狀態：false=編輯模式, true=預覽模式
    let currentDiffData = null;
    let pendingImportBundle = null; // 暫存匯入精靈解析之策略包
    let cachedHotkeyObj = null; // 模組級已解析熱鍵快取
    let hasShownSanitizeToast = false; // 模組級異常代碼清理單次提示守衛


    /* ==========================================================================
       2. 樣式隔離注入 (GM_addStyle)
       ========================================================================== */
    GM_addStyle(`
        /* 全域 CSS 變數：支援字級與殖利率動態色票 */
        :root {
            --ws-font-size-base: 13px;
            --ws-font-size-note: 14px;
            --ws-yield-high-color: #f43f5e;
            --ws-yield-mid-color: #fbbf24;
            --ws-yield-norm-color: #38bdf8;
            --ws-yield-zero-color: #64748b;
        }
        #ws-main-panel {
            font-size: var(--ws-font-size-base) !important;
            max-width: 1680px !important;
            width: 96vw !important;
        }
        .ws-table, .ws-input, .ws-select, .ws-btn {
            font-size: var(--ws-font-size-base) !important;
        }
        #ws-note-zoom-textarea, #ws-note-zoom-preview {
            font-size: var(--ws-font-size-note) !important;
        }

        /* 💥 核心防禦：通用隱藏規則與所有彈窗/工具列隱藏權重防禦 */
        .ws-hidden,
        #ws-main-panel.ws-hidden,
        .ws-modal-card.ws-hidden,
        #ws-settings-modal.ws-hidden,
        #ws-diff-modal.ws-hidden,
        #ws-add-modal.ws-hidden,
        #ws-note-zoom-modal.ws-hidden,
        #ws-export-wizard-modal.ws-hidden,
        #ws-import-wizard-modal.ws-hidden,
        #ws-note-hover-preview.ws-hidden,
        #ws-note-zoom-textarea.ws-hidden,
        #ws-note-zoom-preview.ws-hidden,
        #ws-btn-clear-search.ws-hidden,
        #ws-title-quick-select.ws-hidden,
        #ws-batch-quick-select-group.ws-hidden {
            display: none !important;
        }

        /* 懸浮按鈕 */
        #ws-float-btn {
            position: fixed;
            width: 48px;
            height: 48px;
            border-radius: 50%;
            background: linear-gradient(135deg, #1e293b, #0f172a);
            color: #38bdf8;
            border: 2px solid #38bdf8;
            font-size: 22px;
            cursor: pointer;
            z-index: 999997;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.4);
            display: flex;
            align-items: center;
            justify-content: center;
            user-select: none;
            transition: transform 0.15s ease, box-shadow 0.15s ease;
        }
        #ws-float-btn:hover {
            transform: scale(1.08);
            box-shadow: 0 6px 20px rgba(56, 189, 248, 0.4);
        }
        #ws-float-btn:active { transform: scale(0.95); }

        /* Toast 訊息 */
        #ws-toast-container {
            position: fixed;
            top: 24px;
            right: 24px;
            z-index: 1000010;
            display: flex;
            flex-direction: column;
            gap: 10px;
            pointer-events: none;
        }
        .ws-toast {
            padding: 12px 20px;
            border-radius: 8px;
            color: #ffffff;
            font-size: 14px;
            font-weight: 500;
            background: rgba(15, 23, 42, 0.95);
            box-shadow: 0 4px 16px rgba(0,0,0,0.3);
            border-left: 4px solid #38bdf8;
            transition: opacity 0.3s ease, transform 0.3s ease;
            pointer-events: auto;
        }
        .ws-toast-error { border-left-color: #ef4444; }
        .ws-toast-success { border-left-color: #10b981; }
        .ws-toast-fade {
            opacity: 0;
            transform: translateY(-8px);
        }

        /* 原位微氣泡通知 (In-Place Contextual Toast, 妥協案 20) */
        .ws-inplace-toast {
            position: fixed;
            z-index: 1000020;
            padding: 5px 10px;
            border-radius: 6px;
            background: rgba(15, 23, 42, 0.96);
            color: #f8fafc;
            border: 1px solid #38bdf8;
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.6), 0 0 8px rgba(56, 189, 248, 0.3);
            font-size: 12px !important;
            font-weight: 600;
            white-space: nowrap;
            pointer-events: none !important;
            user-select: none !important;
            animation: ws-inplace-float-up 1.8s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .ws-inplace-toast-error {
            border-color: #ef4444 !important;
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.6), 0 0 8px rgba(239, 68, 68, 0.3) !important;
        }
        @keyframes ws-inplace-float-up {
            0% {
                opacity: 0;
                transform: translateY(6px) scale(0.92);
            }
            15% {
                opacity: 1;
                transform: translateY(0) scale(1);
            }
            75% {
                opacity: 1;
                transform: translateY(-4px) scale(1);
            }
            100% {
                opacity: 0;
                transform: translateY(-12px) scale(0.96);
            }
        }

        /* 智能視口防溢出懸浮預覽氣泡 */
        #ws-note-hover-preview {
            position: fixed;
            z-index: 1000030;
            max-width: 460px;
            min-width: 260px;
            max-height: 280px;
            background: rgba(15, 23, 42, 0.97);
            border: 1px solid #0284c7;
            border-radius: 8px;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.75), 0 0 12px rgba(2, 132, 199, 0.35);
            padding: 10px 12px;
            display: flex;
            flex-direction: column;
            gap: 6px;
            pointer-events: none !important;
            user-select: none !important;
            backdrop-filter: blur(4px);
            transition: opacity 0.15s ease;
        }
        .ws-preview-header {
            font-size: 12px;
            font-weight: 700;
            color: #38bdf8;
            border-bottom: 1px solid #334155;
            padding-bottom: 4px;
            display: flex;
            justify-content: space-between;
        }
        .ws-preview-body {
            font-size: 12px;
            color: #e2e8f0;
            line-height: 1.5;
            white-space: pre-wrap;
            word-break: break-word;
            overflow-y: hidden;
            max-height: 200px;
        }
        .ws-preview-footer {
            font-size: 11px;
            color: #94a3b8;
            border-top: 1px dashed #334155;
            padding-top: 4px;
            text-align: right;
        }

        /* 背景遮罩 */
        #ws-modal-overlay {
            position: fixed;
            top: 0; left: 0;
            width: 100vw; height: 100vh;
            background: rgba(0, 0, 0, 0.75);
            backdrop-filter: blur(4px);
            z-index: 999998;
        }
        #ws-modal-overlay.ws-hidden { display: none !important; }

        /* 戰情室主面板 */
        #ws-main-panel {
            position: fixed;
            top: 50%; left: 50%;
            transform: translate(-50%, -50%);
            height: 88vh;
            background: #0f172a;
            color: #e2e8f0;
            border-radius: 16px;
            border: 1px solid #334155;
            box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.8);
            z-index: 999999;
            display: flex;
            flex-direction: column;
            overflow: hidden;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }

        /* 工具列 */
        .ws-panel-header {
            padding: 12px 20px;
            background: #1e293b;
            border-bottom: 1px solid #334155;
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 10px;
        }
        .ws-title-wrap {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 10px 12px;
        }
        .ws-title {
            font-size: 18px;
            font-weight: 700;
            color: #f8fafc;
            letter-spacing: 0.5px;
        }
        .ws-last-update {
            font-size: 12px;
            color: #94a3b8;
        }
        #ws-title-quick-select {
            display: inline-flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
        }
        .ws-controls {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }
        .ws-select, .ws-btn {
            background: #334155;
            color: #f8fafc;
            border: 1px solid #475569;
            padding: 6px 12px;
            border-radius: 6px;
            font-size: 13px;
            cursor: pointer;
            outline: none;
            transition: all 0.2s ease;
        }
        .ws-select:hover, .ws-btn:hover {
            background: #475569;
            border-color: #64748b;
        }
        .ws-select:disabled, .ws-btn:disabled {
            opacity: 0.5;
            cursor: not-allowed;
        }
        .ws-btn-primary {
            background: #0284c7;
            border-color: #0369a1;
            font-weight: 600;
        }
        .ws-btn-primary:hover { background: #0369a1; }
        .ws-btn-danger {
            background: #dc2626;
            border-color: #b91c1c;
            font-weight: 600;
        }
        .ws-btn-danger:hover { background: #b91c1c; }
        .ws-btn-edit-active {
            background: #eab308;
            border-color: #ca8a04;
            color: #0f172a;
            font-weight: 700;
        }
        .ws-close-btn {
            font-size: 24px;
            background: none;
            border: none;
            color: #94a3b8;
            cursor: pointer;
            padding: 0 4px;
            line-height: 1;
        }
        .ws-close-btn:hover { color: #f8fafc; }

        /* 全庫更新按鈕 Loading 狀態 */
        .ws-btn-loading {
            animation: ws-btn-pulse 1.5s infinite ease-in-out !important;
            opacity: 0.85 !important;
            cursor: wait !important;
            pointer-events: none !important;
        }

        @keyframes ws-btn-pulse {
            0% {
                background-color: #0284c7;
                border-color: #0369a1;
                box-shadow: 0 0 0 0 rgba(2, 132, 199, 0.7);
            }
            50% {
                background-color: #0ea5e9;
                border-color: #38bdf8;
                box-shadow: 0 0 10px 3px rgba(14, 165, 233, 0.5);
            }
            100% {
                background-color: #0284c7;
                border-color: #0369a1;
                box-shadow: 0 0 0 0 rgba(2, 132, 199, 0);
            }
        }

        /* 視角切換器按鈕群 */
        .ws-view-switch-group {
            display: inline-flex;
            background: #0f172a;
            border: 1px solid #334155;
            border-radius: 6px;
            padding: 2px;
            gap: 2px;
        }
        .ws-btn-switch {
            background: transparent;
            border: none;
            color: #94a3b8;
            padding: 4px 10px;
            font-size: 12px !important;
            border-radius: 4px;
            cursor: pointer;
            transition: all 0.2s ease;
            white-space: nowrap;
        }
        .ws-btn-switch:hover {
            color: #f8fafc;
            background: rgba(51, 65, 85, 0.5);
        }
        .ws-btn-switch.active {
            background: #0284c7;
            color: #ffffff;
            font-weight: 600;
        }

        /* 頂部即時搜尋框 */
        .ws-search-wrap {
            position: relative;
            display: inline-flex;
            align-items: center;
        }
        #ws-search-input {
            background: #0f172a;
            border: 1px solid #334155;
            border-radius: 6px;
            color: #f8fafc;
            padding: 4px 22px 4px 8px;
            width: 135px;
            font-size: 12px !important;
            outline: none;
            transition: all 0.2s ease;
        }
        #ws-search-input:focus {
            border-color: #38bdf8;
            width: 175px;
            box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
        }
        #ws-btn-clear-search {
            position: absolute;
            right: 6px;
            background: none;
            border: none;
            color: #64748b;
            cursor: pointer;
            font-size: 13px;
            padding: 0;
            line-height: 1;
        }
        #ws-btn-clear-search:hover { color: #f8fafc; }

        /* 批量操作懸浮工具列 (負下外距 -1px 咬合消除表頭穿透微隙) */
        .ws-batch-bar {
            background: #1e293b;
            border: 1px solid #0284c7;
            border-radius: 8px;
            padding: 6px 14px;
            margin: 8px 20px -1px 20px !important;
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 13px;
            color: #f8fafc;
            box-shadow: 0 4px 12px rgba(2, 132, 199, 0.2);
            flex-wrap: wrap;
            gap: 8px;
        }
        .ws-batch-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
        #ws-batch-quick-select-group {
            display: inline-flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
        }
        .ws-batch-divider { color: #475569; margin: 0 4px; }

        .ws-btn-filter-today {
            color: #f59e0b !important;
            border-color: #78350f !important;
            background: rgba(120, 53, 15, 0.25) !important;
        }
        .ws-btn-filter-today:hover {
            background: rgba(245, 158, 11, 0.3) !important;
            color: #fbbf24 !important;
            border-color: #f59e0b !important;
        }

        .ws-btn-filter-near {
            color: #facc15 !important;
            border-color: #713f12 !important;
            background: rgba(113, 63, 18, 0.25) !important;
        }
        .ws-btn-filter-near:hover {
            background: rgba(250, 204, 21, 0.3) !important;
            color: #fef08a !important;
            border-color: #facc15 !important;
        }

        .ws-btn-filter-passed {
            color: #94a3b8 !important;
            border-color: #334155 !important;
            background: rgba(51, 65, 85, 0.3) !important;
        }
        .ws-btn-filter-passed:hover {
            background: rgba(71, 85, 105, 0.5) !important;
            color: #f8fafc !important;
            border-color: #64748b !important;
        }

        .ws-btn-filter-buy {
            color: #4ade80 !important;
            border-color: #14532d !important;
            background: rgba(20, 83, 45, 0.25) !important;
        }
        .ws-btn-filter-buy:hover {
            background: rgba(74, 222, 128, 0.3) !important;
            color: #86efac !important;
            border-color: #4ade80 !important;
        }

        .ws-select-mini {
            min-height: 2.2em;
            height: auto !important;
            padding: 0.2em 0.5em !important;
            box-sizing: border-box;
            font-size: 12px;
        }

        /* 表格區與排序表頭 (Sleipnir 4.x 16px 天幕遮罩與防折行) */
        .ws-table-container {
            flex: 1;
            overflow-y: auto;
            padding: 0 20px 10px 20px !important;
            background: #0f172a;
            position: relative;
        }
        .ws-table {
            width: 100%;
            border-collapse: collapse;
            text-align: left;
            font-size: 13px;
        }
        .ws-table th {
            background: #1e293b !important;
            color: #94a3b8;
            font-weight: 600;
            padding: 10px 8px;
            position: sticky !important;
            top: 0 !important;
            z-index: 20 !important;
            border-bottom: 2px solid #334155;
            white-space: nowrap;
            box-shadow: 0 2px 4px rgba(0, 0, 0, 0.4);
        }
        .ws-table th::before {
            content: "";
            position: absolute;
            top: -16px;
            left: 0;
            right: 0;
            height: 16px;
            background: #1e293b !important;
            z-index: 25 !important;
            pointer-events: none;
        }
        .ws-cell-exstatus {
            white-space: nowrap;
        }
        .ws-sortable-th {
            cursor: pointer;
            user-select: none;
            transition: color 0.15s ease;
        }
        .ws-sortable-th:hover {
            color: #38bdf8 !important;
        }
        .ws-sort-indicator {
            font-size: 10px;
            margin-left: 3px;
            color: #38bdf8;
        }

        .ws-table td {
            padding: 6px 8px;
            border-bottom: 1px solid #1e293b;
            color: #cbd5e1;
            vertical-align: middle;
        }
        .ws-table tr:hover td {
            background: rgba(51, 65, 85, 0.45);
        }

        /* 標的連結 */
        .ws-stock-link {
            color: #38bdf8;
            text-decoration: none;
            font-weight: 600;
        }
        .ws-stock-link:hover { text-decoration: underline; }

        /* 漲跌與殖利率動態顏色 */
        .ws-price-up { color: #ef4444 !important; font-weight: 600; }
        .ws-price-down { color: #22c55e !important; font-weight: 600; }
        .ws-price-flat { color: #94a3b8 !important; }

        .ws-yield-high { color: var(--ws-yield-high-color) !important; font-weight: 700; }
        .ws-yield-mid  { color: var(--ws-yield-mid-color) !important; font-weight: 600; }
        .ws-yield-norm { color: var(--ws-yield-norm-color) !important; }
        .ws-yield-zero { color: var(--ws-yield-zero-color) !important; }

        .ws-yield-past {
            opacity: 0.65 !important;
            font-style: normal;
            letter-spacing: -0.2px;
        }

        /* 輸入框 */
        .ws-input {
            background: #1e293b;
            border: 1px solid #334155;
            border-radius: 6px;
            color: #f8fafc;
            padding: 5px 6px;
            width: 5.5em;
            font-size: 13px;
            text-align: right;
            outline: none;
            box-sizing: border-box;
        }
        .ws-input:focus {
            border-color: #38bdf8;
            box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
        }
        .ws-input-exdate {
            width: 8.8em !important;
            min-width: 115px;
            text-align: center;
        }
        .ws-note-cell-wrap {
            display: flex;
            align-items: center;
            gap: 4px;
        }
        .ws-note-input {
            flex: 1;
            min-width: 140px;
            text-align: left;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            cursor: pointer;
        }
        .ws-note-zoom-btn {
            background: #334155;
            border: 1px solid #475569;
            color: #94a3b8;
            border-radius: 4px;
            padding: 4px 6px;
            font-size: 11px;
            cursor: pointer;
        }
        .ws-note-zoom-btn:hover {
            background: #0284c7;
            color: #ffffff;
        }
        .ws-group-item-select {
            background: #1e293b;
            color: #cbd5e1;
            border: 1px solid #334155;
            border-radius: 6px;
            padding: 4px 6px;
            font-size: 12px;
            outline: none;
            max-width: 110px;
        }

        /* 警示徽章 */
        .ws-badge {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 3px 8px;
            border-radius: 9999px;
            font-size: 12px;
            font-weight: 600;
            white-space: nowrap;
        }
        .ws-badge-buy { background: rgba(34, 197, 94, 0.2); color: #4ade80; border: 1px solid rgba(74, 222, 128, 0.3); }
        .ws-badge-near { background: rgba(234, 179, 8, 0.2); color: #facc15; border: 1px solid rgba(250, 204, 21, 0.3); }
        .ws-badge-wait { background: rgba(148, 163, 184, 0.15); color: #94a3b8; }

        /* 排序操作按鈕 */
        .ws-order-btn-group {
            display: flex;
            gap: 2px;
        }
        .ws-btn-mini {
            background: #334155;
            color: #f8fafc;
            border: 1px solid #475569;
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 11px;
            cursor: pointer;
        }
        .ws-btn-mini:hover:not(:disabled) { background: #0284c7; }
        .ws-btn-mini:disabled {
            opacity: 0.25;
            cursor: not-allowed;
        }

        /* 彈窗卡片通用 */
        .ws-modal-card {
            position: absolute;
            background: #1e293b;
            border: 1px solid #475569;
            border-radius: 12px;
            box-shadow: 0 10px 25px rgba(0,0,0,0.6);
            z-index: 1000001;
            display: flex;
            flex-direction: column;
            gap: 12px;
            padding: 16px;
        }
        .ws-modal-title {
            font-weight: 700;
            font-size: 14px;
            color: #f8fafc;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .ws-custom-input {
            width: 100%;
            box-sizing: border-box;
            background: #0f172a;
            border: 1px solid #334155;
            color: #f8fafc;
            padding: 8px;
            border-radius: 6px;
            font-size: 13px;
            outline: none;
            resize: vertical;
        }
        .ws-custom-input:focus { border-color: #38bdf8; }

        #ws-add-modal {
            top: 55px;
            right: 180px;
            width: 360px;
        }

        /* 現代化頁籤式設定面板 */
        #ws-settings-modal {
            position: fixed;
            top: 50%; left: 50%;
            transform: translate(-50%, -50%);
            width: 640px;
            height: 480px;
            padding: 0;
            display: flex;
            flex-direction: column;
            z-index: 1000008;
            overflow: hidden;
        }
        .ws-settings-header {
            padding: 12px 16px;
            background: #1e293b;
            border-bottom: 1px solid #334155;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .ws-settings-body {
            display: flex;
            flex: 1;
            overflow: hidden;
        }
        .ws-settings-sidebar {
            width: 140px;
            background: #0f172a;
            border-right: 1px solid #334155;
            display: flex;
            flex-direction: column;
            padding: 8px 0;
        }
        .ws-settings-tab-btn {
            padding: 10px 16px;
            text-align: left;
            background: none;
            border: none;
            color: #94a3b8;
            cursor: pointer;
            font-size: 13px;
            font-weight: 500;
            transition: all 0.2s;
        }
        .ws-settings-tab-btn:hover { background: #1e293b; color: #f8fafc; }
        .ws-settings-tab-btn.active {
            background: #1e293b;
            color: #38bdf8;
            border-left: 3px solid #38bdf8;
            font-weight: 700;
        }
        .ws-settings-content {
            flex: 1;
            padding: 16px 20px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 14px;
        }
        .ws-settings-section { display: none; }
        .ws-settings-section.active { display: flex; flex-direction: column; gap: 12px; }

        .ws-theme-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
            font-size: 13px;
            color: #cbd5e1;
        }
        .ws-theme-controls {
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .ws-color-picker-wrap {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            background: #0f172a;
            border: 1px solid #334155;
            border-radius: 6px;
            padding: 2px 4px;
        }
        .ws-color-input {
            -webkit-appearance: none;
            -moz-appearance: none;
            appearance: none;
            width: 22px;
            height: 22px;
            background: none;
            border: none;
            cursor: pointer;
            padding: 0;
        }
        .ws-color-input::-webkit-color-swatch-wrapper { padding: 0; }
        .ws-color-input::-webkit-color-swatch {
            border: 1px solid #475569;
            border-radius: 4px;
        }
        .ws-hex-input {
            width: 60px;
            background: #1e293b;
            border: 1px solid #334155;
            color: #f8fafc;
            border-radius: 4px;
            padding: 2px 4px;
            font-size: 11px;
            text-align: center;
            font-family: monospace;
        }
        .ws-threshold-input {
            width: 48px;
            background: #1e293b;
            border: 1px solid #334155;
            color: #f8fafc;
            border-radius: 4px;
            padding: 2px 4px;
            font-size: 12px;
            text-align: right;
        }

        .ws-font-stepper {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            background: #0f172a;
            border: 1px solid #334155;
            border-radius: 6px;
            padding: 2px 8px;
        }
        .ws-font-stepper button {
            background: none;
            border: none;
            color: #38bdf8;
            cursor: pointer;
            font-weight: bold;
            font-size: 14px;
            padding: 2px 6px;
        }
        .ws-font-stepper button:hover {
            color: #ffffff;
        }

        .ws-sort-item-row {
            display: flex;
            align-items: center;
            gap: 8px;
            background: #0f172a;
            border: 1px solid #334155;
            border-radius: 6px;
            padding: 4px 8px;
        }
        .ws-group-item-check {
            cursor: pointer;
            transform: scale(1.1);
        }
        .ws-sort-number-input {
            width: 38px !important;
            background: #1e293b;
            border: 1px solid #475569;
            border-radius: 4px;
            color: #f8fafc;
            text-align: center;
            font-weight: 700;
            padding: 3px 0;
            font-size: 13px;
            outline: none;
        }
        .ws-sort-number-input:focus {
            border-color: #38bdf8;
            box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
        }
        .ws-sort-group-name {
            flex: 1;
            font-size: 13px;
            color: #f8fafc;
            font-weight: 500;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .ws-btn-rename-group {
            background: none;
            border: none;
            color: #38bdf8;
            cursor: pointer;
            font-size: 14px;
            padding: 2px 6px;
            border-radius: 4px;
        }
        .ws-btn-rename-group:hover {
            background: rgba(56, 189, 248, 0.2);
        }
        .ws-btn-del-group {
            background: none;
            border: none;
            color: #ef4444;
            cursor: pointer;
            font-size: 14px;
            padding: 2px 6px;
            border-radius: 4px;
        }
        .ws-btn-del-group:hover {
            background: rgba(239, 68, 68, 0.2);
        }

        /* Diff 彈窗 */
        .ws-diff-modal {
            position: fixed;
            top: 50%; left: 50%;
            transform: translate(-50%, -50%);
            width: 580px;
            max-height: 85vh;
            z-index: 1000005;
            box-shadow: 0 25px 50px rgba(0,0,0,0.85);
        }
        .ws-diff-top-toolbar {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 6px 4px;
            background: #1e293b;
            border-radius: 6px;
            margin: 4px 0 8px 0;
        }
        .ws-diff-list-container {
            max-height: 380px;
            overflow-y: auto;
            border: 1px solid #334155;
            border-radius: 6px;
            padding: 8px;
            background: #0f172a;
            font-size: 13px;
            display: flex;
            flex-direction: column;
            gap: 6px;
        }
        .ws-diff-item {
            padding: 6px 10px;
            border-radius: 4px;
            background: #1e293b;
            border: 1px solid #334155;
        }
        .ws-diff-item-row {
            display: flex;
            align-items: flex-start;
            gap: 10px;
        }
        .ws-diff-group-check {
            margin-top: 3px;
            cursor: pointer;
            transform: scale(1.15);
        }
        .ws-diff-item-content {
            flex: 1;
            display: flex;
            flex-direction: column;
            gap: 3px;
        }
        .ws-diff-item-title {
            font-weight: 600;
            color: #38bdf8;
        }
        .ws-diff-tag-new { color: #4ade80; font-weight: 600; }
        .ws-diff-tag-del { color: #f87171; font-weight: 600; }
        .ws-diff-tag-same { color: #94a3b8; }
        .ws-diff-footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }

        /* 策略筆記全景自適應視窗 */
        .ws-note-zoom-modal {
            position: fixed;
            top: 50%; left: 50%;
            transform: translate(-50%, -50%);
            width: min(1100px, 94vw) !important;
            max-width: 1200px;
            min-width: 380px;
            height: auto;
            max-height: 86vh;
            z-index: 1000006;
            box-shadow: 0 25px 60px rgba(0,0,0,0.9);
            border: 1px solid #0284c7;
            display: flex;
            flex-direction: column;
            gap: 10px;
            padding: 16px 20px;
        }
        .ws-note-zoom-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 1px solid #334155;
            padding-bottom: 8px;
            flex-wrap: wrap;
            gap: 8px;
        }
        .ws-note-zoom-tools {
            display: flex;
            align-items: center;
            gap: 10px;
        }
        .ws-note-zoom-hint {
            font-size: 11px;
            color: #94a3b8;
        }
        #ws-note-zoom-textarea {
            flex: 1;
            min-height: 480px;
            resize: vertical;
            line-height: 1.6;
            padding: 12px;
            background: #090d16;
            border: 1px solid #334155;
            color: #f8fafc;
            border-radius: 6px;
            box-sizing: border-box;
            outline: none;
            font-family: inherit;
        }
        #ws-note-zoom-textarea:focus {
            border-color: #38bdf8;
            box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
        }

        /* 筆記 Markdown 雙模預覽展示區與擴充語法 (研報級排版擴充) */
        #ws-note-zoom-preview {
            flex: 1;
            min-height: 480px;
            max-height: 60vh;
            overflow-y: auto;
            padding: 14px 18px;
            background: #090d16;
            border: 1px solid #334155;
            border-radius: 6px;
            line-height: 1.7;
            color: #f8fafc;
            box-sizing: border-box;
            word-break: break-word;
        }
        .ws-md-h4 {
            font-weight: 700;
            color: #38bdf8;
            margin: 8px 0 4px 0;
            font-size: 1.15em;
        }
        .ws-md-bold {
            color: #fbbf24;
            font-weight: 700;
        }
        .ws-md-li {
            padding-left: 12px;
            color: #e2e8f0;
            margin: 2px 0;
        }
        .ws-md-code {
            background: rgba(56, 189, 248, 0.15);
            color: #38bdf8;
            border: 1px solid rgba(56, 189, 248, 0.3);
            padding: 1px 5px;
            border-radius: 4px;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 0.9em;
            margin: 0 2px;
        }
        .ws-md-hr {
            border: 0;
            border-top: 1px dashed #334155;
            margin: 10px 0;
        }

        /* Markdown 階梯決策表格 */
        .ws-md-table-wrap {
            width: 100%;
            overflow-x: auto;
            margin: 10px 0;
            border: 1px solid #334155;
            border-radius: 6px;
            background: #0b1120;
        }
        .ws-md-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 0.92em;
            color: #cbd5e1;
            text-align: left;
        }
        .ws-md-table th {
            background: #1e293b !important;
            color: #38bdf8 !important;
            font-weight: 700;
            padding: 8px 10px;
            border-bottom: 2px solid #334155;
            white-space: nowrap;
        }
        .ws-md-table td {
            padding: 8px 10px;
            border-bottom: 1px solid #1e293b;
            line-height: 1.5;
            vertical-align: top;
        }
        .ws-md-table tr:nth-child(even) td {
            background: rgba(30, 41, 59, 0.35);
        }
        .ws-md-table tr:hover td {
            background: rgba(56, 189, 248, 0.08);
        }

        /* 區塊引言 / 機構審查放行重點框 */
        .ws-md-quote {
            border-left: 3px solid #38bdf8;
            background: rgba(15, 23, 42, 0.7);
            padding: 6px 12px;
            margin: 6px 0;
            border-radius: 0 6px 6px 0;
            color: #cbd5e1;
            font-size: 0.95em;
            line-height: 1.55;
        }

        /* 情境壓力測試 / 數學估值公式卡片 */
        .ws-md-math-block {
            background: #0f172a;
            border: 1px solid #1e293b;
            border-left: 3px solid #fbbf24;
            border-radius: 4px;
            padding: 8px 12px;
            margin: 6px 0;
            font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
            font-size: 0.9em;
            color: #f1f5f9;
            overflow-x: auto;
            line-height: 1.6;
        }

        .ws-note-zoom-footer {
            display: flex;
            justify-content: flex-end;
            gap: 8px;
            padding-top: 4px;
        }
    `);


    /* ==========================================================================
       3. 核心安全管線、原位微氣泡與工具函式
       ========================================================================== */
    function escapeHtml(str) {
        if (str == null) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }


    function parseNumeric(str) {
        if (str == null) return 0;
        const cleaned = String(str).replace(/[,，]/g, '').replace(/[+,%]/g, '').trim();
        const val = parseFloat(cleaned);
        return isNaN(val) ? 0 : val;
    }


    function parseLocalDate(dateStr) {
        if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
        const [year, month, day] = dateStr.split('-').map(Number);
        const d = new Date(year, month - 1, day);
        d.setHours(0, 0, 0, 0);
        return d;
    }


    function getTodayISO() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }


    function applyFontSizes(base, note) {
        document.documentElement.style.setProperty('--ws-font-size-base', `${base}px`);
        document.documentElement.style.setProperty('--ws-font-size-note', `${note}px`);
    }


    function applyYieldTheme(db) {
        const root = document.documentElement;
        root.style.setProperty('--ws-yield-high-color', db.yieldColorHigh || '#f43f5e');
        root.style.setProperty('--ws-yield-mid-color', db.yieldColorMid || '#fbbf24');
        root.style.setProperty('--ws-yield-norm-color', db.yieldColorNorm || '#38bdf8');
        root.style.setProperty('--ws-yield-zero-color', db.yieldColorZero || '#64748b');
    }


    function applyTitleQuickSelectVisibility(show) {
        const isShow = show !== false;
        const titleQuickSelect = document.getElementById('ws-title-quick-select');
        const batchQuickGroup = document.getElementById('ws-batch-quick-select-group');
        if (titleQuickSelect) {
            titleQuickSelect.classList.toggle('ws-hidden', !isShow);
        }
        if (batchQuickGroup) {
            batchQuickGroup.classList.toggle('ws-hidden', isShow);
        }
    }


    function findTableRowByCode(code) {
        const rows = document.querySelectorAll('#ws-table-body tr[data-code]');
        for (let i = 0; i < rows.length; i++) {
            if (rows[i].getAttribute('data-code') === code) {
                return rows[i];
            }
        }
        return null;
    }


    function sanitizeConfig(db, meta = null) {
        let repaired = false;
        let removedCount = 0;


        if (!db || typeof db !== 'object' || Array.isArray(db)) {
            db = JSON.parse(JSON.stringify(DEFAULT_DB));
            repaired = true;
        }
        if (!db.customGroups || !Array.isArray(db.customGroups)) {
            db.customGroups = [...DEFAULT_DB.customGroups];
            repaired = true;
        }
        if (!db.customGroupStocks || typeof db.customGroupStocks !== 'object' || Array.isArray(db.customGroupStocks)) {
            db.customGroupStocks = {};
            repaired = true;
        }
        db.customGroups.forEach(g => {
            if (!Array.isArray(db.customGroupStocks[g])) {
                db.customGroupStocks[g] = [];
                repaired = true;
            } else {
                const cleaned = [];
                db.customGroupStocks[g].forEach(rawC => {
                    const c = String(rawC || '').trim().toUpperCase();
                    if (!/^[A-Z0-9]+$/.test(c)) {
                        removedCount++;
                        repaired = true;
                        return;
                    }
                    if (String(rawC) !== c || cleaned.includes(c)) {
                        repaired = true;
                    }
                    if (!cleaned.includes(c)) cleaned.push(c);
                });
                db.customGroupStocks[g] = cleaned;
            }
        });
        if (!db.groups || typeof db.groups !== 'object' || Array.isArray(db.groups)) {
            db.groups = {};
            repaired = true;
        }
        Object.keys(db.groups).forEach(g => {
            if (!Array.isArray(db.groups[g])) {
                db.groups[g] = [];
                repaired = true;
            } else {
                const cleaned = [];
                db.groups[g].forEach(rawC => {
                    const c = String(rawC || '').trim().toUpperCase();
                    if (!/^[A-Z0-9]+$/.test(c)) {
                        removedCount++;
                        repaired = true;
                        return;
                    }
                    if (String(rawC) !== c || cleaned.includes(c)) {
                        repaired = true;
                    }
                    if (!cleaned.includes(c)) cleaned.push(c);
                });
                db.groups[g] = cleaned;
            }
        });
        if (!db.stocks || typeof db.stocks !== 'object' || Array.isArray(db.stocks)) {
            db.stocks = {};
            repaired = true;
        }


        if (!db.fontSizeBase) { db.fontSizeBase = 13; repaired = true; }
        if (!db.fontSizeNote) { db.fontSizeNote = 14; repaired = true; }
        if (!db.defaultViewMode || (db.defaultViewMode !== 'target' && db.defaultViewMode !== 'yield')) {
            db.defaultViewMode = 'target';
            repaired = true;
        }
        if (!db.hotkeyToggle) { db.hotkeyToggle = '!w'; repaired = true; }
        if (typeof db.autoOpenNoteOnSingleAdd !== 'boolean') {
            db.autoOpenNoteOnSingleAdd = !!db.autoOpenNoteOnSingleAdd;
            repaired = true;
        }
        if (db.showTitleQuickSelect == null) {
            db.showTitleQuickSelect = true;
            repaired = true;
        } else if (typeof db.showTitleQuickSelect !== 'boolean') {
            db.showTitleQuickSelect = !!db.showTitleQuickSelect;
            repaired = true;
        }


        if (db.yieldThresholdHigh == null) { db.yieldThresholdHigh = 7.0; repaired = true; }
        if (db.yieldThresholdMid == null) { db.yieldThresholdMid = 5.0; repaired = true; }
        if (!db.yieldColorHigh) { db.yieldColorHigh = '#f43f5e'; repaired = true; }
        if (!db.yieldColorMid) { db.yieldColorMid = '#fbbf24'; repaired = true; }
        if (!db.yieldColorNorm) { db.yieldColorNorm = '#38bdf8'; repaired = true; }
        if (!db.yieldColorZero) { db.yieldColorZero = '#64748b'; repaired = true; }
        if (db.yieldPastBrackets == null) { db.yieldPastBrackets = true; repaired = true; }
        if (db.yieldPastDimming == null) { db.yieldPastDimming = true; repaired = true; }


        const normalizeStockNum = (val, allowNegative = false) => {
            const n = (typeof val === 'number' && isFinite(val)) ? val : parseNumeric(val);
            if (typeof n !== 'number' || !isFinite(n)) return 0;
            if (!allowNegative && n < 0) return 0;
            return n;
        };


        Object.keys(db.stocks).forEach(rawCode => {
            const code = String(rawCode || '').trim().toUpperCase();
            const s = db.stocks[rawCode];
            if (!/^[A-Z0-9]+$/.test(code) || !s || typeof s !== 'object' || Array.isArray(s)) {
                delete db.stocks[rawCode];
                removedCount++;
                repaired = true;
                return;
            }
            if (rawCode !== code) {
                if (!db.stocks[code]) db.stocks[code] = s;
                delete db.stocks[rawCode];
                repaired = true;
            }
            const targetStock = db.stocks[code];
            if (targetStock.code !== code) { targetStock.code = code; repaired = true; }
            if (!targetStock.name) { targetStock.name = code; repaired = true; }


            const normPrice = normalizeStockNum(targetStock.price, false);
            if (targetStock.price !== normPrice) { targetStock.price = normPrice; repaired = true; }


            const normChange = normalizeStockNum(targetStock.change, true);
            if (targetStock.change !== normChange) { targetStock.change = normChange; repaired = true; }


            const normChangePct = normalizeStockNum(targetStock.changePercent, true);
            if (targetStock.changePercent !== normChangePct) { targetStock.changePercent = normChangePct; repaired = true; }


            if (!targetStock.volume) { targetStock.volume = '-'; repaired = true; }
            if (!targetStock.pe) { targetStock.pe = '-'; repaired = true; }
            if (!Array.isArray(targetStock.groups)) { targetStock.groups = []; repaired = true; }


            const normPre = normalizeStockNum(targetStock.targetPre, true);
            if (targetStock.targetPre !== normPre) { targetStock.targetPre = normPre; repaired = true; }


            const normPost = normalizeStockNum(targetStock.targetPost, true);
            if (targetStock.targetPost !== normPost) { targetStock.targetPost = normPost; repaired = true; }


            if (targetStock.note == null) { targetStock.note = ''; repaired = true; }
            if (targetStock.exDate == null) { targetStock.exDate = ''; repaired = true; }


            const normCash = normalizeStockNum(targetStock.dividendCash, false);
            if (targetStock.dividendCash !== normCash) { targetStock.dividendCash = normCash; repaired = true; }


            const normStock = normalizeStockNum(targetStock.dividendStock, false);
            if (targetStock.dividendStock !== normStock) { targetStock.dividendStock = normStock; repaired = true; }


            if (targetStock.customGroup && db.customGroups.includes(targetStock.customGroup)) {
                if (!Array.isArray(db.customGroupStocks[targetStock.customGroup])) {
                    db.customGroupStocks[targetStock.customGroup] = [];
                    repaired = true;
                }
                if (!db.customGroupStocks[targetStock.customGroup].includes(code)) {
                    db.customGroupStocks[targetStock.customGroup].push(code);
                    repaired = true;
                }
            }
        });


        if (meta && typeof meta === 'object') {
            meta.repaired = repaired;
            meta.removedCount = removedCount;
        }


        if (removedCount > 0 && document.body && (!hasShownSanitizeToast || (meta && meta.forceNotify))) {
            hasShownSanitizeToast = true;
            wsShowToast(`⚠️ 已自動清理 ${removedCount} 筆格式異常之股票代碼`, true);
        }


        return db;
    }


    function getDB() {
        const existingDb = GM_getValue(DB_KEY, null);
        let db = existingDb;
        if (!db) {
            const v130Db = GM_getValue('ws_sniper_database_v130', null);
            const oldDb = GM_getValue('ws_sniper_database', null);
            db = v130Db || oldDb || JSON.parse(JSON.stringify(DEFAULT_DB));
        }
        const meta = { repaired: false, removedCount: 0 };
        const sanitizedDb = sanitizeConfig(db, meta);
        if (existingDb && meta.repaired) {
            GM_setValue(DB_KEY, sanitizedDb);
        }
        return sanitizedDb;
    }


    function saveDB(db, meta = null) {
        GM_setValue(DB_KEY, sanitizeConfig(db, meta));
    }


    function getExCache() {
        const raw = GM_getValue(EX_CACHE_KEY, {});
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            return {};
        }
        return raw;
    }


    function saveExCache(cache) {
        const safeCache = (!cache || typeof cache !== 'object' || Array.isArray(cache)) ? {} : cache;
        GM_setValue(EX_CACHE_KEY, safeCache);
    }


    function isValidGroupFilter(groupFilter, db) {
        if (!groupFilter || groupFilter === 'ALL') return true;
        if (groupFilter.startsWith('custom_')) {
            const gName = groupFilter.slice(7);
            return Array.isArray(db.customGroups) && db.customGroups.includes(gName);
        }
        if (groupFilter.startsWith('cm_')) {
            const gName = groupFilter.slice(3);
            return !!(db.groups && db.groups[gName]);
        }
        return false;
    }


    function healCurrentGroupFilter(db) {
        if (!isValidGroupFilter(currentGroupFilter, db)) {
            currentGroupFilter = 'ALL';
            saveViewState('ALL', currentStatusFilter, currentViewMode);
        }
    }


    function saveViewState(group, status, viewMode) {
        GM_setValue(VIEW_STATE_KEY, { group, status, viewMode });
    }


    function loadViewState() {
        let state = GM_getValue(VIEW_STATE_KEY, null);
        let viewStateDirty = false;
        if (!state || typeof state !== 'object' || Array.isArray(state)) {
            state = { group: 'ALL', status: 'ALL', viewMode: null };
        } else {
            if (!state.group) {
                state.group = 'ALL';
                viewStateDirty = true;
            }
            if (!state.status) {
                state.status = 'ALL';
                viewStateDirty = true;
            }
            if (state.viewMode !== 'target' && state.viewMode !== 'yield') {
                if (state.viewMode !== null) {
                    viewStateDirty = true;
                }
                state.viewMode = null;
            }
        }
        const db = getDB();
        if (!isValidGroupFilter(state.group, db)) {
            state.group = 'ALL';
            viewStateDirty = true;
        }
        if (viewStateDirty) {
            saveViewState(state.group, state.status, state.viewMode);
        }
        return state;
    }


    const AHK_ALLOWED_SPECIAL_KEYS = new Set([
        'escape', 'tab', 'enter', 'space', 'backspace', 'delete',
        'insert', 'home', 'end', 'pageup', 'pagedown',
        'arrowup', 'arrowdown', 'arrowleft', 'arrowright'
    ]);


    // AHK 語法熱鍵解析器 (嚴格鍵名校驗)
    function parseAhkHotkey(hotkeyStr) {
        if (!hotkeyStr || typeof hotkeyStr !== 'string') return null;
        const s = hotkeyStr.trim();
        let ctrl = false;
        let alt = false;
        let shift = false;


        if (s.includes('^')) ctrl = true;
        if (s.includes('!')) alt = true;
        if (s.includes('+')) shift = true;


        const cleanKey = s.replace(/[\^!+]/g, '').trim().toLowerCase();
        if (!cleanKey) return null;


        const isSingleAlphaNum = /^[a-z0-9]$/.test(cleanKey);
        const isFunctionKey = /^(?:f[1-9]|f1[0-2])$/.test(cleanKey);
        const isAllowedSpecial = AHK_ALLOWED_SPECIAL_KEYS.has(cleanKey);


        if (!isSingleAlphaNum && !isFunctionKey && !isAllowedSpecial) {
            return null;
        }


        return { ctrl, alt, shift, key: cleanKey };
    }


    function refreshCachedHotkey(hotkeyStr) {
        cachedHotkeyObj = parseAhkHotkey(hotkeyStr || '!w') || parseAhkHotkey('!w');
    }


    // 全域右上角 Toast
    function wsShowToast(msg, isError = false) {
        let container = document.getElementById('ws-toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'ws-toast-container';
            document.body.appendChild(container);
        }
        const toast = document.createElement('div');
        toast.className = `ws-toast ${isError ? 'ws-toast-error' : 'ws-toast-success'}`;
        toast.innerText = msg;
        container.appendChild(toast);
        setTimeout(() => {
            toast.classList.add('ws-toast-fade');
            setTimeout(() => toast.remove(), 400);
        }, 3000);
    }


    // 原位微氣泡通知 (In-Place Contextual Toast，防溢出 Clamp 演算法)
    function wsShowInPlaceToast(targetOrEvent, message, isError = false) {
        let posX = 0;
        let posY = 0;


        if (targetOrEvent && typeof targetOrEvent.clientX === 'number' && typeof targetOrEvent.clientY === 'number') {
            posX = targetOrEvent.clientX;
            posY = targetOrEvent.clientY - 10;
        } else if (targetOrEvent && typeof targetOrEvent.getBoundingClientRect === 'function') {
            const rect = targetOrEvent.getBoundingClientRect();
            posX = rect.left + (rect.width / 2);
            posY = rect.top - 8;
        } else {
            wsShowToast(message, isError);
            return;
        }


        const badge = document.createElement('div');
        badge.className = `ws-inplace-toast ${isError ? 'ws-inplace-toast-error' : ''}`;
        badge.innerText = message;
        document.body.appendChild(badge);


        const badgeWidth = badge.offsetWidth || 120;
        const badgeHeight = badge.offsetHeight || 28;


        const finalLeft = Math.max(10, Math.min(window.innerWidth - badgeWidth - 10, posX - (badgeWidth / 2)));
        const finalTop = Math.max(10, Math.min(window.innerHeight - badgeHeight - 10, posY - badgeHeight));


        badge.style.left = `${finalLeft}px`;
        badge.style.top = `${finalTop}px`;


        setTimeout(() => {
            badge.remove();
        }, 1800);
    }


    // 雙軌通知包裝協議
    function wsFeedback(anchorOrEvent, message, isError = false) {
        wsShowInPlaceToast(anchorOrEvent, message, isError);
        wsShowToast(message, isError);
    }


    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));


    function createInitialStock(code, name = '', groupName = '') {
        return {
            code,
            name: name || code,
            price: 0,
            change: 0,
            changePercent: 0,
            volume: '-',
            pe: '-',
            groups: groupName ? [groupName] : [],
            customGroup: '',
            targetPre: 0,
            targetPost: 0,
            note: '',
            exDate: '',
            dividendCash: 0,
            dividendStock: 0,
            exType: 'cash',
            updatedAt: ''
        };
    }


    /* ==========================================================================
       4. 網路退避防護、跨分頁互斥鎖與股利解析引擎
       ========================================================================== */
    async function fetchWithRetry(url, options = {}, retries = 2) {
        for (let i = 0; i <= retries; i++) {
            let timeoutId = null;
            const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
            const fetchOptions = controller
                ? Object.assign({}, options, { signal: controller.signal })
                : Object.assign({}, options);


            try {
                const fetchPromise = fetch(url, fetchOptions);
                fetchPromise.catch(() => {});


                const timeoutPromise = new Promise((_, reject) => {
                    timeoutId = setTimeout(() => {
                        if (controller) {
                            try { controller.abort(); } catch (abortErr) {}
                        }
                        reject(new Error('WS_FETCH_TIMEOUT'));
                    }, 15000);
                });
                timeoutPromise.catch(() => {});


                const res = await Promise.race([fetchPromise, timeoutPromise]);
                if (res.status === 429) {
                    clearTimeout(timeoutId);
                    timeoutId = null;
                    if (i === retries) return null;
                    const delay = 1000 * Math.pow(2, i);
                    console.warn(`[WS] 遭遇 429 限制，等待 ${delay}ms 後重試...`);
                    await sleep(delay);
                    continue;
                }
                if (!res.ok) {
                    clearTimeout(timeoutId);
                    timeoutId = null;
                    return res;
                }


                const textPromise = res.text();
                textPromise.catch(() => {});
                const bodyText = await Promise.race([textPromise, timeoutPromise]);
                clearTimeout(timeoutId);
                timeoutId = null;
                return {
                    ok: true,
                    status: res.status,
                    text: async () => bodyText
                };
            } catch (err) {
                if (timeoutId) clearTimeout(timeoutId);
                if (i === retries) throw err;
                await sleep(1000 * Math.pow(2, i));
            }
        }
        return null;
    }


    async function fetchSingleStockQuote(code) {
        try {
            const res = await fetchWithRetry(`https://www.cmoney.tw/forum/stock/${code}`);
            if (!res || !res.ok) return null;
            const html = await res.text();
            const doc = new DOMParser().parseFromString(html, 'text/html');


            const priceEl = doc.querySelector('.stockData__price');
            if (!priceEl) return null;
            const price = parseNumeric(priceEl.innerText);
            if (!(price > 0)) return null;


            const name = doc.querySelector('.stockData__name')?.innerText.trim() || '';
            const quotePrice = parseNumeric(doc.querySelector('.stockData__quotePrice')?.innerText);
            const quotePercent = parseNumeric(doc.querySelector('.stockData__quote')?.innerText);
            const volume = doc.querySelector('.stockData__vol')?.innerText.trim() || '-';


            return { name, price, change: quotePrice, changePercent: quotePercent, volume };
        } catch (e) {
            console.warn(`[WS] 獨立抓取 ${code} 失敗:`, e);
            return null;
        }
    }


    async function fetchDividendDetails(code) {
        let validCachedFallback = null;
        try {
            const cache = getExCache();
            const now = Date.now();
            const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;


            if (
                cache &&
                typeof cache === 'object' &&
                !Array.isArray(cache) &&
                cache[code] &&
                typeof cache[code] === 'object' &&
                cache[code].dividendCash !== undefined &&
                typeof cache[code].dividendCash === 'number' &&
                isFinite(cache[code].dividendCash) &&
                cache[code].dividendCash >= 0 &&
                (cache[code].dividendStock == null || (typeof cache[code].dividendStock === 'number' && isFinite(cache[code].dividendStock) && cache[code].dividendStock >= 0))
            ) {
                validCachedFallback = cache[code];
                if (now - cache[code].cachedAt < SEVEN_DAYS) {
                    return cache[code];
                }
            }


            const res = await fetchWithRetry(`https://www.cmoney.tw/forum/stock/${code}?s=dividend`);
            if (!res || !res.ok) return validCachedFallback;
            const html = await res.text();
            const doc = new DOMParser().parseFromString(html, 'text/html');


            const firstRow = doc.querySelector('.dividend__wrapper--table tbody tr, .stockPanel__view table tbody tr');
            if (!firstRow) return validCachedFallback;


            const cells = Array.from(firstRow.querySelectorAll('td')).map(td => td.innerText.trim());
            if (cells.length < 3) return validCachedFallback;


            const foundCash = parseNumeric(cells[1]);
            let foundDate = '';
            const dateMatch = cells[2].match(/\d{4}[\/\-]\d{2}[\/\-]\d{2}/);
            if (dateMatch) {
                foundDate = dateMatch[0].replace(/\//g, '-');
            }


            let foundStock = 0;
            const isETF = code.startsWith('00');
            if (!isETF && cells.length >= 10) {
                foundStock = parseNumeric(cells[6]);
            }


            if (!isFinite(foundCash) || !isFinite(foundStock) || foundCash < 0 || foundStock < 0) {
                return validCachedFallback;
            }


            const resultObj = {
                exDate: foundDate,
                dividendCash: Number(foundCash.toFixed(3)),
                dividendStock: Number(foundStock.toFixed(3)),
                cachedAt: Date.now()
            };


            const latestCache = getExCache();
            latestCache[code] = resultObj;
            saveExCache(latestCache);
            return resultObj;
        } catch (e) {
            console.warn(`[WS] 抓取 ${code} 股利明細失敗:`, e);
            return validCachedFallback;
        }
    }


    async function runAllBackgroundQuoteUpdate() {
        if (isScraping) return;


        const existingLock = GM_getValue(WS_UPDATE_LOCK_KEY, null);
        if (existingLock && existingLock.tabId !== CURRENT_TAB_ID && (Date.now() - existingLock.lockedAt < WS_UPDATE_LOCK_TTL)) {
            wsShowToast('⚠️ 其他分頁正在執行全庫報價更新，請稍後再試', true);
            return;
        }


        const initialDb = getDB();
        const codes = Object.keys(initialDb.stocks || {});
        if (codes.length === 0) {
            wsShowToast('⚠️ 資料庫目前無標的，請先新增或比對匯入自選清單', true);
            return;
        }


        isScraping = true;
        const fetchBtn = document.getElementById('ws-fetch-btn');
        const updateText = document.getElementById('ws-last-update-text');
        const origLastUpdate = initialDb.lastUpdateDate;


        try {
            GM_setValue(WS_UPDATE_LOCK_KEY, { tabId: CURRENT_TAB_ID, lockedAt: Date.now() });
            await sleep(50);


            const verifyLock = GM_getValue(WS_UPDATE_LOCK_KEY, null);
            if (!verifyLock || verifyLock.tabId !== CURRENT_TAB_ID) {
                wsShowToast('⚠️ 其他分頁正在執行全庫報價更新，請稍後再試', true);
                return;
            }


            if (fetchBtn) {
                fetchBtn.classList.add('ws-btn-loading');
                fetchBtn.innerText = '⏳ 更新中...';
                fetchBtn.disabled = true;
            }


            let updatedCount = 0;
            let failedCount = 0;
            let lockAborted = false;
            let lockAbortReason = '';


            const tryRenewLock = () => {
                const curLock = GM_getValue(WS_UPDATE_LOCK_KEY, null);
                if (curLock && curLock.tabId !== CURRENT_TAB_ID) {
                    lockAborted = true;
                    if (Date.now() - curLock.lockedAt < WS_UPDATE_LOCK_TTL) {
                        lockAbortReason = '⚠️ 更新鎖已由其他分頁有效接管，本次更新已中止';
                    } else {
                        lockAbortReason = '⚠️ 更新鎖持有者已異動且已逾時，本次更新已中止';
                    }
                    return false;
                }
                if (curLock === null || curLock.tabId === CURRENT_TAB_ID) {
                    GM_setValue(WS_UPDATE_LOCK_KEY, { tabId: CURRENT_TAB_ID, lockedAt: Date.now() });
                    return true;
                }
                lockAborted = true;
                lockAbortReason = '⚠️ 更新鎖狀態異常，本次更新已中止';
                return false;
            };


            for (let i = 0; i < codes.length; i++) {
                const code = codes[i];
                const pct = Math.round(((i + 1) / codes.length) * 100);
                if (updateText) {
                    updateText.innerHTML = `<span style="color:#38bdf8; font-weight:600;">⏳ 更新報價 [${i + 1}/${codes.length}] ${escapeHtml(code)} (${pct}%)...</span>`;
                }


                const quote = await fetchSingleStockQuote(code);
                if (!tryRenewLock()) {
                    wsShowToast(lockAbortReason, true);
                    break;
                }


                if (quote && quote.price > 0) {
                    const latestDb = getDB();
                    if (latestDb.stocks[code]) {
                        if ((!latestDb.stocks[code].name || latestDb.stocks[code].name === code) && quote.name) {
                            latestDb.stocks[code].name = quote.name;
                        }
                        latestDb.stocks[code].price = quote.price;
                        latestDb.stocks[code].change = quote.change;
                        latestDb.stocks[code].changePercent = quote.changePercent;
                        latestDb.stocks[code].volume = quote.volume;
                        latestDb.stocks[code].updatedAt = new Date().toLocaleDateString();
                        saveDB(latestDb);
                    }
                    updatedCount++;
                } else {
                    failedCount++;
                }
                await sleep(150);
            }


            if (!lockAborted) {
                if (updateText) updateText.innerHTML = `<span style="color:#f59e0b; font-weight:600;">📅 正在同步除息日程與股利...</span>`;
                const chunkSize = 3;
                for (let i = 0; i < codes.length; i += chunkSize) {
                    const chunk = codes.slice(i, i + chunkSize);
                    const results = await Promise.all(chunk.map(async (code) => {
                        const details = await fetchDividendDetails(code);
                        return { code, details };
                    }));


                    if (!tryRenewLock()) {
                        wsShowToast(lockAbortReason, true);
                        break;
                    }


                    const latestDb = getDB();
                    let hasDivUpdate = false;
                    results.forEach(({ code, details }) => {
                        if (details && latestDb.stocks[code]) {
                            latestDb.stocks[code].exDate = details.exDate || '';
                            latestDb.stocks[code].dividendCash = details.dividendCash || 0;
                            latestDb.stocks[code].dividendStock = details.dividendStock || 0;
                            hasDivUpdate = true;
                        }
                    });
                    if (hasDivUpdate) {
                        saveDB(latestDb);
                    }
                    await sleep(400);
                }
            }


            if (!lockAborted) {
                if (updatedCount === 0) {
                    wsShowToast(`❌ 更新失敗：0 檔成功 / ${failedCount} 檔失敗，已保留既有報價`, true);
                } else {
                    const now = new Date();
                    const latestDb = getDB();
                    latestDb.lastUpdateDate = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
                    saveDB(latestDb);


                    if (failedCount > 0) {
                        wsShowToast(`⚠️ 報價更新完成：成功 ${updatedCount} 檔 / 失敗 ${failedCount} 檔`, true);
                    } else {
                        wsShowToast(`✅ 報價與除息日程更新完成！共更新 ${updatedCount} 檔標的`);
                    }
                }
            }
            renderDashboardTable();
        } catch (error) {
            console.error('[WS] 背景更新異常:', error);
            wsShowToast('❌ 更新過程發生錯誤', true);
            if (updateText) updateText.innerText = `最後更新: ${origLastUpdate || '無紀錄'}`;
        } finally {
            const currentLock = GM_getValue(WS_UPDATE_LOCK_KEY, null);
            if (currentLock && currentLock.tabId === CURRENT_TAB_ID) {
                GM_setValue(WS_UPDATE_LOCK_KEY, null);
            }
            isScraping = false;
            if (fetchBtn) {
                fetchBtn.classList.remove('ws-btn-loading');
                fetchBtn.innerText = '🔄 全庫報價更新';
                fetchBtn.disabled = false;
            }
        }
    }


    /* ==========================================================================
       5. 防錯位即時元數據提取與雙模掃描引擎 (A/B 測試多型適配)
       ========================================================================== */
    async function scanSiteWatchlists() {
        if (!location.href.includes('/forum/watchlist')) {
            wsShowToast('⚠️ 請至 CMoney 自選股頁面 (/forum/watchlist) 執行掃描比對', true);
            return null;
        }


        const siteGroupMap = {};
        const stockInfoMap = {};
        const statusText = document.getElementById('ws-diff-status-text');


        const extractCurrentTableStocks = () => {
            const rows = document.querySelectorAll('tr.watchlistTable__row, tbody .watchlistTable__row, .table__body .table__row');
            const groupCodes = [];


            rows.forEach(row => {
                const link = row.querySelector('a.stockTitle__link, a[href*="/stock/"]');
                if (!link || link.closest('#ws-main-panel')) return;


                const idEl = row.querySelector('.stockTitle__id');
                let code = idEl ? idEl.innerText.trim().toUpperCase() : '';
                if (!code) {
                    const m = link.href.match(/\/stock\/([A-Za-z0-9]+)/);
                    if (m && m[1]) code = m[1].toUpperCase();
                }
                if (!code) return;
                groupCodes.push(code);


                const nameEl = row.querySelector('.stockTitle__name, .stockTitle');
                let rawName = nameEl ? nameEl.innerText.trim() : link.innerText.trim();
                rawName = rawName.replace(code, '').replace(/\r?\n|\r/g, ' ').trim();


                const priceEl = row.querySelector('.textQuote__value, td.watchlistTable__quote, td:nth-child(2)');
                let price = priceEl ? parseNumeric(priceEl.innerText) : 0;
                if (price === parseNumeric(code)) price = 0;


                let change = 0, changePercent = 0;
                const priceChangeEl = row.querySelector('.watchlistTable__quotePrice');
                const rateChangeEl = row.querySelector('.watchlistTable__quoteRate');


                if (priceChangeEl && rateChangeEl) {
                    change = parseNumeric(priceChangeEl.innerText);
                    changePercent = parseNumeric(rateChangeEl.innerText);
                } else {
                    const combinedEl = row.querySelector('td.watchlistTable__quote--up, td.watchlistTable__quote--down, td:nth-child(3)');
                    if (combinedEl) {
                        const parts = combinedEl.innerText.trim().split(/[\s\n\r]+/).filter(Boolean);
                        if (parts.length >= 2) {
                            change = parseNumeric(parts[0]);
                            changePercent = parseNumeric(parts[1]);
                        } else if (parts.length === 1) {
                            change = parseNumeric(parts[0]);
                            const percentEl = row.querySelector('td:nth-child(4)');
                            changePercent = percentEl ? parseNumeric(percentEl.innerText) : 0;
                        }
                    }
                }


                stockInfoMap[code] = {
                    name: rawName || code,
                    price,
                    change,
                    changePercent,
                    volume: '-',
                    pe: '-'
                };
            });
            return Array.from(new Set(groupCodes));
        };


        // 模式 1：Tab 導航架構
        const groupTabsNav = document.querySelector('nav.groupTabs__nav');
        if (groupTabsNav) {
            const tabs = Array.from(groupTabsNav.querySelectorAll('button.groupTabs__tab'));
            const moreBtn = document.querySelector('.groupTabs__more button.groupTabs__tab');


            let totalCount = tabs.length;
            if (moreBtn) {
                moreBtn.click();
                await sleep(300);
                totalCount += document.querySelectorAll('.groupTabs__dropdown button.groupTabs__dropdownItem').length;
                moreBtn.click();
                await sleep(200);
            }


            let currentIndex = 0;


            for (const tab of tabs) {
                const nameEl = tab.querySelector('.groupTabs__name');
                if (!nameEl) continue;
                const groupName = nameEl.innerText.trim();
                currentIndex++;


                if (statusText) statusText.innerText = `⏳ 正在掃描 [${currentIndex}/${totalCount}] ${groupName}...`;
                tab.click();
                await sleep(800);


                const seeMore = document.querySelector('button.watchlistTable__moreLink');
                if (seeMore && seeMore.offsetParent !== null) {
                    seeMore.click();
                    await sleep(500);
                }


                siteGroupMap[groupName] = extractCurrentTableStocks();
            }


            if (moreBtn) {
                moreBtn.click();
                await sleep(400);
                const dropdownCount = document.querySelectorAll('.groupTabs__dropdown button.groupTabs__dropdownItem').length;


                for (let i = 0; i < dropdownCount; i++) {
                    const currentMoreBtn = document.querySelector('.groupTabs__more button.groupTabs__tab');
                    const currentDropdown = document.querySelector('.groupTabs__dropdown');
                    if (currentDropdown && !currentDropdown.offsetParent) {
                        currentMoreBtn?.click();
                        await sleep(300);
                    }


                    const items = Array.from(document.querySelectorAll('.groupTabs__dropdown button.groupTabs__dropdownItem'));
                    const targetItem = items[i];
                    if (!targetItem) continue;


                    const groupName = targetItem.querySelector('.groupTabs__name')?.innerText.trim();
                    if (!groupName || siteGroupMap[groupName]) continue;


                    currentIndex++;
                    if (statusText) statusText.innerText = `⏳ 正在掃描 [${currentIndex}/${totalCount}] ${groupName}...`;


                    targetItem.click();
                    await sleep(800);


                    const seeMore = document.querySelector('button.watchlistTable__moreLink');
                    if (seeMore && seeMore.offsetParent !== null) {
                        seeMore.click();
                        await sleep(500);
                    }


                    siteGroupMap[groupName] = extractCurrentTableStocks();
                }
            }
            return { siteGroupMap, stockInfoMap };
        }


        // 模式 2：經典下拉選單架構
        const selectBar = document.querySelector('.selectBar, .selectBar__btn');
        if (selectBar) {
            selectBar.click();
            await sleep(400);
            const items = Array.from(document.querySelectorAll('.selectBar__dropdown li, .selectBar ul li, .selectBar__item'))
                .map(el => el.innerText.trim())
                .filter(t => t && !t.includes('最新') && !t.includes('最熱'));
            selectBar.click();
            await sleep(300);


            for (let i = 0; i < items.length; i++) {
                const groupName = items[i];
                if (statusText) statusText.innerText = `⏳ 正在掃描 [${i + 1}/${items.length}] ${groupName}...`;


                selectBar.click();
                await sleep(300);
                const optList = Array.from(document.querySelectorAll('.selectBar__dropdown li, .selectBar ul li, .selectBar__item'));
                const target = optList.find(el => el.innerText.trim() === groupName);
                if (target) {
                    target.click();
                    await sleep(800);


                    const seeMore = Array.from(document.querySelectorAll('button, a, .table__text'))
                        .find(el => {
                            if (el.closest('#ws-main-panel') || el.closest('header') || el.closest('nav')) return false;
                            return (el.innerText || '').includes('查看更多');
                        });
                    if (seeMore) {
                        seeMore.click();
                        await sleep(500);
                    }


                    siteGroupMap[groupName] = extractCurrentTableStocks();
                }
            }
            return { siteGroupMap, stockInfoMap };
        }


        return null;
    }


    function computeGroupDiff(siteGroupMap, db) {
        const diffs = [];
        for (const [groupName, siteCodes] of Object.entries(siteGroupMap)) {
            const localCodes = db.groups[groupName] || [];
            const newCodes = siteCodes.filter(c => !localCodes.includes(c));
            const removedCodes = localCodes.filter(c => !siteCodes.includes(c));
            diffs.push({ groupName, siteCodes, localCodes, newCodes, removedCodes });
        }
        return diffs;
    }


    async function triggerDiffSyncWizard(e) {
        if (!location.href.includes('/forum/watchlist')) {
            wsFeedback(e?.currentTarget || document.getElementById('ws-diff-sync-btn'), '⚠️ 比對匯入僅限在自選股主頁執行', true);
            return;
        }
        const diffModal = document.getElementById('ws-diff-modal');
        const statusText = document.getElementById('ws-diff-status-text');
        const listContainer = document.getElementById('ws-diff-list');


        if (diffModal) diffModal.classList.remove('ws-hidden');
        if (statusText) statusText.innerText = '⏳ 正在準備輪巡掃描 CMoney 自選頁面群組與標的代碼...';
        if (listContainer) listContainer.innerHTML = '<div style="text-align:center; padding:20px; color:#94a3b8;">掃描中，請稍候...</div>';


        const scanResult = await scanSiteWatchlists();
        if (!scanResult || !scanResult.siteGroupMap || Object.keys(scanResult.siteGroupMap).length === 0) {
            if (statusText) statusText.innerText = '❌ 未能掃描到 CMoney 自選股群組，請確認頁面加載完成';
            if (listContainer) listContainer.innerHTML = '<div style="text-align:center; padding:20px; color:#ef4444;">掃描失敗</div>';
            return;
        }


        const { siteGroupMap, stockInfoMap } = scanResult;
        window._ws_scanned_stock_info = stockInfoMap;


        const db = getDB();
        currentDiffData = computeGroupDiff(siteGroupMap, db);


        if (statusText) statusText.innerText = `✅ 掃描完成！共發現 ${currentDiffData.length} 個站點群組：`;
        let html = '';


        currentDiffData.forEach((d, idx) => {
            html += `
                <div class="ws-diff-item">
                    <div class="ws-diff-item-row">
                        <input type="checkbox" class="ws-diff-group-check" data-index="${idx}" checked>
                        <div class="ws-diff-item-content">
                            <div class="ws-diff-item-title">📁 ${escapeHtml(d.groupName)} (站點 ${d.siteCodes.length} 檔 / 本地 ${d.localCodes.length} 檔)</div>
                            <div>
                                ${d.newCodes.length > 0 ? `<span class="ws-diff-tag-new">➕ 新增 (${d.newCodes.length}): ${escapeHtml(d.newCodes.join(', '))}</span><br>` : ''}
                                ${d.removedCodes.length > 0 ? `<span class="ws-diff-tag-del">➖ 站點無/本地有 (${d.removedCodes.length}): ${escapeHtml(d.removedCodes.join(', '))}</span><br>` : ''}
                                ${d.newCodes.length === 0 && d.removedCodes.length === 0 ? `<span class="ws-diff-tag-same">✔️ 清單完全一致 (${d.siteCodes.length} 檔)</span>` : ''}
                            </div>
                        </div>
                    </div>
                </div>
            `;
        });
        if (listContainer) listContainer.innerHTML = html;
    }


    function getCheckedDiffs() {
        if (!currentDiffData) return [];
        const checkedBoxes = Array.from(document.querySelectorAll('.ws-diff-group-check:checked'));
        const checkedIndices = checkedBoxes.map(cb => parseInt(cb.getAttribute('data-index'), 10));
        return currentDiffData.filter((_, idx) => checkedIndices.includes(idx));
    }


    function applyDiffMerge() {
        const selectedDiffs = getCheckedDiffs();
        if (selectedDiffs.length === 0) {
            wsShowToast('⚠️ 請至少勾選一個欲同步的群組', true);
            return;
        }


        const db = getDB();
        const stockInfoMap = window._ws_scanned_stock_info || {};
        let addedCount = 0;


        selectedDiffs.forEach(({ groupName, siteCodes }) => {
            if (!db.groups[groupName]) db.groups[groupName] = [];
            siteCodes.forEach(rawCode => {
                const code = String(rawCode || '').trim().toUpperCase();
                if (!/^[A-Z0-9]+$/.test(code)) return;
                const info = stockInfoMap[rawCode] || stockInfoMap[code] || {};
                if (!db.stocks[code]) {
                    db.stocks[code] = createInitialStock(code, info.name || code, groupName);
                    if (info.price) db.stocks[code].price = info.price;
                    if (info.change) db.stocks[code].change = info.change;
                    if (info.changePercent) db.stocks[code].changePercent = info.changePercent;
                    addedCount++;
                } else {
                    if (db.stocks[code].name === code && info.name) db.stocks[code].name = info.name;
                    if (info.price) db.stocks[code].price = info.price;
                    if (info.change) db.stocks[code].change = info.change;
                    if (info.changePercent) db.stocks[code].changePercent = info.changePercent;
                }
                if (!db.groups[groupName].includes(code)) db.groups[groupName].push(code);
                if (!db.stocks[code].groups.includes(groupName)) db.stocks[code].groups.push(groupName);
            });
        });


        const now = new Date();
        db.lastUpdateDate = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        saveDB(db);


        wsShowToast(`✅ 成功增量匯入 ${selectedDiffs.length} 個群組 (共新增/補全 ${addedCount} 檔標的)`);
        document.getElementById('ws-diff-modal')?.classList.add('ws-hidden');
        renderDashboardTable();
    }


    function applyDiffOverwrite() {
        const selectedDiffs = getCheckedDiffs();
        if (selectedDiffs.length === 0) {
            wsShowToast('⚠️ 請至少勾選一個欲同步的群組', true);
            return;
        }


        if (!confirm(`⚠️ 確定要依據 CMoney 站點覆蓋勾選的 ${selectedDiffs.length} 個群組清單嗎？`)) return;


        const db = getDB();
        const stockInfoMap = window._ws_scanned_stock_info || {};


        selectedDiffs.forEach(({ groupName, siteCodes }) => {
            const validCodes = [];
            siteCodes.forEach(rawCode => {
                const code = String(rawCode || '').trim().toUpperCase();
                if (!/^[A-Z0-9]+$/.test(code)) return;
                if (!validCodes.includes(code)) validCodes.push(code);
                const info = stockInfoMap[rawCode] || stockInfoMap[code] || {};
                if (!db.stocks[code]) {
                    db.stocks[code] = createInitialStock(code, info.name || code, groupName);
                } else if (db.stocks[code].name === code && info.name) {
                    db.stocks[code].name = info.name;
                }
                if (info.price) db.stocks[code].price = info.price;
                if (info.change) db.stocks[code].change = info.change;
                if (info.changePercent) db.stocks[code].changePercent = info.changePercent;


                if (!db.stocks[code].groups.includes(groupName)) db.stocks[code].groups.push(groupName);
            });
            db.groups[groupName] = validCodes;
            Object.keys(db.stocks).forEach(code => {
                if (!validCodes.includes(code) && Array.isArray(db.stocks[code].groups)) {
                    db.stocks[code].groups = db.stocks[code].groups.filter(g => g !== groupName);
                }
            });
        });


        const now = new Date();
        db.lastUpdateDate = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        saveDB(db);


        wsShowToast(`⚠️ 已覆蓋更新 ${selectedDiffs.length} 個群組清單！`);
        document.getElementById('ws-diff-modal')?.classList.add('ws-hidden');
        renderDashboardTable();
    }


    /* ==========================================================================
       6. 每日自動盤後更新
       ========================================================================== */
    function checkDailyAutoUpdate() {
        const db = getDB();
        if (!db.autoDailyUpdate) return;
        if (!location.href.includes('/forum/watchlist')) return;


        const todayStr = getTodayISO();
        const lastDateStr = db.lastUpdateDate
            ? db.lastUpdateDate.split(' ')[0].replace(/\//g, '-')
            : '';


        if (todayStr !== lastDateStr) {
            setTimeout(runAllBackgroundQuoteUpdate, 2000);
        }
    }


    /* ==========================================================================
       7. 殖利率格式化與呈現解析
       ========================================================================== */
    function getYieldRenderDetails(yieldVal, isExPassed, stockName, exDate, thHigh, thMid, useBrackets, useDimming) {
        if (yieldVal <= 0) {
            return {
                text: '-',
                className: 'ws-yield-zero',
                titleText: '尚未公布股利或無配息'
            };
        }


        let baseClass = 'ws-yield-norm';
        if (yieldVal >= thHigh) {
            baseClass = 'ws-yield-high';
        } else if (yieldVal >= thMid) {
            baseClass = 'ws-yield-mid';
        }


        let formattedText = yieldVal.toFixed(2) + '%';
        let finalClass = baseClass;
        let titleText = `最新公布配息試算殖利率：${formattedText}`;


        if (isExPassed) {
            if (useBrackets) formattedText = `(${formattedText})`;
            if (useDimming) finalClass += ' ws-yield-past';


            const displayExDate = exDate ? exDate.replace(/-/g, '/') : '';
            titleText = `⭕ ${stockName} 已於 ${displayExDate} 除息完畢。此數值為已發放股利之歷史試算，供下年度評估參考。`;
        }


        return {
            text: formattedText,
            className: finalClass,
            titleText: titleText
        };
    }


    /* ==========================================================================
       8. 數值化群組管理、更名、模組化精靈與 CSV 報表管線 (含 Tab 3 批量管理)
       ========================================================================== */
    function renderCustomGroupsSortList() {
        const db = getDB();
        const listContainer = document.getElementById('ws-custom-groups-sort-list');
        if (!listContainer) return;


        const groups = db.customGroups || [];
        if (groups.length === 0) {
            listContainer.innerHTML = '<div style="text-align:center; padding:15px; color:#64748b; font-size:12px;">目前無任何自訂分組，請於下方新增</div>';
            return;
        }


        let html = '';
        groups.forEach((gName, index) => {
            const count = (db.customGroupStocks[gName] || []).length;
            html += `
                <div class="ws-sort-item-row" data-group="${escapeHtml(gName)}">
                    <input type="checkbox" class="ws-group-item-check" data-group="${escapeHtml(gName)}">
                    <input type="number" class="ws-sort-number-input" value="${index + 1}" min="1" max="999">
                    <span class="ws-sort-group-name">${escapeHtml(gName)} <span style="font-size:11px; color:#94a3b8;">(${count}檔)</span></span>
                    <button class="ws-btn-rename-group" data-group="${escapeHtml(gName)}" title="更名此自訂群組">✏️</button>
                    <button class="ws-btn-del-group" data-group="${escapeHtml(gName)}" title="刪除此自訂群組">🗑️</button>
                </div>
            `;
        });
        listContainer.innerHTML = html;


        listContainer.querySelectorAll('.ws-btn-rename-group').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const anchor = e.currentTarget;
                const oldName = anchor.getAttribute('data-group');
                const input = prompt(`請輸入自訂群組 [${oldName}] 的新名稱：`, oldName);
                if (input === null) return;


                const trimmed = input.trim();
                if (!trimmed) {
                    wsFeedback(anchor, '⚠️ 群組名稱不可為空', true);
                    return;
                }
                if (trimmed === oldName) return;


                const currentDb = getDB();
                if (currentDb.customGroups.includes(trimmed)) {
                    wsFeedback(anchor, `⚠️ 群組 [${trimmed}] 已存在`, true);
                    return;
                }


                // 4 點資料流閉環
                const idx = currentDb.customGroups.indexOf(oldName);
                if (idx !== -1) {
                    currentDb.customGroups[idx] = trimmed;
                }
                currentDb.customGroupStocks[trimmed] = currentDb.customGroupStocks[oldName] || [];
                delete currentDb.customGroupStocks[oldName];


                Object.keys(currentDb.stocks).forEach(code => {
                    if (currentDb.stocks[code].customGroup === oldName) {
                        currentDb.stocks[code].customGroup = trimmed;
                    }
                });


                if (currentGroupFilter === `custom_${oldName}`) {
                    currentGroupFilter = `custom_${trimmed}`;
                    saveViewState(currentGroupFilter, currentStatusFilter, currentViewMode);
                }


                saveDB(currentDb);
                renderCustomGroupsSortList();
                renderDashboardTable();
                wsFeedback(anchor, `✏️ 已將自訂分組 [${oldName}] 更名為 [${trimmed}]`);
            });
        });


        listContainer.querySelectorAll('.ws-btn-del-group').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const g = e.currentTarget.getAttribute('data-group');
                if (!confirm(`確定要刪除自訂分組 [${g}] 嗎？\n（群組內的標的將被解除分組標籤，但不會自資料庫刪除）`)) return;


                const currentDb = getDB();
                currentDb.customGroups = currentDb.customGroups.filter(x => x !== g);
                delete currentDb.customGroupStocks[g];
                Object.keys(currentDb.stocks).forEach(code => {
                    if (currentDb.stocks[code].customGroup === g) {
                        currentDb.stocks[code].customGroup = '';
                    }
                });
                saveDB(currentDb);
                healCurrentGroupFilter(currentDb);
                renderCustomGroupsSortList();
                renderDashboardTable();
                wsShowToast(`🗑️ 已刪除自訂分組 [${g}]`);
            });
        });
    }


    function handleReorderCustomGroupsByNumbers(e) {
        const anchor = e?.currentTarget || document.getElementById('ws-btn-reorder-groups');
        const listContainer = document.getElementById('ws-custom-groups-sort-list');
        if (!listContainer) return;
        const rows = listContainer.querySelectorAll('.ws-sort-item-row');
        if (rows.length === 0) return;


        const items = [];
        rows.forEach((row, originalIndex) => {
            const gName = row.getAttribute('data-group');
            const numInput = row.querySelector('.ws-sort-number-input');
            let orderNum = parseInt(numInput.value, 10);
            if (isNaN(orderNum)) orderNum = originalIndex + 1;
            items.push({ name: gName, order: orderNum, originalIndex });
        });


        // 穩定排序演算法
        items.sort((a, b) => a.order - b.order || a.originalIndex - b.originalIndex);


        const newGroups = items.map(item => item.name);
        const db = getDB();
        db.customGroups = newGroups;
        saveDB(db);


        renderCustomGroupsSortList();
        renderDashboardTable();
        wsFeedback(anchor, '✅ 自訂分組順序已依照數值成功重排！');
    }


    function handleBatchDeleteCustomGroups(e) {
        const anchor = e?.currentTarget || document.getElementById('ws-group-batch-del-btn');
        const checkedBoxes = Array.from(document.querySelectorAll('.ws-group-item-check:checked'));
        if (checkedBoxes.length === 0) {
            wsFeedback(anchor, '⚠️ 請先勾選欲刪除的自訂群組', true);
            return;
        }


        const selectedGroups = checkedBoxes.map(cb => cb.getAttribute('data-group'));
        if (!confirm(`確定要刪除選取的 ${selectedGroups.length} 個自訂分組嗎？\n（群組內的標的將被解除分組標籤，但不會從資料庫刪除）`)) {
            return;
        }


        const db = getDB();
        db.customGroups = db.customGroups.filter(g => !selectedGroups.includes(g));
        selectedGroups.forEach(g => {
            delete db.customGroupStocks[g];
        });


        Object.keys(db.stocks).forEach(code => {
            if (selectedGroups.includes(db.stocks[code].customGroup)) {
                db.stocks[code].customGroup = '';
            }
        });


        saveDB(db);
        healCurrentGroupFilter(db);
        renderCustomGroupsSortList();
        renderDashboardTable();
        wsFeedback(anchor, `🗑️ 已批量刪除 ${selectedGroups.length} 個自訂分組！`);
    }


    function openExportWizard() {
        const db = getDB();
        const modal = document.getElementById('ws-export-wizard-modal');
        const listContainer = document.getElementById('ws-export-wizard-list');
        const countText = document.getElementById('ws-export-wizard-count');


        document.getElementById('ws-settings-modal')?.classList.add('ws-hidden');
        if (modal) modal.classList.remove('ws-hidden');


        const customGroups = db.customGroups || [];
        const cmoneyGroups = Object.keys(db.groups || {});


        let html = '';
        if (customGroups.length > 0) {
            html += '<div style="font-size:12px; font-weight:700; color:#38bdf8; margin:4px 0;">📁 自訂分組</div>';
            customGroups.forEach(g => {
                const count = (db.customGroupStocks[g] || []).length;
                html += `
                    <div class="ws-diff-item" style="padding:4px 8px;">
                        <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                            <input type="checkbox" class="ws-export-group-cb" data-type="custom" data-name="${escapeHtml(g)}" checked>
                            <span>${escapeHtml(g)} <span style="font-size:11px; color:#94a3b8;">(${count}檔)</span></span>
                        </label>
                    </div>
                `;
            });
        }


        if (cmoneyGroups.length > 0) {
            html += '<div style="font-size:12px; font-weight:700; color:#f59e0b; margin:8px 0 4px 0;">☁️ CMoney 同步分組</div>';
            cmoneyGroups.forEach(g => {
                const count = (db.groups[g] || []).length;
                html += `
                    <div class="ws-diff-item" style="padding:4px 8px;">
                        <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                            <input type="checkbox" class="ws-export-group-cb" data-type="cmoney" data-name="${escapeHtml(g)}" checked>
                            <span>${escapeHtml(g)} <span style="font-size:11px; color:#94a3b8;">(${count}檔)</span></span>
                        </label>
                    </div>
                `;
            });
        }


        if (listContainer) {
            listContainer.innerHTML = html || '<div style="text-align:center; padding:20px; color:#64748b;">無任何分組可匯出</div>';


            const updateCount = () => {
                const total = listContainer.querySelectorAll('.ws-export-group-cb:checked').length;
                if (countText) countText.innerText = `已勾選 ${total} 個群組`;
            };
            listContainer.querySelectorAll('.ws-export-group-cb').forEach(cb => cb.addEventListener('change', updateCount));
            updateCount();
        }
    }


    function handleConfirmExportWizard() {
        const db = getDB();
        const checkedBoxes = Array.from(document.querySelectorAll('.ws-export-group-cb:checked'));
        if (checkedBoxes.length === 0) {
            wsShowToast('⚠️ 請至少勾選一個欲匯出的群組', true);
            return;
        }


        const exportedCustomGroups = [];
        const exportedCustomGroupStocks = {};
        const referencedCodes = new Set();


        checkedBoxes.forEach(cb => {
            const type = cb.getAttribute('data-type');
            const gName = cb.getAttribute('data-name');
            if (!exportedCustomGroups.includes(gName)) exportedCustomGroups.push(gName);


            const codes = type === 'custom' ? (db.customGroupStocks[gName] || []) : (db.groups[gName] || []);
            exportedCustomGroupStocks[gName] = [...codes];
            codes.forEach(c => referencedCodes.add(c));
        });


        const bundleStocks = {};
        referencedCodes.forEach(code => {
            const s = db.stocks[code] || {};
            bundleStocks[code] = {
                code: code,
                name: s.name || code,
                customGroup: s.customGroup || '',
                targetPre: s.targetPre || 0,
                targetPost: s.targetPost || 0,
                note: s.note || '',
                exDate: s.exDate || '',
                dividendCash: s.dividendCash || 0,
                dividendStock: s.dividendStock || 0
            };
        });


        const payload = {
            _type: 'ws_custom_bundle_v1',
            exportedAt: new Date().toLocaleString(),
            customGroups: exportedCustomGroups,
            customGroupStocks: exportedCustomGroupStocks,
            stocks: bundleStocks
        };


        GM_setClipboard(JSON.stringify(payload, null, 2));
        document.getElementById('ws-export-wizard-modal')?.classList.add('ws-hidden');
        wsShowToast(`📦 已打包匯出！包含 ${exportedCustomGroups.length} 個群組與 ${referencedCodes.size} 檔標的之策略`);
    }


    function openImportWizard() {
        pendingImportBundle = null;
        const modal = document.getElementById('ws-import-wizard-modal');
        document.getElementById('ws-import-wizard-step1')?.classList.remove('ws-hidden');
        document.getElementById('ws-import-wizard-step2')?.classList.add('ws-hidden');
        const rawEl = document.getElementById('ws-import-wizard-raw');
        if (rawEl) rawEl.value = '';
        const overwriteCheck = document.getElementById('ws-import-overwrite-check');
        if (overwriteCheck) overwriteCheck.checked = true;
        document.getElementById('ws-settings-modal')?.classList.add('ws-hidden');
        if (modal) modal.classList.remove('ws-hidden');
    }


    function handleImportWizardNext() {
        const raw = document.getElementById('ws-import-wizard-raw')?.value.trim();
        if (!raw) {
            wsShowToast('⚠️ 請貼上策略包 JSON 字串', true);
            return;
        }


        try {
            const parsed = JSON.parse(raw);
            if (parsed._type !== 'ws_custom_bundle_v1' || !parsed.customGroups) {
                wsShowToast('❌ 不符合策略包格式，若為全庫備份請使用「📥 匯入完整備份 JSON」', true);
                return;
            }
            pendingImportBundle = parsed;
        } catch (e) {
            wsShowToast('❌ JSON 解析失敗，請確認字串完整', true);
            return;
        }


        const step1 = document.getElementById('ws-import-wizard-step1');
        const step2 = document.getElementById('ws-import-wizard-step2');
        const listContainer = document.getElementById('ws-import-wizard-list');
        const countText = document.getElementById('ws-import-wizard-count');


        if (step1) step1.classList.add('ws-hidden');
        if (step2) step2.classList.remove('ws-hidden');


        let html = '';
        (pendingImportBundle.customGroups || []).forEach(gName => {
            const count = (pendingImportBundle.customGroupStocks[gName] || []).length;
            html += `
                <div class="ws-diff-item" style="padding:4px 8px;">
                    <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                        <input type="checkbox" class="ws-import-group-cb" data-name="${escapeHtml(gName)}" checked>
                        <span>📁 ${escapeHtml(gName)} <span style="font-size:11px; color:#94a3b8;">(包含 ${count} 檔標的)</span></span>
                    </label>
                </div>
            `;
        });
        if (listContainer) {
            listContainer.innerHTML = html;


            const updateCount = () => {
                const total = listContainer.querySelectorAll('.ws-import-group-cb:checked').length;
                if (countText) countText.innerText = `已勾選 ${total} 個群組`;
            };
            listContainer.querySelectorAll('.ws-import-group-cb').forEach(cb => cb.addEventListener('change', updateCount));
            updateCount();
        }
    }


    function handleConfirmImportWizard() {
        if (!pendingImportBundle) return;
        const checkedBoxes = Array.from(document.querySelectorAll('.ws-import-group-cb:checked'));
        if (checkedBoxes.length === 0) {
            wsShowToast('⚠️ 請至少勾選一個欲匯入的群組', true);
            return;
        }


        const overwriteCheck = document.getElementById('ws-import-overwrite-check');
        const shouldOverwrite = overwriteCheck ? overwriteCheck.checked : true;


        const selectedGroupNames = checkedBoxes.map(cb => cb.getAttribute('data-name'));
        const db = getDB();


        const normalizedIncomingStocks = {};
        const rawIncomingStocks = (pendingImportBundle.stocks && typeof pendingImportBundle.stocks === 'object' && !Array.isArray(pendingImportBundle.stocks))
            ? pendingImportBundle.stocks
            : {};
        Object.keys(rawIncomingStocks).forEach(rawKey => {
            const normKey = String(rawKey || '').trim().toUpperCase();
            if (/^[A-Z0-9]+$/.test(normKey) && rawIncomingStocks[rawKey] && typeof rawIncomingStocks[rawKey] === 'object' && !Array.isArray(rawIncomingStocks[rawKey])) {
                if (!normalizedIncomingStocks[normKey]) {
                    normalizedIncomingStocks[normKey] = rawIncomingStocks[rawKey];
                }
            }
        });


        const mergedStockCodes = new Set();
        let skippedInvalidCount = 0;


        selectedGroupNames.forEach(gName => {
            if (!db.customGroups.includes(gName)) {
                db.customGroups.push(gName);
            }
            if (!db.customGroupStocks[gName]) db.customGroupStocks[gName] = [];


            const incomingCodes = (pendingImportBundle.customGroupStocks && pendingImportBundle.customGroupStocks[gName]) || [];
            incomingCodes.forEach(rawCode => {
                const code = String(rawCode || '').trim().toUpperCase();
                if (!/^[A-Z0-9]+$/.test(code) || !normalizedIncomingStocks[code]) {
                    skippedInvalidCount++;
                    return;
                }
                if (!db.customGroupStocks[gName].includes(code)) {
                    db.customGroupStocks[gName].push(code);
                }
                mergedStockCodes.add(code);
            });
        });


        mergedStockCodes.forEach(code => {
            const inc = normalizedIncomingStocks[code];
            if (!inc) return;
            if (!db.stocks[code]) {
                db.stocks[code] = createInitialStock(code, inc.name || code, '');
            }
            const local = db.stocks[code];
            if (inc.name && (!local.name || local.name === code)) local.name = inc.name;


            if (inc.customGroup && selectedGroupNames.includes(inc.customGroup)) {
                const oldGroup = local.customGroup;
                if (oldGroup && oldGroup !== inc.customGroup && Array.isArray(db.customGroupStocks[oldGroup])) {
                    db.customGroupStocks[oldGroup] = db.customGroupStocks[oldGroup].filter(c => c !== code);
                }
                local.customGroup = inc.customGroup;
                if (!db.customGroupStocks[inc.customGroup]) db.customGroupStocks[inc.customGroup] = [];
                if (!db.customGroupStocks[inc.customGroup].includes(code)) {
                    db.customGroupStocks[inc.customGroup].push(code);
                }
            }


            const incTargetPre = parseNumeric(inc.targetPre);
            const incTargetPost = parseNumeric(inc.targetPost);
            const incDivCash = parseNumeric(inc.dividendCash);
            const incDivStock = parseNumeric(inc.dividendStock);


            if (shouldOverwrite) {
                if (inc.targetPre !== undefined && incTargetPre > 0) local.targetPre = incTargetPre;
                if (inc.targetPost !== undefined && incTargetPost > 0) local.targetPost = incTargetPost;
                if (inc.note) local.note = inc.note;
                if (inc.exDate) local.exDate = inc.exDate;
                if (incDivCash > 0) local.dividendCash = incDivCash;
                if (incDivStock > 0) local.dividendStock = incDivStock;
            } else {
                if (!local.targetPre && incTargetPre > 0) local.targetPre = incTargetPre;
                if (!local.targetPost && incTargetPost > 0) local.targetPost = incTargetPost;
                if (!local.note && inc.note) local.note = inc.note;
                if (!local.exDate && inc.exDate) local.exDate = inc.exDate;
                if (!local.dividendCash && incDivCash > 0) local.dividendCash = incDivCash;
                if (!local.dividendStock && incDivStock > 0) local.dividendStock = incDivStock;
            }
        });


        saveDB(db, { forceNotify: true });
        document.getElementById('ws-import-wizard-modal')?.classList.add('ws-hidden');
        wsShowToast(`✅ 無損合併成功！已匯入 ${selectedGroupNames.length} 個群組與 ${mergedStockCodes.size} 檔標的策略`);
        if (skippedInvalidCount > 0) {
            wsShowToast(`⚠️ 已略過 ${skippedInvalidCount} 筆格式異常或明細缺漏之股票代碼`, true);
        }
        renderDashboardTable();
    }


    function importFullDatabaseJSON() {
        const raw = prompt('請貼上【全庫完整備份】JSON 字串：');
        if (!raw || !raw.trim()) return;


        let parsed = null;
        try {
            parsed = JSON.parse(raw.trim());
        } catch (e) {
            wsShowToast('❌ JSON 語法解析失敗，請確認剪貼簿內容完整', true);
            return;
        }


        if (parsed._type === 'ws_custom_bundle_v1') {
            wsShowToast('💡 偵測到為「自訂群組策略包」！請改用「📥 開啟群組匯入精靈」進行無損合併。', true);
            return;
        }


        if (parsed.stocks && typeof parsed.stocks === 'object') {
            if (!confirm('⚠️ 警告：您即將匯入【全庫完整備份】！\n這將完全覆蓋當前瀏覽器的所有群組、UI 設定與標的資料，確定執行？')) return;
            saveDB(parsed, { forceNotify: true });
            const updatedDb = getDB();
            applyFontSizes(updatedDb.fontSizeBase || 13, updatedDb.fontSizeNote || 14);
            applyYieldTheme(updatedDb);
            applyTitleQuickSelectVisibility(updatedDb.showTitleQuickSelect !== false);
            refreshCachedHotkey(updatedDb.hotkeyToggle || '!w');
            // 自動關閉設定視窗並同步 UI
            const settingsModal = document.getElementById('ws-settings-modal');
            if (settingsModal) settingsModal.classList.add('ws-hidden');
            syncSettingsUIWithDB(updatedDb);
            wsShowToast('✅ 全庫資料庫成功匯入還原！');
            renderDashboardTable();
            return;
        }


        wsShowToast('❌ 無法識別的全庫資料庫結構，請確認 JSON 是否正確', true);
    }


    function exportDashboardCSV() {
        const db = getDB();
        const codes = Object.keys(db.stocks || {});
        if (codes.length === 0) {
            wsShowToast('⚠️ 當前資料庫無任何標的資料可匯出', true);
            return;
        }


        const headers = [
            '股票代碼', '股票名稱', '自訂分組', 'CMoney分組', '現價', '漲跌額', '漲跌幅(%)',
            '買進警示', '除息前目標', '除息後目標', '除息日', '現金股利(元)', '股票股利(元/股)',
            '現金殖利率(%)', '還原殖利率(%)', '策略筆記'
        ];


        const now = new Date();
        now.setHours(0, 0, 0, 0);
        const csvRows = [headers.join(',')];


        // RFC 4180 防公式注入防護輔助函式 (擴充至全文字欄位)
        const sanitizeCsvCell = (val) => {
            let str = (val == null) ? '' : String(val);
            if (/^[=+\-@\t\r]/.test(str)) {
                str = "'" + str;
            }
            return `"${str.replace(/"/g, '""')}"`;
        };


        codes.forEach(code => {
            const s = db.stocks[code];
            const p = s.price || 0;
            const dCash = s.dividendCash || 0;
            const dStock = s.dividendStock || 0;


            const cashYield = p > 0 ? ((dCash / p) * 100).toFixed(2) : '0.00';
            const totalYield = p > 0 ? (((dCash / p) + (dStock / 10)) * 100).toFixed(2) : '0.00';


            let isExPassed = false;
            if (s.exDate) {
                const exDateObj = parseLocalDate(s.exDate);
                if (exDateObj && (exDateObj.getTime() - now.getTime()) <= 0) isExPassed = true;
            }
            const effectiveTarget = isExPassed ? (s.targetPost || s.targetPre) : (s.targetPre || s.targetPost);
            let signalText = '觀望';
            if (effectiveTarget > 0 && p > 0) {
                if (p <= effectiveTarget) signalText = '可入手';
                else if (p <= effectiveTarget * 1.03) signalText = '接近中';
            }


            const cmGroupsStr = (s.groups || []).join(';');


            const row = [
                sanitizeCsvCell(s.code),
                sanitizeCsvCell(s.name || s.code),
                sanitizeCsvCell(s.customGroup || ''),
                sanitizeCsvCell(cmGroupsStr),
                p,
                s.change || 0,
                s.changePercent || 0,
                sanitizeCsvCell(signalText),
                s.targetPre || 0,
                s.targetPost || 0,
                sanitizeCsvCell(s.exDate || ''),
                dCash,
                dStock,
                sanitizeCsvCell(cashYield),
                sanitizeCsvCell(totalYield),
                sanitizeCsvCell(s.note || '')
            ];
            csvRows.push(row.join(','));
        });


        const csvContent = '\uFEFF' + csvRows.join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        const dateStr = getTodayISO().replace(/-/g, '');
        link.setAttribute('download', `自選股戰情報表_${dateStr}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);


        setTimeout(() => {
            URL.revokeObjectURL(url);
        }, 3000);


        wsShowToast(`📊 已成功匯出 ${codes.length} 檔標的 CSV 戰情報表！`);
    }


    /* ==========================================================================
       9. 零依賴安全 Markdown 解析器 2.0 (Safe Markdown Engine 2.0, 研報級渲染)
       ========================================================================== */
    function parseSafeMarkdown(rawText) {
        if (!rawText) return '<span style="color:#64748b;">(無筆記內容)</span>';


        // 1. 五重 HTML 實體轉義
        let safe = escapeHtml(rawText);


        // 2. 白名單安全標籤回補 (Safe Tag Pass: 允許單元格內原生 <br> / <br/>)
        safe = safe.replace(/&lt;br\s*\/?&gt;/gi, '<br>');


        // 3. 區塊引言與審查結論辨識 (Blockquotes，支援無空格開頭 *(...) 形式)
        safe = safe.replace(/(?:^|\n)(?:&gt;|\*\s*(?=\([^\n]+\)|審查結論[^\n]+))([^\n]+)/g, '<div class="ws-md-quote">$1</div>');


        // 4. Markdown 表格區塊解析 (Table Block Parser，含單元格行內格式化與 nonce 防碰撞)
        const tableNonce = Math.random().toString(36).slice(2, 10);
        const tableTokens = [];
        const lines = safe.split(/\r?\n/);
        const outputLines = [];
        let inTable = false;
        let currentTableRows = [];


        const isTableRow = (line) => {
            const trimmed = line.trim();
            return trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length >= 2;
        };


        const isSeparatorRow = (line) => {
            return /^\|(?:[^\S\r\n]*:?-+:?[^\S\r\n]*\|)+$/.test(line.trim());
        };


        // 單元格專屬行內渲染輔助邏輯 (金色粗體、水藍色標籤、僅剝離含數學特徵之成對 $...$)
        const formatTableCell = (cellText) => {
            let t = cellText.trim();
            t = t.replace(/\*\*([^\n*]+)\*\*/g, '<strong class="ws-md-bold">$1</strong>');
            t = t.replace(/`([^\n`]+)`/g, '<code class="ws-md-code">$1</code>');
            t = t.replace(/(^|[\s(])\$([^$\r\n]*[\\_{}^][^$\r\n]*)\$(?=$|[\s).,;])/g, '$1$2');
            return t;
        };


        const renderTableBlock = (rows) => {
            if (rows.length < 2) return rows.join('\n');
            const headerCells = rows[0].trim().split('|').slice(1, -1);
            let startIndex = 1;
            if (isSeparatorRow(rows[1])) {
                startIndex = 2;
            }


            let tableHtml = '<div class="ws-md-table-wrap"><table class="ws-md-table">';
            tableHtml += '<thead><tr>';
            headerCells.forEach(hc => {
                tableHtml += `<th>${formatTableCell(hc)}</th>`;
            });
            tableHtml += '</tr></thead><tbody>';


            for (let i = startIndex; i < rows.length; i++) {
                if (isSeparatorRow(rows[i])) continue;
                const cells = rows[i].trim().split('|').slice(1, -1);
                tableHtml += '<tr>';
                cells.forEach(c => {
                    tableHtml += `<td>${formatTableCell(c)}</td>`;
                });
                tableHtml += '</tr>';
            }
            tableHtml += '</tbody></table></div>';
            return tableHtml;
        };


        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (isTableRow(line)) {
                inTable = true;
                currentTableRows.push(line);
            } else {
                if (inTable) {
                    const token = `@@@WS_TBL_${tableNonce}_${tableTokens.length}@@@`;
                    tableTokens.push(renderTableBlock(currentTableRows));
                    outputLines.push(token);
                    currentTableRows = [];
                    inTable = false;
                }
                outputLines.push(line);
            }
        }
        if (inTable) {
            const token = `@@@WS_TBL_${tableNonce}_${tableTokens.length}@@@`;
            tableTokens.push(renderTableBlock(currentTableRows));
            outputLines.push(token);
        }


        safe = outputLines.join('\n');


        // 5. 數學公式與下行空間情境卡片美化 (Math & Scenario Cleaner，支援 \\% 與 _{...} 清洗)
        safe = safe.replace(/\$\$([^\n$]+)\$\$/g, (_, mathContent) => {
            let cleaned = mathContent
                .replace(/\\text\{([^\n}]+)\}/g, '$1')
                .replace(/\\mathbf\{([^\n}]+)\}/g, '<strong>$1</strong>')
                .replace(/\\approx/g, '≈')
                .replace(/\\times/g, '×')
                .replace(/\\ge/g, '≥')
                .replace(/\\le/g, '≤')
                .replace(/\\rightarrow/g, '➔')
                .replace(/\\quad/g, ' ')
                .replace(/\\%/g, '%')
                .replace(/_\{([^\n}]+)\}/g, '_$1')
                .replace(/\$/g, '');
            return `<div class="ws-md-math-block">${cleaned}</div>`;
        });


        // 6. 既有 Markdown 標籤解析 (標題、分隔線、代碼、粗體、清單)
        // 標題 (1-4個 #)
        safe = safe.replace(/(?:^|\n)#{1,4}\s+([^\n]+)/g, '<div class="ws-md-h4">$1</div>');
        // 水平分隔線 (---, ___, ***)
        safe = safe.replace(/(?:^|\n)(?:-{3,}|_{3,}|\*{3,})(?=\n|$)/g, '<hr class="ws-md-hr">');
        // 行內代碼標籤 (`code`)
        safe = safe.replace(/`([^\n`]+)`/g, '<code class="ws-md-code">$1</code>');
        // 粗體重點 (**文字**)
        safe = safe.replace(/\*\*([^\n*]+)\*\*/g, '<strong class="ws-md-bold">$1</strong>');
        // 清單項目 (* 項目)
        safe = safe.replace(/(?:^|\n)\*\s+([^\n]+)/g, '<div class="ws-md-li">• $1</div>');
        // 常規換行維持
        safe = safe.replace(/\r?\n/g, '<br>');


        // 7. 還原表格 Token (使用 split/join 徹底避免 $& 替換碰撞)
        tableTokens.forEach((tblHtml, idx) => {
            const token = `@@@WS_TBL_${tableNonce}_${idx}@@@`;
            safe = safe.split(token).join(tblHtml);
        });


        return safe;
    }


    /* ==========================================================================
       10. UI 建構與事件綁定 (UI Engine & Modals)
       ========================================================================== */
    function syncSettingsUIWithDB(currentDb) {
        const autoSyncCheck = document.getElementById('ws-auto-sync-check');
        if (autoSyncCheck) autoSyncCheck.checked = !!currentDb.autoDailyUpdate;


        const defaultViewSelect = document.getElementById('ws-default-view-select');
        if (defaultViewSelect) defaultViewSelect.value = currentDb.defaultViewMode || 'target';


        const hotkeyInput = document.getElementById('ws-hotkey-input');
        if (hotkeyInput) hotkeyInput.value = currentDb.hotkeyToggle || '!w';


        const autoOpenCheck = document.getElementById('ws-auto-open-note-check');
        if (autoOpenCheck) autoOpenCheck.checked = !!currentDb.autoOpenNoteOnSingleAdd;


        const showTitleQuickSelectCheck = document.getElementById('ws-show-title-quick-select-check');
        if (showTitleQuickSelectCheck) showTitleQuickSelectCheck.checked = currentDb.showTitleQuickSelect !== false;


        const fontBaseVal = document.getElementById('ws-font-base-val');
        if (fontBaseVal) fontBaseVal.innerText = `${currentDb.fontSizeBase}px`;


        const fontNoteVal = document.getElementById('ws-font-note-val');
        if (fontNoteVal) fontNoteVal.innerText = `${currentDb.fontSizeNote}px`;


        const highInp = document.getElementById('ws-th-high');
        const midInp = document.getElementById('ws-th-mid');
        if (highInp) highInp.value = (currentDb.yieldThresholdHigh !== undefined ? currentDb.yieldThresholdHigh : 7.0).toFixed(1);
        if (midInp) midInp.value = (currentDb.yieldThresholdMid !== undefined ? currentDb.yieldThresholdMid : 5.0).toFixed(1);


        const colorHigh = document.getElementById('ws-color-high');
        const hexHigh = document.getElementById('ws-hex-high');
        const colorMid = document.getElementById('ws-color-mid');
        const hexMid = document.getElementById('ws-hex-mid');
        const colorNorm = document.getElementById('ws-color-norm');
        const hexNorm = document.getElementById('ws-hex-norm');
        const colorZero = document.getElementById('ws-color-zero');
        const hexZero = document.getElementById('ws-hex-zero');


        if (colorHigh) colorHigh.value = currentDb.yieldColorHigh || '#f43f5e';
        if (hexHigh) hexHigh.value = currentDb.yieldColorHigh || '#f43f5e';
        if (colorMid) colorMid.value = currentDb.yieldColorMid || '#fbbf24';
        if (hexMid) hexMid.value = currentDb.yieldColorMid || '#fbbf24';
        if (colorNorm) colorNorm.value = currentDb.yieldColorNorm || '#38bdf8';
        if (hexNorm) hexNorm.value = currentDb.yieldColorNorm || '#38bdf8';
        if (colorZero) colorZero.value = currentDb.yieldColorZero || '#64748b';
        if (hexZero) hexZero.value = currentDb.yieldColorZero || '#64748b';


        const optBrackets = document.getElementById('ws-opt-past-brackets');
        const optDimming = document.getElementById('ws-opt-past-dimming');
        if (optBrackets) optBrackets.checked = currentDb.yieldPastBrackets !== false;
        if (optDimming) optDimming.checked = currentDb.yieldPastDimming !== false;


        renderCustomGroupsSortList();
    }


    function initUI() {
        const db = getDB();
        const viewState = loadViewState();
        currentGroupFilter = viewState.group || 'ALL';
        currentStatusFilter = viewState.status || 'ALL';
        currentViewMode = viewState.viewMode || db.defaultViewMode || 'target';


        applyFontSizes(db.fontSizeBase, db.fontSizeNote);
        applyYieldTheme(db);
        refreshCachedHotkey(db.hotkeyToggle || '!w');


        // 1. 懸浮按鈕 (SPA 重繪被移除時自動重建)
        if (!document.getElementById('ws-float-btn')) {
            const btn = document.createElement('div');
            btn.id = 'ws-float-btn';
            btn.innerText = '🎯';
            btn.title = '自選股狙擊戰情室 (v2.2.8.1)';


            const savedPos = GM_getValue(POS_KEY, { bottom: '30px', right: '30px' });
            if (savedPos.top) btn.style.top = savedPos.top;
            if (savedPos.bottom) btn.style.bottom = savedPos.bottom;
            if (savedPos.left) btn.style.left = savedPos.left;
            if (savedPos.right) btn.style.right = savedPos.right;


            let isDragging = false;
            let startX, startY, origX, origY;


            btn.addEventListener('mousedown', (e) => {
                isDragging = false;
                startX = e.clientX;
                startY = e.clientY;
                const rect = btn.getBoundingClientRect();
                origX = rect.left;
                origY = rect.top;


                const onMouseMove = (moveEvent) => {
                    if (Math.abs(moveEvent.clientX - startX) > 4 || Math.abs(moveEvent.clientY - startY) > 4) {
                        isDragging = true;
                    }
                    const btnW = btn.offsetWidth || 48;
                    const btnH = btn.offsetHeight || 48;


                    let nextX = origX + (moveEvent.clientX - startX);
                    let nextY = origY + (moveEvent.clientY - startY);
                    nextX = Math.max(8, Math.min(window.innerWidth - btnW - 8, nextX));
                    nextY = Math.max(8, Math.min(window.innerHeight - btnH - 8, nextY));


                    btn.style.top = `${nextY}px`;
                    btn.style.left = `${nextX}px`;
                    btn.style.bottom = 'auto';
                    btn.style.right = 'auto';
                };


                const onMouseUp = () => {
                    document.removeEventListener('mousemove', onMouseMove);
                    document.removeEventListener('mouseup', onMouseUp);
                    if (isDragging) {
                        GM_setValue(POS_KEY, { top: btn.style.top, left: btn.style.left });
                    }
                };


                document.addEventListener('mousemove', onMouseMove);
                document.addEventListener('mouseup', onMouseUp);
            });


            btn.addEventListener('click', () => {
                if (!isDragging) toggleDashboard();
            });


            document.body.appendChild(btn);
        }


        // 2. 背景遮罩、主面板與懸浮預覽氣泡 (僅於不存在時建立並綁定)
        if (!document.getElementById('ws-main-panel')) {
            if (!document.getElementById('ws-modal-overlay')) {
                const overlay = document.createElement('div');
                overlay.id = 'ws-modal-overlay';
                overlay.className = 'ws-hidden';
                overlay.addEventListener('click', toggleDashboard);
                document.body.appendChild(overlay);
            }


            const panel = document.createElement('div');
            panel.id = 'ws-main-panel';
            panel.className = 'ws-hidden';
            panel.innerHTML = `
                <div class="ws-panel-header">
                    <div class="ws-title-wrap">
                        <div class="ws-title">🎯 自選股狙擊戰情室 <span style="font-size:12px; color:#38bdf8; font-weight:normal;">v2.2.8.1</span></div>
                        <div class="ws-last-update" id="ws-last-update-text">最後更新: -</div>
                        <div id="ws-title-quick-select">
                            <button class="ws-btn ws-btn-mini ws-btn-filter-today ws-title-quick-btn" data-condition="TODAY" title="快速勾選今日除息標的">⚡ 選今日</button>
                            <button class="ws-btn ws-btn-mini ws-btn-filter-near ws-title-quick-btn" data-condition="NEAR" title="快速勾選 5 天內近除息標的 (含今日)">🔺 選近除息</button>
                            <button class="ws-btn ws-btn-mini ws-btn-filter-passed ws-title-quick-btn" data-condition="PASSED" title="快速勾選已除息標的 (含今日)">⭕ 選已除息</button>
                            <button class="ws-btn ws-btn-mini ws-btn-filter-buy ws-title-quick-btn" data-condition="BUY" title="快速勾選現價 <= 目標價之可入手標的">🟢 選可入手</button>
                        </div>
                    </div>
                    <div class="ws-controls">
                        <div class="ws-view-switch-group">
                            <button class="ws-btn ws-btn-switch active" id="ws-view-target-btn" data-view="target" title="切換至目標入手價與策略筆記視角">🎯 目標追蹤</button>
                            <button class="ws-btn ws-btn-switch" id="ws-view-yield-btn" data-view="yield" title="切換至股利與權息殖利率分析視角">📊 殖利率分析</button>
                        </div>
                        <div class="ws-search-wrap">
                            <input type="text" id="ws-search-input" placeholder="🔍 搜尋代碼/名稱..." autocomplete="off">
                            <button id="ws-btn-clear-search" class="ws-hidden" title="清空搜尋">&times;</button>
                        </div>
                        <select class="ws-select" id="ws-group-filter">
                            <option value="ALL">全部分組 (總覽)</option>
                        </select>
                        <select class="ws-select" id="ws-status-filter">
                            <option value="ALL">全部狀態</option>
                            <option value="UPCOMING">🕒 未除息 (未來日程)</option>
                            <option value="BUY">🟢 可入手 (現價 <= 目標)</option>
                            <option value="NEAR">🟡 接近中 (3%內)</option>
                            <option value="NEAR_EX">🔺 近除息 (含今日)</option>
                            <option value="PASSED_EX">⭕ 已除息 (含今日)</option>
                            <option value="WAIT">⚪ 觀望中</option>
                        </select>
                        <button class="ws-btn" id="ws-diff-sync-btn" title="比對並匯入 CMoney 網站自選股清單">📥 比對匯入</button>
                        <button class="ws-btn" id="ws-add-stock-btn">➕ 新增標的</button>
                        <button class="ws-btn" id="ws-toggle-edit-btn">🛠️ 編輯/排序</button>
                        <button class="ws-btn ws-btn-danger ws-hidden" id="ws-batch-delete-btn">🗑️ 批量刪除</button>
                        <button class="ws-btn ws-btn-primary" id="ws-fetch-btn">🔄 全庫報價更新</button>
                        <button class="ws-btn" id="ws-settings-btn">⚙️ 設定</button>
                        <button class="ws-close-btn" id="ws-close-btn">&times;</button>
                    </div>
                </div>

                <!-- 批量操作懸浮工具列 -->
                <div id="ws-batch-bar" class="ws-batch-bar ws-hidden">
                    <span id="ws-batch-count-text" style="font-weight:600; color:#38bdf8;">已選取 0 檔標的</span>
                    <div class="ws-batch-actions">
                        <button class="ws-btn ws-btn-mini" id="ws-batch-select-all">全選</button>
                        <button class="ws-btn ws-btn-mini" id="ws-batch-select-none">全不選</button>
                        <button class="ws-btn ws-btn-mini" id="ws-batch-select-invert">反選</button>
                        <div id="ws-batch-quick-select-group" class="ws-hidden">
                            <span class="ws-batch-divider">|</span>
                            <button class="ws-btn ws-btn-mini ws-btn-filter-today" id="ws-batch-select-today" title="快速勾選今日除息標的">⚡ 選今日</button>
                            <button class="ws-btn ws-btn-mini ws-btn-filter-near" id="ws-batch-select-near-ex" title="快速勾選 5 天內近除息標的 (含今日)">🔺 選近除息</button>
                            <button class="ws-btn ws-btn-mini ws-btn-filter-passed" id="ws-batch-select-passed-ex" title="快速勾選已除息標的 (含今日)">⭕ 選已除息</button>
                            <button class="ws-btn ws-btn-mini ws-btn-filter-buy" id="ws-batch-select-buy" title="快速勾選現價 <= 目標價之可入手標的">🟢 選可入手</button>
                        </div>
                        <span class="ws-batch-divider">|</span>
                        <select class="ws-select ws-select-mini" id="ws-batch-group-select"></select>
                        <button class="ws-btn ws-btn-mini" id="ws-batch-apply-group">套用分組</button>
                        <button class="ws-btn ws-btn-mini" id="ws-batch-shift-target" title="將選中標的的【除息後目標】轉移至【除息前目標】並清空後者">🎯 後轉前目標</button>
                        <button class="ws-btn ws-btn-mini ws-btn-danger" id="ws-batch-clear-target">清空目標價</button>
                        <button class="ws-btn ws-btn-mini ws-btn-danger" id="ws-batch-clear-notes">清空筆記</button>
                    </div>
                </div>

                <!-- 自選股 Diff 比對匯入彈窗 -->
                <div id="ws-diff-modal" class="ws-modal-card ws-diff-modal ws-hidden">
                    <div class="ws-modal-title">
                        <span>📥 CMoney 自選清單 Diff 比對匯入</span>
                        <button class="ws-close-btn" id="ws-diff-close-btn">&times;</button>
                    </div>
                    <div id="ws-diff-status-text" style="font-size:12px; color:#38bdf8; font-weight:600;">正在準備掃描站點自選清單...</div>
                    <div class="ws-diff-top-toolbar">
                        <span style="font-size:12px; color:#94a3b8;">請勾選欲同步之群組：</span>
                        <div style="display:flex; gap:6px;">
                            <button class="ws-btn ws-btn-mini" id="ws-diff-check-all">全選</button>
                            <button class="ws-btn ws-btn-mini" id="ws-diff-check-none">全不選</button>
                            <button class="ws-btn ws-btn-mini" id="ws-diff-check-invert">反選</button>
                        </div>
                    </div>
                    <div class="ws-diff-list-container" id="ws-diff-list"></div>
                    <div class="ws-diff-footer">
                        <button class="ws-btn" id="ws-diff-cancel-btn">取消</button>
                        <button class="ws-btn ws-btn-primary" id="ws-diff-merge-btn">➕ 增量新增 (勾選群組)</button>
                        <button class="ws-btn ws-btn-danger" id="ws-diff-overwrite-btn">⚠️ 完全覆蓋 (勾選群組)</button>
                    </div>
                </div>

                <!-- 全景自適應 Markdown 雙模策略筆記大視窗 -->
                <div id="ws-note-zoom-modal" class="ws-modal-card ws-note-zoom-modal ws-hidden">
                    <div class="ws-note-zoom-header">
                        <span id="ws-note-zoom-title" style="font-weight:700; font-size:14px; color:#38bdf8;">📝 策略筆記</span>
                        <div class="ws-note-zoom-tools">
                            <button class="ws-btn ws-btn-mini" id="ws-note-zoom-mode-btn" style="border-color:#38bdf8; color:#38bdf8; font-weight:600;">📖 切換預覽</button>
                            <div class="ws-font-stepper" title="筆記專屬即時字級縮放 (12px ~ 24px)">
                                <span style="font-size:11px; color:#94a3b8; margin-right:2px;">字級:</span>
                                <button id="ws-note-zoom-font-dec">−</button>
                                <span id="ws-note-zoom-font-val" style="font-size:12px; color:#f8fafc; min-width:32px; text-align:center;">14px</span>
                                <button id="ws-note-zoom-font-inc">+</button>
                            </div>
                            <span class="ws-note-zoom-hint">(Shift+Enter 換行 / Ctrl+Enter 保存)</span>
                            <button class="ws-close-btn" id="ws-note-zoom-close-btn">&times;</button>
                        </div>
                    </div>
                    <textarea id="ws-note-zoom-textarea" placeholder="輸入詳細買進策略、分批點位、AI 分析筆記 (支援 Markdown 標題、粗體、清單、行內代碼、分隔線、決策表格、情境算式)..."></textarea>
                    <div id="ws-note-zoom-preview" class="ws-hidden"></div>
                    <div class="ws-note-zoom-footer">
                        <button class="ws-btn ws-btn-mini" id="ws-note-zoom-cancel">取消</button>
                        <button class="ws-btn ws-btn-mini ws-btn-primary" id="ws-note-zoom-save">保存 (Ctrl+Enter)</button>
                    </div>
                </div>

                <!-- 新增標的彈窗 -->
                <div id="ws-add-modal" class="ws-modal-card ws-hidden">
                    <div class="ws-modal-title">➕ 批量新增標的</div>
                    <div>
                        <label style="font-size: 12px; color:#94a3b8;">目標自訂群組：</label>
                        <select class="ws-select" id="ws-target-custom-group" style="width: 100%; margin-top: 4px;"></select>
                    </div>
                    <div>
                        <label style="font-size: 12px; color:#94a3b8;">輸入代碼 (支援多行/逗號/分號/空格分隔)：</label>
                        <textarea id="ws-bulk-import-input" class="ws-custom-input" rows="4" placeholder="例：2330 00878, 2542\n1101; 1537"></textarea>
                    </div>
                    <div style="display:flex; justify-content:flex-end; gap:8px;">
                        <button class="ws-btn" id="ws-cancel-add-btn">取消</button>
                        <button class="ws-btn ws-btn-primary" id="ws-confirm-add-btn">確定新增</button>
                    </div>
                </div>

                <!-- 群組勾選匯出精靈彈窗 -->
                <div id="ws-export-wizard-modal" class="ws-modal-card ws-diff-modal ws-hidden">
                    <div class="ws-modal-title">
                        <span>📦 模組化群組策略包匯出精靈</span>
                        <button class="ws-close-btn" id="ws-export-wizard-close">&times;</button>
                    </div>
                    <div style="font-size:12px; color:#94a3b8;">請勾選欲打包轉移之群組（支援自訂分組與 CMoney 同步分組）：</div>
                    <div class="ws-diff-top-toolbar">
                        <span style="font-size:12px; color:#38bdf8;" id="ws-export-wizard-count">已勾選 0 個群組</span>
                        <div style="display:flex; gap:6px;">
                            <button class="ws-btn ws-btn-mini" id="ws-exp-wiz-all">全選</button>
                            <button class="ws-btn ws-btn-mini" id="ws-exp-wiz-none">全不選</button>
                            <button class="ws-btn ws-btn-mini" id="ws-exp-wiz-invert">反選</button>
                        </div>
                    </div>
                    <div class="ws-diff-list-container" id="ws-export-wizard-list" style="max-height:300px;"></div>
                    <div class="ws-diff-footer">
                        <button class="ws-btn" id="ws-export-wizard-cancel">取消</button>
                        <button class="ws-btn ws-btn-primary" id="ws-export-wizard-confirm">📋 打包並複製 JSON</button>
                    </div>
                </div>

                <!-- 群組勾選匯入精靈彈窗 -->
                <div id="ws-import-wizard-modal" class="ws-modal-card ws-diff-modal ws-hidden">
                    <div class="ws-modal-title">
                        <span>📥 模組化群組策略包匯入精靈</span>
                        <button class="ws-close-btn" id="ws-import-wizard-close">&times;</button>
                    </div>
                    <div id="ws-import-wizard-step1">
                        <div style="font-size:12px; color:#94a3b8; margin-bottom:6px;">請貼上自訂群組策略包 JSON 字串：</div>
                        <textarea id="ws-import-wizard-raw" class="ws-custom-input" rows="5" placeholder="貼上包含 _type: 'ws_custom_bundle_v1' 之 JSON 字串..."></textarea>
                        <div class="ws-diff-footer">
                            <button class="ws-btn" id="ws-import-wizard-cancel1">取消</button>
                            <button class="ws-btn ws-btn-primary" id="ws-import-wizard-next">🔍 解析並選擇群組</button>
                        </div>
                    </div>
                    <div id="ws-import-wizard-step2" class="ws-hidden">
                        <div style="font-size:12px; color:#94a3b8;">請勾選欲無損合併至當前瀏覽器之群組：</div>
                        <div class="ws-diff-top-toolbar">
                            <span style="font-size:12px; color:#38bdf8;" id="ws-import-wizard-count">已勾選 0 個群組</span>
                            <div style="display:flex; gap:6px;">
                                <button class="ws-btn ws-btn-mini" id="ws-imp-wiz-all">全選</button>
                                <button class="ws-btn ws-btn-mini" id="ws-imp-wiz-none">全不選</button>
                                <button class="ws-btn ws-btn-mini" id="ws-imp-wiz-invert">反選</button>
                            </div>
                        </div>
                        <div style="margin:6px 0; padding:6px 10px; background:#0f172a; border:1px solid #334155; border-radius:6px;">
                            <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-size:12px; color:#f8fafc;">
                                <input type="checkbox" id="ws-import-overwrite-check" checked>
                                <span>覆蓋本地已存在的筆記、目標價與除息日</span>
                            </label>
                        </div>
                        <div class="ws-diff-list-container" id="ws-import-wizard-list" style="max-height:260px;"></div>
                        <div class="ws-diff-footer">
                            <button class="ws-btn" id="ws-import-wizard-back">上一步</button>
                            <button class="ws-btn ws-btn-primary" id="ws-import-wizard-confirm">➕ 確定無損合併</button>
                        </div>
                    </div>
                </div>

                <!-- 現代化頁籤式設定彈窗 -->
                <div id="ws-settings-modal" class="ws-modal-card ws-hidden">
                    <div class="ws-settings-header">
                        <span style="font-weight:700; font-size:14px; color:#f8fafc;">⚙️ 戰情室系統設定</span>
                        <button class="ws-close-btn" id="ws-settings-close-btn">&times;</button>
                    </div>
                    <div class="ws-settings-body">
                        <div class="ws-settings-sidebar">
                            <button class="ws-settings-tab-btn active" data-tab="appearance">🎨 外觀與色彩</button>
                            <button class="ws-settings-tab-btn" data-tab="sync">⚙️ 系統與同步</button>
                            <button class="ws-settings-tab-btn" data-tab="groups">📁 群組管理</button>
                            <button class="ws-settings-tab-btn" data-tab="backup">💾 備份與還原</button>
                        </div>
                        <div class="ws-settings-content">
                            <!-- Tab 1: 外觀與色彩 -->
                            <div class="ws-settings-section active" id="ws-sec-appearance">
                                <div style="font-size:13px; font-weight:600; color:#38bdf8;">字體大小微調</div>
                                <div class="ws-theme-row">
                                    <span>介面基準字級 (11~20px)：</span>
                                    <div class="ws-font-stepper">
                                        <button id="ws-font-base-dec">−</button>
                                        <span id="ws-font-base-val" style="font-size:13px; color:#f8fafc; min-width:32px; text-align:center;">13px</span>
                                        <button id="ws-font-base-inc">+</button>
                                    </div>
                                </div>
                                <div class="ws-theme-row">
                                    <span>多行筆記字級 (12~24px)：</span>
                                    <div class="ws-font-stepper">
                                        <button id="ws-font-note-dec">−</button>
                                        <span id="ws-font-note-val" style="font-size:13px; color:#f8fafc; min-width:32px; text-align:center;">14px</span>
                                        <button id="ws-font-note-inc">+</button>
                                    </div>
                                </div>

                                <hr style="border:0; border-top:1px solid #334155; margin:2px 0;">

                                <div style="font-size:13px; font-weight:600; color:#38bdf8;">📊 殖利率色彩與級距自訂</div>
                                <div class="ws-theme-row">
                                    <span>🔴 高殖利率門檻 (≥ %)：</span>
                                    <div class="ws-theme-controls">
                                        <input type="number" id="ws-th-high" class="ws-threshold-input" step="0.1" min="0" max="100">
                                        <span style="font-size:12px; color:#94a3b8;">%</span>
                                        <div class="ws-color-picker-wrap">
                                            <input type="color" id="ws-color-high" class="ws-color-input">
                                            <input type="text" id="ws-hex-high" class="ws-hex-input" maxlength="7">
                                        </div>
                                    </div>
                                </div>

                                <div class="ws-theme-row">
                                    <span>🟡 中殖利率門檻 (≥ %)：</span>
                                    <div class="ws-theme-controls">
                                        <input type="number" id="ws-th-mid" class="ws-threshold-input" step="0.1" min="0" max="100">
                                        <span style="font-size:12px; color:#94a3b8;">%</span>
                                        <div class="ws-color-picker-wrap">
                                            <input type="color" id="ws-color-mid" class="ws-color-input">
                                            <input type="text" id="ws-hex-mid" class="ws-hex-input" maxlength="7">
                                        </div>
                                    </div>
                                </div>

                                <div class="ws-theme-row">
                                    <span>🔵 基礎殖利率門檻 (> 0%)：</span>
                                    <div class="ws-theme-controls">
                                        <span style="font-size:11px; color:#94a3b8; margin-right:4px;">(固定 > 0%)</span>
                                        <div class="ws-color-picker-wrap">
                                            <input type="color" id="ws-color-norm" class="ws-color-input">
                                            <input type="text" id="ws-hex-norm" class="ws-hex-input" maxlength="7">
                                        </div>
                                    </div>
                                </div>

                                <div class="ws-theme-row">
                                    <span>⚪ 零/未公布配息 (= 0%)：</span>
                                    <div class="ws-theme-controls">
                                        <span style="font-size:11px; color:#94a3b8; margin-right:4px;">(固定 0%)</span>
                                        <div class="ws-color-picker-wrap">
                                            <input type="color" id="ws-color-zero" class="ws-color-input">
                                            <input type="text" id="ws-hex-zero" class="ws-hex-input" maxlength="7">
                                        </div>
                                    </div>
                                </div>

                                <hr style="border:0; border-top:1px solid #334155; margin:2px 0;">

                                <div style="font-size:13px; font-weight:600; color:#38bdf8;">⭕ 已除息標的呈現樣式</div>
                                <div style="display:flex; flex-direction:column; gap:6px; font-size:12px; color:#cbd5e1;">
                                    <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
                                        <input type="checkbox" id="ws-opt-past-brackets">
                                        <span>使用括號包裹數值 (例：<span style="color:var(--ws-yield-high-color);">(7.22%)</span>)</span>
                                    </label>
                                    <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
                                        <input type="checkbox" id="ws-opt-past-dimming">
                                        <span>數值半透明淡化 (Opacity 65%)</span>
                                    </label>
                                </div>

                                <div style="display:flex; justify-content:flex-end; margin-top:4px;">
                                    <button class="ws-btn ws-btn-mini" id="ws-btn-reset-theme" title="恢復原廠預設門檻與色票">🔄 恢復預設值</button>
                                </div>
                            </div>

                            <!-- Tab 2: 系統與同步 -->
                            <div class="ws-sec-sync ws-settings-section" id="ws-sec-sync">
                                <div style="font-size:13px; font-weight:600; color:#38bdf8;">系統視角與同步</div>
                                <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px;">
                                    <span style="color:#cbd5e1;">預設開啟戰情視角：</span>
                                    <select class="ws-select ws-select-mini" id="ws-default-view-select">
                                        <option value="target">🎯 目標入手價視角</option>
                                        <option value="yield">📊 權息殖利率視角</option>
                                    </select>
                                </div>
                                <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px; margin-top:8px;">
                                    <div style="display:flex; flex-direction:column;">
                                        <span style="color:#cbd5e1;">看板呼出全域快捷鍵：</span>
                                        <span style="font-size:11px; color:#94a3b8;">支援 AHK 語法: ^=Ctrl, !=Alt, +=Shift (例: !w, ^!w, F2)</span>
                                    </div>
                                    <input type="text" id="ws-hotkey-input" class="ws-custom-input" style="width:90px; text-align:center; padding:3px 6px; font-weight:700;" value="!w">
                                </div>
                                <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px; margin-top:8px;">
                                    <span style="color:#cbd5e1;">單檔新增標的成功時，自動開啟筆記編輯器</span>
                                    <input type="checkbox" id="ws-auto-open-note-check">
                                </div>
                                <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px; margin-top:8px;">
                                    <span style="color:#cbd5e1;">於標題列常駐顯示條件快選按鈕</span>
                                    <input type="checkbox" id="ws-show-title-quick-select-check">
                                </div>
                                <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px; margin-top:8px;">
                                    <span style="color:#cbd5e1;">每日開啟自選頁面時自動同步報價</span>
                                    <input type="checkbox" id="ws-auto-sync-check">
                                </div>
                                <hr style="border:0; border-top:1px solid #334155; margin:8px 0 6px 0;">
                                <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px;">
                                    <span style="color:#cbd5e1;">除息日程與股利快取：</span>
                                    <button class="ws-btn ws-btn-mini" id="ws-btn-clear-excache" title="清空 7 天本地快取，下次更新全量重新爬取">🔄 清空 7 天除息快取</button>
                                </div>
                            </div>

                            <!-- Tab 3: 群組管理 -->
                            <div class="ws-settings-section" id="ws-sec-groups">
                                <div style="display:flex; justify-content:space-between; align-items:center;">
                                    <span style="font-size:13px; font-weight:600; color:#38bdf8;">📁 自訂分組排序與管理</span>
                                    <span style="font-size:11px; color:#94a3b8;">(修改數字後點擊下方按鈕重排)</span>
                                </div>
                                <div style="font-size:12px; color:#cbd5e1; line-height:1.4;">
                                    此處排序將決定戰情室主畫面「自訂分組」下拉選單的先後順序。
                                </div>

                                <div id="ws-group-batch-bar" style="display:flex; align-items:center; justify-content:space-between; background:#0f172a; border:1px solid #334155; border-radius:6px; padding:6px 10px; margin:4px 0;">
                                    <div style="display:flex; align-items:center; gap:6px;">
                                        <span style="font-size:12px; color:#94a3b8;">批量選取：</span>
                                        <button class="ws-btn ws-btn-mini" id="ws-group-check-all">全選</button>
                                        <button class="ws-btn ws-btn-mini" id="ws-group-check-none">全不選</button>
                                        <button class="ws-btn ws-btn-mini" id="ws-group-check-invert">反選</button>
                                    </div>
                                    <button class="ws-btn ws-btn-mini ws-btn-danger" id="ws-group-batch-del-btn">🗑️ 批量刪除</button>
                                </div>

                                <div id="ws-custom-groups-sort-list" style="max-height:180px; overflow-y:auto; display:flex; flex-direction:column; gap:6px; padding:4px 2px;"></div>

                                <div style="display:flex; gap:6px; align-items:center; margin-top:4px;">
                                    <input type="text" id="ws-new-group-name-input" class="ws-custom-input" placeholder="輸入新自訂群組名稱..." style="flex:1;">
                                    <button class="ws-btn ws-btn-mini ws-btn-primary" id="ws-btn-add-group" style="padding:6px 12px; white-space:nowrap;">➕ 新增群組</button>
                                </div>

                                <button class="ws-btn" id="ws-btn-reorder-groups" style="background:#10b981; border-color:#059669; color:#ffffff; font-weight:700; width:100%; margin-top:4px; padding:8px 0; border-radius:6px; cursor:pointer;">
                                    🔀 依照數值重排
                                </button>
                            </div>

                            <!-- Tab 4: 備份與還原 -->
                            <div class="ws-settings-section" id="ws-sec-backup">
                                <div style="font-size:13px; font-weight:600; color:#38bdf8;">全庫 JSON 資料庫操作</div>
                                <div style="display:flex; gap:10px;">
                                    <button class="ws-btn" id="ws-export-btn" style="flex:1;">📋 匯出完整備份 JSON</button>
                                    <button class="ws-btn" id="ws-import-btn" style="flex:1;">📥 匯入完整備份 JSON</button>
                                </div>

                                <div style="font-size:13px; font-weight:600; color:#38bdf8; margin-top:12px;">模組化群組策略包 (跨瀏覽器/跨帳號精準轉移)</div>
                                <div style="display:flex; gap:10px;">
                                    <button class="ws-btn ws-btn-primary" id="ws-open-export-wizard-btn" style="flex:1;">📦 開啟群組匯出精靈</button>
                                    <button class="ws-btn ws-btn-primary" id="ws-open-import-wizard-btn" style="flex:1;">📥 開啟群組匯入精靈</button>
                                </div>

                                <div style="font-size:13px; font-weight:600; color:#38bdf8; margin-top:12px;">戰情報表導出</div>
                                <div style="display:flex; gap:10px;">
                                    <button class="ws-btn ws-btn-primary" id="ws-export-csv-btn" style="flex:1;">📊 匯出戰情 CSV 報表 (Excel 相容)</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="ws-table-container">
                    <table class="ws-table">
                        <thead>
                            <tr id="ws-table-header"></tr>
                        </thead>
                        <tbody id="ws-table-body"></tbody>
                    </table>
                </div>
            `;
            document.body.appendChild(panel);


            applyTitleQuickSelectVisibility(db.showTitleQuickSelect !== false);


            if (!document.getElementById('ws-note-hover-preview')) {
                const previewBubble = document.createElement('div');
                previewBubble.id = 'ws-note-hover-preview';
                previewBubble.className = 'ws-hidden';
                previewBubble.innerHTML = `
                    <div class="ws-preview-header">
                        <span id="ws-preview-title">📌 策略筆記速覽</span>
                    </div>
                    <div class="ws-preview-body" id="ws-preview-content"></div>
                    <div class="ws-preview-footer">💡 點擊儲存格開啟全景大視窗調整字級與細看</div>
                `;
                document.body.appendChild(previewBubble);
            }


            // 基礎按鈕綁定 (全鏈加裝可選鏈保護)
            document.getElementById('ws-close-btn')?.addEventListener('click', toggleDashboard);
            document.getElementById('ws-fetch-btn')?.addEventListener('click', runAllBackgroundQuoteUpdate);
            document.getElementById('ws-diff-sync-btn')?.addEventListener('click', triggerDiffSyncWizard);


            // 標題列常駐條件快選事件委派
            document.getElementById('ws-title-quick-select')?.addEventListener('click', (e) => {
                const btn = e.target.closest('.ws-title-quick-btn');
                if (!btn) return;
                const condition = btn.getAttribute('data-condition');
                if (condition) handleBatchSelectByCondition(condition);
            });


            // 搜尋框即時過濾綁定
            const searchInput = document.getElementById('ws-search-input');
            const clearSearchBtn = document.getElementById('ws-btn-clear-search');


            searchInput?.addEventListener('input', (e) => {
                currentSearchKeyword = e.target.value.trim().toLowerCase();
                clearSearchBtn?.classList.toggle('ws-hidden', !currentSearchKeyword);
                renderDashboardTable();
            });


            clearSearchBtn?.addEventListener('click', () => {
                if (searchInput) searchInput.value = '';
                currentSearchKeyword = '';
                clearSearchBtn.classList.add('ws-hidden');
                renderDashboardTable();
                searchInput?.focus();
            });


            // 視角切換器
            const viewTargetBtn = document.getElementById('ws-view-target-btn');
            const viewYieldBtn = document.getElementById('ws-view-yield-btn');


            viewTargetBtn?.addEventListener('click', () => {
                currentViewMode = 'target';
                saveViewState(currentGroupFilter, currentStatusFilter, currentViewMode);
                renderDashboardTable();
            });
            viewYieldBtn?.addEventListener('click', () => {
                currentViewMode = 'yield';
                saveViewState(currentGroupFilter, currentStatusFilter, currentViewMode);
                renderDashboardTable();
            });


            // 視角過濾事件
            const groupSelect = document.getElementById('ws-group-filter');
            const statusSelect = document.getElementById('ws-status-filter');


            groupSelect?.addEventListener('change', (e) => {
                currentGroupFilter = e.target.value;
                currentSortColumn = null;
                currentSortOrder = 'default';
                saveViewState(currentGroupFilter, currentStatusFilter, currentViewMode);
                renderDashboardTable();
            });


            statusSelect?.addEventListener('change', (e) => {
                currentStatusFilter = e.target.value;
                saveViewState(currentGroupFilter, currentStatusFilter, currentViewMode);
                renderDashboardTable();
            });


            // 編輯模式切換
            const editBtn = document.getElementById('ws-toggle-edit-btn');
            const deleteBtn = document.getElementById('ws-batch-delete-btn');


            editBtn?.addEventListener('click', () => {
                if (!isEditMode && (!currentGroupFilter || currentGroupFilter === 'ALL' || currentGroupFilter.startsWith('cm_'))) {
                    wsShowToast('💡 提示：個股順序調整僅適用於「自訂分組」！請先於上方選單切換至欲排序之自訂分組。');
                }


                isEditMode = !isEditMode;
                if (isEditMode && currentSortColumn && currentSortOrder !== 'default') {
                    currentSortColumn = null;
                    currentSortOrder = 'default';
                    wsShowToast('ℹ️ 已自動恢復自訂原始順序，以便進行順序調整');
                }


                if (editBtn) {
                    editBtn.innerText = isEditMode ? '✅ 結束排序' : '🛠️ 編輯/排序';
                    editBtn.classList.toggle('ws-btn-edit-active', isEditMode);
                }
                deleteBtn?.classList.toggle('ws-hidden', !isEditMode);


                if (isEditMode) {
                    if (statusSelect) {
                        statusSelect.value = 'ALL';
                        statusSelect.disabled = true;
                    }
                    currentStatusFilter = 'ALL';
                } else {
                    if (statusSelect) statusSelect.disabled = false;
                }
                renderDashboardTable();
            });


            deleteBtn?.addEventListener('click', handleBatchDelete);


            // Diff 彈窗外置工具列事件
            document.getElementById('ws-diff-check-all')?.addEventListener('click', () => {
                document.querySelectorAll('.ws-diff-group-check').forEach(cb => cb.checked = true);
            });
            document.getElementById('ws-diff-check-none')?.addEventListener('click', () => {
                document.querySelectorAll('.ws-diff-group-check').forEach(cb => cb.checked = false);
            });
            document.getElementById('ws-diff-check-invert')?.addEventListener('click', () => {
                document.querySelectorAll('.ws-diff-group-check').forEach(cb => cb.checked = !cb.checked);
            });


            document.getElementById('ws-diff-close-btn')?.addEventListener('click', () => document.getElementById('ws-diff-modal')?.classList.add('ws-hidden'));
            document.getElementById('ws-diff-cancel-btn')?.addEventListener('click', () => document.getElementById('ws-diff-modal')?.classList.add('ws-hidden'));
            document.getElementById('ws-diff-merge-btn')?.addEventListener('click', applyDiffMerge);
            document.getElementById('ws-diff-overwrite-btn')?.addEventListener('click', applyDiffOverwrite);


            // 新增標的彈窗開啟
            const addStockBtn = document.getElementById('ws-add-stock-btn');
            const addModal = document.getElementById('ws-add-modal');
            const targetGroupSelect = document.getElementById('ws-target-custom-group');
            const bulkInput = document.getElementById('ws-bulk-import-input');


            addStockBtn?.addEventListener('click', () => {
                const currentDb = getDB();
                let opts = '';
                (currentDb.customGroups || []).forEach(g => {
                    opts += `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`;
                });
                if (targetGroupSelect) targetGroupSelect.innerHTML = opts;


                if (currentGroupFilter && currentGroupFilter.startsWith('custom_')) {
                    const activeGroup = currentGroupFilter.slice(7);
                    if (currentDb.customGroups.includes(activeGroup) && targetGroupSelect) {
                        targetGroupSelect.value = activeGroup;
                    }
                } else if (currentDb.customGroups.length > 0 && targetGroupSelect) {
                    targetGroupSelect.value = currentDb.customGroups[0];
                }


                if (bulkInput) bulkInput.value = '';
                addModal?.classList.remove('ws-hidden');
                document.getElementById('ws-settings-modal')?.classList.add('ws-hidden');
                bulkInput?.focus();
            });


            document.getElementById('ws-cancel-add-btn')?.addEventListener('click', () => {
                addModal?.classList.add('ws-hidden');
            });


            document.getElementById('ws-confirm-add-btn')?.addEventListener('click', async () => {
                const groupName = targetGroupSelect ? targetGroupSelect.value : '';
                const raw = bulkInput ? bulkInput.value : '';
                const codes = raw
                    .split(/[\r\n,;，；\s]+/)
                    .map(c => c.trim().toUpperCase())
                    .filter(c => /^[A-Z0-9]+$/.test(c));


                if (codes.length === 0) {
                    wsShowToast('⚠️ 請輸入有效的股票代碼', true);
                    return;
                }


                const currentDb = getDB();
                if (!currentDb.customGroupStocks[groupName]) currentDb.customGroupStocks[groupName] = [];


                let addedCount = 0;
                codes.forEach(code => {
                    if (!currentDb.stocks[code]) {
                        currentDb.stocks[code] = createInitialStock(code, code, '');
                    }
                    const oldGroup = currentDb.stocks[code].customGroup;
                    if (oldGroup && oldGroup !== groupName && Array.isArray(currentDb.customGroupStocks[oldGroup])) {
                        currentDb.customGroupStocks[oldGroup] = currentDb.customGroupStocks[oldGroup].filter(c => c !== code);
                    }
                    currentDb.stocks[code].customGroup = groupName;
                    if (!currentDb.customGroupStocks[groupName].includes(code)) {
                        currentDb.customGroupStocks[groupName].push(code);
                    }
                    addedCount++;
                });


                saveDB(currentDb);
                addModal?.classList.add('ws-hidden');
                wsShowToast(`✅ 成功新增 ${addedCount} 檔標的至 [${groupName}]！`);
                renderDashboardTable();


                const refreshedCurrentDb = getDB();
                if (codes.length === 1 && refreshedCurrentDb.autoOpenNoteOnSingleAdd) {
                    setTimeout(() => {
                        openNoteZoomModal(codes[0]);
                    }, 100);
                }


                for (const code of codes) {
                    const quote = await fetchSingleStockQuote(code);
                    const dividendDetails = await fetchDividendDetails(code);
                    const refreshedDb = getDB();
                    if (refreshedDb.stocks[code]) {
                        let changed = false;
                        if (quote && quote.price > 0) {
                            if ((!refreshedDb.stocks[code].name || refreshedDb.stocks[code].name === code) && quote.name) {
                                refreshedDb.stocks[code].name = quote.name;
                            }
                            refreshedDb.stocks[code].price = quote.price;
                            refreshedDb.stocks[code].change = quote.change;
                            refreshedDb.stocks[code].changePercent = quote.changePercent;
                            refreshedDb.stocks[code].volume = quote.volume;
                            changed = true;
                        }
                        if (dividendDetails) {
                            refreshedDb.stocks[code].exDate = dividendDetails.exDate || '';
                            refreshedDb.stocks[code].dividendCash = dividendDetails.dividendCash || 0;
                            refreshedDb.stocks[code].dividendStock = dividendDetails.dividendStock || 0;
                            changed = true;
                        }
                        if (changed) {
                            saveDB(refreshedDb);
                        }
                    }
                }
                renderDashboardTable();
            });


            // 全景大筆記視窗關閉邏輯 (統一移除 isNotePreviewMode 豁免)
            const noteZoomModal = document.getElementById('ws-note-zoom-modal');
            const noteZoomTextarea = document.getElementById('ws-note-zoom-textarea');
            const noteZoomPreview = document.getElementById('ws-note-zoom-preview');
            const noteZoomModeBtn = document.getElementById('ws-note-zoom-mode-btn');
            const noteZoomCloseBtn = document.getElementById('ws-note-zoom-close-btn');


            const closeNoteZoom = () => {
                if (noteZoomTextarea && noteZoomTextarea.value !== originalNoteText) {
                    if (!confirm('⚠️ 策略筆記尚未保存，確定要放棄變更並退出嗎？')) {
                        return;
                    }
                }
                noteZoomModal?.classList.add('ws-hidden');
                activeEditingNoteCode = null;
                originalNoteText = '';
            };


            noteZoomCloseBtn?.addEventListener('click', closeNoteZoom);
            document.getElementById('ws-note-zoom-cancel')?.addEventListener('click', closeNoteZoom);
            document.getElementById('ws-note-zoom-save')?.addEventListener('click', saveNoteZoomContent);


            // 雙模切換鈕
            noteZoomModeBtn?.addEventListener('click', () => {
                isNotePreviewMode = !isNotePreviewMode;
                if (isNotePreviewMode) {
                    if (noteZoomPreview && noteZoomTextarea) {
                        noteZoomPreview.innerHTML = parseSafeMarkdown(noteZoomTextarea.value);
                        noteZoomTextarea.classList.add('ws-hidden');
                        noteZoomPreview.classList.remove('ws-hidden');
                    }
                    if (noteZoomModeBtn) noteZoomModeBtn.innerText = '✏️ 切換編輯';
                } else {
                    if (noteZoomPreview && noteZoomTextarea) {
                        noteZoomPreview.classList.add('ws-hidden');
                        noteZoomTextarea.classList.remove('ws-hidden');
                        noteZoomTextarea.focus();
                    }
                    if (noteZoomModeBtn) noteZoomModeBtn.innerText = '📖 切換預覽';
                }
            });


            noteZoomTextarea?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    saveNoteZoomContent();
                }
            });


            // 彈窗內專屬字級 Stepper (12px ~ 24px)
            document.getElementById('ws-note-zoom-font-dec')?.addEventListener('click', () => {
                const currentDb = getDB();
                if (currentDb.fontSizeNote > 12) {
                    currentDb.fontSizeNote--;
                    saveDB(currentDb);
                    const zoomFontVal = document.getElementById('ws-note-zoom-font-val');
                    if (zoomFontVal) zoomFontVal.innerText = `${currentDb.fontSizeNote}px`;
                    const fontNoteVal = document.getElementById('ws-font-note-val');
                    if (fontNoteVal) fontNoteVal.innerText = `${currentDb.fontSizeNote}px`;
                    applyFontSizes(currentDb.fontSizeBase, currentDb.fontSizeNote);
                }
            });


            document.getElementById('ws-note-zoom-font-inc')?.addEventListener('click', () => {
                const currentDb = getDB();
                if (currentDb.fontSizeNote < 24) {
                    currentDb.fontSizeNote++;
                    saveDB(currentDb);
                    const zoomFontVal = document.getElementById('ws-note-zoom-font-val');
                    if (zoomFontVal) zoomFontVal.innerText = `${currentDb.fontSizeNote}px`;
                    const fontNoteVal = document.getElementById('ws-font-note-val');
                    if (fontNoteVal) fontNoteVal.innerText = `${currentDb.fontSizeNote}px`;
                    applyFontSizes(currentDb.fontSizeBase, currentDb.fontSizeNote);
                }
            });


            // 批量操作列事件 (全量加裝 ?. 可選鏈)
            document.getElementById('ws-batch-select-all')?.addEventListener('click', () => {
                document.querySelectorAll('.ws-row-check').forEach(cb => cb.checked = true);
                updateBatchBarState();
            });
            document.getElementById('ws-batch-select-none')?.addEventListener('click', () => {
                document.querySelectorAll('.ws-row-check').forEach(cb => cb.checked = false);
                updateBatchBarState();
            });
            document.getElementById('ws-batch-select-invert')?.addEventListener('click', () => {
                document.querySelectorAll('.ws-row-check').forEach(cb => cb.checked = !cb.checked);
                updateBatchBarState();
            });


            document.getElementById('ws-batch-select-today')?.addEventListener('click', () => handleBatchSelectByCondition('TODAY'));
            document.getElementById('ws-batch-select-near-ex')?.addEventListener('click', () => handleBatchSelectByCondition('NEAR'));
            document.getElementById('ws-batch-select-passed-ex')?.addEventListener('click', () => handleBatchSelectByCondition('PASSED'));
            document.getElementById('ws-batch-select-buy')?.addEventListener('click', () => handleBatchSelectByCondition('BUY'));


            document.getElementById('ws-batch-apply-group')?.addEventListener('click', handleBatchApplyGroup);
            document.getElementById('ws-batch-shift-target')?.addEventListener('click', handleBatchShiftTarget);
            document.getElementById('ws-batch-clear-target')?.addEventListener('click', handleBatchClearTarget);
            document.getElementById('ws-batch-clear-notes')?.addEventListener('click', handleBatchClearNotes);


            /* ==================================================================
               ⚙️ 設定視窗獨立安全沙盒 (獨立 Try-Catch 隔離)
               ================================================================== */
            try {
                const settingsBtn = document.getElementById('ws-settings-btn');
                const settingsModal = document.getElementById('ws-settings-modal');
                const defaultViewSelect = document.getElementById('ws-default-view-select');
                const hotkeyInput = document.getElementById('ws-hotkey-input');
                const autoOpenCheck = document.getElementById('ws-auto-open-note-check');
                const showTitleQuickSelectCheck = document.getElementById('ws-show-title-quick-select-check');


                settingsBtn?.addEventListener('click', () => {
                    if (!settingsModal) return;
                    const isHidden = settingsModal.classList.contains('ws-hidden');
                    if (isHidden) {
                        const currentDb = getDB();
                        syncSettingsUIWithDB(currentDb);
                        settingsModal.classList.remove('ws-hidden');
                        document.getElementById('ws-add-modal')?.classList.add('ws-hidden');
                    } else {
                        settingsModal.classList.add('ws-hidden');
                    }
                });


                defaultViewSelect?.addEventListener('change', (e) => {
                    const currentDb = getDB();
                    currentDb.defaultViewMode = e.target.value;
                    currentViewMode = e.target.value;
                    saveDB(currentDb);
                    saveViewState(currentGroupFilter, currentStatusFilter, currentViewMode);
                    wsShowToast(`預設開啟視角已設定為：${e.target.value === 'yield' ? '📊 殖利率分析' : '🎯 目標追蹤'}`);
                    renderDashboardTable();
                });


                // AHK 熱鍵輸入自防呆 (Win 鍵攔截、嚴格格式校驗與高風險鍵提示)
                const sanitizeHotkeyInput = (inputEl) => {
                    let val = inputEl.value;
                    if (val.includes('#')) {
                        val = val.replace(/#/g, '');
                        inputEl.value = val;
                        wsFeedback(inputEl, '⚠️ 瀏覽器安全性限制無法攔截 Win 鍵，請改用 Ctrl(^)、Alt(!)、Shift(+)', true);
                    }
                    return val;
                };


                hotkeyInput?.addEventListener('input', (e) => {
                    sanitizeHotkeyInput(e.target);
                });


                hotkeyInput?.addEventListener('change', (e) => {
                    let val = sanitizeHotkeyInput(e.target).trim();
                    const parsed = val ? parseAhkHotkey(val) : null;
                    if (!parsed) {
                        wsShowToast('⚠️ 快捷鍵格式無效（例: !w, ^!w, F2），已恢復為預設 !w (Alt+W)', true);
                        val = '!w';
                        e.target.value = '!w';
                    }
                    const currentDb = getDB();
                    currentDb.hotkeyToggle = val;
                    saveDB(currentDb);
                    refreshCachedHotkey(val);


                    const finalParsed = parseAhkHotkey(val);
                    const isHighRisk = finalParsed && (
                        finalParsed.key === 'f5' ||
                        finalParsed.key === 'f11' ||
                        finalParsed.key === 'f12' ||
                        (finalParsed.ctrl && !finalParsed.alt && !finalParsed.shift && finalParsed.key === 'w')
                    );


                    if (isHighRisk) {
                        wsShowToast(`⚠️ 全域熱鍵已更新為：${val}（提示：此按鍵可能與瀏覽器原生熱鍵衝突）`, true);
                    } else {
                        wsShowToast(`✅ 全域熱鍵已更新為：${val}`);
                    }
                });


                autoOpenCheck?.addEventListener('change', (e) => {
                    const currentDb = getDB();
                    currentDb.autoOpenNoteOnSingleAdd = e.target.checked;
                    saveDB(currentDb);
                    wsShowToast(`單檔新增自動開筆記已${e.target.checked ? '開啟' : '關閉'}`);
                });


                showTitleQuickSelectCheck?.addEventListener('change', (e) => {
                    const currentDb = getDB();
                    currentDb.showTitleQuickSelect = !!e.target.checked;
                    saveDB(currentDb);
                    applyTitleQuickSelectVisibility(currentDb.showTitleQuickSelect);
                    wsShowToast(`標題列條件快選已${currentDb.showTitleQuickSelect ? '開啟（批量列快選同步隱藏）' : '關閉（恢復顯示於批量工具列）'}`);
                });


                document.getElementById('ws-settings-close-btn')?.addEventListener('click', () => {
                    settingsModal?.classList.add('ws-hidden');
                });


                // 設定面板頁籤切換
                settingsModal?.querySelectorAll('.ws-settings-tab-btn').forEach(tabBtn => {
                    tabBtn.addEventListener('click', (e) => {
                        settingsModal.querySelectorAll('.ws-settings-tab-btn').forEach(b => b.classList.remove('active'));
                        settingsModal.querySelectorAll('.ws-settings-section').forEach(s => s.classList.remove('active'));


                        e.target.classList.add('active');
                        const tab = e.target.getAttribute('data-tab');
                        const targetSec = document.getElementById(`ws-sec-${tab}`);
                        if (targetSec) targetSec.classList.add('active');
                    });
                });


                // 字體 Stepper
                document.getElementById('ws-font-base-dec')?.addEventListener('click', () => {
                    const currentDb = getDB();
                    if (currentDb.fontSizeBase > 11) {
                        currentDb.fontSizeBase--;
                        saveDB(currentDb);
                        const fontBaseVal = document.getElementById('ws-font-base-val');
                        if (fontBaseVal) fontBaseVal.innerText = `${currentDb.fontSizeBase}px`;
                        applyFontSizes(currentDb.fontSizeBase, currentDb.fontSizeNote);
                    }
                });
                document.getElementById('ws-font-base-inc')?.addEventListener('click', () => {
                    const currentDb = getDB();
                    if (currentDb.fontSizeBase < 20) {
                        currentDb.fontSizeBase++;
                        saveDB(currentDb);
                        const fontBaseVal = document.getElementById('ws-font-base-val');
                        if (fontBaseVal) fontBaseVal.innerText = `${currentDb.fontSizeBase}px`;
                        applyFontSizes(currentDb.fontSizeBase, currentDb.fontSizeNote);
                    }
                });


                document.getElementById('ws-font-note-dec')?.addEventListener('click', () => {
                    const currentDb = getDB();
                    if (currentDb.fontSizeNote > 12) {
                        currentDb.fontSizeNote--;
                        saveDB(currentDb);
                        const fontNoteVal = document.getElementById('ws-font-note-val');
                        if (fontNoteVal) fontNoteVal.innerText = `${currentDb.fontSizeNote}px`;
                        const zoomFontVal = document.getElementById('ws-note-zoom-font-val');
                        if (zoomFontVal) zoomFontVal.innerText = `${currentDb.fontSizeNote}px`;
                        applyFontSizes(currentDb.fontSizeBase, currentDb.fontSizeNote);
                    }
                });
                document.getElementById('ws-font-note-inc')?.addEventListener('click', () => {
                    const currentDb = getDB();
                    if (currentDb.fontSizeNote < 24) {
                        currentDb.fontSizeNote++;
                        saveDB(currentDb);
                        const fontNoteVal = document.getElementById('ws-font-note-val');
                        if (fontNoteVal) fontNoteVal.innerText = `${currentDb.fontSizeNote}px`;
                        const zoomFontVal = document.getElementById('ws-note-zoom-font-val');
                        if (zoomFontVal) zoomFontVal.innerText = `${currentDb.fontSizeNote}px`;
                        applyFontSizes(currentDb.fontSizeBase, currentDb.fontSizeNote);
                    }
                });


                // 拾色器雙向連動
                function bindColorSync(colorInputId, hexInputId, dbKey) {
                    const colorEl = document.getElementById(colorInputId);
                    const hexEl = document.getElementById(hexInputId);
                    if (!colorEl || !hexEl) return;


                    colorEl.addEventListener('input', (e) => {
                        const hex = e.target.value.toLowerCase();
                        hexEl.value = hex;
                        const currentDb = getDB();
                        currentDb[dbKey] = hex;
                        saveDB(currentDb);
                        applyYieldTheme(currentDb);
                        renderDashboardTable();
                    });


                    hexEl.addEventListener('change', (e) => {
                        let hex = e.target.value.trim();
                        if (!hex.startsWith('#')) hex = '#' + hex;
                        if (/^#[0-9A-Fa-f]{6}$/.test(hex)) {
                            hex = hex.toLowerCase();
                            hexEl.value = hex;
                            colorEl.value = hex;
                            const currentDb = getDB();
                            currentDb[dbKey] = hex;
                            saveDB(currentDb);
                            applyYieldTheme(currentDb);
                            renderDashboardTable();
                        } else {
                            wsShowToast('⚠️ 請輸入有效的 6 位 HEX 顏色代碼 (例: #f43f5e)', true);
                            const currentDb = getDB();
                            hexEl.value = currentDb[dbKey] || '#ffffff';
                        }
                    });
                }


                bindColorSync('ws-color-high', 'ws-hex-high', 'yieldColorHigh');
                bindColorSync('ws-color-mid', 'ws-hex-mid', 'yieldColorMid');
                bindColorSync('ws-color-norm', 'ws-hex-norm', 'yieldColorNorm');
                bindColorSync('ws-color-zero', 'ws-hex-zero', 'yieldColorZero');


                // 門檻互鎖
                const highInp = document.getElementById('ws-th-high');
                const midInp = document.getElementById('ws-th-mid');


                const validateAndSaveThresholds = () => {
                    if (!highInp || !midInp) return;
                    let high = parseFloat(highInp.value);
                    let mid = parseFloat(midInp.value);


                    if (isNaN(high)) high = 7.0;
                    if (isNaN(mid)) mid = 5.0;


                    high = Math.max(0.1, Math.min(100, high));
                    mid = Math.max(0, Math.min(99.9, mid));


                    if (high <= mid) {
                        wsShowToast('⚠️ 高殖利率門檻必須大於中殖利率門檻', true);
                        high = Math.min(100, Number((mid + 1.0).toFixed(1)));
                    }


                    highInp.value = high.toFixed(1);
                    midInp.value = mid.toFixed(1);


                    const currentDb = getDB();
                    currentDb.yieldThresholdHigh = Number(high.toFixed(1));
                    currentDb.yieldThresholdMid = Number(mid.toFixed(1));
                    saveDB(currentDb);
                    renderDashboardTable();
                };


                highInp?.addEventListener('change', validateAndSaveThresholds);
                midInp?.addEventListener('change', validateAndSaveThresholds);


                // 已除息呈現開關
                document.getElementById('ws-opt-past-brackets')?.addEventListener('change', (e) => {
                    const currentDb = getDB();
                    currentDb.yieldPastBrackets = e.target.checked;
                    saveDB(currentDb);
                    renderDashboardTable();
                });


                document.getElementById('ws-opt-past-dimming')?.addEventListener('change', (e) => {
                    const currentDb = getDB();
                    currentDb.yieldPastDimming = e.target.checked;
                    saveDB(currentDb);
                    renderDashboardTable();
                });


                // 恢復預設色彩
                document.getElementById('ws-btn-reset-theme')?.addEventListener('click', () => {
                    const currentDb = getDB();
                    currentDb.yieldThresholdHigh = 7.0;
                    currentDb.yieldThresholdMid = 5.0;
                    currentDb.yieldColorHigh = '#f43f5e';
                    currentDb.yieldColorMid = '#fbbf24';
                    currentDb.yieldColorNorm = '#38bdf8';
                    currentDb.yieldColorZero = '#64748b';
                    currentDb.yieldPastBrackets = true;
                    currentDb.yieldPastDimming = true;


                    saveDB(currentDb);
                    applyYieldTheme(currentDb);
                    syncSettingsUIWithDB(currentDb);
                    renderDashboardTable();
                    wsShowToast('✅ 殖利率門檻與色彩已恢復原廠預設值');
                });


                // 清空 7 天除息快取
                document.getElementById('ws-btn-clear-excache')?.addEventListener('click', (e) => {
                    saveExCache({});
                    wsFeedback(e.currentTarget, '🔄 7 天除息快取已清空！下次更新全量重爬');
                });


                document.getElementById('ws-auto-sync-check')?.addEventListener('change', (e) => {
                    const currentDb = getDB();
                    currentDb.autoDailyUpdate = e.target.checked;
                    saveDB(currentDb);
                    wsShowToast(`每日自動同步已${currentDb.autoDailyUpdate ? '開啟' : '關閉'}`);
                });


                // Tab 3: 自訂群組新增、數值化重排與批量管理綁定
                const newGroupInput = document.getElementById('ws-new-group-name-input');
                const addGroupBtn = document.getElementById('ws-btn-add-group');


                const handleAddNewGroup = (e) => {
                    const anchor = e?.currentTarget || addGroupBtn;
                    const gName = newGroupInput ? newGroupInput.value.trim() : '';
                    if (!gName) {
                        wsFeedback(anchor, '⚠️ 請輸入自訂群組名稱', true);
                        return;
                    }
                    const currentDb = getDB();
                    if (currentDb.customGroups.includes(gName)) {
                        wsFeedback(anchor, `⚠️ 群組 [${gName}] 已存在`, true);
                        return;
                    }
                    currentDb.customGroups.push(gName);
                    if (!currentDb.customGroupStocks[gName]) currentDb.customGroupStocks[gName] = [];
                    saveDB(currentDb);
                    if (newGroupInput) newGroupInput.value = '';
                    renderCustomGroupsSortList();
                    renderDashboardTable();
                    wsFeedback(anchor, `✅ 已新增自訂分組 [${gName}]`);
                };


                addGroupBtn?.addEventListener('click', handleAddNewGroup);
                newGroupInput?.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') handleAddNewGroup(e);
                });


                document.getElementById('ws-btn-reorder-groups')?.addEventListener('click', handleReorderCustomGroupsByNumbers);


                // Tab 3 批量管理控制項
                document.getElementById('ws-group-check-all')?.addEventListener('click', () => {
                    document.querySelectorAll('.ws-group-item-check').forEach(cb => cb.checked = true);
                });
                document.getElementById('ws-group-check-none')?.addEventListener('click', () => {
                    document.querySelectorAll('.ws-group-item-check').forEach(cb => cb.checked = false);
                });
                document.getElementById('ws-group-check-invert')?.addEventListener('click', () => {
                    document.querySelectorAll('.ws-group-item-check').forEach(cb => cb.checked = !cb.checked);
                });
                document.getElementById('ws-group-batch-del-btn')?.addEventListener('click', handleBatchDeleteCustomGroups);


                // Tab 4: 全庫備份與還原
                document.getElementById('ws-export-btn')?.addEventListener('click', (e) => {
                    const currentDb = getDB();
                    GM_setClipboard(JSON.stringify(currentDb, null, 2));
                    wsFeedback(e.currentTarget, '📋 戰情室完整 JSON 資料庫已複製到剪貼簿！');
                });
                document.getElementById('ws-import-btn')?.addEventListener('click', importFullDatabaseJSON);


                // Tab 4: 模組化群組匯出/匯入精靈按鈕
                document.getElementById('ws-open-export-wizard-btn')?.addEventListener('click', openExportWizard);
                document.getElementById('ws-open-import-wizard-btn')?.addEventListener('click', openImportWizard);


                // 匯出精靈事件
                document.getElementById('ws-export-wizard-close')?.addEventListener('click', () => document.getElementById('ws-export-wizard-modal')?.classList.add('ws-hidden'));
                document.getElementById('ws-export-wizard-cancel')?.addEventListener('click', () => document.getElementById('ws-export-wizard-modal')?.classList.add('ws-hidden'));
                document.getElementById('ws-export-wizard-confirm')?.addEventListener('click', handleConfirmExportWizard);


                document.getElementById('ws-exp-wiz-all')?.addEventListener('click', () => {
                    document.querySelectorAll('.ws-export-group-cb').forEach(cb => cb.checked = true);
                    const countText = document.getElementById('ws-export-wizard-count');
                    if (countText) countText.innerText = `已勾選 ${document.querySelectorAll('.ws-export-group-cb:checked').length} 個群組`;
                });
                document.getElementById('ws-exp-wiz-none')?.addEventListener('click', () => {
                    document.querySelectorAll('.ws-export-group-cb').forEach(cb => cb.checked = false);
                    const countText = document.getElementById('ws-export-wizard-count');
                    if (countText) countText.innerText = `已勾選 0 個群組`;
                });
                document.getElementById('ws-exp-wiz-invert')?.addEventListener('click', () => {
                    document.querySelectorAll('.ws-export-group-cb').forEach(cb => cb.checked = !cb.checked);
                    const countText = document.getElementById('ws-export-wizard-count');
                    if (countText) countText.innerText = `已勾選 ${document.querySelectorAll('.ws-export-group-cb:checked').length} 個群組`;
                });


                // 匯入精靈事件
                document.getElementById('ws-import-wizard-close')?.addEventListener('click', () => document.getElementById('ws-import-wizard-modal')?.classList.add('ws-hidden'));
                document.getElementById('ws-import-wizard-cancel1')?.addEventListener('click', () => document.getElementById('ws-import-wizard-modal')?.classList.add('ws-hidden'));
                document.getElementById('ws-import-wizard-next')?.addEventListener('click', handleImportWizardNext);
                document.getElementById('ws-import-wizard-back')?.addEventListener('click', () => {
                    document.getElementById('ws-import-wizard-step1')?.classList.remove('ws-hidden');
                    document.getElementById('ws-import-wizard-step2')?.classList.add('ws-hidden');
                });
                document.getElementById('ws-import-wizard-confirm')?.addEventListener('click', handleConfirmImportWizard);


                document.getElementById('ws-imp-wiz-all')?.addEventListener('click', () => {
                    document.querySelectorAll('.ws-import-group-cb').forEach(cb => cb.checked = true);
                    const countText = document.getElementById('ws-import-wizard-count');
                    if (countText) countText.innerText = `已勾選 ${document.querySelectorAll('.ws-import-group-cb:checked').length} 個群組`;
                });
                document.getElementById('ws-imp-wiz-none')?.addEventListener('click', () => {
                    document.querySelectorAll('.ws-import-group-cb').forEach(cb => cb.checked = false);
                    const countText = document.getElementById('ws-import-wizard-count');
                    if (countText) countText.innerText = `已勾選 0 個群組`;
                });
                document.getElementById('ws-imp-wiz-invert')?.addEventListener('click', () => {
                    document.querySelectorAll('.ws-import-group-cb').forEach(cb => cb.checked = !cb.checked);
                    const countText = document.getElementById('ws-import-wizard-count');
                    if (countText) countText.innerText = `已勾選 ${document.querySelectorAll('.ws-import-group-cb:checked').length} 個群組`;
                });


                // CSV 匯出
                document.getElementById('ws-export-csv-btn')?.addEventListener('click', exportDashboardCSV);
            } catch (err) {
                console.error('[WS] 設定模組事件綁定異常:', err);
            }
        }


        // 3. 全域單例事件防重入掛載 (document click 與 keydown)
        if (!window.__ws_global_bound) {
            window.__ws_global_bound = true;


            document.addEventListener('click', (e) => {
                const noteModal = document.getElementById('ws-note-zoom-modal');
                if (!noteModal || noteModal.classList.contains('ws-hidden')) return;


                if (e.target.closest('#ws-note-zoom-modal')) return;
                if (e.target.closest('#ws-add-modal')) return;
                if (e.target.closest('.ws-note-cell-wrap')) return;


                const noteZoomTextarea = document.getElementById('ws-note-zoom-textarea');
                if (noteZoomTextarea && noteZoomTextarea.value === originalNoteText) {
                    noteModal.classList.add('ws-hidden');
                    activeEditingNoteCode = null;
                    originalNoteText = '';
                } else {
                    if (confirm('⚠️ 策略筆記尚未保存，確定要放棄變更並退出嗎？')) {
                        noteModal.classList.add('ws-hidden');
                        activeEditingNoteCode = null;
                        originalNoteText = '';
                    }
                }
            });


            document.addEventListener('keydown', handleGlobalKeyDown);
        }
    }


    function toggleDashboard() {
        const panel = document.getElementById('ws-main-panel');
        const overlay = document.getElementById('ws-modal-overlay');
        if (!panel || !overlay) return;


        if (panel.classList.contains('ws-hidden')) {
            const viewState = loadViewState();
            currentGroupFilter = viewState.group || 'ALL';
            currentStatusFilter = viewState.status || 'ALL';


            const db = getDB();
            currentViewMode = viewState.viewMode || db.defaultViewMode || 'target';
            applyTitleQuickSelectVisibility(db.showTitleQuickSelect !== false);


            renderDashboardTable();
            panel.classList.remove('ws-hidden');
            overlay.classList.remove('ws-hidden');
        } else {
            const noteModal = document.getElementById('ws-note-zoom-modal');
            const noteZoomTextarea = document.getElementById('ws-note-zoom-textarea');
            if (noteModal && !noteModal.classList.contains('ws-hidden')) {
                if (noteZoomTextarea && noteZoomTextarea.value !== originalNoteText) {
                    if (!confirm('⚠️ 策略筆記尚未保存，確定要放棄變更並退出戰情室嗎？')) {
                        return;
                    }
                }
            }


            panel.classList.add('ws-hidden');
            overlay.classList.add('ws-hidden');
            document.getElementById('ws-settings-modal')?.classList.add('ws-hidden');
            document.getElementById('ws-add-modal')?.classList.add('ws-hidden');
            document.getElementById('ws-diff-modal')?.classList.add('ws-hidden');
            document.getElementById('ws-note-zoom-modal')?.classList.add('ws-hidden');
            document.getElementById('ws-export-wizard-modal')?.classList.add('ws-hidden');
            document.getElementById('ws-import-wizard-modal')?.classList.add('ws-hidden');
            hideNoteHoverPreview();
            activeEditingNoteCode = null;
            originalNoteText = '';
        }
    }


    /* ==========================================================================
       11. 戰情數據計算與雙模表格渲染 (含純記憶體暫態排序與搜尋過濾)
       ========================================================================== */
    function renderDashboardTable() {
        const db = getDB();
        healCurrentGroupFilter(db);


        const thead = document.getElementById('ws-table-header');
        const tbody = document.getElementById('ws-table-body');
        const updateText = document.getElementById('ws-last-update-text');
        const groupSelect = document.getElementById('ws-group-filter');
        const statusSelect = document.getElementById('ws-status-filter');
        const batchGroupSelect = document.getElementById('ws-batch-group-select');


        if (!thead || !tbody) return;


        const targetBtn = document.getElementById('ws-view-target-btn');
        const yieldBtn = document.getElementById('ws-view-yield-btn');
        if (targetBtn && yieldBtn) {
            targetBtn.classList.toggle('active', currentViewMode === 'target');
            yieldBtn.classList.toggle('active', currentViewMode === 'yield');
        }


        if (updateText) updateText.innerText = `最後更新: ${escapeHtml(db.lastUpdateDate) || '無紀錄'}`;


        const cmoneyGroups = Object.keys(db.groups || {});
        const customGroups = db.customGroups || [];


        let selectHtml = `<option value="ALL" ${currentGroupFilter === 'ALL' ? 'selected' : ''}>全部分組 (總覽)</option>`;
        if (customGroups.length > 0) {
            selectHtml += `<optgroup label="自訂分組">`;
            customGroups.forEach(cg => {
                selectHtml += `<option value="custom_${escapeHtml(cg)}" ${currentGroupFilter === 'custom_' + cg ? 'selected' : ''}>${escapeHtml(cg)}</option>`;
            });
            selectHtml += `</optgroup>`;
        }
        if (cmoneyGroups.length > 0) {
            selectHtml += `<optgroup label="CMoney 同步群組">`;
            cmoneyGroups.forEach(g => {
                selectHtml += `<option value="cm_${escapeHtml(g)}" ${currentGroupFilter === 'cm_' + g ? 'selected' : ''}>${escapeHtml(g)}</option>`;
            });
            selectHtml += `</optgroup>`;
        }
        if (groupSelect) groupSelect.innerHTML = selectHtml;
        if (statusSelect) statusSelect.value = currentStatusFilter;


        const prevBatchGroup = batchGroupSelect ? batchGroupSelect.value : '';
        let batchGroupOpts = `<option value="">--選擇目標自訂分組--</option>`;
        customGroups.forEach(cg => {
            batchGroupOpts += `<option value="${escapeHtml(cg)}">${escapeHtml(cg)}</option>`;
        });
        if (batchGroupSelect) {
            batchGroupSelect.innerHTML = batchGroupOpts;
            if (prevBatchGroup && customGroups.includes(prevBatchGroup)) {
                batchGroupSelect.value = prevBatchGroup;
            }
        }


        let stockCodes = [];
        let isCustomGroupActive = false;
        let activeCustomGroupName = '';


        if (currentGroupFilter === 'ALL') {
            stockCodes = Object.keys(db.stocks || {});
        } else if (currentGroupFilter.startsWith('custom_')) {
            isCustomGroupActive = true;
            activeCustomGroupName = currentGroupFilter.slice(7);
            stockCodes = db.customGroupStocks[activeCustomGroupName] || [];
        } else if (currentGroupFilter.startsWith('cm_')) {
            const rawG = currentGroupFilter.slice(3);
            stockCodes = db.groups[rawG] || [];
        }


        // 即時搜尋關鍵字過濾
        if (currentSearchKeyword) {
            stockCodes = stockCodes.filter(c => {
                const s = db.stocks[c];
                if (!s) return false;
                const matchCode = c.toLowerCase().includes(currentSearchKeyword);
                const matchName = (s.name || '').toLowerCase().includes(currentSearchKeyword);
                return matchCode || matchName;
            });
        }


        // 純記憶體單欄視覺排序邏輯 (妥協案 23)
        const isVisualSortActive = !!(currentSortColumn && currentSortOrder !== 'default');
        if (isVisualSortActive) {
            stockCodes = [...stockCodes].sort((a, b) => {
                const sA = db.stocks[a] || {};
                const sB = db.stocks[b] || {};
                let valA = 0;
                let valB = 0;


                if (currentSortColumn === 'code') {
                    return currentSortOrder === 'desc' ? b.localeCompare(a) : a.localeCompare(b);
                } else if (currentSortColumn === 'price') {
                    valA = sA.price || 0;
                    valB = sB.price || 0;
                } else if (currentSortColumn === 'changePercent') {
                    valA = sA.changePercent || 0;
                    valB = sB.changePercent || 0;
                } else if (currentSortColumn === 'targetPre') {
                    valA = sA.targetPre || 0;
                    valB = sB.targetPre || 0;
                } else if (currentSortColumn === 'targetPost') {
                    valA = sA.targetPost || 0;
                    valB = sB.targetPost || 0;
                } else if (currentSortColumn === 'yieldCash') {
                    valA = sA.price > 0 ? ((sA.dividendCash || 0) / sA.price) * 100 : 0;
                    valB = sB.price > 0 ? ((sB.dividendCash || 0) / sB.price) * 100 : 0;
                } else if (currentSortColumn === 'yieldTotal') {
                    valA = sA.price > 0 ? (((sA.dividendCash || 0) / sA.price) + ((sA.dividendStock || 0) / 10)) * 100 : 0;
                    valB = sB.price > 0 ? (((sB.dividendCash || 0) / sB.price) + ((sB.dividendStock || 0) / 10)) * 100 : 0;
                } else if (currentSortColumn === 'exDate') {
                    valA = sA.exDate ? new Date(sA.exDate).getTime() : (currentSortOrder === 'desc' ? -Infinity : Infinity);
                    valB = sB.exDate ? new Date(sB.exDate).getTime() : (currentSortOrder === 'desc' ? -Infinity : Infinity);
                }


                return currentSortOrder === 'desc' ? (valB - valA) : (valA - valB);
            });
        }


        const getSortIndicator = (col) => {
            if (currentSortColumn !== col || currentSortOrder === 'default') return '';
            return currentSortOrder === 'desc' ? '<span class="ws-sort-indicator">▼</span>' : '<span class="ws-sort-indicator">▲</span>';
        };


        let headerHtml = `
            <th style="width: 36px; text-align: center;"><input type="checkbox" id="ws-check-all"></th>
        `;
        if (isEditMode && isCustomGroupActive) {
            headerHtml += `<th style="width: 90px; text-align: center;">順序操作</th>`;
        }
        headerHtml += `
            <th style="width: 90px; text-align: center;">除息狀態</th>
            <th style="width: 140px;" class="ws-sortable-th" data-sort="code">代碼 / 名稱 ${getSortIndicator('code')}</th>
            <th style="width: 90px;">自訂分組</th>
            <th style="width: 75px; text-align: right;" class="ws-sortable-th" data-sort="price">現價 ${getSortIndicator('price')}</th>
        `;


        if (currentViewMode === 'target') {
            headerHtml += `
                <th style="width: 75px; text-align: right;" class="ws-sortable-th" data-sort="changePercent">漲跌幅 ${getSortIndicator('changePercent')}</th>
                <th style="width: 90px; text-align: center;">買進警示</th>
                <th style="width: 80px; text-align: right;" class="ws-sortable-th" data-sort="targetPre">除息前目標 ${getSortIndicator('targetPre')}</th>
                <th style="width: 80px; text-align: right;" class="ws-sortable-th" data-sort="targetPost">除息後目標 ${getSortIndicator('targetPost')}</th>
                <th style="width: 110px;" class="ws-sortable-th" data-sort="exDate">除息日 ${getSortIndicator('exDate')}</th>
                <th>策略筆記 (支援多行/聚焦編輯)</th>
            `;
        } else {
            headerHtml += `
                <th style="width: 65px; text-align: right;" title="最新公布現金股利(元)">股息(現)</th>
                <th style="width: 65px; text-align: right;" title="最新公布股票股利(元/股)">股息(股)</th>
                <th style="width: 85px; text-align: center;">買進警示</th>
                <th style="width: 75px; text-align: right;" class="ws-sortable-th" data-sort="yieldCash" title="現金殖利率 = (現金股息 / 現價) * 100%">殖利率(現) ${getSortIndicator('yieldCash')}</th>
                <th style="width: 85px; text-align: right;" class="ws-sortable-th" data-sort="yieldTotal" title="還原殖利率 = (現金股息/現價 + 股票股利/10) * 100%">殖利率(還原) ${getSortIndicator('yieldTotal')}</th>
                <th style="width: 75px; text-align: right;" class="ws-sortable-th" data-sort="targetPre">除息前目標 ${getSortIndicator('targetPre')}</th>
                <th style="width: 105px;" class="ws-sortable-th" data-sort="exDate">除息日 ${getSortIndicator('exDate')}</th>
                <th>策略筆記 (支援多行/聚焦編輯)</th>
            `;
        }
        thead.innerHTML = headerHtml;


        // 綁定表頭純記憶體排序事件
        thead.querySelectorAll('.ws-sortable-th').forEach(th => {
            th.addEventListener('click', () => {
                const col = th.getAttribute('data-sort');
                if (currentSortColumn === col) {
                    if (currentSortOrder === 'desc') currentSortOrder = 'asc';
                    else if (currentSortOrder === 'asc') currentSortOrder = 'default';
                    else currentSortOrder = 'desc';
                } else {
                    currentSortColumn = col;
                    currentSortOrder = 'desc';
                }
                renderDashboardTable();
            });
        });


        const checkAll = document.getElementById('ws-check-all');
        checkAll?.addEventListener('change', (e) => {
            document.querySelectorAll('.ws-row-check').forEach(cb => cb.checked = e.target.checked);
            updateBatchBarState();
        });


        const now = new Date();
        now.setHours(0, 0, 0, 0);


        let rowsHtml = '';
        let matchedCount = 0;
        const totalItems = stockCodes.length;


        const thHigh = db.yieldThresholdHigh !== undefined ? db.yieldThresholdHigh : 7.0;
        const thMid = db.yieldThresholdMid !== undefined ? db.yieldThresholdMid : 5.0;
        const useBrackets = db.yieldPastBrackets !== false;
        const useDimming = db.yieldPastDimming !== false;


        stockCodes.forEach((code, index) => {
            const stock = db.stocks[code];
            if (!stock) return;


            let exStatusTag = '<span style="color:#64748b;">-</span>';
            let exStatusCode = 'NONE';
            let isExPassed = false;
            let diffDays = null;


            if (stock.exDate) {
                const exDateObj = parseLocalDate(stock.exDate);
                if (exDateObj) {
                    diffDays = Math.ceil((exDateObj.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                    if (diffDays < 0) {
                        exStatusTag = '<span title="今年已除息完畢">⭕ 已除息</span>';
                        exStatusCode = 'PASSED_EX';
                        isExPassed = true;
                    } else if (diffDays === 0) {
                        exStatusTag = '<span style="color:#f59e0b; font-weight:700;" title="今日除息！(開盤價已扣息，今日買進不含配息權益)">⚡ 今日除息</span>';
                        exStatusCode = 'TODAY_EX';
                        isExPassed = true;
                    } else if (diffDays <= 5) {
                        exStatusTag = `<span style="color:#f59e0b; font-weight:600;" title="距除息僅 ${diffDays} 天">🔺 近除息(${diffDays}天)</span>`;
                        exStatusCode = 'NEAR_EX';
                        isExPassed = false;
                    } else {
                        exStatusTag = `<span style="color:#94a3b8;">${escapeHtml(stock.exDate.slice(5))}</span>`;
                        exStatusCode = 'FUTURE_EX';
                        isExPassed = false;
                    }
                }
            }


            const effectiveTarget = isExPassed ? (stock.targetPost || stock.targetPre) : (stock.targetPre || stock.targetPost);
            let signalBadge = '<span class="ws-badge ws-badge-wait">⚪ 觀望</span>';
            let signalCode = 'WAIT';


            if (effectiveTarget > 0 && stock.price > 0) {
                if (stock.price <= effectiveTarget) {
                    signalBadge = '<span class="ws-badge ws-badge-buy">🟢 可入手</span>';
                    signalCode = 'BUY';
                } else if (stock.price <= effectiveTarget * 1.03) {
                    signalBadge = '<span class="ws-badge ws-badge-near">🟡 接近中</span>';
                    signalCode = 'NEAR';
                }
            }


            // 狀態過濾管線 (包含 UPCOMING 未除息嚴格排他性判定)
            if (currentStatusFilter !== 'ALL') {
                if (currentStatusFilter === 'UPCOMING') {
                    if (!stock.exDate || isExPassed || diffDays === null || diffDays <= 0) return;
                } else if (currentStatusFilter === 'BUY' && signalCode !== 'BUY') {
                    return;
                } else if (currentStatusFilter === 'NEAR' && signalCode !== 'NEAR') {
                    return;
                } else if (currentStatusFilter === 'WAIT' && signalCode !== 'WAIT') {
                    return;
                } else if (currentStatusFilter === 'NEAR_EX' && (exStatusCode !== 'NEAR_EX' && exStatusCode !== 'TODAY_EX')) {
                    return;
                } else if (currentStatusFilter === 'PASSED_EX' && (exStatusCode !== 'PASSED_EX' && exStatusCode !== 'TODAY_EX')) {
                    return;
                }
            }


            matchedCount++;


            let changeClass = 'ws-price-flat';
            let changeSign = '';
            if (stock.change > 0) {
                changeClass = 'ws-price-up';
                changeSign = '+';
            } else if (stock.change < 0) {
                changeClass = 'ws-price-down';
            }


            const p = stock.price || 0;
            const dCash = stock.dividendCash || 0;
            const dStock = stock.dividendStock || 0;


            const cashYield = p > 0 ? Number(((dCash / p) * 100).toFixed(2)) : 0;
            const totalYield = p > 0 ? Number((((dCash / p) + (dStock / 10)) * 100).toFixed(2)) : 0;


            const cashYieldInfo = getYieldRenderDetails(cashYield, isExPassed, stock.name, stock.exDate, thHigh, thMid, useBrackets, useDimming);
            const totalYieldInfo = getYieldRenderDetails(totalYield, isExPassed, stock.name, stock.exDate, thHigh, thMid, useBrackets, useDimming);


            let customGroupOptions = `<option value="">未指定</option>`;
            customGroups.forEach(cg => {
                customGroupOptions += `<option value="${escapeHtml(cg)}" ${stock.customGroup === cg ? 'selected' : ''}>${escapeHtml(cg)}</option>`;
            });


            const firstLineNote = (stock.note || '').split(/\r?\n/)[0] || '';


            rowsHtml += `<tr data-code="${escapeHtml(stock.code)}" data-index="${index}">`;
            rowsHtml += `<td style="text-align: center;"><input type="checkbox" class="ws-row-check" value="${escapeHtml(stock.code)}"></td>`;


            if (isEditMode && isCustomGroupActive) {
                const isFirst = index === 0;
                const isLast = index === totalItems - 1;
                const isSearchActive = (currentSearchKeyword !== '');
                const isOrderDisabled = isSearchActive || isVisualSortActive;
                const lockTooltip = isSearchActive
                    ? '⚠️ 搜尋過濾狀態下已停用順序調整，請清空搜尋後再排'
                    : (isVisualSortActive ? '⚠️ 欄位視覺排序作用中，已停用順序調整，請還原排序後再排' : '');


                rowsHtml += `
                    <td style="text-align: center;">
                        <div class="ws-order-btn-group">
                            <button class="ws-btn-mini ws-btn-top" title="${isOrderDisabled ? lockTooltip : '置頂'}" ${isFirst || isOrderDisabled ? 'disabled' : ''}>🔝</button>
                            <button class="ws-btn-mini ws-btn-up" title="${isOrderDisabled ? lockTooltip : '上移'}" ${isFirst || isOrderDisabled ? 'disabled' : ''}>▲</button>
                            <button class="ws-btn-mini ws-btn-down" title="${isOrderDisabled ? lockTooltip : '下移'}" ${isLast || isOrderDisabled ? 'disabled' : ''}>▼</button>
                            <button class="ws-btn-mini ws-btn-bottom" title="${isOrderDisabled ? lockTooltip : '置底'}" ${isLast || isOrderDisabled ? 'disabled' : ''}>🔻</button>
                        </div>
                    </td>
                `;
            }


            rowsHtml += `
                    <td style="text-align: center;" class="ws-cell-exstatus">${exStatusTag}</td>
                    <td>
                        <a href="https://www.cmoney.tw/forum/stock/${escapeHtml(stock.code)}" target="_blank" class="ws-stock-link">
                            ${escapeHtml(stock.code)} ${escapeHtml(stock.name)}
                        </a>
                    </td>
                    <td>
                        <select class="ws-group-item-select ws-input-custom-group">
                            ${customGroupOptions}
                        </select>
                    </td>
                    <td style="text-align: right;" class="${changeClass}">${stock.price ? stock.price.toFixed(2) : '-'}</td>
            `;


            if (currentViewMode === 'target') {
                rowsHtml += `
                    <td style="text-align: right;" class="${changeClass}">${stock.price ? changeSign + stock.changePercent.toFixed(2) + '%' : '-'}</td>
                    <td style="text-align: center;" class="ws-badge-container">${signalBadge}</td>
                    <td style="text-align: right;">
                        <input type="number" step="0.05" class="ws-input ws-input-target-pre" value="${stock.targetPre || ''}" placeholder="未設定">
                    </td>
                    <td style="text-align: right;">
                        <input type="number" step="0.05" class="ws-input ws-input-target-post" value="${stock.targetPost || ''}" placeholder="未設定">
                    </td>
                    <td>
                        <input type="date" class="ws-input ws-input-exdate" value="${escapeHtml(stock.exDate) || ''}">
                    </td>
                    <td>
                        <div class="ws-note-cell-wrap">
                            <input type="text" class="ws-input ws-note-input" value="${escapeHtml(firstLineNote)}" placeholder="點擊編輯..." readonly data-code="${escapeHtml(stock.code)}">
                            <button class="ws-note-zoom-btn" title="打開多行筆記編輯器" data-code="${escapeHtml(stock.code)}">📝</button>
                        </div>
                    </td>
                `;
            } else {
                rowsHtml += `
                    <td style="text-align: right; color:#f8fafc;">${dCash > 0 ? Number(dCash.toFixed(3)) : '-'}</td>
                    <td style="text-align: right; color:#f8fafc;">${dStock > 0 ? Number(dStock.toFixed(3)) : '-'}</td>
                    <td style="text-align: center;" class="ws-badge-container">${signalBadge}</td>
                    <td style="text-align: right;" class="ws-cell-cash-yield ${cashYieldInfo.className}" title="${escapeHtml(cashYieldInfo.titleText)}">${cashYieldInfo.text}</td>
                    <td style="text-align: right;" class="ws-cell-total-yield ${totalYieldInfo.className}" title="${escapeHtml(totalYieldInfo.titleText)}">${totalYieldInfo.text}</td>
                    <td style="text-align: right;">
                        <input type="number" step="0.05" class="ws-input ws-input-target-pre" value="${stock.targetPre || ''}" placeholder="未設定">
                    </td>
                    <td>
                        <input type="date" class="ws-input ws-input-exdate" value="${escapeHtml(stock.exDate) || ''}">
                    </td>
                    <td>
                        <div class="ws-note-cell-wrap">
                            <input type="text" class="ws-input ws-note-input" value="${escapeHtml(firstLineNote)}" placeholder="點擊編輯..." readonly data-code="${escapeHtml(stock.code)}">
                            <button class="ws-note-zoom-btn" title="打開多行筆記編輯器" data-code="${escapeHtml(stock.code)}">📝</button>
                        </div>
                    </td>
                `;
            }


            rowsHtml += `</tr>`;
        });


        if (matchedCount === 0) {
            const baseCols = currentViewMode === 'target' ? 11 : 13;
            const finalCols = (isEditMode && isCustomGroupActive) ? (baseCols + 1) : baseCols;
            tbody.innerHTML = `<tr><td colspan="${finalCols}" style="text-align:center; padding:40px; color:#64748b;">無符合當前條件的標的</td></tr>`;
            updateBatchBarState();
            return;
        }


        tbody.innerHTML = rowsHtml;
        bindTableInputEvents();
        if (isEditMode && isCustomGroupActive) {
            bindOrderActionEvents(activeCustomGroupName);
        }
        updateBatchBarState();
    }


    /* ==========================================================================
       12. 局部燈號與除息狀態更新、筆記彈窗與智能防溢出預覽氣泡
       ========================================================================== */
    function updateRowSignalBadge(tr, stock) {
        const now = new Date();
        now.setHours(0, 0, 0, 0);


        let isExPassed = false;
        if (stock.exDate) {
            const exDateObj = parseLocalDate(stock.exDate);
            if (exDateObj && (exDateObj.getTime() - now.getTime()) <= 0) {
                isExPassed = true;
            }
        }


        const effectiveTarget = isExPassed ? (stock.targetPost || stock.targetPre) : (stock.targetPre || stock.targetPost);
        let signalBadge = '<span class="ws-badge ws-badge-wait">⚪ 觀望</span>';


        if (effectiveTarget > 0 && stock.price > 0) {
            if (stock.price <= effectiveTarget) {
                signalBadge = '<span class="ws-badge ws-badge-buy">🟢 可入手</span>';
            } else if (stock.price <= effectiveTarget * 1.03) {
                signalBadge = '<span class="ws-badge ws-badge-near">🟡 接近中</span>';
            }
        }


        const badgeContainer = tr.querySelector('.ws-badge-container');
        if (badgeContainer) badgeContainer.innerHTML = signalBadge;
    }


    function updateRowExDateTag(tr, stock) {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        let exStatusTag = '<span style="color:#64748b;">-</span>';


        if (stock.exDate) {
            const exDateObj = parseLocalDate(stock.exDate);
            if (exDateObj) {
                const diffDays = Math.ceil((exDateObj.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                if (diffDays < 0) {
                    exStatusTag = '<span title="今年已除息完畢">⭕ 已除息</span>';
                } else if (diffDays === 0) {
                    exStatusTag = '<span style="color:#f59e0b; font-weight:700;" title="今日除息！(開盤價已扣息，今日買進不含配息權益)">⚡ 今日除息</span>';
                } else if (diffDays <= 5) {
                    exStatusTag = `<span style="color:#f59e0b; font-weight:600;" title="距除息僅 ${diffDays} 天">🔺 近除息(${diffDays}天)</span>`;
                } else {
                    exStatusTag = `<span style="color:#94a3b8;">${escapeHtml(stock.exDate.slice(5))}</span>`;
                }
            }
        }


        const statusCell = tr.querySelector('.ws-cell-exstatus');
        if (statusCell) statusCell.innerHTML = exStatusTag;
    }


    function updateRowYieldCells(tr, stock) {
        if (currentViewMode !== 'yield') return;
        const db = getDB();
        const now = new Date();
        now.setHours(0, 0, 0, 0);


        let isExPassed = false;
        if (stock.exDate) {
            const exDateObj = parseLocalDate(stock.exDate);
            if (exDateObj && (exDateObj.getTime() - now.getTime()) <= 0) {
                isExPassed = true;
            }
        }


        const p = stock.price || 0;
        const dCash = stock.dividendCash || 0;
        const dStock = stock.dividendStock || 0;
        const cashYield = p > 0 ? Number(((dCash / p) * 100).toFixed(2)) : 0;
        const totalYield = p > 0 ? Number((((dCash / p) + (dStock / 10)) * 100).toFixed(2)) : 0;


        const thHigh = db.yieldThresholdHigh !== undefined ? db.yieldThresholdHigh : 7.0;
        const thMid = db.yieldThresholdMid !== undefined ? db.yieldThresholdMid : 5.0;
        const useBrackets = db.yieldPastBrackets !== false;
        const useDimming = db.yieldPastDimming !== false;


        const cashYieldInfo = getYieldRenderDetails(cashYield, isExPassed, stock.name, stock.exDate, thHigh, thMid, useBrackets, useDimming);
        const totalYieldInfo = getYieldRenderDetails(totalYield, isExPassed, stock.name, stock.exDate, thHigh, thMid, useBrackets, useDimming);


        const cashCell = tr.querySelector('.ws-cell-cash-yield');
        if (cashCell) {
            cashCell.className = `ws-cell-cash-yield ${cashYieldInfo.className}`;
            cashCell.title = cashYieldInfo.titleText;
            cashCell.innerText = cashYieldInfo.text;
        }


        const totalCell = tr.querySelector('.ws-cell-total-yield');
        if (totalCell) {
            totalCell.className = `ws-cell-total-yield ${totalYieldInfo.className}`;
            totalCell.title = totalYieldInfo.titleText;
            totalCell.innerText = totalYieldInfo.text;
        }
    }


    function showNoteHoverPreview(targetEl, code) {
        const db = getDB();
        const stock = db.stocks[code];
        if (!stock || !stock.note || !stock.note.trim()) return;


        const bubble = document.getElementById('ws-note-hover-preview');
        const titleEl = document.getElementById('ws-preview-title');
        const contentEl = document.getElementById('ws-preview-content');
        if (!bubble || !titleEl || !contentEl) return;


        titleEl.innerText = `📌 策略筆記速覽 - ${stock.code} ${stock.name || ''}`;
        contentEl.innerText = stock.note;


        bubble.classList.remove('ws-hidden');


        const rect = targetEl.getBoundingClientRect();
        const bubbleWidth = bubble.offsetWidth || 360;
        const bubbleHeight = bubble.offsetHeight || 140;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const gap = 8;


        let targetLeft = rect.left;
        if (targetLeft + bubbleWidth + gap > vw) {
            targetLeft = Math.max(gap, vw - bubbleWidth - gap);
        }
        if (targetLeft < gap) {
            targetLeft = gap;
        }


        let targetTop = rect.bottom + gap;
        if (targetTop + bubbleHeight + gap > vh) {
            targetTop = rect.top - bubbleHeight - gap;
        }
        if (targetTop < gap) targetTop = gap;


        bubble.style.left = `${targetLeft}px`;
        bubble.style.top = `${targetTop}px`;
    }


    function hideNoteHoverPreview() {
        const bubble = document.getElementById('ws-note-hover-preview');
        if (bubble) bubble.classList.add('ws-hidden');
    }


    // 策略筆記全景視窗開啟 (零摩擦輸入流與換檔平滑切換)
    function openNoteZoomModal(code) {
        hideNoteHoverPreview();
        const db = getDB();
        const stock = db.stocks[code];
        if (!stock) return;


        const modal = document.getElementById('ws-note-zoom-modal');
        const textarea = document.getElementById('ws-note-zoom-textarea');


        // 若換檔開啟另一標的且舊筆記內容已被修改（不論目前是否為預覽模式），優先防呆確認
        if (activeEditingNoteCode && activeEditingNoteCode !== code && textarea && textarea.value !== originalNoteText) {
            if (!confirm('⚠️ 當前筆記尚未保存，確定要放棄變更並切換標的嗎？')) {
                return;
            }
        }


        activeEditingNoteCode = code;
        originalNoteText = stock.note || '';


        const title = document.getElementById('ws-note-zoom-title');
        const preview = document.getElementById('ws-note-zoom-preview');
        const noteZoomModeBtn = document.getElementById('ws-note-zoom-mode-btn');
        const fontVal = document.getElementById('ws-note-zoom-font-val');


        if (title) title.innerText = `📝 策略筆記 - ${stock.code} ${stock.name || ''}`;
        if (textarea) textarea.value = originalNoteText;
        if (fontVal) fontVal.innerText = `${db.fontSizeNote}px`;


        const isEmpty = !originalNoteText.trim();
        if (isEmpty) {
            isNotePreviewMode = false;
            preview?.classList.add('ws-hidden');
            textarea?.classList.remove('ws-hidden');
            if (noteZoomModeBtn) noteZoomModeBtn.innerText = '📖 切換預覽';
            setTimeout(() => textarea?.focus(), 50);
        } else {
            isNotePreviewMode = true;
            if (preview) preview.innerHTML = parseSafeMarkdown(originalNoteText);
            textarea?.classList.add('ws-hidden');
            preview?.classList.remove('ws-hidden');
            if (noteZoomModeBtn) noteZoomModeBtn.innerText = '✏️ 切換編輯';
        }


        modal?.classList.remove('ws-hidden');
    }


    function saveNoteZoomContent() {
        if (!activeEditingNoteCode) return;
        const db = getDB();
        const stock = db.stocks[activeEditingNoteCode];
        if (!stock) return;


        const textarea = document.getElementById('ws-note-zoom-textarea');
        if (textarea) {
            stock.note = textarea.value; // 嚴格保留所有換行與空格 (坑 #8)
            originalNoteText = stock.note;
        }
        saveDB(db);


        const tr = findTableRowByCode(activeEditingNoteCode);
        if (tr) {
            const noteInput = tr.querySelector('.ws-note-input');
            if (noteInput) {
                const firstLine = (stock.note || '').split(/\r?\n/)[0] || '';
                noteInput.value = firstLine;
            }
        }


        document.getElementById('ws-note-zoom-modal')?.classList.add('ws-hidden');
        wsShowToast(`✅ 已保存 [${stock.code}] 筆記`);
        activeEditingNoteCode = null;
        originalNoteText = '';
    }


    function bindTableInputEvents() {
        const tbody = document.getElementById('ws-table-body');
        if (!tbody) return;


        tbody.querySelectorAll('.ws-row-check').forEach(cb => {
            cb.addEventListener('change', updateBatchBarState);
        });


        tbody.querySelectorAll('.ws-note-input').forEach(input => {
            input.addEventListener('mouseenter', (e) => {
                const code = e.currentTarget.getAttribute('data-code');
                showNoteHoverPreview(e.currentTarget, code);
            });
            input.addEventListener('mouseleave', hideNoteHoverPreview);
            input.addEventListener('click', (e) => {
                hideNoteHoverPreview();
                const code = e.currentTarget.getAttribute('data-code');
                openNoteZoomModal(code);
            });
        });


        tbody.querySelectorAll('.ws-note-zoom-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                hideNoteHoverPreview();
                const code = e.currentTarget.getAttribute('data-code');
                openNoteZoomModal(code);
            });
        });


        tbody.querySelectorAll('input, select').forEach(element => {
            if (element.classList.contains('ws-row-check') || element.classList.contains('ws-note-input') || element.id === 'ws-check-all') return;


            element.addEventListener('input', (e) => {
                const tr = e.target.closest('tr');
                if (!tr) return;
                const code = tr.getAttribute('data-code');
                const db = getDB();
                if (!db.stocks[code]) return;


                if (e.target.classList.contains('ws-input-target-pre')) {
                    const tempStock = Object.assign({}, db.stocks[code], {
                        targetPre: parseNumeric(e.target.value)
                    });
                    updateRowSignalBadge(tr, tempStock);
                    return;
                }


                if (e.target.classList.contains('ws-input-target-post')) {
                    const tempStock = Object.assign({}, db.stocks[code], {
                        targetPost: parseNumeric(e.target.value)
                    });
                    updateRowSignalBadge(tr, tempStock);
                    return;
                }


                if (e.target.classList.contains('ws-input-exdate')) {
                    db.stocks[code].exDate = e.target.value;
                    updateRowExDateTag(tr, db.stocks[code]);
                    updateRowYieldCells(tr, db.stocks[code]);
                    saveDB(db);
                    updateRowSignalBadge(tr, db.stocks[code]);
                }
            });


            element.addEventListener('change', (e) => {
                const tr = e.target.closest('tr');
                if (!tr) return;
                const code = tr.getAttribute('data-code');
                const db = getDB();
                if (!db.stocks[code]) return;


                if (e.target.classList.contains('ws-input-target-pre')) {
                    db.stocks[code].targetPre = parseNumeric(e.target.value);
                    saveDB(db);
                    updateRowSignalBadge(tr, db.stocks[code]);
                } else if (e.target.classList.contains('ws-input-target-post')) {
                    db.stocks[code].targetPost = parseNumeric(e.target.value);
                    saveDB(db);
                    updateRowSignalBadge(tr, db.stocks[code]);
                } else if (e.target.classList.contains('ws-input-custom-group')) {
                    const oldGroup = db.stocks[code].customGroup;
                    const newGroup = e.target.value;
                    db.stocks[code].customGroup = newGroup;


                    if (oldGroup && db.customGroupStocks[oldGroup]) {
                        db.customGroupStocks[oldGroup] = db.customGroupStocks[oldGroup].filter(c => c !== code);
                    }
                    if (newGroup && db.customGroupStocks[newGroup]) {
                        if (!db.customGroupStocks[newGroup].includes(code)) {
                            db.customGroupStocks[newGroup].push(code);
                        }
                    }


                    saveDB(db);
                    updateRowSignalBadge(tr, db.stocks[code]);
                    renderDashboardTable();
                }
            });
        });
    }


    function bindOrderActionEvents(groupName) {
        const tbody = document.getElementById('ws-table-body');
        if (!tbody) return;


        tbody.querySelectorAll('.ws-btn-mini').forEach(btn => {
            btn.addEventListener('click', (e) => {
                // 若處於搜尋過濾狀態或欄位視覺排序作用中，嚴禁操作順序調整
                if (currentSearchKeyword || (currentSortColumn && currentSortOrder !== 'default')) return;


                const tr = e.target.closest('tr');
                if (!tr) return;
                const code = tr.getAttribute('data-code');
                const db = getDB();
                const list = db.customGroupStocks[groupName];
                if (!list || list.length <= 1) return;


                const index = list.indexOf(code);
                if (index === -1) return;


                const item = list.splice(index, 1)[0];


                if (btn.classList.contains('ws-btn-top')) {
                    list.unshift(item);
                } else if (btn.classList.contains('ws-btn-up')) {
                    const newIdx = Math.max(0, index - 1);
                    list.splice(newIdx, 0, item);
                } else if (btn.classList.contains('ws-btn-down')) {
                    const newIdx = Math.min(list.length, index + 1);
                    list.splice(newIdx, 0, item);
                } else if (btn.classList.contains('ws-btn-bottom')) {
                    list.push(item);
                }


                saveDB(db);
                renderDashboardTable();
            });
        });
    }


    /* ==========================================================================
       13. 批量操作中心管線
       ========================================================================== */
    function updateBatchBarState() {
        const bar = document.getElementById('ws-batch-bar');
        const countText = document.getElementById('ws-batch-count-text');
        const allBoxes = document.querySelectorAll('.ws-row-check');
        const checked = document.querySelectorAll('.ws-row-check:checked');
        const count = checked.length;


        const checkAll = document.getElementById('ws-check-all');
        if (checkAll) {
            checkAll.checked = (allBoxes.length > 0 && count === allBoxes.length);
        }


        if (count > 0) {
            bar?.classList.remove('ws-hidden');
            if (countText) countText.innerText = `已選取 ${count} 檔標的`;
        } else {
            bar?.classList.add('ws-hidden');
        }
    }


    function getSelectedCodes() {
        return Array.from(document.querySelectorAll('.ws-row-check:checked')).map(cb => cb.value);
    }


    function handleBatchSelectByCondition(conditionType) {
        const db = getDB();
        const now = new Date();
        now.setHours(0, 0, 0, 0);


        const rows = document.querySelectorAll('#ws-table-body tr[data-code]');
        let matchedCount = 0;


        rows.forEach(tr => {
            const code = tr.getAttribute('data-code');
            const cb = tr.querySelector('.ws-row-check');
            const stock = db.stocks[code];
            if (!cb || !stock) return;


            let isMatch = false;
            let diffDays = null;
            let isExPassed = false;


            if (stock.exDate) {
                const exDateObj = parseLocalDate(stock.exDate);
                if (exDateObj) {
                    diffDays = Math.ceil((exDateObj.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
                    if (diffDays <= 0) {
                        isExPassed = true;
                    }
                }
            }


            const effectiveTarget = isExPassed ? (stock.targetPost || stock.targetPre) : (stock.targetPre || stock.targetPost);


            if (conditionType === 'TODAY') {
                isMatch = (diffDays === 0);
            } else if (conditionType === 'NEAR') {
                isMatch = (diffDays !== null && diffDays >= 0 && diffDays <= 5);
            } else if (conditionType === 'PASSED') {
                isMatch = (diffDays !== null && diffDays <= 0);
            } else if (conditionType === 'BUY') {
                isMatch = (effectiveTarget > 0 && stock.price > 0 && stock.price <= effectiveTarget);
            }


            cb.checked = isMatch;
            if (isMatch) matchedCount++;
        });


        updateBatchBarState();


        const labelMap = {
            TODAY: '⚡ 今日除息',
            NEAR: '🔺 近除息 (含今日)',
            PASSED: '⭕ 已除息 (含今日)',
            BUY: '🟢 可入手'
        };


        if (matchedCount > 0) {
            wsShowToast(`✅ 已自動勾選 ${matchedCount} 檔【${labelMap[conditionType]}】標的`);
        } else {
            wsShowToast(`⚠️ 當前視角無符合【${labelMap[conditionType]}】的標的`, true);
        }
    }


    function handleBatchApplyGroup(e) {
        const anchor = e?.currentTarget || document.getElementById('ws-batch-apply-group');
        const codes = getSelectedCodes();
        const targetGroupEl = document.getElementById('ws-batch-group-select');
        const targetGroup = targetGroupEl ? targetGroupEl.value : '';
        if (!targetGroup) {
            wsFeedback(anchor, '⚠️ 請先選擇欲套用的目標自訂分組', true);
            return;
        }


        const db = getDB();
        if (!db.customGroupStocks[targetGroup]) db.customGroupStocks[targetGroup] = [];


        codes.forEach(code => {
            const oldGroup = db.stocks[code]?.customGroup;
            if (oldGroup && db.customGroupStocks[oldGroup]) {
                db.customGroupStocks[oldGroup] = db.customGroupStocks[oldGroup].filter(c => c !== code);
            }
            if (db.stocks[code]) db.stocks[code].customGroup = targetGroup;
            if (!db.customGroupStocks[targetGroup].includes(code)) {
                db.customGroupStocks[targetGroup].push(code);
            }
        });


        saveDB(db);
        wsFeedback(anchor, `✅ 已將 ${codes.length} 檔標的套用至分組 [${targetGroup}]`);
        renderDashboardTable();
    }


    function handleBatchShiftTarget(e) {
        const anchor = e?.currentTarget || document.getElementById('ws-batch-shift-target');
        const codes = getSelectedCodes();
        if (codes.length === 0) return;


        const rowMap = new Map();
        document.querySelectorAll('#ws-table-body tr[data-code]').forEach(tr => {
            const c = tr.getAttribute('data-code');
            if (c) rowMap.set(c, tr);
        });


        const db = getDB();
        const shiftedDetails = [];


        codes.forEach(code => {
            const stock = db.stocks[code];
            if (stock && stock.targetPost > 0) {
                const oldTarget = stock.targetPost;
                stock.targetPre = stock.targetPost;
                stock.targetPost = 0;
                shiftedDetails.push(`${code} (${oldTarget}➔${stock.targetPre})`);


                const tr = rowMap.get(code);
                if (tr) {
                    const preInput = tr.querySelector('.ws-input-target-pre');
                    const postInput = tr.querySelector('.ws-input-target-post');
                    if (preInput) preInput.value = stock.targetPre;
                    if (postInput) postInput.value = '';
                    updateRowSignalBadge(tr, stock);
                }
            }
        });


        if (shiftedDetails.length > 0) {
            saveDB(db);
            const detailStr = shiftedDetails.length <= 3
                ? shiftedDetails.join(', ')
                : `${shiftedDetails.slice(0, 3).join(', ')}...等 ${shiftedDetails.length} 檔`;
            wsFeedback(anchor, `🎯 已移轉 ${shiftedDetails.length} 檔：${detailStr}`);
        } else {
            wsFeedback(anchor, '⚠️ 所選標的均無除息後目標價可移轉', true);
        }
    }


    function handleBatchClearTarget() {
        const codes = getSelectedCodes();
        if (codes.length === 0) return;
        if (!confirm(`確定要清空選取的 ${codes.length} 檔標的之目標價嗎？`)) return;


        const rowMap = new Map();
        document.querySelectorAll('#ws-table-body tr[data-code]').forEach(tr => {
            const c = tr.getAttribute('data-code');
            if (c) rowMap.set(c, tr);
        });


        const db = getDB();
        codes.forEach(code => {
            if (db.stocks[code]) {
                db.stocks[code].targetPre = 0;
                db.stocks[code].targetPost = 0;


                const tr = rowMap.get(code);
                if (tr) {
                    const preInput = tr.querySelector('.ws-input-target-pre');
                    const postInput = tr.querySelector('.ws-input-target-post');
                    if (preInput) preInput.value = '';
                    if (postInput) postInput.value = '';
                    updateRowSignalBadge(tr, db.stocks[code]);
                }
            }
        });


        saveDB(db);
        wsShowToast(`🗑️ 已清空 ${codes.length} 檔標的目標價`);
    }


    function handleBatchClearNotes() {
        const codes = getSelectedCodes();
        if (codes.length === 0) return;
        if (!confirm(`確定要清空選取的 ${codes.length} 檔標的之策略筆記嗎？`)) return;


        const rowMap = new Map();
        document.querySelectorAll('#ws-table-body tr[data-code]').forEach(tr => {
            const c = tr.getAttribute('data-code');
            if (c) rowMap.set(c, tr);
        });


        const db = getDB();
        codes.forEach(code => {
            if (db.stocks[code]) {
                db.stocks[code].note = '';
                const tr = rowMap.get(code);
                if (tr) {
                    const noteInput = tr.querySelector('.ws-note-input');
                    if (noteInput) {
                        noteInput.value = '';
                    }
                }
            }
        });


        saveDB(db);
        wsShowToast(`🗑️ 已清空 ${codes.length} 檔標的筆記`);
    }


    function handleBatchDelete() {
        if (!isEditMode) return;


        const checkedBoxes = Array.from(document.querySelectorAll('.ws-row-check:checked'));
        if (checkedBoxes.length === 0) {
            wsShowToast('⚠️ 請先勾選欲刪除的標的', true);
            return;
        }


        const codesToDelete = checkedBoxes.map(cb => cb.value);
        const db = getDB();


        if (currentGroupFilter.startsWith('cm_')) {
            wsShowToast('⚠️ CMoney 原生自選群組為站點唯讀映射，請至 CMoney 官網管理刪除', true);
            return;
        }


        if (currentGroupFilter.startsWith('custom_')) {
            const activeCustomGroupName = currentGroupFilter.slice(7);
            if (!confirm(`確定要從 [${activeCustomGroupName}] 移除選取的 ${codesToDelete.length} 檔標的嗎？`)) return;


            db.customGroupStocks[activeCustomGroupName] = db.customGroupStocks[activeCustomGroupName].filter(c => !codesToDelete.includes(c));
            codesToDelete.forEach(code => {
                if (db.stocks[code]?.customGroup === activeCustomGroupName) {
                    db.stocks[code].customGroup = '';
                }
            });


            saveDB(db);
            wsShowToast(`🗑️ 已從 [${activeCustomGroupName}] 移除 ${codesToDelete.length} 檔標的`);
            renderDashboardTable();
            return;
        }


        if (currentGroupFilter === 'ALL') {
            if (!confirm(`⚠️ 警告：您正處於【全部分組總覽】！\n刪除將徹底抹除這 ${codesToDelete.length} 檔標的的所有目標價、除息日與筆記，確定執行？`)) return;


            codesToDelete.forEach(code => {
                delete db.stocks[code];
                Object.keys(db.customGroupStocks).forEach(cg => {
                    db.customGroupStocks[cg] = db.customGroupStocks[cg].filter(c => c !== code);
                });
                Object.keys(db.groups).forEach(g => {
                    db.groups[g] = db.groups[g].filter(c => c !== code);
                });
            });


            saveDB(db);
            wsShowToast(`🗑️ 已徹底刪除 ${codesToDelete.length} 檔標的`);
            renderDashboardTable();
        }
    }


    /* ==========================================================================
       14. 全域 ESC 監聽調度器與 AHK 風格快捷鍵攔截
       ========================================================================== */
    function handleGlobalKeyDown(e) {
        // 1. 若焦點處於輸入框/文字區/可編輯區域，屏蔽全域快捷鍵呼出
        const activeEl = document.activeElement;
        const activeTag = activeEl ? activeEl.tagName : '';
        const isEditingFocus = (
            activeTag === 'INPUT' ||
            activeTag === 'TEXTAREA' ||
            activeTag === 'SELECT' ||
            !!(activeEl && activeEl.isContentEditable)
        );


        // 2. 自訂 AHK 風格快捷鍵攔截 (非輸入框狀態，優先使用模組級快取)
        if (!isEditingFocus) {
            const hk = cachedHotkeyObj || parseAhkHotkey(getDB().hotkeyToggle || '!w');
            if (hk && e.key) {
                const eventKey = e.key === ' ' ? 'space' : e.key.toLowerCase();
                const matchCtrl = (e.ctrlKey === hk.ctrl);
                const matchAlt = (e.altKey === hk.alt);
                const matchShift = (e.shiftKey === hk.shift);
                const matchKey = (eventKey === hk.key);


                if (matchCtrl && matchAlt && matchShift && matchKey) {
                    e.preventDefault();
                    toggleDashboard();
                    return;
                }
            }
        }


        // 3. ESC 按鍵分級排程處置
        if (e.key !== 'Escape') return;


        // 優先級 1：關閉開啟中的子彈窗
        const modals = ['ws-export-wizard-modal', 'ws-import-wizard-modal', 'ws-note-zoom-modal', 'ws-diff-modal', 'ws-settings-modal', 'ws-add-modal'];
        for (const modalId of modals) {
            const el = document.getElementById(modalId);
            if (el && !el.classList.contains('ws-hidden')) {
                if (modalId === 'ws-note-zoom-modal') {
                    const textarea = document.getElementById('ws-note-zoom-textarea');
                    if (textarea && textarea.value !== originalNoteText) {
                        if (!confirm('⚠️ 策略筆記尚未保存，確定要放棄變更並退出嗎？')) {
                            return;
                        }
                    }
                    activeEditingNoteCode = null;
                    originalNoteText = '';
                }
                el.classList.add('ws-hidden');
                return;
            }
        }


        // 優先級 2：清空勾選並隱藏批量列
        const checkedBoxes = document.querySelectorAll('.ws-row-check:checked');
        if (checkedBoxes.length > 0) {
            checkedBoxes.forEach(cb => cb.checked = false);
            const checkAll = document.getElementById('ws-check-all');
            if (checkAll) checkAll.checked = false;
            updateBatchBarState();
            return;
        }


        // 優先級 3：關閉戰情室主面板
        const mainPanel = document.getElementById('ws-main-panel');
        if (mainPanel && !mainPanel.classList.contains('ws-hidden')) {
            toggleDashboard();
        }
    }


    let lastUrl = location.href;


    function handleRouteChanges() {
        const urlChanged = (location.href !== lastUrl);
        const btnMissing = !document.getElementById('ws-float-btn');
        const panelMissing = !document.getElementById('ws-main-panel');
        if (urlChanged || btnMissing || panelMissing) {
            if (urlChanged) {
                lastUrl = location.href;
            }
            initUI();
            if (urlChanged) {
                checkDailyAutoUpdate();
            }
        }
    }


    function bootstrap() {
        try {
            if (window.localStorage && window.localStorage.getItem('ws_emergency_reset_v200') === '1') {
                const prevDb = GM_getValue(DB_KEY, null);
                if (prevDb && typeof prevDb === 'object' && !Array.isArray(prevDb)) {
                    GM_setValue(DB_BACKUP_KEY, prevDb);
                }
                GM_setValue(DB_KEY, JSON.parse(JSON.stringify(DEFAULT_DB)));
                GM_setValue(EX_CACHE_KEY, {});
                GM_setValue(VIEW_STATE_KEY, { group: 'ALL', status: 'ALL', viewMode: null });
                GM_setValue(WS_UPDATE_LOCK_KEY, null);
                window.localStorage.removeItem('ws_emergency_reset_v200');
                wsShowToast('🔄 已備份舊資料並完成跨環境緊急資料庫重置！');
            }
        } catch (e) {}


        initUI();
        checkDailyAutoUpdate();


        setInterval(handleRouteChanges, 1000);


        GM_registerMenuCommand('🎯 開啟自選股戰情室', toggleDashboard);
        GM_registerMenuCommand('🔄 立即更新全庫報價', runAllBackgroundQuoteUpdate);
    }


    bootstrap();
})();