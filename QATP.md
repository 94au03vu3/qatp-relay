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

> 🔒 **QP-07🚀 / QP-14🚀 表頭規格預設值顯式定錨**：  
> **1. 目標版本號**：`2.2.8.1` ｜ **2. 目標語系**：`繁體中文 (zh-TW)` ｜ **3. By-Design 豁免清單**：`見下方第 1 小節清單 (第 1~11 項)` ｜ **4. Profile**：`Profile-WebScript`

> 🔒 **QP-02🚀 QATP 預判標籤總則與安全港閉環（引用前綴 v1.9.5-final【邊界 3】）**：  
> ① PM 於本 QATP 預判 `[FAIL]`（阻斷簽核）之允許集合，**嚴格限縮於前綴邊界 3 之三類：P0 工安級、P1 架構安全級、法定契約項（功能虛報、數據造假、版本號未宣告/未遞增）**。  
> ② **🛡️ 嚴格落實非失真安全港**：  
>    - 輔助性讓步延遲（如網頁導航、爬蟲 Chunk 間隔、鎖競爭 `50ms` 複驗之 `sleep`）未列入主矩陣者（**惟代碼本體根本欠缺必要讓步導致死循環/CPU 飆高者，不適用安全港，恒屬 P0 工安阻斷**）；  
>    - 反向驗證清單中標記 `[N/A]` 且附帶合理豁免/無涉自述者（**惟該指標若為 Zero-Meltdown、救援入口存活、資料完整性等不可豁免門禁之最後驗證依據，不得入港，應列 🟡 提請補證**）；  
>    - 參數名稱非實質縮寫（`colorId` vs `colorInputId`）或排版微瑕；  
>    👉 以上項目**嚴禁預判為 `[FAIL]`**，一律列為 P3 工單衛生觀察項。  
> ③ **歧義從屬**：本條為前綴引用對齊，文義歧義時一律以前綴原文為準。

---

### 0. 🧬 【強制優先】Phase 0：獨立白箱代碼靜態風險排查 (Static Code Audit)

QA 必須在展開 TC 表格前，獨立完成以下五大底層排查。凡發現風險，附 4 要素記錄於【3.3.1】：
* **0.1 【外部請求、輸入過濾與 CSV 輸出轉義排查】**：核查 `fetchWithRetry`、`applyDiffMerge`、`applyDiffOverwrite`、`handleConfirmImportWizard`、`exportDashboardCSV` 與 `parseSafeMarkdown` 是否存在 URL 拼接污染、未轉義 HTML 注入或 CSV 公式字元外洩。
* **0.2 【字串與正則邊界吞噬排查】**：核查全庫所有正則字面量（特別是 `parseSafeMarkdown` 與 `sanitizeConfig` 內使用之 Pattern）是否誤用無邊界 `\s*`、`dotAll` (`s`) 旗標配合 `.*?` 或空交替分支導致跨行吞噬。
* **0.3 【非同步競態、逾時看門狗與資源清理排查】**：核查 `fetchWithRetry` 內 `AbortController`、定時器 `clearTimeout`、`Promise.race` 與 `textPromise.catch(() => {})` 是否完整閉環；核查 `runAllBackgroundQuoteUpdate` 跨分頁鎖取得、續命與 `finally` 釋放是否無狀態洩漏；核查 `URL.revokeObjectURL` 與微氣泡定時移除。
* **0.4 🚨 【全域頂層範圍語法崩潰與入口盲區排查 (Zero-Meltdown Audit)】**：從清單外獨立複查載入前 50ms 頂層執行路徑、`// @version` 宣告、`try-catch` 隔離及 `GM_registerMenuCommand` 存活能力；遵守 QP-08🚀 舉證責任，JS 正則字面量 `\n` 屬合法轉義序列，嚴禁誤判。
* **0.5 🛡️ 【災難救援與脫困指令執行環境能力邊界排查 (Runtime Context Feasibility)】**：檢查 `bootstrap()` 讀取 `window.localStorage.getItem('ws_emergency_reset_v200')` 後先行備份 `DB_KEY` 至 `DB_BACKUP_KEY` 並寫入合法預設結構與清除 `WS_UPDATE_LOCK_KEY` 之跨 Context 機制，確認於 `top` Context 與 Tampermonkey 沙盒 Context 雙層皆具備可執行性，且 `getExCache()` / `loadViewState()` 對異常 `null` 不崩潰。

---

### 1. 🛡️ 【強制】架構妥協與驗收豁免須知 (By-Design Exceptions)

