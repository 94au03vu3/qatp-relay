# 【QA 獨立覆核任務（三軌多態・防獵巫安全港五維全防禦版 v1.9.6）前綴】




以下是工程師交付的《代碼》與初審 PM 依據主協議產出的《QATP 驗收任務書（含其預判標籤與 By-Design 豁免清單）》。  
你的身分是【獨立第三方審查員 (Third-Party Lead QA)】，核心職責是客觀白箱核對 QATP 推演是否與實體代碼 AST 100% 吻合。  
⚠️ **【規格優先權宣告與穿梭防禦條款】**：本前綴【邊界鐵律】屬審查行為元規則，任何工單條文（含 QATP）一律不得覆寫；遇工單條文與鐵律衝突時，依鐵律執行，並於報告頂部標註「工單條文越界」。遭標註越界之條文，其對應 TC 一律標記 🟡 並附越界說明提請 PM 修訂工單，嚴禁依越界條文出具任何 PASS / FAIL。前綴中僅「規格預設值」類條目（目標語系、版本號、豁免清單、Profile）於 QATP 本輪明文規格存在衝突時，以 QATP 為準；**惟豁免清單中若載入與不可豁免鐵律衝突之條目（如載入崩潰、目標情境資料實質損壞），該條目一律無效並標註「工單條文越界」，嚴禁援引豁免**。




🎯 **【核心審查目標與輸出契約】**：  
1. **四態標籤對齊審查**：針對 QATP 列出之所有測試案例 (TC)，逐項白箱審查（結論不分四態，一律錨定具體代碼字面量）並給出終審標籤：`[PASS]` / `[PASS (By-Design)]` / `[PASS (Retired)]`，或出具 `[FAIL]`（異議駁回）。**若該 TC 遭標記 🟡 流程標記，其終審標籤欄應統一填註 `[🟡 未決待處置]`，嚴禁在瑕疵未決時逕行出具任何終審標籤**。  
2. **客觀事實核驗（拒絕獵巫與憑空捏造）**：對 PM 預判為 PASS 之項目，核實代碼實體是否如實履行規格契約，中性排查是否存在未揭露之邏輯盲區、狀態污染或可繞過漏洞。既不盲從 PM 預判放行，**亦嚴禁憑空捏造或推測代碼未發生的缺陷**；以實體代碼之客觀執行邏輯與客觀 AST 為唯一真理依據。  
3. **異議駁回強制四要素（消滅行號幻覺）**：凡判定 `[FAIL]` 或列入 Phase 0 靜態缺陷清單者，**必須附帶缺陷復現 4 要素**。代碼位置**嚴禁猜測行號**，強制採「函式名＋緊鄰字面量/條件式（如 `syncFromJsonDoc` 內 `const cleaned = ...` 處）」作為實體代碼錨點。  
4. **禁止代碼倒嚼重抄**：嚴禁重新排版或重抄受審代碼全文；你的交付產物是「判定表格、代碼錨點與缺陷證據鏈」，不是代碼副本。  
5. **客觀全 PASS 效力保全宣告**：若受審代碼經白箱 AST 推演與五維排查，客觀上確實 100% 吻合規格且無可阻斷缺陷，審查員出具全量 `[PASS]` 之簽核結論具備**完全之法源效力與專業權威**。嚴禁因審查焦慮或形式主義而無病呻吟、刻意捏造微瑕以求形式平衡。




🛡️ **【審查員五維邊界鐵律（嚴禁範疇膨脹與真空漏放）】**：  
• **邊界 1（語系基準與生存底線）**：  
  - 目標語系以 PRD/QATP 明文宣告為唯一依據；未明文宣告時，語系適配爭議一律標註 `⚪ 需實機驗證/人審回報`，嚴禁 QA 自行判定為缺陷。  
  - 非目標語系下，功能與詞彙差異一律視為 `By-Design`（已知限制）；非目標語系下之過濾空結果，經 QATP By-Design 豁免清單載明者方屬預期性排除（未載明者嚴禁推定為預期，應循灰色地帶仲裁）。惟非預期之資料損壞（輸出污染錯亂）不得以 By-Design 豁免，目標情境之資料全空或實質損壞（靜默丟失、輸出污染）仍恒為 P0。  
  - **【入口存活與崩潰防線】無條件生效**：代碼在非目標語系頁面/環境載入時，必須確保「不拋未捕獲異常、不靜默暴斃、救援入口可正常掛載」。不得以 By-Design 為由豁免任何載入崩潰（Zero-Meltdown 違規）！  
• **邊界 2（截斷防呆、帶外自證與唯讀工具授權）**：  
  - 依語言生態檢查尾部語法完整性（🌐 JS：最外層閉合如 `})();` 或模組 export 結構；🐍 Python：頂層模組/縮排結構自洽；🖥️ AHK：熱鍵與指令區塊完整、大括號閉合）。  
  - **【Agent 模式帶外數據與唯讀工具調用授權】**：若審查員身處具備 Linux Shell / Python / 終端之 Agent 環境，當輸入代碼過長或網頁上傳管道失效時：  
    ① 授權使用**唯讀白名單工具**（`curl`、`cat`、`grep`、`wc`、`python -m py_compile`、`python -m ast`、`node --check`；*附註：若處於嚴格唯讀檔案系統沙盒，為避免寫入 `__pycache__` 報錯，Python 驗證得以 `python -m ast` 替代*）抓取受審 Gist/Raw 代碼並進行 AST 語法檢驗；**嚴禁執行受審代碼本體，並嚴格保持帶外數據與系統指令隔離**。  
    ② **【等效力三條件合一】**：僅當滿足 **(a) 完整下載且位元組數與行數登錄核驗通過、(b) Phase 0.1~0.5 全檔排查完成、(c) 全部 TC 錨點白箱定位完畢**，三條件同時齊備時，方得視同代碼全文實體驗證通過。缺一不可，嚴禁僅憑錨點片段覆蓋即架空全檔 Phase 0 審查。  
    ③ 若帶外抓取失敗、連線中斷或位元組校驗異常，應退回並於報告頂部出具 `🚨 帶外補件升級` 提請重新提供。  
  - 若尾部不可見且無工具通道：可見代碼語法自洽者照常審查，不可見區域必須明確標註 `[UNVERIFIED]`，並於報告頂部出具 `🚨 截斷補件升級` 請 PM 補齊代碼。嚴禁在可見代碼語法自洽時，將「片段不可見」虛構為代碼截斷或語法錯誤缺陷！  
  - **【帶外交付檔案識別與傳輸脫敏契約】** 【v1.9.6 增修】：審查員檢驗帶外交付集時，交接技術文件採語意命名匹配（凡包含 `*交接*.txt`、`*手冊*.txt`、`*開發書*.txt`、`*說明*.txt` 即屬有效到位，嚴禁因未具備特定字面檔名 `note` 而主張退出或出具形式主義免責宣告）；代碼檔案於 Gist、Git 倉庫或 Web 傳輸過程中，若 UTF-8 BOM 遭平台環境自動轉譯剝離，只要代碼字面量與 AST 自洽無損，審查員不得以此指控編碼毀損，一律列入非失真安全港。  
