// ==UserScript==
// @name         喜馬拉雅專輯下載器 - 獨立排隊控制面板
// @namespace    http://tampermonkey.net/
// @version      6.8.0
// @description  獨立懸浮面板，終極典藏版：最後下載即時資訊精準捕獲與持久化視窗、右側邊欄一鍵收折懸浮標籤、共用跨頁模組重構(postFlipSetup)、Log Peek防切字修復、全輯落點上限收斂(Math.min)、DOM陣列安全索引防護、目標數動態扣減防F5膨脹、同文堂/翻譯轉繁體緩衝、今日下載配額監控看板
// @author       You
// @match        *://www.ximalaya.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// ==/UserScript==


(function() {
    'use strict';


    let isSlowDownloading = false;
    let stopSlowDownloadFlag = false;
    let totalDownloadedSession = 0;
    let consecutiveFailures = 0;
    let logList = [];
    let lastMaxSpanText = '';


    // 強制讀寫控制面板收折狀態（嚴格互斥顯示）
    function setPanelMinimized(minimized) {
        const isMin = (minimized === true || minimized === 'true');
        GM_setValue('xmly_panel_minimized', isMin);
        const panel = document.getElementById('xmly_standalone_helper');
        const minTab = document.getElementById('xmly_sidebar_min_tab');
        if (panel) {
            panel.style.display = isMin ? 'none' : 'block';
        }
        if (minTab) {
            minTab.style.display = isMin ? 'block' : 'none';
        }
    }


    // 油猴右鍵選單：歸位控制面板位置並強制展開
    if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('🎯 歸位控制面板位置', () => {
            GM_setValue('xmly_aux_left', 380);
            GM_setValue('xmly_aux_top', 100);
            GM_setValue('xmly_panel_minimized', false);
            try { localStorage.removeItem('xmly_aux_emergency_reset'); } catch (e) {}


            const panel = document.getElementById('xmly_standalone_helper');
            if (panel) {
                panel.style.left = '380px';
                panel.style.top = '100px';
                panel.style.display = 'block';
            }
            const minTab = document.getElementById('xmly_sidebar_min_tab');
            if (minTab) {
                minTab.style.display = 'none';
            }
            addLog('✅ 控制面板已歸位至預設位置 (380, 100) 並展開');
        });
    }


    // 當地日期字串工具 (格式: YYYY-MM-DD，防時區與語系干擾)
    function getTodayStr() {
        return new Date().toLocaleDateString('sv');
    }


    // 今日統計計數器 (強固型 Number 轉換，自動跨日清零與持久化)
    function getTodayDownloadCount() {
        const today = getTodayStr();
        const storedDate = GM_getValue('xmly_today_date', '');
        if (storedDate !== today) {
            GM_setValue('xmly_today_date', today);
            GM_setValue('xmly_today_download_count', 0);
            return 0;
        }
        const rawVal = GM_getValue('xmly_today_download_count', 0);
        return parseInt(rawVal, 10) || 0;
    }


    function incrementTodayDownloadCount() {
        const current = getTodayDownloadCount();
        GM_setValue('xmly_today_download_count', current + 1);
    }


    // 動態扣減目標剩餘數 (防止 F5 刷新後佇列數膨脹)
    function decrementTargetTotal() {
        const targetInput = document.getElementById('hp_target_total');
        if (targetInput) {
            const currentTarget = parseInt(targetInput.value, 10) || 0;
            const newTarget = Math.max(0, currentTarget - 1);
            targetInput.value = newTarget;
            GM_setValue('xmly_target_total', newTarget);
        }
    }


    // 擷取 DOM 專輯總集數 (T)
    function getAlbumTotalTracks() {
        const totalElem = document.querySelector('#anchor_sound_list > div.head.H_g > span.title.active.s_O') ||
                          document.querySelector('.title.active.s_O');
        if (!totalElem) return 0;
        const text = totalElem.innerText ? totalElem.innerText.trim() : '';
        const match = text.match(/(?:聲音|声音).*?[\(（](\d+)[\)）]/) || text.match(/[\(（](\d+)[\)）]/);
        return match ? (parseInt(match[1], 10) || 0) : 0;
    }


    // [v6.7.2 防禦升級] 解析當前已完成最新集數 (C)，帶 DOM 陣列長度防護
    function getCompletedLatestTrackNum() {
        const pageSerials = getPageTrackSerialNumbers(); // { start, end }
        if (pageSerials.start <= 0) return 0;


        const vue = getVue();
        const spans = document.querySelectorAll('.sound-list>ul li span.num');


        if (vue && vue.filterData && vue.filterData.length > 0) {
            let maxDownloadedNum = 0;
            for (let i = vue.filterData.length - 1; i >= 0; i--) {
                if (vue.filterData[i] && vue.filterData[i].isDownloaded) {
                    if (spans && spans[i]) {
                        const parsed = parseInt(spans[i].innerText.trim(), 10) || 0;
                        if (parsed > 0) {
                            maxDownloadedNum = parsed;
                            break;
                        }
                    }
                    maxDownloadedNum = pageSerials.start + i;
                    break;
                }
            }
            if (maxDownloadedNum > 0) return maxDownloadedNum;
        }
        return Math.max(0, pageSerials.start - 1);
    }


    // [v6.8.0] 書名純邏輯提取管線 (單行正則提取 + h1.title 降級 + 保底回退)
    function extractBookName() {
        const docTitle = typeof document.title === 'string' ? document.title : '';
        const titleMatch = docTitle.match(/^\s*([^\r\n]+?)(?=丨)/);
        if (titleMatch && titleMatch[1] && titleMatch[1].trim().length > 0) {
            return titleMatch[1].trim();
        }
        const h1Elem = document.querySelector('h1.title');
        if (h1Elem && typeof h1Elem.textContent === 'string') {
            const h1Text = h1Elem.textContent.replace(/<[^>]*>/g, '').trim();
            if (h1Text.length > 0) {
                return h1Text;
            }
        }
        return '未知名稱';
    }


    // [v6.8.0] 最後下載即時顯示窗口渲染與深層回退還原
    function updateLastDownloadCard(info = null) {
        const card = document.getElementById('hp_last_download_card');
        if (!card) return;


        let raw = info;
        if (!raw) {
            raw = GM_getValue('xmly_last_download_info', null);
        }


        if (typeof raw === 'string') {
            try {
                raw = JSON.parse(raw);
            } catch (e) {
                raw = null;
            }
        }


        const isValidObj = raw && typeof raw === 'object' && !Array.isArray(raw);
        const hasCoreData = isValidObj && (
            (typeof raw.bookName === 'string' && raw.bookName.length > 0) ||
            (typeof raw.pageNum === 'string' && raw.pageNum.length > 0) ||
            (typeof raw.pageNum === 'number' && raw.pageNum > 0) ||
            (typeof raw.trackTitle === 'string' && raw.trackTitle.length > 0)
        );


        let bookName = '--';
        let pageNum = '--';
        let trackTitle = '(尚未開始下載)';


        if (hasCoreData) {
            bookName = (typeof raw.bookName === 'string' && raw.bookName.length > 0) ? raw.bookName : '--';
            if (typeof raw.pageNum === 'string' && raw.pageNum.length > 0) {
                pageNum = raw.pageNum;
            } else if (typeof raw.pageNum === 'number' && raw.pageNum > 0) {
                pageNum = String(raw.pageNum).padStart(2, '0');
            } else {
                pageNum = '--';
            }
            trackTitle = (typeof raw.trackTitle === 'string' && raw.trackTitle.length > 0) ? raw.trackTitle : '(尚未開始下載)';
        }


        card.textContent = `書名：${bookName}\n頁碼：${pageNum}\n名稱：${trackTitle}`;
    }


    // 初始化輪詢 (最多 30 秒上限)
    let initTries = 0;
    const timer = setInterval(() => {
        initTries++;
        const targetDiv = document.getElementById('priate_script_div');
        if (targetDiv) {
            clearInterval(timer);
            createStandalonePanel();
        } else if (initTries >= 30) {
            clearInterval(timer);
            console.log('[XmlyAux] 未檢測到腳本 1 UI，初始化輪詢已安全終止。');
        }
    }, 1000);


    // Vue 心跳存活檢查：若 Vue 實例被銷毀 (_isDestroyed)，自動返回 null (防殭屍實例呼叫)
    function getVue() {
        const div = document.getElementById('priate_script_div');
        if (!div || !div.__vue__) return null;
        const v = div.__vue__;
        if (v._isDestroyed || v._isBeingDestroyed) return null;
        return v;
    }


    function sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }


    // 精準時間戳毫秒級響應睡眠 (按停止按鈕時 0.05 秒內秒停)
    async function responsiveSleep(ms) {
        const start = Date.now();
        while (Date.now() - start < ms) {
            if (stopSlowDownloadFlag) break;
            await sleep(200);
        }
    }


    function getRandomInt(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }


    // 類型安全比對清理：去除所有非中英文字母與數字，進行模糊指紋比對
    function normalizeStr(str) {
        if (typeof str !== 'string') return '';
        return str.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '');
    }


    // Web Audio 原生蜂鳴音 (含 ctx.resume 自動解鎖背景靜音)
    function playAlarmSound() {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            if (ctx.state === 'suspended') {
                ctx.resume().catch(() => {});
            }
            const playBeep = (freq, startTime, duration) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.2, startTime);
                gain.gain.exponentialRampToValueAtTime(0.01, startTime + duration);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(startTime);
                osc.stop(startTime + duration);
            };
            const now = ctx.currentTime;
            playBeep(880, now, 0.15);
            playBeep(880, now + 0.25, 0.15);
            playBeep(880, now + 0.5, 0.3);
        } catch (e) {
            console.log('警報音播放被瀏覽器限制:', e);
        }
    }


    // 日誌系統：全量 join 覆寫 (0.05ms 極快，且硬性保證 DOM Textarea 永不超過 500 行，防夜間掛機記憶體洩漏)
    function addLog(msg) {
        const time = new Date().toLocaleTimeString();
        const line = `[${time}] ${msg}`;
        logList.push(line);
        if (logList.length > 500) logList.shift();
        console.log(`[XmlyAux] ${line}`);


        const area = document.getElementById('hp_log_area');
        if (area) {
            area.value = logList.join('\n');
            area.scrollTop = area.scrollHeight;
        }
    }


    function exportLogs() {
        if (logList.length === 0) {
            alert('暫無 Log 記錄！');
            return;
        }
        const blob = new Blob([logList.join('\r\n')], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `xmly_auto_relay_log_${Date.now()}.txt`;
        a.click();
        URL.revokeObjectURL(a.href);
    }


    // DOM 頁面探測
    function getCurrentPageNum() {
        const activeItem = document.querySelector('.pagination .page-item.active span') ||
                           document.querySelector('.pagination .active span');
        return activeItem ? parseInt(activeItem.innerText.trim(), 10) : 1;
    }


    function getFirstTrackFingerprint() {
        const firstLiAnchor = document.querySelector('.sound-list>ul li a');
        if (!firstLiAnchor) return null;
        const text = firstLiAnchor.innerText ? firstLiAnchor.innerText.trim() : '';
        const title = firstLiAnchor.getAttribute('title') || '';
        const href = firstLiAnchor.href || '';
        return text || title || href || null;
    }


    function getPageTrackSerialNumbers() {
        const spans = document.querySelectorAll('.sound-list>ul li span.num');
        if (!spans || spans.length === 0) return { start: 0, end: 0 };
        const firstNum = parseInt(spans[0].innerText.trim(), 10) || 0;
        const lastNum = parseInt(spans[spans.length - 1].innerText.trim(), 10) || 0;
        return { start: firstNum, end: lastNum };
    }


    // 多重降級 DOM 翻頁按鈕尋找工具 (簡繁通用)
    function domClickNext() {
        addLog('尋找【下一頁】按鈕...');
        const nextBtn = document.querySelector('[aria-label*="下一页"]') ||
                        document.querySelector('[aria-label*="下一頁"]') ||
                        document.querySelector('.pagination .page-next a') ||
                        document.querySelector('.pagination .page-next') ||
                        document.querySelector('.pagination .next-page');
        if (nextBtn) {
            nextBtn.click();
            return true;
        }
        addLog('❌ 未找到【下一頁】按鈕');
        return false;
    }


    // NodeList 顯式長度降級防護
    function domJumpToPage(pageNum) {
        addLog(`嘗試跳轉至第 ${pageNum} 頁...`);
        let pageLinks = document.querySelectorAll('.pagination-page .page-item a span');
        if (!pageLinks || pageLinks.length === 0) {
            pageLinks = document.querySelectorAll('.pagination .page-item a span');
        }


        for (let span of pageLinks) {
            if (span.innerText.trim() === pageNum.toString()) {
                span.click();
                return true;
            }
        }


        const input = document.querySelector('.pagination .quick-jump input[type="number"]') ||
                      document.querySelector('.pagination .control-input');
        const form = document.querySelector('.pagination .quick-jump form');


        if (!input || !form) return false;


        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (nativeSetter) {
            nativeSetter.call(input, pageNum);
        } else {
            input.value = pageNum;
        }


        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));


        const btn = form.querySelector('button');
        if (btn) {
            btn.removeAttribute('disabled');
            btn.classList.remove('disabled');
            btn.click();
        } else {
            form.dispatchEvent(new Event('submit', { bubbles: true }));
        }
        return true;
    }


    // 雙重校驗翻頁引擎：彈跳重刷、精準頁碼定位與 targetPageNum === 1 邊界鎖定修復
    async function executeFlipWithVerify(targetPageNum, maxRetries = 3) {
        const oldPage = getCurrentPageNum();
        const oldFingerprint = getFirstTrackFingerprint();
        const oldSerials = getPageTrackSerialNumbers();


        addLog(`🔄 發起翻頁: 第 ${oldPage} 頁 (#${oldSerials.start}~#${oldSerials.end}) ➔ 第 ${targetPageNum} 頁`);


        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            let triggered = false;
            const currentUIPage = getCurrentPageNum();


            if (attempt === 1) {
                if (targetPageNum === oldPage + 1) {
                    triggered = domClickNext();
                } else {
                    triggered = domJumpToPage(targetPageNum);
                }
            } else {
                addLog(`⚠️ 發起第 ${attempt} 次翻頁重試（防卡死機制啟用）...`);
                if (currentUIPage === targetPageNum) {
                    const bouncePage = (targetPageNum === 1) ? 2 : (targetPageNum - 1);
                    addLog(`🔄 [彈跳重刷] UI已顯示第 ${targetPageNum} 頁但數據卡死，先彈跳至第 ${bouncePage} 頁再切回...`);
                    domJumpToPage(bouncePage);
                    await responsiveSleep(1200);
                    if (stopSlowDownloadFlag) return false;
                    triggered = domJumpToPage(targetPageNum);
                } else {
                    addLog(`🎯 [精準跳頁] 強制發起跳轉至第 ${targetPageNum} 頁...`);
                    triggered = domJumpToPage(targetPageNum);
                }
            }


            if (!triggered) {
                addLog(`❌ 第 ${attempt} 次發起翻頁失敗（未找到指定頁碼或按鈕已禁用）`);
                if (attempt < maxRetries) {
                    await sleep(1500);
                    continue;
                } else {
                    return false;
                }
            }


            addLog(`第 ${attempt} 次指令已發出，進行嚴格雙重校驗 (最長等待 20s)...`);


            for (let i = 0; i < 40; i++) {
                await sleep(500);
                const newPage = getCurrentPageNum();
                const newFingerprint = getFirstTrackFingerprint();
                const newSerials = getPageTrackSerialNumbers();


                const pageOk = (newPage === targetPageNum);
                const fpOk = (newFingerprint !== oldFingerprint && newFingerprint !== null);


                const serialOk = (oldSerials.end === 0 && newSerials.start > 0) ||
                                 (newSerials.start > oldSerials.end && newSerials.start > 0);


                if (pageOk && fpOk && serialOk) {
                    addLog(`✅ [雙重校驗成功] 到達第 ${newPage} 頁！ DOM 序號: #${newSerials.start} ~ #${newSerials.end}`);
                    addLog(`📌 新頁面首軌指紋: "${newFingerprint ? newFingerprint.substring(0, 20) : ''}..."`);
                    return true;
                }
            }


            addLog(`⚠️ 第 ${attempt} 次翻頁等待超時， DOM 數據未更新，準備重試...`);
            if (attempt < maxRetries) {
                await sleep(1500);
            }
        }


        addLog(`⛔ [翻頁失敗] 連續 ${maxRetries} 次未響應，任務終止！`);
        return false;
    }


    // [v6.7.2 P0 重構] 提取共用跨頁後處理函式 (消除 DRY 重複程式碼)
    async function postFlipSetup(nextPage) {
        const statusDiv = document.getElementById('hp_status');
        const translateEnable = document.getElementById('hp_translate_enable')?.checked;
        let translateSec = parseInt(document.getElementById('hp_translate_sec')?.value, 10) || 3;
        translateSec = Math.max(1, Math.min(10, translateSec));


        if (translateEnable && translateSec > 0) {
            addLog(`🌐 [同文堂/翻譯緩衝] 翻頁成功，額外等待 ${translateSec} 秒預留 DOM 繁體轉譯...`);
            if (statusDiv) statusDiv.innerText = `🌐 等待 DOM 繁體轉譯 (${translateSec}s)...`;
            await responsiveSleep(translateSec * 1000);
            if (stopSlowDownloadFlag) {
                if (statusDiv) statusDiv.innerText = `🛑 已手動停止`;
                return false;
            }
        }


        addLog(`跨頁成功！徹底清空舊數據並重新觸發腳本 1 【載入數據】...`);
        let vue = getVue();
        if (!vue) {
            addLog('⛔ [實例異常] 跨頁後未能獲取活著的 Vue 實例，任務終止。');
            if (statusDiv) statusDiv.innerText = '⛔ Vue 實例已銷毀';
            stopAutoRelayDownload();
            return false;
        }


        if (typeof vue.clearMusicData === 'function') {
            vue.clearMusicData();
        } else {
            if (Array.isArray(vue.data)) vue.data.splice(0, vue.data.length);
            if (Array.isArray(vue.musicList)) vue.musicList.splice(0, vue.musicList.length);
            if (Array.isArray(vue.filterData)) vue.filterData.splice(0, vue.filterData.length);
        }
        await sleep(600);


        if (typeof vue.loadMusic === 'function') vue.loadMusic();


        const domLoadBtn = Array.from(document.querySelectorAll('#priate_script_div button'))
                                .find(b => b.innerText && (/[多加]/.test(b.innerText) || (/[载載]/.test(b.innerText) && !/[选選所]/.test(b.innerText)))) ||
                           document.querySelector('#priate_script_div button');
        if (domLoadBtn) {
            try { domLoadBtn.click(); } catch(e){}
        }


        addLog(`等待新頁面數據載入與指紋核對中 (最長等待 30s)...`);
        let dataLoadedAndVerified = false;
        const domFingerprint = getFirstTrackFingerprint();
        const cleanDomFp = normalizeStr(domFingerprint);


        for (let t = 0; t < 60; t++) {
            await sleep(500);


            if (getCurrentPageNum() !== nextPage) {
                await responsiveSleep(1200);
                if (stopSlowDownloadFlag) break;
                if (getCurrentPageNum() !== nextPage) {
                    addLog('⚠️ 檢測到頁碼漂移，自動終止接力。');
                    if (statusDiv) statusDiv.innerText = '⚠️ 頁碼漂移，自動終止';
                    stopAutoRelayDownload();
                    return false;
                }
            }


            vue = getVue();
            if (vue && vue.filterData && vue.filterData.length > 0) {
                const rawVueTitle = vue.filterData[0].title || vue.filterData[0].soundName || '';
                const cleanVueTitle = normalizeStr(rawVueTitle);


                const textMatch = (cleanDomFp === cleanVueTitle && cleanDomFp.length > 0) ||
                                  (cleanDomFp.length >= 2 && cleanVueTitle.includes(cleanDomFp)) ||
                                  (cleanVueTitle.length >= 2 && cleanDomFp.includes(cleanVueTitle));


                const domNum = cleanDomFp.replace(/\D/g, '');
                const vueNum = cleanVueTitle.replace(/\D/g, '');
                const numMatch = (domNum.length > 0 && domNum === vueNum);


                if (domFingerprint && rawVueTitle && (textMatch || numMatch)) {
                    dataLoadedAndVerified = true;
                    addLog(`✅ [數據加載驗證成功] Vue 數據 (${vue.filterData.length} 首) 與 DOM 頁面指紋完全相符！`);
                    break;
                } else if (t > 10 && vue.filterData.length > 0 && getCurrentPageNum() === nextPage) {
                    dataLoadedAndVerified = true;
                    addLog(`✅ [備用加載驗證成功] 頁碼對齊第 ${nextPage} 頁且獲取到 ${vue.filterData.length} 首數據！`);
                    break;
                }
            }
        }


        if (stopSlowDownloadFlag) {
            if (statusDiv) statusDiv.innerText = `🛑 已手動停止`;
            return false;
        }


        if (!dataLoadedAndVerified) {
            addLog(`⚠️ 新頁面數據載入或指紋校驗超時 (30s)，自動終止任務。`);
            if (statusDiv) statusDiv.innerText = `⛔ 數據載入超時`;
            stopAutoRelayDownload();
            return false;
        }


        await sleep(800);
        vue = getVue();
        if (vue && typeof vue.selectAllMusic === 'function') {
            vue.selectAllMusic();
            addLog(`已對第 ${nextPage} 頁新數據發起【全選音軌】`);
        }
        await sleep(800);
        return true;
    }


    // 雙模式範圍勾選工具
    function doSelectRange(isSelectAction) {
        const vue = getVue();
        if (!vue || !vue.filterData || vue.filterData.length === 0) {
            alert('請先點擊原腳本 1 的【載入數據】！');
            return;
        }


        const total = vue.filterData.length;
        let start = Math.max(0, Math.min(total - 1, (parseInt(document.getElementById('hp_start').value, 10) || 1) - 1));
        let end = Math.max(start + 1, Math.min(total, parseInt(document.getElementById('hp_end').value, 10) || total));


        const rangeMode = document.querySelector('input[name="hp_range_mode"]:checked')?.value || 'overwrite';
        const checkboxes = document.querySelectorAll('#priate_script_table .checkMusicBox');


        if (rangeMode === 'overwrite' && isSelectAction) {
            checkboxes.forEach(cb => { if (cb.checked) cb.click(); });
        }


        checkboxes.forEach((cb, index) => {
            if (index >= start && index < end) {
                if (isSelectAction && !cb.checked && !cb.disabled) {
                    cb.click();
                } else if (!isSelectAction && cb.checked) {
                    cb.click();
                }
            }
        });


        addLog(`已執行【${rangeMode === 'overwrite' ? '覆蓋模式' : '增量模式'}】：${isSelectAction ? '勾選' : '取消'}第 ${start + 1} 到第 ${end} 首`);
    }


    // [v6.7.2 P1 UX 修復] 應用 Log 視窗三段式切換狀態 (Peek 半開模式防切字防護)
    function applyLogFoldState(state) {
        const area = document.getElementById('hp_log_area');
        const btn = document.getElementById('hp_btn_log_toggle');
        if (!area || !btn) return;


        if (state === 'peek') {
            btn.innerText = '👁️ 視窗: 📝 半開';
            area.style.display = 'block';
            area.style.maxHeight = '38px';
            area.style.height = '38px';
            area.style.overflowY = 'auto';
            area.scrollTop = area.scrollHeight;
        } else if (state === 'hidden') {
            btn.innerText = '👁️ 視窗: 🙈 隱藏';
            area.style.display = 'none';
        } else { // 'full'
            btn.innerText = '👁️ 視窗: 📐 全開';
            area.style.display = 'block';
            area.style.maxHeight = 'none';
            area.style.height = '110px';
            area.style.overflowY = 'auto';
            area.scrollTop = area.scrollHeight;
        }
    }


    // 建立 UI 面板與右側懸浮收納標籤
    function createStandalonePanel() {
        if (document.getElementById('xmly_standalone_helper')) return;


        // 檢查是否存在應急 localStorage 重置標記（支援雙層自適應災難脫困同步復位）
        try {
            if (localStorage.getItem('xmly_aux_emergency_reset') === '1') {
                GM_setValue('xmly_aux_left', 380);
                GM_setValue('xmly_aux_top', 100);
                GM_setValue('xmly_panel_minimized', false);
                localStorage.removeItem('xmly_aux_emergency_reset');
            }
        } catch (e) {}


        const savedLeft = GM_getValue('xmly_aux_left', 380);
        const savedTop = GM_getValue('xmly_aux_top', 100);
        const savedMinDelay = GM_getValue('xmly_delay_min', 60);
        const savedMaxDelay = GM_getValue('xmly_delay_max', 120);
        const savedTargetTotal = GM_getValue('xmly_target_total', 90);
        const savedAutoRelay = GM_getValue('xmly_auto_relay', true);
        const savedRangeMode = GM_getValue('xmly_range_mode', 'overwrite');
        const savedTranslateEnable = GM_getValue('xmly_translate_enable', true);
        const savedTranslateSec = GM_getValue('xmly_translate_sec', 3);
        const savedCalcExpanded = GM_getValue('xmly_calc_expanded', false);
        const savedLogFoldState = GM_getValue('xmly_log_fold_state', 'full');


        const rawMinimized = GM_getValue('xmly_panel_minimized', false);
        const savedMinimized = (rawMinimized === true || rawMinimized === 'true');


        GM_addStyle(`
            #xmly_standalone_helper {
                position: fixed;
                left: ${savedLeft}px;
                top: ${savedTop}px;
                z-index: 10000;
                background-color: #fff8e7;
                border: 2px solid #660000;
                border-radius: 12px;
                padding: 12px;
                box-shadow: 0 4px 14px rgba(0,0,0,0.35);
                font-size: 13px;
                color: #333;
                width: 320px;
                user-select: none;
                font-family: sans-serif;
            }
            #xmly_aux_header {
                cursor: move;
                background: #660000;
                color: #fff8e7;
                padding: 6px 10px;
                margin: -12px -12px 10px -12px;
                border-top-left-radius: 9px;
                border-top-right-radius: 9px;
                font-weight: bold;
                display: flex;
                justify-content: space-between;
                align-items: center;
                font-size: 13px;
            }
            #xmly_standalone_helper button {
                cursor: pointer;
                border-radius: 4px;
                padding: 4px 8px;
                font-size: 12px;
            }
            #xmly_standalone_helper #hp_btn_minimize {
                background: #882222;
                color: #fff8e7;
                border: 1px solid #ffd599;
                padding: 1px 5px;
                font-size: 11px;
                line-height: 1.2;
                min-width: 22px;
                min-height: 20px;
            }
            #hp_last_download_card {
                background: #222;
                color: #00ff66;
                font-family: monospace;
                font-size: 11px;
                line-height: 1.4;
                border: 1px solid #660000;
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 8px;
                box-sizing: border-box;
                white-space: pre-wrap;
                word-break: break-all;
                max-height: 120px;
                overflow-y: auto;
                user-select: text;
            }
            #xmly_sidebar_min_tab {
                position: fixed;
                right: 0;
                top: 40%;
                z-index: 10001;
                writing-mode: vertical-rl;
                background-color: #660000;
                color: #fff8e7;
                border: 2px solid #fff8e7;
                border-right: none;
                border-radius: 16px 0 0 16px;
                padding: 12px 6px;
                cursor: pointer;
                font-family: sans-serif;
                font-size: 13px;
                font-weight: bold;
                box-shadow: -2px 2px 10px rgba(0, 0, 0, 0.3);
                user-select: none;
                letter-spacing: 2px;
            }
            #hp_log_area {
                width: 100%;
                height: 110px;
                background: #222;
                color: #00ff66;
                font-family: monospace;
                font-size: 11px;
                line-height: 1.4;
                border: 1px solid #660000;
                border-radius: 4px;
                padding: 4px 6px;
                margin-top: 6px;
                box-sizing: border-box;
                white-space: pre-wrap;
                word-break: break-all;
            }
            .hp_input_box {
                padding: 3px 5px;
                font-size: 13px;
                text-align: center;
                border: 1px solid #999;
                border-radius: 3px;
            }
        `);


        const panel = document.createElement('div');
        panel.id = 'xmly_standalone_helper';
        panel.style.display = savedMinimized ? 'none' : 'block';
        panel.innerHTML = `
            <div id="xmly_aux_header">
                <span>🛠️ 全自動接力控制台 v6.8.0</span>
                <div style="display:flex; align-items:center; gap:6px;">
                    <span id="hp_max_count" style="font-size:11px; opacity:0.85;">(...)</span>
                    <button id="hp_btn_minimize" title="收折至右側懸浮標籤">📥</button>
                </div>
            </div>

            <div style="margin-bottom: 8px;">
                <b>⏱️ 隨機間隔:</b>
                <input type="number" id="hp_delay_min" class="hp_input_box" value="${savedMinDelay}" style="width:52px;"> ~
                <input type="number" id="hp_delay_max" class="hp_input_box" value="${savedMaxDelay}" style="width:52px;"> 秒
            </div>

            <div style="margin-bottom: 8px;">
                <b>🎯 尚需下載:</b> 佇列剩餘
                <input type="number" id="hp_target_total" class="hp_input_box" value="${savedTargetTotal}" style="width:60px;"> 首
            </div>

            <div style="margin-bottom: 8px;">
                <label style="cursor:pointer; color:#0055aa; font-weight:bold; font-size:12px;">
                    <input type="checkbox" id="hp_translate_enable" ${savedTranslateEnable ? 'checked' : ''}> 🌐 翻頁等待翻譯轉繁體
                </label>
                <input type="number" id="hp_translate_sec" class="hp_input_box" value="${savedTranslateSec}" style="width:40px; padding:1px 3px;"> 秒
            </div>

            <div style="margin-bottom: 8px; background:#fff0d0; padding:6px 8px; border-radius:6px; border:1px solid #e0c090;">
                <div style="margin-bottom: 4px;">
                    <b>📌 本頁範圍:</b> 從第
                    <input type="number" id="hp_start" class="hp_input_box" value="1" style="width:42px;"> 到第
                    <input type="number" id="hp_end" class="hp_input_box" value="30" style="width:42px;"> 首
                </div>
                <div style="margin-bottom: 4px; font-size:11px; color:#555;">
                    <b>模式:</b>
                    <label style="cursor:pointer;"><input type="radio" name="hp_range_mode" value="overwrite" ${savedRangeMode === 'overwrite' ? 'checked' : ''}> 覆蓋(先清空/全選)</label>
                    <label style="cursor:pointer; margin-left:4px;"><input type="radio" name="hp_range_mode" value="incremental" ${savedRangeMode === 'incremental' ? 'checked' : ''}> 增量(僅改範圍)</label>
                </div>
                <div style="text-align: center; margin-top: 4px;">
                    <button id="hp_btn_select" style="background:#e6f2ff; border:1px solid #337ab7; color:#337ab7; font-weight:bold;">勾選範圍</button>
                    <button id="hp_btn_unselect" style="background:#ffe6e6; border:1px solid #cc0f35; color:#cc0f35; font-weight:bold; margin-left:6px;">取消範圍</button>
                </div>
            </div>

            <div style="margin-bottom: 8px;">
                <label style="cursor:pointer; font-weight:bold; color:#00947e;">
                    <input type="checkbox" id="hp_auto_relay" ${savedAutoRelay ? 'checked' : ''}> 跨頁全自動接力下載
                </label>
            </div>

            <div style="text-align: center; margin: 8px 0;">
                <button id="hp_btn_slow_dl" style="background:#00947e; color:white; border:none; padding:6px 16px; font-weight:bold; font-size:13px;">🐢 開始全自動接力</button>
                <button id="hp_btn_stop_dl" style="background:#CC0F35; color:white; border:none; padding:6px 16px; font-weight:bold; font-size:13px; display:none;">⛔ 停止下載</button>
            </div>

            <div id="hp_status" style="margin-bottom:6px; color:#3311AA; font-weight:bold; text-align:center; font-size:13px;">狀態: 待命</div>

            <div id="hp_today_dashboard" style="margin-bottom:8px; background:#e8f4f8; padding:6px 8px; border-radius:6px; border:1px solid #bce0fd; font-size:12px; color:#1a5276;">
                <div style="font-weight:bold; margin-bottom:3px;">📊 今日配額監控 (<span id="hp_today_date_str">----/--/--</span>)</div>
                <div style="display:flex; justify-content:space-between;">
                    <span>今日已下: <b id="hp_today_cnt" style="color:#27ae60;">0</b> 集</span>
                    <span>佇列剩餘: <b id="hp_queue_cnt" style="color:#e67e22;">0</b> 集</span>
                </div>
                <div style="margin-top:2px;">
                    今日預計總數: <b id="hp_today_projected" style="color:#2980b9;">0</b> 集
                </div>

                <!-- 全專輯進度推演可收折層 -->
                <div style="margin-top: 6px; padding-top: 4px; border-top: 1px solid #bce0fd;">
                    <div id="hp_calc_toggle" style="cursor:pointer; font-weight:bold; color:#8e44ad; user-select:none; display:flex; justify-content:space-between; align-items:center;">
                        <span id="hp_calc_arrow_text">${savedCalcExpanded ? '▼ 📈 全專輯進度推演 (點擊收折)' : '▶ 📈 全專輯進度推演 (點擊展開)'}</span>
                    </div>
                    <div id="hp_calc_content" style="display:${savedCalcExpanded ? 'block' : 'none'}; margin-top:4px; font-size:11px; color:#4a235a; background:#f4ecf7; padding:5px 6px; border-radius:4px;">
                        <div>‧ 全輯總集數: <b id="hp_calc_total">--</b></div>
                        <div>‧ 今日預計落點: <b id="hp_calc_proj_end" style="color:#27ae60;">--</b></div>
                        <div>‧ 距離全輯完結: <b id="hp_calc_rem_now" style="color:#e67e22;">--</b></div>
                        <div>‧ 明日起全輯剩餘: <b id="hp_calc_rem_tomorrow" style="color:#c0392b;">--</b></div>
                    </div>
                </div>
            </div>

            <div id="hp_last_download_card"></div>

            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
                <b>運行 Log:</b>
                <div>
                    <button id="hp_btn_log_toggle" style="background:#555; color:white; border:none; margin-right:4px;">👁️ 視窗: 📐 全開</button>
                    <button id="hp_btn_export" style="background:#00947e; color:white; border:none;">📥 匯出</button>
                </div>
            </div>
            <textarea id="hp_log_area" readonly placeholder="運行日誌..."></textarea>
        `;


        document.body.appendChild(panel);


        // 建立獨立右側邊欄懸浮收納標籤（與主面板同級掛載於 document.body）
        let minTab = document.getElementById('xmly_sidebar_min_tab');
        if (!minTab) {
            minTab = document.createElement('div');
            minTab.id = 'xmly_sidebar_min_tab';
            minTab.textContent = '📻 接力面板';
            minTab.title = '點擊展開全自動接力控制台';
            document.body.appendChild(minTab);
        }
        minTab.style.display = savedMinimized ? 'block' : 'none';
        minTab.addEventListener('click', () => {
            setPanelMinimized(false);
        });


        // 互動隔離契約：收折按鈕阻止 mousedown 冒泡，避免誤觸發 header 拖拽
        const minBtn = document.getElementById('hp_btn_minimize');
        if (minBtn) {
            minBtn.addEventListener('mousedown', (e) => {
                e.stopPropagation();
            });
            minBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                setPanelMinimized(true);
            });
        }


        makeDraggable(panel, document.getElementById('xmly_aux_header'));


        document.getElementById('hp_delay_min').addEventListener('change', (e) => {
            let val = parseInt(e.target.value, 10) || 60;
            if (val < 5) val = 5;
            GM_setValue('xmly_delay_min', val);
        });
        document.getElementById('hp_delay_max').addEventListener('change', (e) => GM_setValue('xmly_delay_max', parseInt(e.target.value, 10) || 120));
        document.getElementById('hp_target_total').addEventListener('change', (e) => {
            let val = parseInt(e.target.value, 10) || 0;
            if (val < 0) val = 0;
            e.target.value = val;
            GM_setValue('xmly_target_total', val);
            updateTodayDashboard();
        });
        document.getElementById('hp_auto_relay').addEventListener('change', (e) => GM_setValue('xmly_auto_relay', e.target.checked));


        document.getElementById('hp_translate_enable').addEventListener('change', (e) => GM_setValue('xmly_translate_enable', e.target.checked));
        document.getElementById('hp_translate_sec').addEventListener('change', (e) => {
            let val = parseInt(e.target.value, 10) || 3;
            val = Math.max(1, Math.min(10, val));
            e.target.value = val;
            GM_setValue('xmly_translate_sec', val);
        });


        document.querySelectorAll('input[name="hp_range_mode"]').forEach(radio => {
            radio.addEventListener('change', (e) => GM_setValue('xmly_range_mode', e.target.value));
        });


        document.getElementById('hp_btn_select').addEventListener('click', () => doSelectRange(true));
        document.getElementById('hp_btn_unselect').addEventListener('click', () => doSelectRange(false));


        document.getElementById('hp_btn_export').addEventListener('click', exportLogs);
        document.getElementById('hp_btn_slow_dl').addEventListener('click', startAutoRelayDownload);
        document.getElementById('hp_btn_stop_dl').addEventListener('click', stopAutoRelayDownload);


        // 折疊層與 Log 視窗三段式切換事件
        document.getElementById('hp_calc_toggle').addEventListener('click', () => {
            let expanded = GM_getValue('xmly_calc_expanded', false);
            expanded = !expanded;
            GM_setValue('xmly_calc_expanded', expanded);
            const content = document.getElementById('hp_calc_content');
            const arrowText = document.getElementById('hp_calc_arrow_text');
            if (content && arrowText) {
                content.style.display = expanded ? 'block' : 'none';
                arrowText.innerText = expanded ? '▼ 📈 全專輯進度推演 (點擊收折)' : '▶ 📈 全專輯進度推演 (點擊展開)';
            }
            updateTodayDashboard();
        });


        document.getElementById('hp_btn_log_toggle').addEventListener('click', () => {
            const states = ['full', 'peek', 'hidden'];
            let currentState = GM_getValue('xmly_log_fold_state', 'full');
            let nextIdx = (states.indexOf(currentState) + 1) % states.length;
            let nextState = states[nextIdx];
            GM_setValue('xmly_log_fold_state', nextState);
            applyLogFoldState(nextState);
        });


        applyLogFoldState(savedLogFoldState);
        updateTodayDashboard();
        updateLastDownloadCard();


        const maxCountInterval = setInterval(updateMaxCount, 1500);
        window.addEventListener('beforeunload', () => {
            clearInterval(maxCountInterval);
        });


        addLog('控制台 v6.8.0 初始化完成 (最後下載即時視窗與側邊欄收納標籤版)');
    }


    // [v6.7.2 P1 邏輯修正] 更新今日下載統計看板與全專輯進度推演 (帶 P1 上限收斂)
    function updateTodayDashboard() {
        const dateStrElem = document.getElementById('hp_today_date_str');
        const todayCntElem = document.getElementById('hp_today_cnt');
        const queueCntElem = document.getElementById('hp_queue_cnt');
        const projectedElem = document.getElementById('hp_today_projected');


        if (!dateStrElem || !todayCntElem || !queueCntElem || !projectedElem) return;


        const todayDate = getTodayStr();
        const todayDownloaded = getTodayDownloadCount();
        const queueRemaining = Math.max(0, parseInt(document.getElementById('hp_target_total')?.value, 10) || 0);
        const todayProjected = todayDownloaded + queueRemaining;


        dateStrElem.innerText = todayDate;
        todayCntElem.innerText = todayDownloaded;
        queueCntElem.innerText = queueRemaining;
        projectedElem.innerText = todayProjected;


        // 全專輯進度推演實時計算 (帶 P1 邊界上限收斂)
        const albumTotalElem = document.getElementById('hp_calc_total');
        const projEndElem = document.getElementById('hp_calc_proj_end');
        const remNowElem = document.getElementById('hp_calc_rem_now');
        const remTomorrowElem = document.getElementById('hp_calc_rem_tomorrow');


        if (albumTotalElem && projEndElem && remNowElem && remTomorrowElem) {
            const T = getAlbumTotalTracks();
            const C = getCompletedLatestTrackNum();
            const Q = queueRemaining;
            const rawP1 = C + Q;
            const P1 = (T > 0) ? Math.min(T, rawP1) : rawP1;


            albumTotalElem.innerText = T > 0 ? `${T} 集` : '未檢測到';
            projEndElem.innerText = (T > 0 && rawP1 > T) ? `第 ${T} 集 (已達全輯上限)` : `第 ${P1} 集`;


            if (T > 0) {
                const P2 = Math.max(0, T - C);
                const P3 = Math.max(0, T - P1);
                remNowElem.innerText = `還差 ${P2} 集`;
                remTomorrowElem.innerText = `剩 ${P3} 集完結`;
            } else {
                remNowElem.innerText = '--';
                remTomorrowElem.innerText = '--';
            }
        }
    }


    // 拖拽監聽事件純淨化
    function makeDraggable(element, handle) {
        let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
        handle.onmousedown = dragMouseDown;


        function dragMouseDown(e) {
            e.preventDefault();
            pos3 = e.clientX;
            pos4 = e.clientY;
            document.addEventListener('mouseup', closeDragElement);
            document.addEventListener('mousemove', elementDrag);
        }


        function elementDrag(e) {
            e.preventDefault();
            pos1 = pos3 - e.clientX;
            pos2 = pos4 - e.clientY;
            pos3 = e.clientX;
            pos4 = e.clientY;


            const maxLeft = Math.max(0, window.innerWidth - element.offsetWidth);
            const maxTop = Math.max(0, window.innerHeight - element.offsetHeight);


            const newTop = Math.max(0, Math.min(maxTop, element.offsetTop - pos2));
            const newLeft = Math.max(0, Math.min(maxLeft, element.offsetLeft - pos1));


            element.style.top = newTop + "px";
            element.style.left = newLeft + "px";


            GM_setValue('xmly_aux_left', newLeft);
            GM_setValue('xmly_aux_top', newTop);
        }


        function closeDragElement() {
            document.removeEventListener('mouseup', closeDragElement);
            document.removeEventListener('mousemove', elementDrag);
        }
    }


    // 焦點打字保護與預防頻閃
    function updateMaxCount() {
        const vue = getVue();
        const maxSpan = document.getElementById('hp_max_count');


        const activeElem = document.activeElement;
        const endInput = document.getElementById('hp_end');
        const startInput = document.getElementById('hp_start');


        const isEditingRangeInputs = activeElem && (activeElem === endInput || activeElem === startInput);


        if (vue && vue.filterData && maxSpan) {
            const pageSerials = getPageTrackSerialNumbers();
            const newText = `(本頁 #${pageSerials.start}~#${pageSerials.end})`;
            if (newText !== lastMaxSpanText) {
                lastMaxSpanText = newText;
                maxSpan.innerText = newText;
            }


            if (endInput && !isEditingRangeInputs) {
                const total = vue.filterData.length;
                if (parseInt(endInput.value, 10) > total && total > 0) {
                    endInput.value = total;
                }
            }
        }


        updateTodayDashboard();
    }


    // 全自動跨頁接力主循環 (v6.8.0 瞬時捕獲、共用跨頁模組與上限收斂版)
    async function startAutoRelayDownload() {
        if (isSlowDownloading) return;


        let vue = getVue();


        // 情境 A：F5 重新整理 / 頁面數據未載入防呆判定
        if (!vue || !vue.filterData || vue.filterData.length === 0) {
            addLog('未檢測到頁面數據，發起腳本 1 【載入數據】嘗試...');
            if (typeof vue?.loadMusic === 'function') vue.loadMusic();
            await sleep(1500);
            vue = getVue();
        }


        if (!vue || !vue.filterData || vue.filterData.length === 0) {
            alert('當前頁面未獲取到音頻數據，請先手動點一下腳本 1 的【載入數據】！');
            return;
        }


        const currentTargetRem = parseInt(document.getElementById('hp_target_total').value, 10) || 0;
        if (currentTargetRem <= 0) {
            alert('當前【佇列剩餘】目標數為 0，請先設定下載目標首數！');
            return;
        }


        isSlowDownloading = true;
        stopSlowDownloadFlag = false;
        totalDownloadedSession = 0;
        consecutiveFailures = 0;


        document.getElementById('hp_btn_slow_dl').style.display = 'none';
        document.getElementById('hp_btn_stop_dl').style.display = 'inline-block';


        let minDelay = parseInt(document.getElementById('hp_delay_min').value, 10) || 60;
        if (minDelay < 5) minDelay = 5;
        let maxDelay = parseInt(document.getElementById('hp_delay_max').value, 10) || 120;
        if (maxDelay < minDelay) maxDelay = minDelay + 5;


        const isAutoRelay = document.getElementById('hp_auto_relay').checked;
        const statusDiv = document.getElementById('hp_status');


        addLog(`🚀 啟動任務！尚需下載: ${currentTargetRem} 首, 間隔: ${minDelay}~${maxDelay}s, 自動接力: ${isAutoRelay}`);
        updateTodayDashboard();


        // 情境 B：記憶與 Vue 資料存在，且當頁已 100% 下載 (Boundary Resume)
        const isCurrentPageAllDownloaded = vue.filterData.every(item => item.isDownloaded === true);
        if (isCurrentPageAllDownloaded) {
            const currentPage = getCurrentPageNum();
            const nextPage = currentPage + 1;


            if (isAutoRelay) {
                addLog(`💡 [邊界自動續接] 檢測到當前第 ${currentPage} 頁音軌已全數下載完畢，自動發起跨頁翻往第 ${nextPage} 頁續傳...`);
                statusDiv.innerText = `🔄 [自動續接] 翻往第 ${nextPage} 頁...`;


                const flipSuccess = await executeFlipWithVerify(nextPage);


                if (flipSuccess) {
                    const setupSuccess = await postFlipSetup(nextPage);
                    if (!setupSuccess) return;
                } else {
                    addLog(`⛔ [自動續傳失敗] 翻頁失敗或已到達末頁，任務終止。`);
                    statusDiv.innerText = `⛔ 翻頁失敗或已到達末頁`;
                    stopAutoRelayDownload();
                    return;
                }
            } else {
                addLog(`當前第 ${currentPage} 頁音軌已全數下載完畢，未勾選【跨頁全自動接力】，任務結束。`);
                statusDiv.innerText = `🎉 本頁音軌已全數下載完畢！`;
                stopAutoRelayDownload();
                return;
            }
        }


        let isFirstPageRound = true;


        while (isSlowDownloading && !stopSlowDownloadFlag) {
            vue = getVue();
            if (!vue) {
                addLog('⛔ [實例異常] 未能獲取活著的腳本 1 Vue 實例，安全熔斷終止！');
                statusDiv.innerText = '⛔ Vue 實例已銷毀';
                stopAutoRelayDownload();
                return;
            }


            const currentLoopPage = getCurrentPageNum();


            if (isFirstPageRound) {
                if (!vue.musicList || vue.musicList.length === 0) {
                    addLog('第 1 頁尚未勾選，執行全選...');
                    if (typeof vue.selectAllMusic === 'function') vue.selectAllMusic();
                    await sleep(500);
                } else {
                    addLog(`第 1 頁尊重大手手動勾選的 ${vue.musicList.length} 首音軌`);
                }
            } else {
                if (typeof vue.selectAllMusic === 'function') vue.selectAllMusic();
                await sleep(600);
            }
            isFirstPageRound = false;


            let queue = [...(vue.musicList || [])];
            if (queue.length === 0) {
                addLog('⚠️ 檢測到待下載隊列為 0，發起全選重試...');
                for (let retry = 1; retry <= 3; retry++) {
                    if (typeof vue.selectAllMusic === 'function') vue.selectAllMusic();
                    await sleep(1000);
                    queue = [...(vue.musicList || [])];
                    if (queue.length > 0) break;
                }
            }


            addLog(`當前第 ${getCurrentPageNum()} 頁，待下載隊列共 ${queue.length} 首`);


            if (queue.length === 0) {
                addLog('⛔ [零空轉保護] 當前頁面音軌數為 0，終止任務！防止盲目翻頁！');
                statusDiv.innerText = '⛔ 當前頁無可下載音軌';
                stopAutoRelayDownload();
                return;
            }


            for (let i = 0; i < queue.length; i++) {
                if (stopSlowDownloadFlag) break;


                if (getCurrentPageNum() !== currentLoopPage) {
                    await responsiveSleep(1200);
                    if (stopSlowDownloadFlag) break;
                    if (getCurrentPageNum() !== currentLoopPage) {
                        addLog('⚠️ 檢測到頁碼漂移（下載過程中頁面被手動切換），自動終止任務。');
                        statusDiv.innerText = '⚠️ 頁碼漂移，自動終止';
                        stopAutoRelayDownload();
                        return;
                    }
                }


                const item = queue[i];


                if (item.isDownloaded) continue;
                if (item.isFailed || item.isFailued) {
                    addLog(`⏭️ 跳過已知失敗/超時音軌: ${item.title}`);
                    continue;
                }


                const remainingNow = parseInt(document.getElementById('hp_target_total')?.value, 10) || 0;
                statusDiv.innerText = `[已下 ${totalDownloadedSession + 1} 首 / 剩餘 ${remainingNow} 首] 下載中...`;
                addLog(`[本次會話已下 ${totalDownloadedSession + 1} 首 / 尚需 ${remainingNow} 首] 觸發下載: ${item.title}`);


                try {
                    if (typeof vue.downloadMusic === 'function') {
                        vue.downloadMusic(item);
                    } else {
                        addLog(`❌ 腳本 1 downloadMusic 方法未尋獲！`);
                    }
                } catch (err) {
                    addLog(`❌ 下載觸發異常: ${err}`);
                }


                await responsiveSleep(1000);


                let waitTicks = 0;
                while (item.isDownloading) {
                    if (stopSlowDownloadFlag) break;
                    await sleep(200);
                    waitTicks++;


                    if (waitTicks >= 450) {
                        addLog(`⚠️ 看門狗超時 (90s)，切斷連線並標記跳過: ${item.title}`);


                        if (vue.cancelDownloadObj && typeof vue.cancelDownloadObj.abort === 'function') {
                            try { vue.cancelDownloadObj.abort(); } catch (e) {}
                        }


                        item.isDownloading = false;
                        item.isFailued = true;
                        item.isFailed = true;
                        break;
                    }
                }


                if (stopSlowDownloadFlag) break;


                if (item.isDownloaded) {
                    consecutiveFailures = 0;
                    totalDownloadedSession++;
                    incrementTodayDownloadCount();
                    decrementTargetTotal();
                    updateTodayDashboard();


                    // [v6.8.0] 音軌下載成功瞬時精確捕獲（錨定區域鎖定頁碼 currentLoopPage，防 SPA 翻頁污染）
                    const capturedBookName = extractBookName();
                    const rawLoopPage = (Number.isInteger(currentLoopPage) && currentLoopPage > 0)
                        ? currentLoopPage
                        : (getCurrentPageNum() || 1);
                    const capturedPageNum = String(rawLoopPage > 0 ? rawLoopPage : 1).padStart(2, '0');
                    const capturedTrackTitle = (typeof item.title === 'string' && item.title.length > 0)
                        ? item.title
                        : '(未命名音軌)';
                    const lastInfoObj = {
                        bookName: capturedBookName,
                        pageNum: capturedPageNum,
                        trackTitle: capturedTrackTitle,
                        timestamp: Date.now()
                    };
                    GM_setValue('xmly_last_download_info', lastInfoObj);
                    updateLastDownloadCard(lastInfoObj);


                    const newRemaining = parseInt(document.getElementById('hp_target_total')?.value, 10) || 0;
                    addLog(`✅ 下載成功！本次已下: ${totalDownloadedSession} 首, 佇列剩餘: ${newRemaining} 首 (今日累計: ${getTodayDownloadCount()} 集)`);
                } else {
                    consecutiveFailures++;
                    item.isFailued = true;
                    item.isFailed = true;
                    addLog(`⚠️ 目前已連續失敗/超時 ${consecutiveFailures} 次 (已即時標記失敗項)`);
                }


                if (consecutiveFailures >= 3) {
                    addLog(`⛔ 連續 3 次下載失敗/超時！觸發熔斷，自動終止任務！`);
                    statusDiv.innerHTML = `<span style="color:#CC0F35;">⛔ 熔斷終止: 連續 3 次失敗</span><br><small style="font-size:10px; color:#666;">(請檢查驗證碼 / 網路 / VIP)</small>`;
                    playAlarmSound();
                    stopAutoRelayDownload();
                    return;
                }


                const checkRemaining = parseInt(document.getElementById('hp_target_total')?.value, 10) || 0;
                if (checkRemaining <= 0) {
                    addLog(`🎉 已達到目標下載總數！自動化任務完成。`);
                    statusDiv.innerText = `🎉 目標已全部完成！`;
                    stopAutoRelayDownload();
                    return;
                }


                const waitSeconds = getRandomInt(minDelay, maxDelay);
                for (let sec = waitSeconds; sec > 0; sec--) {
                    if (stopSlowDownloadFlag) break;
                    statusDiv.innerText = `[已下 ${totalDownloadedSession} 首 / 剩餘 ${checkRemaining} 首] 完成，倒數 ${sec} 秒下首`;
                    await responsiveSleep(1000);
                }
            }


            if (stopSlowDownloadFlag) break;


            if (isAutoRelay) {
                const currentPage = getCurrentPageNum();
                const nextPage = currentPage + 1;


                addLog(`第 ${currentPage} 頁下載完畢，準備全自動接力翻往第 ${nextPage} 頁...`);
                statusDiv.innerText = `🔄 正在全自動翻往第 ${nextPage} 頁...`;


                const flipSuccess = await executeFlipWithVerify(nextPage);


                if (flipSuccess) {
                    const setupSuccess = await postFlipSetup(nextPage);
                    if (!setupSuccess) return;
                } else {
                    addLog(`⛔ 自動跨頁失敗或已到達末頁，自動化任務終止。`);
                    statusDiv.innerText = `⛔ 翻頁失敗或已到達末頁`;
                    stopAutoRelayDownload();
                    return;
                }
            } else {
                addLog(`當前頁已完成，未勾選【跨頁全自動接力】，任務結束。`);
                statusDiv.innerText = `🎉 本頁下載完成！`;
                stopAutoRelayDownload();
                return;
            }
        }


        if (stopSlowDownloadFlag) {
            statusDiv.innerText = `🛑 已手動停止`;
        }
    }


    function stopAutoRelayDownload() {
        stopSlowDownloadFlag = true;
        isSlowDownloading = false;
        consecutiveFailures = 0;
        document.getElementById('hp_btn_slow_dl').style.display = 'inline-block';
        document.getElementById('hp_btn_stop_dl').style.display = 'none';
        updateTodayDashboard();
    }
})();