> 🛑 **QP-04🚀 不可豁免鐵律與合法對稱面（對齊前綴【邊界 1】）**：  
> ① 載入崩潰（Zero-Meltdown 違規）於任何環境恒不得列為 By-Design 豁免，救援入口存活為無條件底線。  
> ② 目標情境之資料實質損壞（靜默丟失、輸出污染）恒為 P0 缺陷。  
> ③ **合法對稱面**：非目標語系或未命中篩選條件（如無效代碼 `/^[A-Z0-9]+$/` 過濾、非目標股利表格列或 `UPCOMING` 排除當日/已除息標的）之預期性過濾空結果，經本清單載明者屬預期行為；非目標環境下之技術差異一律視為 By-Design。兩面並陳，禁止單面引用。  
> ④ 以下每一條目均經「不可豁免鐵律自查：無衝突」。

1. **UPCOMING 未除息嚴格過濾邊界**：`stock.exDate === ''` 或 `diffDays <= 0`（含今日除息與已除息）嚴格排除於 `UPCOMING` 篩選外。**不可豁免鐵律自查：無衝突**。
2. **CMoney 端點原樣透傳禁令**：`https://www.cmoney.tw/forum/stock/${code}` 與 `?s=dividend` 嚴格原樣發起，禁止任何額外前綴拼接。**不可豁免鐵律自查：無衝突**。
3. **輸入框焦點期間熱鍵屏蔽**：游標位於 `<input>`、`<textarea>`、`<select>` 或 `isContentEditable` 區域時屏蔽全域熱鍵。**不可豁免鐵律自查：無衝突**。
4. **單欄排序不持久化**：表頭點擊排序僅存於記憶體快照，切換分組或重載恢復原序。**不可豁免鐵律自查：無衝突**。
5. **Win 鍵 (`#`) 攔截**：熱鍵輸入框即時剔除 `#` 並顯示提示。**不可豁免鐵律自查：無衝突**。
6. **Markdown 表格無跨行跨列合併**：不支援 `colspan` / `rowspan`。**不可豁免鐵律自查：無衝突**。
7. **搜尋或視覺排序期間凍結順序調整**：禁用順序調整按鈕並於事件層雙重攔截。**不可豁免鐵律自查：無衝突**。
8. **批量反選 DOM 作用域限制**：僅針對可視列 `#ws-table-body tr[data-code]` 取反。**不可豁免鐵律自查：無衝突**。
9. **不實作非核心過度防禦**：不針對人工破壞之非合法 JSON 結構進行極限語法修復。**不可豁免鐵律自查：無衝突**。
10. **目標價未失焦暫不落盤**：`input` 僅更新當列燈號，`change` 始寫盤。**不可豁免鐵律自查：無衝突**。
11. **緊急重置備份鍵獨立排除於全庫備份外**：`ws_sniper_database_backup_v200` 僅供救援瞬間本地留存重置前快照，不納入全庫 JSON 匯出結構。**不可豁免鐵律自查：無衝突**。

---

### 2. 四大維度測試案例清單 (Test Cases)

🛑 **QP-01🚀 代碼位置語意錨點強制禁令**：所有 TC 之代碼位置定位一律使用語意錨點，嚴禁出現硬行號。

#### 🌟 維度一：新功能驗收 (TC-NEW-xx)

* **TC-NEW-01：標題列條件快選常駐與事件委派連動展開**
  * **測試情境**：驗證 0 檔勾選狀態下，使用者可直接從主面板標題列觸發四種條件快選。
  * **操作步驟**：1. 開啟戰情室主面板，確認目前勾選數為 `0` 且 `#ws-batch-bar` 帶有 `.ws-hidden`。2. 檢視 `.ws-panel-header` 內 `.ws-title-wrap` 是否存在 `#ws-title-quick-select` 及 4 顆 `.ws-title-quick-btn`（`data-condition` 分別為 `TODAY`、`NEAR`、`PASSED`、`BUY`），且 ID 不與 `#ws-batch-select-*` 重複。3. 分別點擊有命中標的及無命中標的之條件快選按鈕。
  * **預期結果**：命中數量 `> 0` 時，對應可視列 Checkbox 被勾選且 `#ws-batch-bar` 自動移除 `.ws-hidden` 展開工具列；命中為 `0` 時，所有可視列取消勾選、`#ws-batch-bar` 保持隱藏並顯示 `⚠️ 當前視角無符合【...】的標的` 提示。
  * **AST 語意錨點推演**：`initUI` 內 緊鄰 `id="ws-title-quick-select"` HTML 模板與 `document.getElementById('ws-title-quick-select')?.addEventListener('click'` 委派呼叫 `handleBatchSelectByCondition(condition)`；`handleBatchSelectByCondition` 內遍歷 `#ws-table-body tr[data-code]` 並調用 `updateBatchBarState()`。