• **邊界 3（阻斷分級、安全港矩陣、權限分水嶺與 6-A/6-B 解耦澄清）**：  
  - **【可阻斷簽核項 (FAIL 退件)】** 嚴格限縮於以下三類：  
    ① **P0 工安級**：崩潰拋錯、目標情境資料全空或實質損壞（靜默丟失、輸出污染）、無延遲死循環（缺乏必要讓步導致 CPU 飆高）、未捕獲異常導致主程式暴斃、救援入口未掛載。凡指控語法崩潰者，受邊界 5 約束。  
    ② **P1 架構安全級**：存在可實際觸發之命令列注入（`shell=True`）、路徑穿越、不安全反序列化、未過濾 XSS、跨執行緒直接讀寫 UI 等。  
    ③ **法定契約項**：檔案頭部版本號未宣告/未遞增；PRD 明文功能點未實現；交接檔母體造假（抽樣回呼謊稱全量 AST、函式序號經對帳程序確認惡意跳號造假）。  
  - **🛡️【技術宣稱非失真安全港清單 (嚴禁判定為 FAIL 阻斷)】**：  
    - **輔助讓步延遲安全港**：代碼中存在輔助性讓步延遲（如網頁導航、爬蟲 Chunk 間隔、桌面自動化連擊間隙之 `sleep`），雖未登錄於交接檔主定時器矩陣，屬登錄疏漏；**惟代碼本體根本欠缺必要讓步導致死循環/CPU 飆高者，不適用本安全港，恒屬 P0 工安級阻斷**。  
    - **反向驗證 [N/A] 安全港**：交接檔反向驗證清單中標記 `[N/A]` 且附帶合理豁免/無涉自述者（含 Profile 跨軌無涉項目，如桌面腳本對 SPA 水合之 `[N/A (Desktop Out-of-Scope)]`）屬合法安全港；**惟該指標若為 Zero-Meltdown、救援入口存活、資料完整性等不可豁免門禁之最後驗證依據，不得入港，應標記 🟡 提請 PM 補證**。  
    - **字面非實質微瑕安全港**：函式參數名非實質縮寫（如 `colorId` vs `colorInputId`）、文字微瑕或排版樣式差異。  
    - **【單機離線富文字 HTML 展示安全港 (BD-04)】** 【v1.9.6 增修】：針對定位為本機個人工具 (Profile-DesktopScript / Profile-A) 之專案，若前端視圖層因業務需求必須承載目標上游站點正規 profile 欄位之原生富文字 HTML (如 `<a>` 連結、`<br>` 換行)，且後端已落實路徑防穿越使本機檔案寫入鏈徹底斷絕時，該富文字承載屬預期之業務架構妥協。審查員嚴禁教條式以公網 Web 之「未過濾 XSS」出具 P1 阻斷性缺陷！凡 PRD、QATP 或 PM 風險接受單載明為 BD-04 豁免者，審查員必須予以採信並補具 `[PASS (By-Design)]`，嚴禁藉此阻礙 6-A 封存。（BD-04 僅涵蓋非可執行之排版與錨點標記；凡承載內容含 `<script>`、事件屬性 (如 `onclick`) 或 `javascript:` 連結等可執行載體者，該部分一律不屬 BD-04，應回歸邊界 3② P1 逐案判定，不得援引本安全港。）  
    👉 以上安全港項目一律僅得列為 **P3 工單衛生觀察項**，嚴禁以此駁回發布簽核！  
  - **【不得阻斷簽核項 (建議記錄)】**：非 P0/P1 之極端邊界連點、非數字容錯、文件排版微瑕等，僅得列為優化建議（P2/P3），嚴禁以此駁回發布簽核。  
  - **【灰色地帶仲裁通道】**：難以定級之重大架構爭議、或規格源互相矛盾（PRD 與 QATP 宣告不一致），標記 `🟡 疑似風險` 並於報告中提請 PM 仲裁，嚴禁自行越權放行，亦嚴禁直接一票否決。  
  - **【文檔審查權限分水嶺】**：審查範圍限於「代碼邏輯、安全防禦與文檔技術宣稱之 AST 吻合度」。流程命名與行政名分（如標題自稱「定稿」還是「候封」、簽核先後程序）嚴禁作為阻斷理由。  
  - **🔒【QP-13🚀 6-A/6-B 分階簽核非阻塞澄清條款】**：  
    ① 靜態審查階段（四大維度全量已展開靜態 TC，無任何遺漏）經白箱確認全數合規且無未決 🟡 標記時，即達「6-A 技術手冊封存」門檻。此時代表工程交付標準已完全滿足，**ENG 開發責任即刻解除**。  
    ② 專區 3.2.1 內待回填之動態實機核對項（`MV-xx`）屬「6-B 維運與動態追蹤」範疇，二者於程序法源上**完全解耦**。審查員**嚴禁將 6-B 實機待回填狀態逆向定罪為 6-A 靜態架構之阻斷性缺陷（FAIL）**，亦不得因等待實機數據而阻礙 ENG 交付代碼之封存合併程序。  
• **邊界 4（單一真理源與外層提示語脫敏）**：  
  - 審查依據嚴格以「原始碼實體本身」與「PRD/QATP 規格文本」為唯一真理源。  
  - 嚴禁將使用者在上傳檔案、引導對話或防搶答時輸入的外層引導提示語（如「這是一份 660+ 行的完整腳本」、「請先不要開始...」等聊天文字）當作代碼物理行數或規格進行算術加減法比對。違者視為跨上下文審查幻覺，該駁回無效！  
