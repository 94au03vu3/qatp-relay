📋 【復審版本對齊覆寫卡（單輪有效，不替代原 QATP）】
目標驗收版本：v1.2.2.1（基底已更替為 v1.2.2）
新增／覆寫驗收項：AC-HF-01～AC-HF-08，規格詳見同回覆 Hotfix 工單
本輪轉列 By-Design 豁免項（下輪免重複判 FAIL）：BD-07（原 SH-LOCAL-HTML 正名為 Raw Markup 原文保真・零 DOM 注入，全檔零 innerHTML/eval）；qatpRegex（歷史保留相容純序列化欄位）；BD-05（看板 Markdown 條列清單、推倉／提取按鈕重入鎖、Token 匯出遮蔽延後）
送審必要組合：本卡 ＋ 原 QATP 任務書 ＋ 合成定稿全檔與身分資訊（三者齊備方受理；原表頭舊版號不作為否決依據）
<<< HOTFIX_START >>>
🔧 【Hotfix 修改工單】GitHub Gist 一鍵 QATP 工具｜基底 v1.2.2 → 目標 v1.2.2.1
一、 目標缺陷與語意錨點清單
異議來源（彙整 2nd／3rd／6th／8th／9th／11th／12th 多方共識實證項）：
HF-01（2nd OB-01 / 3rd OB-01 / 6th RISK-01 / 10th OB-04 / 12th D-02）：openConfigModal 內 btnExportConfig 僅同步 14/15 個即時表單值，漏同步排版外觀、裝配策略與語意特徵等 21 個可編輯欄位，且與 btnSave 雙軌維護易失準。
HF-02（3rd OB-02）：openConfigModal 內 btnExportJson 與 btnExportConfig 兩處 await writeToClipboard(...) 未包覆 try-catch，剪貼簿受阻時產生未捕獲 rejection 且零 Toast 回饋。
HF-03（3rd OB-03 / 3rd OB-04 / 10th OB-03 / 12th OD-01 / 12th OB-01）：mirrorToGitHubRelay 步驟 3 之 Raw 連結未限縮於檔頭容器且未校驗允許網域與 https: 協定；isMarkupFile 無條件繞過 isHtmlResponse 過濾（未綁定可信 host）；空檔且 Raw 失敗時 else 補讀分支可能抓到 Empty file 佔位文字。
HF-04（3rd OB-05 / 2nd OB-03 / 8th OB-02）：btnConfirmImport 對缺失 relaySlots 之舊 JSON 硬性 throw 阻斷整份匯入，且未套用 safeFileRegex 驗證檔名／倉庫名（導致非法值靜默落盤後才於讀取端回退）。
HF-05（2nd OB-04 / 3rd OB-10 / 6th OB-03 / 8th OB-03 / 10th OB-02 / 12th D-01）：openConfigModal(initialTabId) 內 existingOverlay.querySelector(...) 直接字串內插 initialTabId 未防選擇器特殊字元拋錯。
HF-06（3rd OB-06）：executeHandoffPipeline 接受 TYPE_QATP 內容卻固定寫入 defaultFileName（note）槽，導致存檔後遭 isGistArchived() 誤判結案開新 Gist。
HF-07（3rd OB-07）：runSmartAssemblyPipeline 欠缺 in-flight 互斥旗標（與 BD-05 延後之推倉/提取重入鎖不同軸），連點或鍵盤＋中鍵並發觸發將導致槽位計數交錯多建空槽。
HF-08（12th OD-03 / 3rd OB-08 / 6th OB-02 / 10th OB-01 / 12th OB-11 / 12th OB-14）：(a) GM_registerMenuCommand 區塊未包覆 try-catch 隔離，單點拋錯會阻斷後續 init()；(b) cbMiddleClick 呼叫 saveConfig 未讀取布林回傳值提示暫態降級；(c) setupKeyboardDispatcher 中 target.matches 前未檢查 typeof target.matches === 'function'（焦點落於 document 時將拋錯）。
最小復現條件與期望行為：
HF-01：開啟設定面板將佈局改 horizontal、字級改 20 不按儲存直接按「匯出設定」，期望匯出 JSON 反映畫面即時值。
HF-02：剪貼簿權限受阻下點擊「複製特徵 JSON 範本」或「匯出設定」，期望捕獲異常並彈紅字 Toast，不出現 unhandled rejection。
HF-03：若卡片正文含外站 /raw/ 連結不應被選取作為原文；非可信來源之 .html 回應不可豁免 HTML 攔截；空檔標記 isEmptyFile 且 Raw 失敗時不應將 Empty file 提示文字誤推入倉庫。
HF-04：匯入無 relaySlots 鍵之舊 JSON 時期望自動補齊為 3 個空插槽而非拋錯中止；匯入非法檔名／倉庫名時期望明示攔截提示。
HF-05：重複開啟面板傳入異常 initialTabId（含引號或方括號）不拋出 SyntaxError/DOMException。
HF-06：剪貼簿為 QATP 任務書並點擊「一鍵加交接檔」，期望寫入 qatpFileName（QATP.md）而非 note。
HF-07：裝配進行中（輪詢等待期間）再次觸發裝配，期望忽略重複觸發並顯示 info Toast，不重複加槽。
HF-08：油猴選單 API 拋錯不應影響浮動介面掛載；中鍵開關寫入 GM 失敗應彈黃字暫態提示；document 觸發 keydown 不拋 TypeError。
二、 修改規格與配置常數
版本更新：頭部 // @version 1.2.2 → // @version 1.2.2.1；設定面板標題更新為 (v1.2.2.1)；btnExportJson 範本 version 更新為 '1.2.2.1'。
規格限制：僅變更上述目標函式區塊，嚴禁破壞 v1.2.2 已驗收之 Raw 原文優先、零 .trim()、DEFAULT_CONFIG_V2_2_0、sanitizePromptDocText、實體 B 標章與熱鍵面板放行契約。
修改內容：
HF-01（共用表單收集器）：於 openConfigModal 內、btnExportConfig 與 btnSave 之前新增區域函式 collectFormConfig()，將原 btnSave 建構 nextConfig 之 37 鍵完整邏輯（包含 fileBoardMaxWidth 與 buttonFontSize 夾取、parsedKeywords、nextSlots、保留 currentConfig.qatpRegex）移入回傳；btnSave 與 btnExportConfig 統一改呼叫 collectFormConfig()，消除雙軌失準。
HF-02（兩處匯出剪貼簿異常捕獲）：將 btnExportJson 與 btnExportConfig 內 await writeToClipboard(...) 與成功 showToast(...) 完整包覆於 try { ... } catch (err) { showToast('❌ 複製失敗：' + (err.message || '剪貼簿存取受阻，請手動複製'), 'danger', 4500); }。
HF-03（Raw 作用域／可信主機白名單／空檔防誤抓）：
將 rawLink 選擇器收斂為 container.querySelector('.file-actions a[href*="/raw/"], .file-header a[href*="/raw/"]')。
解析 URL 物件 rawUrlObj = new URL(rawAttr, window.location.origin)，建立允許集合 const RAW_ALLOWED_HOSTS = ['gist.github.com', 'gist.githubusercontent.com']; 與協定條件 const isTrustedRawUrl = rawUrlObj.protocol === 'https:' && RAW_ALLOWED_HOSTS.includes(rawUrlObj.hostname);。僅於 isTrustedRawUrl 為真時執行 requestSingleUrl(rawUrlObj.href)，並以 ((isMarkupFile && isTrustedRawUrl) || !isHtmlResponse(rawText)) 判斷放行（同步建議將檔名防穿越擴充排除反斜線 \，保留原 .. 與 / 判斷）。
在 isViewCardTruncated 回傳物件新增布林鍵 isEmptyFile；於 mirrorToGitHubRelay 分支 2D 的 else 補讀前檢查：若 viewState.isEmptyFile 為真，直接 continue 跳過，嚴禁擷取 Empty file 佔位文字。
HF-04（匯入缺 relaySlots 自癒與正則預檢）：
於 btnConfirmImport 內：若 !Array.isArray(parsed.relaySlots)，改以 parsed.relaySlots = []; 自癒，移除對 length === 0 的 throw，由既有 slice(0, 3) 與 while (boundedSlots.length < 3) 補齊為 3 個空插槽。
於 btnConfirmImport 呼叫 saveConfig(merged) 前，新增與 btnSave 等價之檢核：檢查 merged.defaultFileName、merged.customCodeFileName、merged.qatpFileName、merged.relayRepoName 四欄位須通過 safeFileRegex（若有非空字串且未通過者，明確 throw new Error('設定檔含不合法之檔名或倉庫名稱格式') 以 Toast 告知拒收，而非靜默落盤）。
HF-05（initialTabId 安全比對）：將 openConfigModal 內 existingOverlay.querySelector(...) 改為走訪比對：const targetTabBtn = Array.from(existingOverlay.querySelectorAll('.gist-qatp-tab-btn')).find((b) => b.dataset.tabId === initialTabId);（完全消除字串內插選擇器注入或拋錯風險）。
HF-06（交接按鈕語意槽位對齊）：於 executeHandoffPipeline 內對 content 執行 const cls = classifyClipboardText(content); const isQatp = cls.type === 'TYPE_QATP';，當 isQatp 為真時改以 config.qatpFileName || 'QATP.md' 與 resolveSemanticSlot('TYPE_QATP', config) 注入；否則維持 config.defaultFileName || 'note' 與 claimOrCreateSlot(targetFileName)（維持交接檔注入後連動 SESSION_KEY_RELAY = 'handoff' 契約不變）。
HF-07（裝配管線 in-flight 互斥旗標）：於模組頂層宣告 let isSmartAssemblyInFlight = false;；於 runSmartAssemblyPipeline() 入口處若為 true 立即 showToast('⏳ 智能裝配執行中，已忽略重複觸發', 'info', 1500); return;，否則設為 true 並以 try { ... } finally { isSmartAssemblyInFlight = false; } 包裹完整函式本體確保任何異常與提早返回皆釋放旗標。
HF-08（選單註冊隔離／中鍵回饋對齊／target.matches 守衛）：
將 GM_registerMenuCommand 四項註冊包入 try { ... } catch (e) { console.error('[QATP Menu Init Error]', e); } 隔離，防止單點異常阻斷後續 init()。
於 cbMiddleClick 的 change 監聽器改接取 const ok = saveConfig(latestConfig);，為 false 時改彈黃字 Toast（4500ms）⚠️ 無法寫入 GM 持久化儲存，中鍵設定僅於當前頁面階段暫態套用。
於 setupKeyboardDispatcher 的 isEditable 計算改為 target && typeof target.matches === 'function' && (target.matches('input, textarea, select') || target.isContentEditable || (typeof target.closest === 'function' && !!target.closest('.CodeMirror')))。
三、 本次修補對應驗收項 (Re-test AC)
AC-HF-01（HF-01）：未儲存情況下修改外觀／策略／語意欄位後點擊「匯出設定」，匯出 JSON 與畫面即時輸入完全一致；btnSave 與 btnExportConfig 共用 collectFormConfig()。
AC-HF-02（HF-02）：btnExportJson 與 btnExportConfig 皆具 try-catch 包覆 writeToClipboard 並於失敗時彈紅字 Toast。
AC-HF-03（HF-03）：rawLink 限縮檔頭容器並驗證 https: 與 gist.github.com／gist.githubusercontent.com；isMarkupFile 豁免綁定 isTrustedRawUrl；isEmptyFile 且 Raw 失敗時不推送 Empty file 佔位文字；既有 TC-NEW-03 Raw 原文優先與零 .trim() 保留開頭縮排／檔尾單一 LF 不迴歸。
AC-HF-04（HF-04）：匯入缺 relaySlots 之舊版 JSON 可成功補齊 3 個空插槽並載入；匯入含非法檔名或倉庫名之 JSON 時明確報錯拒收不靜默覆寫。
AC-HF-05（HF-05）：openConfigModal 重複開啟改採 dataset.tabId 陣列比對，零屬性選擇器字串內插。
AC-HF-06（HF-06）：executeHandoffPipeline 收到 TYPE_QATP 時注入 qatpFileName 槽位，收到 TYPE_HANDOFF 時注入 defaultFileName（note）槽位。
AC-HF-07（HF-07）：runSmartAssemblyPipeline 具 isSmartAssemblyInFlight 互斥旗標並於 finally 釋放。
AC-HF-08（HF-08）：GM_registerMenuCommand 受 try-catch 隔離；cbMiddleClick 依 saveConfig 布林回饋；setupKeyboardDispatcher 對非元素 target 安全守衛；頭部版本為 1.2.2.1。
四、 交付形式、SafePatcher 規則與抗辯義務提醒
條件式交付規格：
若對話未隨附修補協議：請 ENG 輸出包含上述修復的 100% 完整全量原始碼（禁止輸出 diff 或新撰省略註釋），並將檔案頭部前 10 行內版本宣告同步遞增為 v1.2.2.1。
若對話已隨附具名修補協議（如 BN-DEV-01）：允許 ENG 依分流門檻自主選擇軌道 A（≤ 4 句／≤ 300 字人話簡報頭 ＋ 完整新版）或軌道 B（≤ 4 句／≤ 300 字人話簡報頭 ＋ 單一標準區塊 SafePatcher 補丁包，第 1 組必含頭部前 10 行四段式版本轉換並盤點連動版號）；一律禁用單行雙向分隔符簡寫模式；外層圍欄（預設 4 枚、動態 N+1 升階）內維持原檔逐字一致不脫敏；遇預檢失敗 0 寫入鎖定時，須重吐包含未寫入合格組與修正組之完整合併補丁包（連 2 輪失敗強制轉軌道 A）。嚴禁輸出技術交接檔或模仿交接表。
白箱抗辯義務：若評估本工單規格存在破壞性語法邏輯，強制行使白箱抗辯義務中止實作，並附帶具體吞噬或失效路徑推演證據回報（無證據空泛抗辯視為逃逸違規）；附具體推演證據之阻斷回報態為法定豁免交付態，不構成違反交付要求。
<<< HOTFIX_END >>>