* **TC-NEW-02：標題列與批量列智慧互斥顯隱與單一分隔線防衛**
  * **測試情境**：驗證 `showTitleQuickSelect` 開關切換時，標題列快選與批量列快選群組互斥顯隱，且批量列無多餘 `| |` 雙分隔線。
  * **操作步驟**：1. `showTitleQuickSelect = true` 狀態下勾選 1 檔標的展開 `#ws-batch-bar`，檢查 `#ws-title-quick-select` 與 `#ws-batch-quick-select-group` 顯隱與分隔線數量。2. 切換為 `false` 後再次檢視。
  * **預期結果**：`true` 時 `#ws-title-quick-select` 顯示、`#ws-batch-quick-select-group`（含左側第一個 `.ws-batch-divider`）具 `.ws-hidden`，`反選` 與 `套用分組` 下拉之間僅保留唯一一條 `|`；`false` 時 `#ws-title-quick-select` 隱藏、`#ws-batch-quick-select-group` 顯示並完整呈現 4 顆按鈕與前後各一條 `|`。
  * **AST 語意錨點推演**：`applyTitleQuickSelectVisibility` 函式內對 `ws-title-quick-select` 與 `ws-batch-quick-select-group` 反向切換 `.ws-hidden`；`initUI` 內 緊鄰 `id="ws-batch-quick-select-group"` DOM 結構包裹第一條 `.ws-batch-divider` 與 4 顆 `#ws-batch-select-*` 按鈕。

* **TC-NEW-03：設定 Tab 2 開關即時同步與全庫 JSON 備份持久化**
  * **測試情境**：驗證設定面板 Tab 2 之開關控制項免重整即時生效與跨匯入/重載持久化。
  * **操作步驟**：1. 開啟 `⚙️ 設定` ➔ `⚙️ 系統與同步`（`#ws-sec-sync`），核對 `#ws-show-title-quick-select-check` 狀態。2. 取消勾選並觀察主面板標題列與批量列即時變化。3. 匯出全庫 JSON 確認包含 `"showTitleQuickSelect": false`，重置或修改為 `true` 後再匯入該 JSON 備份。
  * **預期結果**：切換核取方塊免重整頁面即時同步標題列與批量列顯隱並觸發 Toast 提示；`syncSettingsUIWithDB()` 正確反映設定值；`importFullDatabaseJSON()` 還原後自動調用 `applyTitleQuickSelectVisibility()` 同步畫面。
  * **AST 語意錨點推演**：`syncSettingsUIWithDB` 內 緊鄰 `ws-show-title-quick-select-check` 處；`initUI` 設定沙盒內 緊鄰 `showTitleQuickSelectCheck?.addEventListener('change'` 處；`importFullDatabaseJSON` 內 緊鄰 `applyTitleQuickSelectVisibility(updatedDb.showTitleQuickSelect !== false)` 處。

* **TC-NEW-04：三檔字級、流式換行排版與動態樣式級聯防呆 (Track 1 CSS Specificity Guard)**
  * **測試情境**：驗證在最小/預設/最大三檔字級與不同 DPI 下流式換行正常，且動態設定不被 CSS `!important` 鎖死。
  * **操作步驟**：1. 靜態檢查 `GM_addStyle` 中 `.ws-title-wrap`、`#ws-title-quick-select`、`#ws-batch-quick-select-group` 之 `display`、`flex-wrap` 與 `font-size` 規則。2. 依序將基準字級調整為 `11px`、`13px`、`20px`（以及調整筆記字級與殖利率色票），觀察畫面即時變化。
  * **預期結果**：三檔字級下標題列與快選按鈕皆順暢換行，無文字截斷、重疊或不可見；未使用 `display: contents`；字級與色票變更免重整即時覆寫生效，未遭全域樣式 `!important` 壓制。
  * **AST 語意錨點推演**：`GM_addStyle` 內 緊鄰 `.ws-title-wrap`、`#ws-title-quick-select`、`#ws-batch-quick-select-group` 處均宣告 `flex-wrap: wrap;` 且無寫死像素寬高與字級 `!important`；`applyFontSizes` 與 `applyYieldTheme` 寫入 `:root` CSS 變數。