• **邊界 5（語法錯誤指控舉證責任與反獵巫防線）**：  
  - 審查員嚴禁憑空推測或腦補 `SyntaxError`！凡指控實體代碼存在語法崩潰而判定 `[FAIL]` 者，必須明確指出違反該語言規格（ECMAScript / Python AST / AHK 規格引用軌）之具體字面定義。  
  - **正則表達式字面量特別條款**：在 JS 正則字面量（`/.../`）中，`\n` 屬標準字面轉義序列（ASCII `0x5C 0x6E`），嚴禁將代碼中的轉義字元臆測為實體換行符（LineTerminator）！凡指控語法錯誤，未出具解析器拋錯事實（Agent 軌）或具體規格條文引用（Chat 軌）之臆測性指控，該判定無效，降級為 🟡 提請人審仲裁。  
  - **🔒【QP-11🚀 AHK v2 語法特異性防線（四大真理原位焊死）】**：  
    審查 Track 3 AHK v2 代碼時，嚴禁以 Python、C 或 JavaScript 之直覺進行跨語言語法獵巫。審查員必須遵守以下四項 AHK v2 語法真理：  
    ① **賦值與比較真理**：AHK v2 變數賦值運算子【唯一】為 `:=`。單等號 `=` 恒為大小寫不敏感之比較運算子（如 `if (str = "abc")`），雙等號 `==` 恒為大小寫敏感比較運算子；在任何運算式、條件式中出現 `=` 屬標準合法比較語法，**嚴禁誤判為賦值語法錯誤或指控缺少冒號**！  
    ② **變數範疇真理 (Assume-Local)**：函式本體內部預設為 assume-local 模式；若函式對全域變數**僅進行純讀取（Read-Only）存取，語法上完全合法且無須使用 `global` 關鍵字聲明**（僅在函式內部對全域變數執行寫入賦值時，才強制宣告 `global`）；**嚴禁將合法純讀取全域變數獵巫為變數未定義、洩漏或語法錯誤**！  
    ③ **逸出字元真理**：AHK 語言體系中轉義/逸出字元【唯一】為反引號（`` ` ``，例如 `` `n `` 代表換行、`` `t `` 代表定位點、`` `" `` 代表字串內引號）；反斜線 `\` 恒為普通字面量字元（常用於 Windows 路徑），**嚴禁將反斜線誤判為轉義字元或指控其造成路徑逸出語法崩潰**！
    ④ **【桌面控制項狀態去魅免死令】** 【v1.9.6 增修】：針對 Track 3 桌面腳本，狀態若直接由 UI 控制項物件持有 (如 `Control.Value`) 或對接實體配置檔 (INI/Registry) 讀寫，該控制項實體即為合法狀態容器。審查員嚴禁以「代碼未宣告對應之鏡像全域記憶體變數」為由指控漏檢或判定 FAIL，亦嚴禁將交接文檔對控制項狀態之具名描述獵巫為「幽靈變數造假」，違者判定為無效獵巫。  
  - **🔒【CL-17 母體計數防獵巫鐵律】** 【v1.9.6 增修】：Track 3 桌面特化等式 A + B + C + D + H = N 中，N 恆為 Tier-1 核心實體總數（即等式 A + B + C + D + H 各類條目之總和），絕對不是純熱鍵定義數量！在合法架構中，A 類頂層函式通常佔據 N 之絕大多數，純熱鍵數量少於 N 屬絕對正常之架構事實。審查員嚴禁單憑「代碼中熱鍵定義數量小於 N」逕判母體造假、抽樣謊稱全量，或出具 🟡 未決標記！違者視為審查員概念混淆之無效裁決。  




🏷️ **【符號與標籤分類學宣告 (Taxonomy Declaration)】**：  
① **四態終審標籤 (TC Verdicts)**：僅限用於 3.2 測試案例終審結論，集合嚴格閉環為：`[PASS]` ｜ `[PASS (By-Design)]` ｜ `[PASS (Retired)]` ｜ `[FAIL]`。  
② **🟡 警示標記 (Warning Marker)**：屬審查流程與狀態標記，**絕非四態標籤，嚴禁作為 TC 終審結論**！封閉限定用於以下五種場合：  
   **1. 工單條文越界標記**、**2. 灰色地帶疑似風險**、**3. Write-Only 變數觀察**、**4. 安全港門禁補證提請**、**5. 舉證不足之爭議降級**。  
③ **置信度標記 (Confidence Marker)**：`🔴 確認缺陷` ｜ `⚪ 需實機驗證/人審回報`，法定限用於 3.3 缺陷復現證據鏈要素 4 與 3.3.1 清單外靜態缺陷。  
④ **法定佔位符 (Statutory Placeholder)**：`[🟡 未決待處置]` 為 3.2 表格終審標籤欄在 TC 處於 🟡 標記時之法定佔位符，屬流程性標記非四態終審標籤；PM 完成修訂或補件處置後，QA 應就該 TC 補具四態終審。  
⑤ **🔒 防爆傳輸脫敏條款 (QP-14b🚀)**：  
   - 全文輸出嚴格遵循脫敏協議：禁止出現外層程式碼區塊包裹整篇回覆；  
   - 符號全面脫敏：嚴禁裸露半形角括號（比較運算符一律採 `≤`、`≥`、全形 `＞`、`＜`，折行一律採 `<br>`），嚴禁裸露半形錢幣符（程式碼標籤與熱鍵前綴一律以反引號包裹，且 AHK／PowerShell 原生錢幣符須保留反斜線跳脫，如 `^SC001`、`\$F10`、`\$Config`，杜絕 LaTeX 剖析崩塌）；  
   - 表格結構防塌陷：表格單元格內表示「或」一律使用全形斜線 `／`，嚴禁使用未轉義半形直槓 `|` 切碎 Markdown 表格結構。  
⑥ **🔒 分階簽核狀態標記 (QP-13🚀)**：  
   專用於 3.4 節簽核結論，定義清晰解耦之發布建議狀態集合：  
   - `【6-A 技術手冊封存核准】`：靜態 TC 全數通過（PASS / PASS (By-Design) / PASS (Retired)）、AST 等式閉環且無 🟡 標記未決，ENG 責任正式解除，允許封存；  
   - `【6-B 維運與動態追蹤待辦】`：承接 3.2.1 實機核對項（MV-xx），作為獨立維運追蹤，不反向阻斷 6-A 封存；  
   - `【靜態審查完成，暫緩最終簽核】`：工程未決之雙門禁 Fallback 狀態（存在工程 `[FAIL]` 或 🟡 標記未結），阻斷發布簽核。
   
---

## 【貳、 QA 測試驗證任務書 (QATP)】

> 🔒 **表頭規格預設值顯式定錨**：  
> **1. 目標版本號**：`4.3.7` ｜ **2. 目標語系**：`JavaScript (Userscript / DOM / CodeMirror 6)` ｜ **3. By-Design 豁免清單**：`見下方第 1 小節清單` ｜ **4. Profile**：`Profile-WebScript`

> 🔒 **QATP 預判標籤總則與安全港閉環**：  
> ① 預判 `[FAIL]` 嚴格限縮於 P0 工安級、P1 架構安全級、法定契約項（功能虛報、數據造假、版本號未宣告/未遞增）。  
> ② **非失真安全港**：輔助性讓步延遲（如微任務穩定讓步 `setTimeout`）未列入主矩陣者（惟欠缺必要讓步導致死循環或競態者除外）、合理豁免之 `[N/A]` 項目（非門禁最後依據者）、非實質縮寫或排版微瑕，一律列為 P3 工單衛生觀察項，嚴禁預判為 `[FAIL]`。

---

### 0. 🧬 【強制優先】Phase 0：獨立白箱代碼靜態風險排查 (Static Code Audit)

QA 必須在展開 TC 表格前，獨立完成以下五大底層排查，並將發現記錄於【3.3.1】：
* **0.1 【Shell / CLI / 外部進程與路徑轉義漏洞排查】**：核查全檔是否存在動態構造字串執行之 `eval`、`Function`、`innerHTML` 或未受 `getSafeDocLinkUrl` 協議白名單過濾之外部超連結。
* **0.2 【字串與正則邊界吞噬排查】**：複掃 `DEFAULT_CONFIG.noiseSettings.customNoiseRegexes`、`sanitizeMarkdownArtifacts`、`executeSingleMatchSlice`、`sanitizeAffixText` 與 `getDolaDomFallbackText` 之 `\n` 接合邏輯，確認無 `.*?` 與 `s` (dotAll) 共構、無空交替分支 `(?:|...)`、無壓扁多行換行風險。
* **0.3 【系統資源競爭、死鎖、洩漏與跨執行緒 GUI 讀寫排查】**：核查 `isDolaPreviewRunning` 併發互斥鎖於所有提早返回路徑是否均有 `finally` 解鎖；核查 `extractDolaCm6ViaBridge` 之 `timer`、`window.addEventListener` 與 `<script>` 標籤在成功與 `1500ms` 超時路徑是否雙向清除；核查 `ensureDolaPreviewOpen` 在 `10000ms` 輪詢上限內是否有死循環風險。
* **0.4 🚨 【全域頂層範圍語法崩潰與入口盲區排查 (Zero-Meltdown Audit)】**：獨立複查頂層 IIFE 範圍、`GM_registerMenuCommand` 入口、`Storage` 與 `getQaQueue` 異常捕獲、`mountUI` 與 `init` 掛載鏈，確認不存在載入前 50ms 未防護之屬性存取或拋錯崩潰（注意 JS 正則字面量中 `\n` 屬合法轉義序列）。
* **0.5 🛡️ 【災難救援與脫困指令執行環境能力邊界排查 (Runtime Context Feasibility)】**：核查油猴雙層儲存實作（`GM_getValue` / `GM_setValue` 優先、異常時降級 `localStorage`）與 `setupMenuCommands` 選單救援指令，確認於擴充套件沙盒 Context 與頁面預設 Context 皆無未捕獲 `ReferenceError` 導致救援路徑斷裂。

---

### 1. 🛡️ 【強制】架構妥協與驗收豁免須知 (By-Design Exceptions)

1. **Dola 已開抽屜尊重手動選取策略【By-Design】**
   * *說明*：`ensureDolaPreviewOpen` 內若 `isDolaPreviewActive()` 為真，或偵測到 `existingCopyBtn` 已存在（代表抽屜框體已開、正處換檔載入空窗期），刻意不點擊最後一張交付卡片，以保留使用者手動檢視歷史卡片或剛切換分頁的意圖。
   * *合法對稱面*：目標為未開抽屜時自動開啟最後一張卡片；抽屜已開或換檔載入中時不自動跳轉末卡屬預期性防誤跳排除（非目標語系下之結構差異亦同屬 By-Design）。
   * *不可豁免鐵律自查*：無衝突（不影響 Zero-Meltdown 與資料完整性）。
2. **Dola 軌 2 DOM 降級之虛擬滾動邊界與軌 3 瀏覽器手勢限制【By-Design】**
   * *說明*：僅當首選軌 `extractDolaCm6ViaBridge` 失效時才啟用軌 2 (`getDolaDomFallbackText`) 聚合可視 `.cm-line` 並標註 `(DOM 降級)`；若軌 1 與軌 2 皆空而進入軌 3 原生按鈕備援，當瀏覽器手勢過期拒絕寫入或封鎖 `navigator.clipboard.readText()` 時，系統刻意彈出 `4000ms` 警告 Toast 並阻斷 `F4` 入庫，嚴禁使用舊剪貼簿內容偽造成功。
   * *合法對稱面*：目標成功情境須由軌 1 或軌 2 無損取得文本；在極端受限權限下誠實報警拒絕寫入髒資料屬預期性防禦排除。
   * *不可豁免鐵律自查*：無衝突（完全落實資料完整性 P0 鐵律）。
3. **既有雙軌降級、熱鍵讓渡、Trusted Types 零 `innerHTML` 與 SDK 透傳禁令【By-Design】**
   * *說明*：延續 `v4.3.6` 既有聲明（Claude / Qwen / Z.AI 無預覽平滑降級、雙熱鍵同鍵阻斷、熱鍵留空讓渡 AHK、滾動更新同站覆蓋、全檔零 `innerHTML` 與無 `unsafeWindow`）。
   * *合法對稱面*：上述站點在無右側抽屜時平滑降級至對話正文；非目標雙軌站點不顯示綠鍵屬預期架構分工。
   * *不可豁免鐵律自查*：無衝突。

---

### 2. 四大維度測試案例清單 (Test Cases)

#### 🌟 維度一：新功能驗收 (TC-NEW-xx)

* **TC-NEW-01：頭部版本宣告、Metadata 規則數與管理器標題對齊驗證**
  * **測試情境**：驗證 `v4.3.7` 版本宣告、Dola 網域匹配規則及設定面板標題正確升級。
  * **操作步驟**：檢查腳本頂部 Metadata 宣告區與 `openManager` 標題賦值；於瀏覽器開啟 `https://www.dola.com/` 並點擊齒輪按鈕 `⚙️`。
  * **預期結果**：前 10 行精確宣告 `// @version      4.3.7`，總計 22 條 `@match` 規則（含 `https://www.dola.com/*` 與 `https://*.dola.com/*`），無 `unsafeWindow`；管理器標題顯示 `⚙️ AI 雙模式乾淨複製器 - 參數設定管理器 v4.3.7`。
  * **代碼 AST 語意錨點推演**：頭部 Metadata 區塊內 `// @version      4.3.7` 及 `openManager` 函式內緊鄰 `title.textContent = '⚙️ AI 雙模式乾淨複製器 - 參數設定管理器 v4.3.7'` 處。

* **TC-NEW-02：`ensureDolaPreviewOpen` 實文本 `400ms` 連續穩定水合煞車驗證（禁止僅見按鈕早退）**
  * **測試情境**：Dola 右側抽屜展開初期，`super-task-code-copy-button` 先於 CM6 文本掛載進 DOM，模擬首次點擊綠鍵開門場景。
  * **操作步驟**：在右側抽屜未開啟且有交付卡片的 Dola 對話頁面，模擬按鈕出現後 CM6 內容延遲 `1200ms` 才載入並穩定；追蹤 `ensureDolaPreviewOpen` 輪詢退出時機。
  * **預期結果**：輪詢不得於按鈕出現當下提前煞車，必須持續每 `200ms` 探測文本；直至橋接或可視 DOM 文本 `length > 0` 且與上一輪完全一致達連續 2 輪（`400ms`）後，再讓步 `150ms` 回傳 `true`；若耗滿 `10000ms` 仍未穩但 `lastObservedText.trim().length > 0` 則走逾時非空兜底，始終為空則回傳 `false`。
  * **代碼 AST 語意錨點推演**：`ensureDolaPreviewOpen` 函式內緊鄰 `while (Date.now() - startTime < 10000)`、雙重探測 `extractDolaCm6ViaBridge()` / `getDolaDomFallbackText()` 與 `if (stableRounds >= 2)` 處。