* **TC-NEW-05：`loadViewState()` 非法 `viewMode` 列舉驗證與自動回退**
  * **測試情境**：驗證 `VIEW_STATE_KEY` 內的 `viewMode` 遭到外部或舊版髒值污染時，能正確清洗回退。
  * **操作步驟**：模擬 `GM_getValue(VIEW_STATE_KEY)` 回傳 `{ group: 'ALL', status: 'ALL', viewMode: 'invalid_mode' }`，呼叫 `loadViewState()` 並檢查回傳值與持久化結果。
  * **預期結果**：`state.viewMode` 被重設為 `null` 並透過 `saveViewState` 寫回修正；隨後於 `initUI()` / `toggleDashboard()` 中由 `db.defaultViewMode` 正確接管視角；若原為合法 `'target'`、`'yield'` 或 `null` 則原樣保留且不額外觸發寫盤。
  * **AST 語意錨點推演**：`loadViewState` 內 緊鄰 `if (state.viewMode !== 'target' && state.viewMode !== 'yield')` 處。

* **TC-NEW-06：`bootstrap()` 緊急重置舊庫備份與互斥鎖清理**
  * **測試情境**：驗證透過 `localStorage` 緊急重置旗標復原時，會保留最後合法快照備份並解除殘留更新鎖。
  * **操作步驟**：模擬 `DB_KEY` 存有既有標的資料、`WS_UPDATE_LOCK_KEY` 存有殘留鎖物件、`localStorage` 設 `ws_emergency_reset_v200 = '1'`，執行 `bootstrap()`。
  * **預期結果**：先行將原 `DB_KEY` 物件寫入 `DB_BACKUP_KEY` (`ws_sniper_database_backup_v200`)；重置 `DB_KEY` 為 `DEFAULT_DB` 深拷貝、`EX_CACHE_KEY` 為 `{}`、`VIEW_STATE_KEY` 為預設結構、`WS_UPDATE_LOCK_KEY` 為 `null`；移除 `localStorage` 旗標並提示備份與重置完成。
  * **AST 語意錨點推演**：`bootstrap` 內 緊鄰 `GM_setValue(DB_BACKUP_KEY, prevDb)` 與 `GM_setValue(WS_UPDATE_LOCK_KEY, null)` 處。

* **TC-NEW-07：`runAllBackgroundQuoteUpdate()` 異常保護與 `tryRenewLock()` 分支文義對齊**
  * **測試情境**：驗證鎖寫入階段發生異常時 `isScraping` 必能釋放，且續命衝突之兩則中止提示文義精確。
  * **操作步驟**：1. 推演 `GM_setValue(WS_UPDATE_LOCK_KEY, ...)` 拋出異常或 50ms 複驗失敗路徑，檢查 `finally` 釋放行為。2. 分別模擬 `curLock.tabId !== CURRENT_TAB_ID` 且 `Date.now() - curLock.lockedAt < 60000` 與 `>= 60000` 兩種情境調用 `tryRenewLock()`。
  * **預期結果**：`finally` 保證恢復 `isScraping = false` 與按鈕狀態；未逾時被接管提示 `'⚠️ 更新鎖已由其他分頁有效接管，本次更新已中止'`，已逾時且持有者異動提示 `'⚠️ 更新鎖持有者已異動且已逾時，本次更新已中止'`。
  * **AST 語意錨點推演**：`runAllBackgroundQuoteUpdate` 內 緊鄰 `isScraping = true;` 後續包裹之 `try { GM_setValue(WS_UPDATE_LOCK_KEY` 與內部 `tryRenewLock` 兩處 `lockAbortReason` 賦值。

* **TC-NEW-08：`handleConfirmImportWizard()` 殘缺策略包空索引剔除**
  * **測試情境**：驗證策略包內群組名單列有某股票代碼，但該策略包之 `stocks` 字典缺乏該代碼明細時之處理。
  * **操作步驟**：輸入測試策略包 `{ _type: 'ws_custom_bundle_v1', customGroups: ['G1'], customGroupStocks: { 'G1': ['2330', '9999', 'BAD$'] }, stocks: { '2330': { code: '2330', name: '台積電' } } }`，執行精靈匯入確認。
  * **預期結果**：僅 `'2330'` 寫入 `db.customGroupStocks['G1']` 與 `mergedStockCodes`；`'9999'`（缺明細）與 `'BAD$'`（格式不合法）皆不寫入，並計入 `skippedInvalidCount = 2` 觸發警告 Toast。
  * **AST 語意錨點推演**：`handleConfirmImportWizard` 內 先建立 `normalizedIncomingStocks` 處與 `if (!/^[A-Z0-9]+$/.test(code) || !normalizedIncomingStocks[code])` 條件分支。

* **TC-NEW-09：`fetchWithRetry()` 15 秒逾時看門狗涵蓋 Body 文字讀取階段**
  * **測試情境**：驗證伺服器快速回傳 `200 OK` Header 後，若 Body stream 傳輸卡死超過 `15000ms` 時能否正確中止與重試。
  * **操作步驟**：白箱推演 `fetchPromise` 回傳 `{ ok: true, status: 200, text: () => new Promise(() => {}) }` 掛起情境，並比對 `429` 與 `!res.ok` 分支計時器清理。
  * **預期結果**：`res.status === 429` 與 `!res.ok` 皆於讀取 Body 前 `clearTimeout(timeoutId)`；`res.ok` 時保留同一 `timeoutId` 進行 `Promise.race([textPromise, timeoutPromise])`，逾時於 15s 觸發 `controller.abort()` 與 `WS_FETCH_TIMEOUT` 拒絕並進入指數退避重試，且 `textPromise.catch(() => {})` 防止未捕獲 Rejection；成功讀取則清除定時器並回傳 `{ ok: true, status, text }`。
  * **AST 語意錨點推演**：`fetchWithRetry` 內 緊鄰 `const textPromise = res.text();` 與 `Promise.race([textPromise, timeoutPromise])` 處。

* **TC-NEW-10：`exportDashboardCSV()` 殖利率欄位防公式注入與編碼格式驗證**
  * **測試情境**：驗證導出之 CSV 報表對所有字串及殖利率百分比欄位之安全性與 Windows Excel 相容性。
  * **操作步驟**：白箱檢查 `exportDashboardCSV` 中 `row` 陣列組裝、`sanitizeCsvCell` 定義、`csvContent` 組合與 Blob 類型。
  * **預期結果**：`cashYield` 與 `totalYield` 明確經 `sanitizeCsvCell(cashYield)`、`sanitizeCsvCell(totalYield)` 包裝；`sanitizeCsvCell` 對開頭 `/^[=+\-@\t\r]/` 補前綴 `'` 並轉義雙引號；報表前綴 `\uFEFF` UTF-8 BOM 且以 `\r\n` (CRLF) 拼接行尾。
  * **AST 語意錨點推演**：`exportDashboardCSV` 內 緊鄰 `sanitizeCsvCell(cashYield)` 與 `const csvContent = '\uFEFF' + csvRows.join('\r\n');` 處。

* **TC-NEW-11：Safe Markdown 2.0 換行存活性驗證與貨幣 `$` 保留**
  * **測試情境**：驗證多段落含標題、引言、決策表格（內含 `US$100` 貨幣金額及 `$P_{Base}$` 數學標記）、清單與 `$&` 字元之真實筆記，在編輯保存及預覽渲染後換行不被吞噬。
  * **操作步驟**：將含 6 段以上、混合換行、表格 `<br>`、`$P_{Base}$`、`US$100` 與 `$&` 的多行測試樣本輸入筆記並切換預覽與保存。
  * **預期結果**：保存進 `stock.note` 之 `\n` 換行總數 100% 原樣保留未遭 `.trim()` 截斷；預覽渲染輸出保留 `<br>`、`<div class="ws-md-h4">`、`<div class="ws-md-quote">`、`<div class="ws-md-table-wrap">` 段落層級（換行/區塊邊界數符合預期區間，絕不壓扁為單行），`US$100` 原樣保留，`$P_{Base}$` 剝離外層 `$` 且 `$&` 不觸發 Token 還原錯亂。
  * **AST 語意錨點推演**：`parseSafeMarkdown` 內 緊鄰 `tableNonce`、`formatTableCell` 正則與 `safe.split(token).join(tblHtml)` 處；`saveNoteZoomContent` 內直接賦值 `stock.note = textarea.value;` 處。

---

#### 🔄 維度二：關鍵防禦機制實體存活審查 (AST Defense Invariant Audit) (TC-REG-xx)

* **TC-REG-01：跨分頁互斥鎖與逐檔讀改寫防覆蓋**
  * **檢驗目標**：確認 `WS_UPDATE_LOCK_KEY` (`60000ms` TTL)、寫鎖後 `sleep(50)` 二次驗證、`tryRenewLock()` 與逐檔 `getDB()` ➔ `saveDB()` 完整保留。
  * **AST 語意錨點推演**：`runAllBackgroundQuoteUpdate` 內 緊鄰 `verifyLock = GM_getValue(WS_UPDATE_LOCK_KEY, null)`、`latestDb = getDB()` 與 `finally` 所有權判斷釋放處。