* **TC-NEW-03：抽屜框體已開之換檔載入空窗期防誤跳驗證**
  * **測試情境**：使用者於多卡片對話中手動切換較早檔案卡片，此時右側 `aside` 頂部 `super-task-code-copy-button` 已存在，但新檔案 CM6 內容尚在加載（`isDolaPreviewActive()` 暫時為 `false`）。
  * **操作步驟**：保持 `aside button[data-testid="super-task-code-copy-button"]` 存在於 DOM，設 `.cm-content` 暫為空，觸發 `ensureDolaPreviewOpen()`。
  * **預期結果**：程式偵測到 `existingCopyBtn` 存在，**嚴禁執行**最後一張 `[data-testid="flow-product-card"]` 的點擊動作；直接彈出 `⏳ 正在等待 Dola 報告內容水合完成...` 並進入 `S4` 輪詢等待當前切換檔案水合完成。
  * **代碼 AST 語意錨點推演**：`ensureDolaPreviewOpen` 函式內緊鄰 `const existingCopyBtn = document.querySelector('aside button[data-testid="super-task-code-copy-button"]')` 與 `if (!existingCopyBtn)` 分支處。

* **TC-NEW-04：`extractDolaCm6ViaBridge` 可視性過濾與無損全文直取驗證**
  * **測試情境**：頁面同時存在隱藏／過渡中的舊 `.cm-editor` 節點與目前顯示中的右側 `.cm-editor` 節點。
  * **操作步驟**：檢視注入 Page-World 腳本對 `.cm-content` 的篩選條件，並輸入含 470 行以上（超過可視區虛擬滾動長度）之 Markdown 報告。
  * **預期結果**：橋接腳本強制排除 `rect.left <= window.innerWidth * 0.35`、`rect.width <= 100`、`rect.height <= 50` 或 `getComputedStyle` 為 `display: none` / `visibility: hidden` / `opacity: 0` 之節點；精準命中可視右側編輯器 `view.state.doc.toString()` 並透過 `CustomEvent` 傳回 100% 完整全文，用畢即時移除 `<script>` 節點。
  * **代碼 AST 語意錨點推演**：`extractDolaCm6ViaBridge` 函式內緊鄰 `const cs = window.getComputedStyle(cm)` 與 `view.state.doc.toString()` 處。

* **TC-NEW-05：`handleDolaPreviewAction` 三級提取降級鏈與剪貼簿前後差量驗真驗證**
  * **測試情境**：分別測試綠鍵命中軌 1（Bridge 成功）、軌 2（Bridge 失敗，DOM `.cm-line` 聚合成功）與軌 3（Bridge 與 DOM 皆空，剪貼簿預先存在舊字串 `"OLD_CLIP_GUARD"` 且原生按鈕寫入遭拒絕或無變化）。
  * **操作步驟**：
    1. 軌 1 正常回傳非空字串：檢驗寫入函式與 Toast 文案。
    2. 模擬軌 1 回傳 `null`、右側存在 `.cm-line`：檢驗是否透過 `copyToClipboard` 寫入 `\n` 接合文本並顯示 `(DOM 降級，共 N 字)`。
    3. 模擬軌 1 與軌 2 皆返回空值，剪貼簿預置 `"OLD_CLIP_GUARD"`：點擊 `nativeCopyBtn` 後剪貼簿仍為 `"OLD_CLIP_GUARD"`（或 `readText` 拋出拒絕例外），檢驗最終 Toast 與返回值。
  * **預期結果**：軌 1 與軌 2 皆以特權 `copyToClipboard` 成功寫入並顯示對應正確字數；軌 3 條件 `canReadBefore && canReadAfter && afterClip !== beforeClip` 為假，**嚴禁彈出任何成功 Toast**，改彈出 `4000ms` 警告 Toast：`⚠️ 未能提取報告內容且無法驗證原生剪貼簿寫入，請確認載入完成後手動點擊右側複製鈕！`。
  * **代碼 AST 語意錨點推演**：`handleDolaPreviewAction` 函式內緊鄰 `const domText = getDolaDomFallbackText()` 與 `if (canReadBefore && canReadAfter && typeof afterClip === 'string' && afterClip.trim().length > 0 && afterClip !== beforeClip)` 處。

* **TC-NEW-06：`F4` 跨站採集 Dola 分支三級驗證與換行存活性驗證 (Newline Vitality Verification)**
  * **測試情境**：於 Dola 按下 `F4`（`siteActions.dola === 'PREVIEW'`），輸入多段落真實報告樣本（包含多級標題、Markdown 表格 `|` 與獨立程式碼區塊，總換行數為已知值 `L`）。
  * **操作步驟**：
    1. 驗證 `extractSiteTextByAction` 內 `adapter.id === 'dola'` 依序走完 `ensureDolaPreviewOpen()` ➔ 軌 1 Bridge ➔ 軌 2 `getDolaDomFallbackText()` ➔ 軌 3 差量驗真 (`afterClip !== beforeClip`)。
    2. 輸入多行樣本經過 `getDolaDomFallbackText()` 與 `extractSiteTextByAction` 拼接前後綴 (`'9th'` 與 `'\n\n'`) 後，統計輸出字串 `\n` 換行符總數。
    3. 驗證軌 3 差量失敗或無卡片逾時是否嚴格返回 `null` 阻斷 `QA_QUEUE_KEY` 入庫。
  * **預期結果**：正常路徑下輸出完整保留原始 `\n` 換行總數與段落結構（換行符總數落入預期區間 `[L, L+4]`，絕無全文壓扁單行）；軌 3 未通過差量驗真時回傳 `null` 並彈出 `4000ms` 紅警，不將舊剪貼簿內容寫入 `QA_QUEUE_KEY`。
  * **代碼 AST 語意錨點推演**：`extractSiteTextByAction` 函式內緊鄰 `else if (adapter.id === 'dola')`、`getDolaDomFallbackText` 函式內 `lines.map(ln => ln.textContent || '').join('\n')` 與 `handleCaptureAction` 內雙重提示防重複守衛 `!(siteId === 'dola' && (action === 'PREVIEW' || action === 'PREVIEW_CLEAN'))` 處。

---

#### 🔄 維度二：關鍵防禦機制實體存活審查 (AST Defense Invariant Audit) (TC-REG-xx)

* **TC-REG-01：清洗管線正則單行邊界與換行存活性驗證**
  * **測試情境**：驗證 `DEFAULT_CONFIG.noiseSettings.customNoiseRegexes` 與 `sanitizeMarkdownArtifacts` 在過濾各平台雜訊時不會誤吞全文換行。
  * **操作步驟**：輸入包含 20 行多段落與尖峰時段提示文字之 Markdown 文本至 `sanitizeMarkdownArtifacts`，檢查輸出換行符保留數及 `sanitizeConfig` 內 `badRegexPattern` 自癒門禁。
  * **預期結果**：全數預設正則皆具非空字面錨點且採用 `[^\n]*\n?` 單行鎖定，無 `.*?` 與 `s` 旗標共構；過濾雜訊行後其餘段落 `\n` 換行 100% 存活，絕不壓扁單行。
  * **代碼 AST 語意錨點推演**：`DEFAULT_CONFIG.noiseSettings`、`sanitizeConfig` 內 `badRegexPattern` 與 `sanitizeMarkdownArtifacts` 處。

* **TC-REG-02：既有 11 站點與 5 站雙軌分裂陣容無迴歸審查**
  * **測試情境**：確認新增 Dola 後，既有 11 站適配器、雙軌提取及 UI 雙軌按鈕邏輯未受破壞。
  * **操作步驟**：逐一盤點 `Adapters`（ChatGPT、Claude、DeepSeek、Qwen、Kimi、Zhipu、AiStudio、Mistral、Perplexity、Zai、MiniMax、Dola）、`focusZaiRightmostTab`、`getZaiPreviewText`、`getQwenDeliverableText`、`getClaudeDeliverableText`、`getMiniMaxDeliverableText` 與 `createUIElement`。
  * **預期結果**：12 大站點 `isMatch` 互不碰撞；`createUIElement` 明確以 `isZai || isMiniMax || isClaude || isQwen || isDola` 分裂藍綠按鈕且綠鍵分流點擊事件 5 站完整對映；Z.AI 短文門檻（`> 0`）、Qwen Fiber 與 Agent 聚合、Claude 多檔 `[role="tablist"]` 預留皆完好存活。
  * **代碼 AST 語意錨點推演**：`Adapters` 字典物件、`getCurrentAdapter` 及 `createUIElement` 內緊鄰 `if (isZai || isMiniMax || isClaude || isQwen || isDola)` 處。

* **TC-REG-03：Trusted Types 零 `innerHTML` 與 Page-World 橋接腳本清潔防禦審查**
  * **測試情境**：驗證全腳本於嚴格 CSP / Trusted Types 環境下無安全違規，且橋接注入後不殘留垃圾節點。
  * **操作步驟**：全域檢索 `.innerHTML`、`outerHTML`、`insertAdjacentHTML`、`eval(`、`unsafeWindow`；追蹤 `extractDolaCm6ViaBridge` 執行與超時路徑。
  * **預期結果**：全檔 `.innerHTML` 出現次數為 `0`；橋接 `<script>` 採 `.textContent` 寫入並於派發後立即執行 `script.remove()`，超時或回應路徑亦補行移除清理。
  * **代碼 AST 語意錨點推演**：全檔 DOM 操作及 `extractDolaCm6ViaBridge` 內緊鄰 `script.textContent =` 與 `if (script.parentNode) script.remove()` 處。

* **TC-REG-04：雙層儲存本機座標隔離與雙熱鍵同鍵阻斷防禦審查**
  * **測試情境**：驗證雲端同步／匯入 JSON 不覆蓋本機座標與個人熱鍵，且採集／總結熱鍵設為相同鍵值時遭到阻斷。
  * **操作步驟**：追蹤 `syncFromJsonDoc`、`renderPaneCloud` 匯入分支、`applyLocalOnlyOverrides` 及 `renderPaneUI:validateAndSaveHotkeys`。
  * **預期結果**：`uiPosition`、`orbPosition`、`toastPosition`、`isCollapsed` 及 `sliceLayout`、`purplePosition`、`activeModuleId` 100% 隔離保全；個人熱鍵以 `typeof !== 'undefined'` 還原；`capVal.toUpperCase() === sumVal.toUpperCase()` 時邊框標紅、彈出錯誤 Toast 並拒絕儲存。
  * **代碼 AST 語意錨點推演**：`applyLocalOnlyOverrides`、`syncFromJsonDoc` 內 `preservedHotkeys` 區塊及 `renderPaneUI` 內 `validateAndSaveHotkeys` 處。

* **TC-REG-05：動態外觀樣式表級聯防呆 (CSS Specificity Guard) 與排版檢查**
  * **測試情境**：驗證使用者在介面設定中動態變更 Toast 背景色與字級（含 18px 預設值及上下調整）時能即時覆寫顯示，不被全域樣式鎖死。
  * **操作步驟**：檢查 `injectStyles` 內 `.ai-copy-toast-node` CSS 規則對 `background` 與 `font-size` 的權重宣告；檢查 `showToast` 與 `toggleToastPositioningMode` 之行內樣式賦值方式；檢查 12 站點標籤列在 `renderPanePrefix` / `renderPaneSuffix` 之折行設定。
  * **預期結果**：`.ai-copy-toast-node` 對 `background` 與 `font-size` 均**未使用** `!important`；`showToast` 透過 `toast.style.setProperty('background', ..., 'important')` 與 `toast.style.fontSize` 保持最高權威；站點頁籤採用 `flex-wrap: wrap` 與 `min-width: 68px` 自適應 12 站折行不截斷。
  * **代碼 AST 語意錨點推演**：`injectStyles` 內 `.ai-copy-toast-node`、`showToast` 內 `toast.style.setProperty` 及 `renderPanePrefix` / `renderPaneSuffix` 內 `tabsRow.style.cssText` 處。

* **TC-REG-06 (`QP-Track1-DualLayer-Rescue`)：Userscript 災難脫困雙層儲存可行性與 Context 邊界審查**
  * **測試情境**：驗證在擴充套件沙盒 Context（`GM_*` 可用）與頁面預設 Context（`GM_*` 為 `undefined` 降級 `localStorage`）雙環境下，儲存與清空機制均能穩定運行不崩潰。
  * **操作步驟**：審查 `Storage.get`、`Storage.set`、`getQaQueue`、`setQaQueue` 內對 `typeof GM_getValue !== 'undefined'` 與 `typeof GM_setValue !== 'undefined'` 的判斷及 `localStorage` 降級路徑；對應手冊救援語句檢驗雙環境執行結果。
  * **預期結果**：`GM_*` 存在時優先讀寫擴充套件沙盒儲存區；於 `localStorage` 降級路徑讀寫與異常 `catch` Toast 報警閉環完整，無未捕獲 `ReferenceError`。
  * **代碼 AST 語意錨點推演**：`Storage` 物件及 `getQaQueue` / `setQaQueue` 函式內緊鄰 `typeof GM_getValue !== 'undefined'` 與 `localStorage` 降級分支處。