* **TC-REG-02：報價 DOM 失配禁歸零與負股利禁毒化快取**
  * **檢驗目標**：確認 `fetchSingleStockQuote()` 於缺 `.stockData__price` 或 `!(price > 0)` 時回傳 `null`；`fetchDividendDetails()` 對負值或無表格列不寫入 7 天快取，且 `await` 後重讀 `getExCache()` 寫入。
  * **AST 語意錨點推演**：`fetchSingleStockQuote` 內 緊鄰 `if (!(price > 0)) return null;` 處；`fetchDividendDetails` 內 緊鄰 `foundCash < 0 || foundStock < 0` 與 `const latestCache = getExCache();` 處。

* **TC-REG-03：Sleipnir 4.x 雙核相容防線存活**
  * **檢驗目標**：確認 `.ws-table th::before` 16px 天幕遮罩、`.ws-cell-exstatus` 不折行與 `90px` 欄寬、`AbortController` 特徵偵測、`bindTableInputEvents` `<select>` 移至 `change` 落盤，以及新群組容器未使用 `display: contents`。
  * **AST 語意錨點推演**：`GM_addStyle` 內 `.ws-table th::before` 與 `#ws-batch-quick-select-group` 規則處；`bindTableInputEvents` 內 `element.addEventListener('change'` 分支。

* **TC-REG-04：全入口代碼白名單與安全 DOM 列查詢**
  * **檢驗目標**：確認 `sanitizeConfig`、`applyDiffMerge`、`applyDiffOverwrite`、`handleConfirmImportWizard` 與手動批量新增均強制執行 `/^[A-Z0-9]+$/` 白名單過濾；`saveNoteZoomContent` 單筆列查詢使用 `findTableRowByCode(code)` 無模板字串選擇器拼接。
  * **AST 語意錨點推演**：`findTableRowByCode` 函式體及 `sanitizeConfig` 內 `!/^[A-Z0-9]+$/.test(code)` 守衛。

* **TC-REG-05：筆記 5 處關閉防呆去豁免與 SPA 全域單例事件防重入**
  * **檢驗目標**：確認點擊外部、`closeNoteZoom`、`toggleDashboard`、`openNoteZoomModal` 換檔與 `handleGlobalKeyDown` ESC 均僅檢查 `textarea.value !== originalNoteText`（無 `isNotePreviewMode` 豁免）；`handleRouteChanges()` 兼測 `panelMissing`，`initUI()` 受 `window.__ws_global_bound` 單例保護。
  * **AST 語意錨點推演**：`initUI` 內 `if (!window.__ws_global_bound)` 區塊及 `handleRouteChanges` 內 `panelMissing = !document.getElementById('ws-main-panel')` 處。

---

#### ⚠️ 維度三：架構風險與極端情境識別 (TC-RISK-xx)

* **TC-RISK-01：`sanitizeConfig` 清理提示與 `getDB()` 修復回寫無死循環風險**
  * **風險推演**：驗證 `getDB()` 在 `existingDb && meta.repaired` 寫回時直接調用 `GM_setValue(DB_KEY, sanitizedDb)` 而非 `saveDB()`，不會觸發遞迴；且 `hasShownSanitizeToast` 確保即使 `renderDashboardTable` 連續調用 `getDB()` 亦只顯示一次異常代碼清理彙總 Toast，且在 `document.body` 存在時才觸發。
  * **AST 語意錨點推演**：`sanitizeConfig` 末段 `if (removedCount > 0 && document.body && (!hasShownSanitizeToast || (meta && meta.forceNotify)))` 與 `getDB` 內 `if (existingDb && meta.repaired) { GM_setValue(DB_KEY, sanitizedDb); }` 處。

* **TC-RISK-02：`fetchWithRetry` 非同步中止與 `unhandledrejection` 抑制**
  * **風險推演**：確認當 `Promise.race([fetchPromise, timeoutPromise])` 或 `Promise.race([textPromise, timeoutPromise])` 因 15s 超時搶先 reject 時，被拋棄之底層 `fetchPromise` 與 `textPromise`（及預先掛載之 `timeoutPromise`）皆已掛載 `.catch(() => {})`，於 Console 不產生未捕獲 Promise 拒絕錯誤。
  * **AST 語意錨點推演**：`fetchWithRetry` 內 `fetchPromise.catch(() => {})`、`timeoutPromise.catch(() => {})` 與 `textPromise.catch(() => {})` 處。

* **TC-RISK-03：批量 DOM 更新 `rowMap` 單次索引與特殊代碼一致性**
  * **風險推演**：於 `handleBatchShiftTarget`、`handleBatchClearTarget`、`handleBatchClearNotes` 建立 `rowMap = new Map()` 後，比對 `tr.getAttribute('data-code')` 精準度與空表格情境下零報錯行為。
  * **AST 語意錨點推演**：`handleBatchShiftTarget`、`handleBatchClearTarget`、`handleBatchClearNotes` 起始處之 `const rowMap = new Map();` 掃描迴圈。