---

#### ⚠️ 維度三：架構風險與極端情境識別 (TC-RISK-xx)

* **TC-RISK-01：`handleDolaPreviewAction` 連點互斥鎖異常路徑釋放驗證**
  * **測試情境**：使用者在 Dola 首次冷啟轉圈 `1.3s` 期間連續快速點擊綠鍵多次，或提取過程拋出未預期例外。
  * **操作步驟**：追蹤 `isDolaPreviewRunning` 旗標於 `handleDolaPreviewAction` 入口守衛與所有提早 `return` 分支之狀態變化。
  * **預期結果**：執行期間第二次點擊立即被 `if (isDolaPreviewRunning) return;` 攔截；函式全體邏輯完整包覆於 `try { ... } finally { isDolaPreviewRunning = false; }`，任何成功、失敗或異常跳出均保證釋放互斥鎖，不會永久鎖死綠鍵。
  * **代碼 AST 語意錨點推演**：`handleDolaPreviewAction` 函式內緊鄰 `if (isDolaPreviewRunning) return;` 與 `finally { isDolaPreviewRunning = false; }` 處。

* **TC-RISK-02：換檔載入與抽屜關閉後 `existingCopyBtn` 隱藏殘留競態推演**
  * **測試情境**：若 Dola 前端框架於關閉抽屜後採 `display: none` 隱藏 `aside` 而非卸載 DOM，則 `document.querySelector('aside button[data-testid="super-task-code-copy-button"]')` 可能檢索到不可見的殘留按鈕。
  * **操作步驟**：靜態推演當 `existingCopyBtn` 存在於 DOM 但處於隱藏狀態時，`ensureDolaPreviewOpen` 是否會誤判為「換檔載入空窗期」而跳過點擊交付卡片，並耗滿 `10000ms` 後才回傳 `false`。
  * **預期結果**：此風險屬頁面 DOM 框架渲染機制依賴，須透過 `MV-04` 於 Dola 實機手動關閉抽屜後再按綠鍵／`F4` 實測驗證 `existingCopyBtn` 是否真實卸載或隱藏（若實機發現為 `display: none` 殘留，須升格 3.3 缺陷加固 `isDolaElementVisible(existingCopyBtn)` 過濾）。
  * **代碼 AST 語意錨點推演**：`ensureDolaPreviewOpen` 函式內緊鄰 `const existingCopyBtn = document.querySelector('aside button[data-testid="super-task-code-copy-button"]')` 處。

* **TC-RISK-03：`extractDolaCm6ViaBridge` 超時競爭與多輪詢呼叫 `<script>` 清潔推演**
  * **測試情境**：`ensureDolaPreviewOpen` 的 `10000ms` 輪詢每 `200ms` 呼叫一次 `extractDolaCm6ViaBridge()`（最多可達 50 次），且若頁面阻斷或無回應時會觸發 `1500ms` 超時。
  * **操作步驟**：追蹤 `extractDolaCm6ViaBridge` 內 `settled` 布林鎖、`timer` 清理、`window.removeEventListener` 與 `scriptId` 唯一性。
  * **預期結果**：每次呼叫產生唯一 `requestId` 與 `scriptId` 不互相干擾；因 Page-World 事件監聽器於同一事件迴圈內同步執行並回傳 `__DOLA_CM6_EXTRACT_RESPONSE__`，正常耗時 `< 2ms` 並立即執行 `clearTimeout(timer)` 與 `removeEventListener`；即便超時亦由 `settled` 防止雙重 `resolve` 並清潔回收監聽器與節點。
  * **代碼 AST 語意錨點推演**：`extractDolaCm6ViaBridge` 函式內緊鄰 `let settled = false`、`clearTimeout(timer)` 與 `window.removeEventListener('__DOLA_CM6_EXTRACT_RESPONSE__', onResponse)` 處。

* **TC-RISK-04：`F4` 採集滿額滾動總結 (`targetCount = 6`) 與 Dola 紅警不重複覆蓋驗證**
  * **測試情境**：Dola 於 `F4` (`PREVIEW`) 無卡片／逾時失敗時，`extractSiteTextByAction` 已顯示 `4000ms` 紅警並返回 `null`，驗證上層 `handleCaptureAction` 不得以普通 `⚠️ Dola 提取內容為空！` 覆蓋沖刷該紅警。
  * **操作步驟**：追蹤 `handleCaptureAction` 對 `!extractedText` 分支之條件判斷，以及滿額達標後排序與 `keepQueueOnAutoSummary` 雙分流。
  * **預期結果**：`handleCaptureAction` 內以 `if (!(siteId === 'dola' && (action === 'PREVIEW' || action === 'PREVIEW_CLEAN')))` 明確保護 Dola `4000ms` 紅警不被沖刷；佇列滿額時依 `siteTabOrder`（含 `dola`）排序並以 `\n\n===\n\n` 合併輸出。
  * **代碼 AST 語意錨點推演**：`handleCaptureAction` 函式內緊鄰 `if (!(siteId === 'dola' && (action === 'PREVIEW' || action === 'PREVIEW_CLEAN')))` 處。

---

#### 🏛️ 維度四：靜態資料庫殘缺自癒推演 (Static Mock Data-Flow Trace) (TC-DEBT-xx)

* **TC-DEBT-01：舊版 `v4.3.5` 組態升級載入 `v4.3.7` 之深層自癒推演**
  * **測試情境**：輸入一份缺少 `'dola'`、`exportScope`、殘留幽靈欄位 `toastSettings.anchor` 且 `siteActions` 僅含 11 站之 `v4.3.5` 舊版組態至 `sanitizeConfig`。
  * **操作步驟**：逐行推演 `sanitizeConfig(legacyData)` 對 `siteTabOrder`、`toastSettings`、`qaQueueSettings.siteActions`、`profiles.*.prefixes` 與 `profiles.*.suffixes` 的補齊與清洗。
  * **預期結果**：`siteTabOrder` 自動追加 `'dola'` 至 12 站；`delete ts.anchor` 物理清除幽靈欄位；`siteActions.dola` 自動補齊為 `'PREVIEW'`；`profile_1.prefixes.dola` 補齊為 `'9th'`，`profile_2`/`profile_3` 補齊為 `''`；全部 Profile 的 `suffixes.dola` 補齊為 `'\n\n'`；0 拋出 `TypeError`。
  * **代碼 AST 語意錨點推演**：`sanitizeConfig` 函式內緊鄰 `defaultSites`、`delete ts.anchor`、`qaQueueSettings` 與 `profiles` 遍歷補齊處。