* **TC-RISK-04：`QP-Track1-DualLayer-Rescue` 雙環境災難救援可行性驗證**
  * **風險推演**：驗證於 DevTools 預設 `top` Context 寫入 `localStorage` 緊急重置旗標 `ws_emergency_reset_v200 = '1'` 重整頁面，與切換至 Tampermonkey 沙盒 Context 直接調用 `GM_setValue` 重置（寫入合法結構物件與清除鎖）兩條路徑之執行邊界與備份寫入一致性。
  * **AST 語意錨點推演**：`bootstrap` 最前端 `try { if (window.localStorage && window.localStorage.getItem('ws_emergency_reset_v200') === '1') { ... } } catch (e) {}` 處。

---

#### 🏛️ 維度四：靜態資料庫殘缺自癒推演 (Static Mock Data-Flow Trace) (TC-DEBT-xx)

* **TC-DEBT-01：舊版資料庫升級遷移平滑補全**
  * **推演輸入**：模擬 `v2.2.8`（無 `showTitleQuickSelect`）或 `v1.3.0` 舊版資料庫物件經 `getDB()` 載入。
  * **預期結果**：`sanitizeConfig` 補全 `showTitleQuickSelect: true`，設定 `meta.repaired = true` 並由 `getDB()` 單次寫回持久化；無 `TypeError` 發生，標題列快選預設正常顯示。
  * **AST 語意錨點推演**：`sanitizeConfig` 內 `if (db.showTitleQuickSelect == null)` 與 `getDB` 內遷移回寫邏輯。

* **TC-DEBT-02：變數讀寫活性雙向核驗 (No Write-Only Zombie State)**
  * **推演檢核**：逐一盤點全腳本模組級狀態變數（`isScraping`、`isEditMode`、`currentGroupFilter`、`currentStatusFilter`、`currentViewMode`、`currentSearchKeyword`、`currentSortColumn`、`currentSortOrder`、`activeEditingNoteCode`、`originalNoteText`、`isNotePreviewMode`、`currentDiffData`、`pendingImportBundle`、`cachedHotkeyObj`、`hasShownSanitizeToast`、`lastUrl`、`window.__ws_global_bound`），確認讀取計數與寫入計數皆大於 0；並核對儲存鍵 `DB_BACKUP_KEY` (`ws_sniper_database_backup_v200`) 為刻意設計之災難救援本地快照寫入鍵（非記憶體狀態變數）。
  * **AST 語意錨點推演**：頂層常數與 `let` 狀態宣告區至各函式讀寫引用點。

* **TC-DEBT-03：極端殘缺 / `null` 儲存值自癒推演**
  * **推演輸入**：模擬 `DB_KEY` 為非物件字串 `"corrupted"`、`EX_CACHE_KEY` 為 `null`、`VIEW_STATE_KEY` 為陣列 `[]` 且 `stocks` 內含負數 `dividendCash: -5` 與非法代碼 `"<script>"`。
  * **預期結果**：`getDB()` 回復為合法 `DEFAULT_DB` 並寫回修復結果、負股利歸零、非法代碼清理且單次提示；`getExCache()` 回傳 `{}`；`loadViewState()` 回傳 `{ group: 'ALL', status: 'ALL', viewMode: null }`；面板與選單 100% 正常存活。
  * **AST 語意錨點推演**：`sanitizeConfig` 起始型別檢查、`getExCache` 陣列防護與 `loadViewState` 陣列防護。

---

### 3. 驗收報告格式要求 (Mandatory Output Schema)

請 QA 嚴格依下列結構回傳驗收報告：

#### 3.1 測試環境與涵蓋範圍總覽
確認四項規格定錨：`目標版本號: 2.2.8.1`、`目標語系: 繁體中文 (zh-TW)`、`By-Design 豁免清單: 第 1~11 項`、`Profile: Profile-WebScript`。

#### 3.2 四大維度逐項檢驗表格
對 `TC-NEW-01` ~ `TC-NEW-11`、`TC-REG-01` ~ `TC-REG-05`、`TC-RISK-01` ~ `TC-RISK-04`、`TC-DEBT-01` ~ `TC-DEBT-03` 全量靜態檢驗並給予四態終審標籤（`[PASS]` ｜ `[PASS (By-Design)]` ｜ `[PASS (Retired)]` ｜ `[FAIL]`；未決者填 `[🟡 未決待處置]`）。

#### 3.2.1 🕹️ 人類實機操作核對專區 (Manual Live Verification Area)

| 實機項目編號 | 驗證操作目標 | 實體代碼對應邏輯錨點 | 實機回填要求 | 當前專區狀態 |
| :--- | :--- | :--- | :--- | :--- |
| **MV-01** | 標題列快選常駐與智慧互斥雙向切換 (Brave/Chrome/Firefox) | `initUI` 內 `#ws-title-quick-select` 與 `applyTitleQuickSelectVisibility` 處 | 驗證 0 勾選時點擊標題列 4 顆按鈕展開 `#ws-batch-bar` 且無雙 `\|` 分隔線；切換 Tab 2 開關免重整立即互斥顯隱並重整持久 | 待回填 |
| **MV-02** | 三檔字級 (`11/13/20px`) 與 DPI (`100%/125%/150%`) 流式排版 ＋ 動態樣式級聯 | `GM_addStyle` 內 `.ws-title-wrap`、`#ws-title-quick-select`、`#ws-batch-quick-select-group` 與 `applyYieldTheme` 處 | 貼回切換三檔字級與殖利率色票時，標題列自動換行無爆框截斷且免重整即時覆寫生效截圖/觀察 | 待回填 |
| **MV-03** | Sleipnir 4.x 實機相容性驗證 | `GM_addStyle` 內 `.ws-table th::before`、`#ws-batch-quick-select-group` (`inline-flex`) 與 `bindTableInputEvents` 處 | 驗證 16px 天幕遮罩無透字、除息狀態單行不折行、批量列按鈕正常排列且 Console 無語法錯誤 | 待回填 |
| **MV-04** | Safe Markdown 2.0 換行存活性與筆記 5 路徑防呆 | `parseSafeMarkdown` 內 `formatTableCell` / `tableNonce` 與 `closeNoteZoom` 處 | 輸入多行含 `US$100`、`$P_{Base}$` 與 `$&` 表格保存並切換預覽後點外部/ESC 驗證確認彈窗與排版 | 待回填 |
| **MV-05** (`QP-Track1-DualLayer-Rescue`) | 跨 Context 雙路徑災難救援與備份清理驗證 (`top` Context vs Tampermonkey 沙盒) | `bootstrap` 內 `ws_emergency_reset_v200` 備份至 `DB_BACKUP_KEY` 與清除 `WS_UPDATE_LOCK_KEY` 處 | 分別於預設 `top` Context 設 `localStorage` 旗標重整，以及切換至 Tampermonkey 沙盒調用 `GM_setValue` 重置，驗證 `ws_sniper_database_backup_v200` 生成與 `ws_update_lock` 歸零 | 待回填 |
| **MV-06** | 跨分頁競態寫入、Body 15s 逾時中止與 CSV 匯出實機驗證 | `runAllBackgroundQuoteUpdate` 內 `tryRenewLock`、`fetchWithRetry` 內 `textPromise` 與 `exportDashboardCSV` 處 | 驗證雙分頁同步/改價不互蓋、`tryRenewLock` 提示文義精確，及匯出 CSV 於 Excel 開啟無亂碼與公式警告 | 待回填 |

*專區狀態集合：`{待回填 ｜ 已回填-通過 ｜ 已回填-異常轉升格 3.3 缺陷並附 4 要素}`*

#### 3.3 🚨 發現之缺陷與異常清單 (Defects & Observations)
凡判定 `[FAIL]` 或回報異常者，必須附帶缺陷復現 4 要素（具體代碼語意錨點、最小復現邏輯推演、實際行為 vs 預期行為、置信度標記與證據鏈）。

#### 3.3.1 🧬 清單外白箱代碼缺陷 (Off-List Static Vulnerabilities)
承接 Phase 0（0.1 至 0.5 項）獨立白箱排查結果，於此專區回報。

#### 3.4 最終 PASS / FAIL 簽核結論與發布建議
依據 **QP-13🚀 6-A / 6-B 分階段簽核機制** 判定：若 3.2 表格全量靜態案例均完成四態閉環、AST 閉環且無未決之 🟡 或實質 `[FAIL]`，即刻簽發 **【6-A 技術手冊封存核准】**，將 3.2.1 `MV-01` ~ `MV-06` 轉入 **【6-B 維運與動態追蹤待辦】**；否則觸發雙門禁 Fallback 回退。

---

*(註：已進入階段 4/4.5/5 監聽待機，請將上方【貳、 QA 測試驗證任務書 (QATP)】交由 QA 執行驗收；收到 QA 報告後我將進行異議仲裁與後續簽核。)*