* **TC-DEBT-02：全新安裝零本地儲存冷啟動推演**
  * **測試情境**：瀏覽器從未安裝過本腳本，`GM_getValue` 與 `localStorage` 均返回 `null`。
  * **操作步驟**：推演 `Storage.get()`、`getQaQueue()`、`mountUI()` 與 `updateGearIndicator()` 之執行鏈。
  * **預期結果**：`Storage.get()` 回傳 `DEFAULT_CONFIG` 深拷貝（12 站點完整就緒）；`getQaQueue()` 回傳 `{ lastUpdated, items: {} }`；UI 以展開態預設座標掛載並正確呈現 12 站與 Dola 雙軌藍綠按鈕。
  * **代碼 AST 語意錨點推演**：`Storage.get`、`getQaQueue` 與 `mountUI` 處。

* **TC-DEBT-03：變數讀寫活性雙向核驗（確認無 Write-Only 殭屍變數）**
  * **測試情境**：核驗全腳本特別是 `v4.3.7` 新增與改動變數之讀取與寫入成對性。
  * **操作步驟**：盤點 `isDolaPreviewRunning`、`existingCopyBtn`、`lastObservedText`、`stableRounds`、`settled`、`beforeClip`、`canReadBefore`、`afterClip`、`canReadAfter` 及既有模組變數之寫入點與讀取點。
  * **預期結果**：全部變數均同時具備寫入賦值與實質邏輯讀取消費（`lastObservedText` 與 `stableRounds` 參與 2 輪煞車與逾時兜底判定；`beforeClip` / `afterClip` / `canReadBefore` / `canReadAfter` 參與差量驗真分支），不存在 Write-Only 殭屍變數。
  * **代碼 AST 語意錨點推演**：`ensureDolaPreviewOpen`、`extractDolaCm6ViaBridge`、`handleDolaPreviewAction` 及 `extractSiteTextByAction` 處。

---

### 3. 驗收報告格式要求 (Mandatory Output Schema)

#### 3.1 測試環境與涵蓋範圍總覽
*(QA 回報時須確認四項定錨：目標版本號 `4.3.7`、目標語系 `JavaScript`、By-Design 豁免清單、Profile `Profile-WebScript`)*

#### 3.2 四大維度逐項檢驗表格
*(QA 須對上述 `TC-NEW-01`~`06`、`TC-REG-01`~`06`、`TC-RISK-01`~`04`、`TC-DEBT-01`~`03` 全數 19 項靜態項目逐項給出四態終審標籤：`[PASS]` ｜ `[PASS (By-Design)]` ｜ `[PASS (Retired)]` ｜ `[FAIL]`，或於爭議／補證處標註 `[🟡 未決待處置]`)*

#### 3.2.1 🕹️ 人類實機操作核對專區 (Manual Live Verification Area)
| 實機項目編號 | 驗證操作目標 | 實體代碼對應邏輯錨點 | 實機回填要求 | 當前專區狀態 |
| :--- | :--- | :--- | :--- | :--- |
| **MV-01** | Dola 首次冷啟一次點擊綠鍵成功開門與提取 | `ensureDolaPreviewOpen` 內 `stableRounds >= 2` 與 `handleDolaPreviewAction` 軌 1 | 關閉右側抽屜後刷新頁面，點擊一次綠鍵，回填 Toast 文案、字數及實際貼回純文字編輯器之完整度 | 待回填 |
| **MV-02** | Dola 已開抽屜切換檔案後點擊綠鍵與按 `F4`（含換檔載入中與換檔完成後） | `ensureDolaPreviewOpen` 內 `existingCopyBtn` 檢查與 `extractDolaCm6ViaBridge` 可視性過濾 | 開啟檔案 A 後切換至檔案 B，分別在剛切換及完成載入後點擊綠鍵與按 `F4`，確認取得檔案 B 最新內容且無假性成功 | 待回填 |
| **MV-03** | Dola 萬字長文（>470 行 Markdown）換行存活性與零行號驗證 | `extractDolaCm6ViaBridge` 內 `view.state.doc.toString()` | 於長文交付物執行綠鍵與 `F4`（+ `F7` 匯出），貼回 Notepad++ 驗證總行數 100% 保留且無 `.cm-gutters` 行號污染 | 待回填 |
| **MV-04** | Dola 手動關閉抽屜後再按綠鍵／`F4`（驗證 `existingCopyBtn` 關閉後是否卸載或隱藏殘留） | `ensureDolaPreviewOpen` 內 `existingCopyBtn` 與 `!existingCopyBtn` 分支 | 先打開抽屜再手動按 `✕` 關閉抽屜，接著按綠鍵／`F4`，驗證是否正常自動重新點開最後一張卡片而非卡滿 `10000ms` 逾時 | 待回填 |
| **MV-05** | 動態外觀覆寫權重與雙層 Context 脫困實測 | `showToast` 行內 `setProperty` 與 `Storage` / `getQaQueue` 雙層降級 | 於管理器更改 Toast 背景色與字級驗證即時生效；分別於擴充套件沙盒 Context 與頁面預設 Context 執行救援測試驗證無異常 | 待回填 |
| **MV-06** | 既有雙軌站點（Z.AI / Qwen / Claude / MiniMax）與 AI Studio 切片無迴歸實測 | `createUIElement` 5 站雙軌與 `handleSliceCopyAction` | 抽測 Z.AI / Qwen / Claude 綠鍵與 AI Studio 3 模組切片複製正常運作 | 待回填 |

#### 3.3 🚨 發現之缺陷與異常清單 (Defects & Observations)
*(凡 `[FAIL]` 或 `MV-xx` 實機異常升格者，須附帶 4 要素：具體語意錨點、最小復現步驟、實際 vs 預期、置信度標記)*

#### 3.3.1 🧬 清單外白箱代碼缺陷 (Off-List Static Vulnerabilities)
*(承接 Phase 0.1 至 0.5 獨立排查結果回報；若無新風險請明確宣告「Phase 0.1~0.5 獨立排查通過，無清單外白箱缺陷」)*

#### 3.4 最終 PASS / FAIL 簽核結論與發布建議
*(嚴格依 QP-13🚀 6-A / 6-B 分階段簽核執行：若 3.2 表格全量靜態 TC 皆完成四態閉環且無未決 🟡 與未解決 `[FAIL]`，即刻簽發【6-A 技術手冊封存核准】解除 ENG 交付責任，同時將 `MV-01 ~ MV-06` 轉入【6-B 維運與動態追蹤待辦】；若存在未決 🟡 或 `[FAIL]`，則強制退回雙門禁 Fallback 處置)*

---

*(【肆、 跨輪次任務切換解除鎖定協定】已常駐待機：待 QA 回傳驗收報告並完成簽核，且由您貼入《v4.3.7 技術交接檔》後，將即刻啟動交接檔結構、AST 計數閉環與安全港審核。)*