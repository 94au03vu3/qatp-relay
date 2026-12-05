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
> **1. 目標版本號**：`2.9.1` ｜ **2. 目標語系**：`繁體中文` ｜ **3. By-Design 豁免清單**：`見下方第 1 小節清單（共 7 條）` ｜ **4. Profile**：`Profile-WebScript`

> 🔒 **QATP 預判標籤總則與安全港閉環**：  
> ① 預判 `[FAIL]`（阻斷簽核）僅限 P0 工安級、P1 架構安全級與法定契約項（功能虛報、數據造假、版本號未宣告/未遞增）。  
> ② **非失真安全港**：輔助性視覺動畫過渡、反向驗證清單標記 `[N/A]` 且附合理無涉自述（非不可豁免門禁之最後依據）、或非實質命名差異，嚴禁預判為 `[FAIL]`，一律歸為 P3 工單衛生觀察項。

---

### 0. 🧬 【強制優先】Phase 0：獨立白箱代碼靜態風險排查 (Static Code Audit)

QA 必須於展開測試案例前獨立完成以下五項排查，若發現異常請附 4 要素記錄於【3.3.1】：
* **0.1 【外部請求與注入漏洞排查】**：核驗 `v2.9.1` 新增 UI 節點是否全面採用 `textContent` 與顯式 DOM 屬性，禁止未過濾字串進入 `innerHTML`；核驗自訂起訖標籤字元（含 `<`、`>`、`"`、`'`）於純文字剪貼簿組裝與 `<input>` `.value` 讀寫時不觸發 DOM 解析注入。
* **0.2 【字串與正則邊界吞噬排查】**：核驗初始化區塊新增正則 `/^\s*\d+\s*$/` 僅針對 `materialTrailingNewlines` 字串做單行整數驗證；核驗既有 15 組正則是否維持單行邊界，且 `extractBtn.onclick` 組裝 `output` 時未導入任何可能跨行吞噬多層級留言換行之正則替代邏輯。
* **0.3 【資源競爭、事件與 UI 狀態鎖定排查】**：核驗主面板核取方塊 `materialCheckbox.onchange` 與 Modal `mgrMaterialCheckbox.onchange`、`btnMaterialReset.onclick` 之間不存在遞迴觸發死循環（賦值 `.checked` 不會主動派發 `onchange` 事件）；核驗 `extractBtn.onclick` 在例外情境下仍透過 `finally` 釋放 `disabled` 與 `.is-loading`。
* **0.4 🚨 【全域頂層範圍語法崩潰與入口盲區排查 (Zero-Meltdown Audit)】**：從清單外獨立複查前 10 行 `@version 2.9.1` 宣告、`<style>` 閉合、`DEFAULT_MATERIAL_START_TAG` / `DEFAULT_MATERIAL_END_TAG` 宣告順序，以及 `openPromptManager()` 重複開啟時 `overlay.syncMaterialUI()` 是否正確同步記憶態而不拋出 `ReferenceError`。
* **0.5 🛡️ 【災難救援與脫困指令執行環境能力邊界排查 (Runtime Context Feasibility)】**：核驗當 `fb_wrap_material_tag`、`fb_material_start_tag`、`fb_material_end_tag`、`fb_material_trailing_newlines` 於 GM Storage 存入異常型別（如 `null`、物件、負數、`NaN`、純空白字串）時，腳本載入期自癒防線能否獨立復原；並確認使用者手動透過瀏覽器 DevTools 救援時是否考量 GM 沙盒與頁面 Context 隔離邊界。

---

### 1. 🛡️ 【強制】架構妥協與驗收豁免須知 (By-Design Exceptions)

1. **未展開之留言無法抓取 【By Design / 預期行為】**：純前端非侵入式解析不自動高頻展開或爆破 API，僅擷取當前 DOM 已展開節點。
   - *不可豁免鐵律自查*：無衝突（不涉及載入崩潰或目標可見資料靜默丟失）。
2. **平級子回覆縮排階層統一歸屬 【By Design / 預期行為】**：Reel 扁平化 DOM 缺乏深層父子指針，子回覆統一掛載至對應頂層主留言輸出 `└─ X-1.`。
   - *不可豁免鐵律自查*：無衝突。
3. **社團匿名發文者命名 【By Design / 預期行為】**：匿名貼文解析為「匿名參與者」。
   - *不可豁免鐵律自查*：無衝突。
4. **純貼圖與無文字留言佔位 【By Design / 預期行為】**：無文字留言標準化為 `[純貼圖/表情/無文字]`。
   - *不可豁免鐵律自查*：無衝突。
5. **外部 AI 提示詞模型原樣透傳禁令 【By Design / 預期行為】**：提示詞維持純文字字串透傳，不額外拼接特定 API 模型前綴（如 `models/`）。
   - *不可豁免鐵律自查*：無衝突。
6. **語系邊界與雙向對稱實相 【By Design / 預期行為】**：本工具目標語系為**繁體中文**（匹配 Facebook 繁中 `aria-label`）。合法對稱面如下：目標語系（繁體中文）下須精確識別主留言與多層級子回覆；非目標語系（英、日、歐美語系）因 `aria-label` 不含「留言」或「回覆」關鍵字，於入口守衛 `if (!ariaLabel.includes('留言') && !ariaLabel.includes('回覆')) continue;` 產生之預期性空留言清單，以及簡體中文「回复」平滑降級為頂層留言，皆屬本清單載明之 By-Design 行為（僅當目標繁體中文情境發生資料靜默丟失時方屬 P0 缺陷）。
   - *不可豁免鐵律自查*：無衝突（明確區分目標情境 P0 缺陷與非目標語系預期排除）。
7. **剪貼簿貼上之目標應用程式換行正規化 【By Design / 預期行為】**：腳本於組裝末端明確寫入 `\r\n`（CRLF），惟部分瀏覽器或 Web 富文本輸入框接收剪貼簿時可能將 `\r\n` 正規化為 `\n`（LF），只要可視預留空行數量（`0` / `1` / `2` 行）精確一致即屬預期行為。
   - *不可豁免鐵律自查*：無衝突（核心空白行結構無靜默丟失）。

---

### 2. 四大維度測試案例清單 (Test Cases)

> ⚠️ **語意錨點規範**：以下所有代碼位置均採 `{函式/模組} 內 緊鄰 {字面量/條件式} 處` 之語意錨點定位，嚴禁使用行號。

#### 🌟 維度一：新功能驗收 (TC-NEW-xx)

* **TC-NEW-01：Metadata 版號與管理器 Header 版號同步驗收**
  - **測試情境**：驗證腳本標頭與設定介面版本標示已更新為 `2.9.1`。
  - **操作步驟**：檢查腳本檔前 10 行內之 `@version` 宣告；點擊主面板 `⚙️` 開啟提示詞管理器視窗檢視 Header 文字。
  - **預期結果**：`@version` 值為 `2.9.1`；Modal Header 顯示 `⚙️ AI 提示詞範本管理器 (v2.9.1)`。
  - **AST 語意錨點推演**：頂部 Metadata 區塊緊鄰 `// @namespace` 下方宣告 `// @version      2.9.1`；`openPromptManager` 內緊鄰 `createEl('div', { className: 'fb-mgr-header' })` 處建立 `hTitle` 為 `'⚙️ AI 提示詞範本管理器 (v2.9.1)'`。
  - **靜態預判**：`[PASS]`（UI 實際顯示同步納入 `MV-01` 覆核）。

* **TC-NEW-02：主面板標題列精簡與 290px 單行不折行結構驗收**
  - **測試情境**：驗證主控制面板標題列嵌入 `[x] 素材` 開關後仍維持 `290px` 容器寬度與單行對齊。
  - **操作步驟**：檢查 CSS `.fb-ui-title`、`.fb-ui-material-label`、`.fb-ui-gear-btn`、`.fb-ui-close` 及標題 DOM 掛載順序；並於實機 `100%`、`125%`、`150%` DPI 縮放下展開面板目視檢查。
  - **預期結果**：標題文字為 `💡 AI 貼文擷取` 且帶 `whiteSpace: 'nowrap'` 與 `flexShrink: '0'`；`.fb-ui-material-label` 以 `margin-left: auto` 將自身及後續 `⚙️`、`×` 推齊右端；四元素於單行水平排列不折行、不截斷。
  - **AST 語意錨點推演**：`styleEl.textContent` 內緊鄰 `.fb-ui-title` 下方定義 `.fb-ui-material-label`（`white-space: nowrap; flex-shrink: 0;`）並將 `.fb-ui-gear-btn` 之 `margin-left` 設為 `0`；主 UI 建構區緊鄰 `const pTitle = createEl('div', { className: 'fb-ui-title' })` 處依序 `safeAppend` `pTitleText`、`materialLabel`、`pGear`、`pClose`。
  - **靜態預判**：靜態佈局規則 `[PASS]`；跨 DPI 實機視覺渲染移入 **3.2.1 `MV-01`** 驗證。

* **TC-NEW-03：素材邊界開關預設狀態與雙向同步機制驗收**
  - **測試情境**：驗證主面板 `[x] 素材` 開關與 Modal 內 `啟用第三方素材邊界標記` 開關雙向連動及持久化。
  - **操作步驟**：首次載入檢查預設狀態；切換主面板核取方塊後開啟 Modal 檢查；再於 Modal 切換核取方塊後檢查主面板狀態；重新整理頁面（F5）檢查狀態保留。
  - **預期結果**：預設勾選（`true`）；任一側切換即時同步更新另一側 `.checked` 狀態及 `GM_setValue('fb_wrap_material_tag', ...)`；若先切換主面板再開 Modal，`overlay.syncMaterialUI()` 亦會載入最新狀態。
  - **AST 語意錨點推演**：`materialCheckbox.onchange` 內更新 `mgrMaterialCheckboxRef.checked`；`openPromptManager` 內 `mgrMaterialCheckbox.onchange` 同步更新 `materialCheckbox.checked`，且函式尾部呼叫 `overlay.syncMaterialUI()`。
  - **靜態預判**：邏輯流 `[PASS]`；瀏覽器 F5 重整持久化實測移入 **3.2.1 `MV-03`**。

* **TC-NEW-04：擷取輸出文本邊界包裝與「換行存活性驗證 (Newline Vitality Verification)」**
  - **測試情境**：驗證多段落貼文與多層級子回覆留言於開啟/關閉素材包裝及不同留空設定下，既有多行換行符完整存活且首尾邊界精確。
  - **操作步驟**：輸入包含多段落換行之貼文（含 3 段落）與樹狀留言（至少含 2 層子回覆，總計含換行數 `>= 10` 個），分別於：(A) 開啟包裝 + 留空 `2`、(B) 開啟包裝 + 留空 `1`、(C) 開啟包裝 + 留空 `0`、(D) 關閉包裝，四種組合執行擷取並檢查剪貼簿文本。
  - **預期結果**：
    - 組合 (A)：首行為 `${materialStartTag}\n\n`，緊接完整 `baseOutput`（內部換行數 100% 存活、無被壓扁成單行），尾端為 `\n${materialEndTag}\r\n\r\n`（實機貼入 Notepad++ 游標停在結束標籤下方空 1 行處）；
    - 組合 (B)：尾端為 `\n${materialEndTag}\r\n`；
    - 組合 (C)：尾端為 `\n${materialEndTag}`（無額外 `\r\n`）；
    - 組合 (D)：輸出完全等於 `baseOutput`（與 `v2.9.0` 100% 相同）。
  - **AST 語意錨點推演**：`extractBtn.onclick` 內緊鄰 `baseOutput += '\n======================================\n'` 下方以 `if (wrapMaterialTag)` 判斷，查無任何取代換行之正則，僅執行模板字串前後拼接與 `trailingNewlinesStr` 追加。
  - **靜態預判**：邏輯與換行存活推演 `[PASS]`；實機剪貼簿寫入與 Notepad++ 游標停靠移入 **3.2.1 `MV-02`**。

* **TC-NEW-05：Modal 第三方素材邊界自訂、空標籤防護與恢復預設驗收**
  - **測試情境**：驗證自訂起訖標籤儲存、清空標籤防空保護、留空行數切換與 `↺ 恢復預設` 按鈕行為。
  - **操作步驟**：開啟 Modal 展開 `🏷️ 第三方素材邊界自訂` 分區；修改起訖標籤為自訂字串觸發 `onchange`；再清空開始標籤並失焦觸發 `onchange`；切換留空選單為 `1`；最後點擊 `↺ 恢復預設`。
  - **預期結果**：有效自訂字串寫入 `GM_setValue` 並彈出 `💾 素材邊界標籤已儲存`；清空標籤觸發 `onchange` 時自動回退為預設標籤並彈出 `⚠️ 標籤不可為空，已恢復預設值`；點擊 `↺ 恢復預設` 時 4 項組態立即恢復初始值、雙側介面同步且顯示 `↺ 素材邊界設定已恢復預設值`。
  - **AST 語意錨點推演**：`openPromptManager` 內緊鄰 `safeAppend(body, syncSec)` 之後建立 `materialSec`，包含 `startTagInput.onchange`、`endTagInput.onchange`、`trailingSelect.onchange` 與 `btnMaterialReset.onclick` 完整閉環。
  - **靜態預判**：`[PASS]`。

* **TC-NEW-06：動態外觀覆寫權重驗證 (CSS Specificity Guard)**
  - **測試情境**：驗證新增 CSS 規則未引入 `!important` 或高權重選擇器壓制行內動態樣式。
  - **操作步驟**：靜態檢視 `styleEl.textContent` 全文是否含 `!important`；實機透過拖曳懸浮球切換左右側邊吸附（變更 `root.style.flexDirection` 與 `left`/`right`）及點擊切換面板開合（變更 `panel.style.display`）。
  - **預期結果**：樣式表 0 處使用 `!important`；面板開合與左右側邊翻轉立即生效不被覆寫。
  - **AST 語意錨點推演**：`styleEl.textContent` 內 `#fb-extractor-panel` 僅設 `display: none;`（ID 權重 100），行內 `panel.style.display`（權重 1000）恆為最高優先；新增 `.fb-ui-material-label` 等類名權重均為 `0,1,0` 且無 `!important`。
  - **靜態預判**：靜態樣式表權重檢查 `[PASS]`；實機拖曳與開合動態覆寫移入 **3.2.1 `MV-04`**。

#### 🔄 維度二：關鍵防禦機制實體存活審查 (AST Defense Invariant Audit) (TC-REG-xx)

* **TC-REG-01：Zone.js 原生 DOM 操作防護存活檢查**
  - **測試情境**：驗證 `v2.9.1` 所有新增 UI 元素掛載是否持續遵守原生原型鏈備份機制。
  - **操作步驟**：逐項排查 `materialLabel`、`materialCheckbox`、`materialText`、`materialSec`、`mgrMaterialLabel`、`trailingSelect` 等新節點建構與插入方式。
  - **預期結果**：100% 透過 `createEl` 建構並透過 `safeAppend`（底層調用 `nativeAppend.call`）掛載，無新增直接 `.appendChild()` 呼叫。
  - **AST 語意錨點推演**：`// 1. 備份原生 DOM 方法` 區塊維持 `safeAppend` / `safeRemove`；第 17、18 節所有新增節點均使用 `safeAppend(...)`。
  - **靜態預判**：`[PASS]`。

* **TC-REG-02：留言區作者防篡奪與 Reel 側邊欄分離解析存活檢查**
  - **測試情境**：確認 `v2.9.0` 修復之 Reel 作者防篡奪鐵律與側邊欄內文提取未被誤刪或改動。
  - **操作步驟**：比對 `detectModalRoot` 與 `extractPost` 邏輯實體，核對 `isValidAuthorCandidate` 與 `sideArea` 擷取條件。
  - **預期結果**：`isValidAuthorCandidate` 仍強制執行 `if (el.closest && el.closest('div[role="article"]')) return false;`；`sideArea` 側邊欄穿透邏輯完整保留。
  - **AST 語意錨點推演**：`extractPost` 內緊鄰 `function isValidAuthorCandidate(el)` 與 `const sideArea = document.querySelector('div[role="complementary"]')` 處邏輯與 `v2.9.0` 100% 一致。
  - **靜態預判**：`[PASS]`。

* **TC-REG-03：多層級樹狀留言 DFS 與平級 Aria 狀態機暨讚數防竊存活檢查**
  - **測試情境**：確認傳統巢狀與 Reel 平級留言樹狀結構、虛擬滾動去重與讚數作用域守衛完整存活。
  - **操作步驟**：核對 `parseCommentNode`、`parseFacebookPost`、`renderTree` 及既有 15 組正則表達式。
  - **預期結果**：`globalNodeSeq` 自增流水號、`likeCandidate.closest('div[role="article"]') === articleNode` 及 `renderTree` 縮排邏輯完整保留；15 組正則未受修改。
  - **AST 語意錨點推演**：`parseCommentNode` 內緊鄰 `articleNode._nodeUid = ++globalNodeSeq` 與 `parseFacebookPost` 內緊鄰 `hasNestedArticles` 分支處完整保留。
  - **靜態預判**：`[PASS]`。

* **TC-REG-04：非同步剪貼簿連鎖、按鈕防連點鎖定與 CSV 同步防禦存活檢查**
  - **測試情境**：確認 `extractBtn.onclick` 鎖定/解鎖生命週期及雲端 CSV 同步（含 `parseCSV`、`sanitizeJsonString`、`isHtmlResponse`）未受影響。
  - **操作步驟**：核對 `extractBtn.onclick` 之 `try / finally` 區塊與 `openPromptManager` 內 `syncFromSheets`。
  - **預期結果**：執行期間按鈕維持 `disabled = true` 與 `.is-loading`，`await copyToClipboard(output)` 完成後於 `finally` 釋放。
  - **AST 語意錨點推演**：`extractBtn.onclick = async () =>` 內緊鄰 `extractBtn.classList.add('is-loading')` 至 `finally` 區塊完整保留。
  - **靜態預判**：`[PASS]`。

#### ⚠️ 維度三：架構風險與極端情境識別 (TC-RISK-xx)

* **TC-RISK-01：未開啟 Modal 前切換主面板開關之狀態脫節風險檢查**
  - **測試情境**：使用者先切換主面板 `[x] 素材` 為未勾選，隨後才首次點擊 `⚙️` 開啟 Modal。
  - **操作步驟**：白箱追蹤首次與重複呼叫 `openPromptManager()` 時之控制項賦值順序。
  - **預期結果**：無論首次開啟（`overlay` 新建）或後續開啟，函式末端皆執行 `overlay.syncMaterialUI()`，將記憶體中最新 `wrapMaterialTag`、`materialStartTag`、`materialEndTag`、`materialTrailingNewlines` 寫入 Modal 控制項，無狀態陳舊風險。
  - **AST 語意錨點推演**：`openPromptManager` 內緊鄰 `overlay.renderList()` 下方執行 `overlay.syncMaterialUI()`。
  - **靜態預判**：`[PASS]`。

* **TC-RISK-02：使用者輸入特殊字元自訂標籤對擷取輸出與 CSV 同步影響檢查**
  - **測試情境**：使用者於開始/結束標籤輸入極端字串（如 `<script>`、正則元字元 `$&`、`\`、多組換行或長字串）。
  - **操作步驟**：白箱追蹤 `startTagInput.onchange`、`endTagInput.onchange` 與 `extractBtn.onclick` 拼接過程。
  - **預期結果**：標籤僅透過 `<input>.value` 與純模板字串 `${materialStartTag}` 拼接，不進入 `innerHTML` 亦不經過 `String.prototype.replace`（豁免 `$&` 等特殊替換序列注入風險），安全無異常。
  - **AST 語意錨點推演**：`openPromptManager` 內 `startTagInput.onchange` 僅執行 `.trim()` 與 `GM_setValue`；`extractBtn.onclick` 採純模板插值。
  - **靜態預判**：`[PASS]`。

* **TC-RISK-03：`QP-Track1-DualLayer-Rescue` Userscript 雙層脫困與 Context 邊界驗證**
  - **測試情境**：驗證當 `GM_getValue` 儲存遭人為寫入異常值導致介面異常時，使用者分別於 (a) DevTools 預設 Page Context 與 (b) Tampermonkey 擴充套件沙盒 Context 執行災難復原步驟之可行性與邊界差異。
  - **操作步驟**：於瀏覽器實機開啟 DevTools Console，測試預設 Context 下直接存取 `GM_getValue` 是否因沙盒隔離拋出 `ReferenceError`，並於擴充套件沙盒 Context（或 Tampermonkey 儲存空間後台）清除/重設 `fb_wrap_material_tag` 等鍵值後重新整理，驗證腳本降級與脫困結果。
  - **預期結果**：預設頁面 Context 無法直接存取 `GM_*` 屬預期沙盒隔離邊界；切換至擴充套件沙盒 Context 或清除 GM Storage 後重整頁面，腳本立即依第二參數與自癒防線恢復預設狀態。
  - **AST 語意錨點推演**：`// 2. 預設設定` 區塊內所有 `GM_getValue(..., fallback)` 與自癒判斷式負責於頁面重載時自動復原。
  - **靜態預判**：需雙 Context 實機操作驗證，移入 **3.2.1 `MV-05`**。

#### 🏛️ 維度四：靜態資料庫殘缺自癒推演 (Static Mock Data-Flow Trace) (TC-DEBT-xx)

* **TC-DEBT-01：極端殘缺 / 損毀 GM Storage 資料流自癒推演**
  - **測試情境**：模擬 `GM_getValue` 回傳極端畸形值，驗證腳本無條件安全啟動：
    - `fb_wrap_material_tag` = `null` / `"true"` / `123`
    - `fb_material_start_tag` = `undefined` / `""` / `"   \n  "` / `999`
    - `fb_material_end_tag` = `{}` / `""`
    - `fb_material_trailing_newlines` = `-5` / `3.5` / `"abc"` / `"1"` / `99`
  - **操作步驟**：對初始化區塊緊鄰 `// v2.9.1: 第三方素材邊界組態自癒` 處逐分支進行靜態控制流推演。
  - **預期結果**：
    - `fb_wrap_material_tag` 非布林時一律強制歸正為 `true`；
    - 起訖標籤非字串或 `.trim() === ''` 時一律強制回退至 `DEFAULT_MATERIAL_START_TAG` / `DEFAULT_MATERIAL_END_TAG`；
    - `fb_material_trailing_newlines` 若為合法數字字串 `"1"` 透過 `/^\s*\d+\s*$/` 解析為整數 `1`；若為 `-5`、`3.5`、`"abc"`、`99` 則因 `!Number.isInteger(...) || < 0 || > 2` 一律歸正為 `2`。
    - 零拋出 `TypeError` 或 `RangeError`，且不會於 `extractBtn.onclick` 產生 `undefined` 標籤字串。
  - **AST 語意錨點推演**：`// 2. 預設設定` 內緊鄰 `// v2.9.1: 第三方素材邊界組態自癒` 下方 5 個 `if` 檢驗分支完整覆蓋所有型態與邊界。
  - **靜態預判**：`[PASS]`。

* **TC-DEBT-02：全域與新增區域變數讀寫活性核驗（零殭屍變數檢查）**
  - **測試情境**：核對本次 `v2.9.1` 全數新增常數、狀態變數與 DOM 引用變數之寫入與讀取次數，排除 Write-Only 殭屍變數。
  - **操作步驟**：靜態追蹤下列全部新增識別符之定義處與讀取處：
    1. `DEFAULT_MATERIAL_START_TAG`（定義於組態區 ➔ 讀取於初始化、`startTagInput.onchange`、`btnMaterialReset.onclick`）
    2. `DEFAULT_MATERIAL_END_TAG`（定義於組態區 ➔ 讀取於初始化、`endTagInput.onchange`、`btnMaterialReset.onclick`）
    3. `wrapMaterialTag`（讀寫於初始化、`materialCheckbox.onchange`、`mgrMaterialCheckbox.onchange`、`btnMaterialReset.onclick`、`overlay.syncMaterialUI`、`extractBtn.onclick`）
    4. `materialStartTag`（讀寫於初始化、`startTagInput.onchange`、`btnMaterialReset.onclick`、`overlay.syncMaterialUI`、`extractBtn.onclick`）
    5. `materialEndTag`（讀寫於初始化、`endTagInput.onchange`、`btnMaterialReset.onclick`、`overlay.syncMaterialUI`、`extractBtn.onclick`）
    6. `materialTrailingNewlines`（讀寫於初始化、`trailingSelect.onchange`、`btnMaterialReset.onclick`、`overlay.syncMaterialUI`、`extractBtn.onclick`）
    7. `mgrMaterialCheckboxRef`（賦值於 `openPromptManager` 首次建構 ➔ 讀取於主面板 `materialCheckbox.onchange`）
    8. `baseOutput` & `trailingNewlinesStr`（建構與讀取於 `extractBtn.onclick`）
  - **預期結果**：全數 9 組新增常數/變數均具備明確寫入與至少 1 處業務讀取消費，Write-Only 殭屍變數為 `0`。
  - **AST 語意錨點推演**：跨第 2、17、18 節之變數參照鏈完全閉環。
  - **靜態預判**：`[PASS]`。

---

### 3. 驗收報告格式要求 (Mandatory Output Schema)

請 QA 嚴格依照以下結構回傳《QA 驗收報告》：

#### 3.1 測試環境與涵蓋範圍總覽
* 必須顯式確認以下四項規格定錨：
  1. **目標版本號**：`2.9.1`
  2. **目標語系**：`繁體中文`
  3. **By-Design 豁免清單**：已確認 7 條豁免條款與不可豁免鐵律無衝突
  4. **Profile**：`Profile-WebScript`

#### 3.2 四大維度逐項檢驗表格
* 嚴格針對靜態白箱項目給出四態終審標籤：`[PASS]` ｜ `[PASS (By-Design)]` ｜ `[PASS (Retired)]` ｜ `[FAIL]`；涉及仲裁、越界或補證未決者標註 `[🟡 未決待處置]`；需要實機操作者移入下方 `3.2.1` 並標註 `見 MV-xx`。

| TC 編號 | 測試名稱 | 靜態白箱推演結果與語意錨點佐證 | 終審標籤 |
| :--- | :--- | :--- | :--- |
| `TC-NEW-01` ~ `TC-NEW-06` | *(逐條展開填寫)* | *(填寫實際比對結果與語意錨點)* | *(四態標籤 / 對應 MV)* |
| `TC-REG-01` ~ `TC-REG-04` | *(逐條展開填寫)* | *(填寫實際比對結果與語意錨點)* | *(四態標籤)* |
| `TC-RISK-01` ~ `TC-RISK-03` | *(逐條展開填寫)* | *(填寫實際比對結果與語意錨點)* | *(四態標籤 / MV-05)* |
| `TC-DEBT-01` ~ `TC-DEBT-02` | *(逐條展開填寫)* | *(填寫實際比對結果與語意錨點)* | *(四態標籤)* |

#### 3.2.1 🕹️ 人類實機操作核對專區 (Manual Live Verification Area)

| 實機項目編號 | 驗證操作目標 | 實體代碼對應邏輯錨點 | 實機回填要求 | 當前專區狀態 |
| :--- | :--- | :--- | :--- | :--- |
| **MV-01** | 標題列 `290px` 多縮放單行排版與 Header 版號實測 | `styleEl.textContent` 內 `.fb-ui-title` / `.fb-ui-material-label` 及 `openPromptManager` 內 `fb-mgr-header` | 於 Chrome/Edge `100%`、`125%`、`150%` DPI 縮放展開面板及開啟 Modal，貼回視窗無折行/無截斷截圖或觀察紀錄 | 待回填 |
| **MV-02** | 擷取輸出換行存活性與 Notepad++ 游標停靠實測 | `extractBtn.onclick` 內 `if (wrapMaterialTag)` 串接段與 `copyToClipboard(output)` | 實機擷取含多層回覆之貼文並貼入 Notepad++（顯示所有字元），確認內部換行完整存活、留空 `2`/`1`/`0` 對應 `\r\n` 個數正確且預設游標停於結束標籤下方空 1 行處 | 待回填 |
| **MV-03** | 主面板與 Modal 雙向開關連動、空標籤保護與 F5 重整持久化 | `materialCheckbox.onchange`、`openPromptManager` 內 `materialSec` 與 `overlay.syncMaterialUI()` | 實測雙側開關切換同步、清空標籤恢復預設 Toast、恢復預設按鈕及 F5 重整頁面後 4 項設定保留情況 | 待回填 |
| **MV-04** | CSS Specificity Guard 動態行內樣式覆寫實測 | `#fb-extractor-root` 拖曳定位 `updatePanelOrientation` 與 `togglePanel` | 拖曳懸浮球吸附左右側邊並開合面板，確認行內 `flex-direction` 與 `display` 切換即時生效不被樣式表覆蓋 | 待回填 |
| **MV-05** | `QP-Track1-DualLayer-Rescue` 雙 DevTools Context 脫困驗證 | `// 2. 預設設定` 內 `GM_getValue` 與 `v2.9.1` 邊界組態自癒分支 | 分別於 (a) DevTools 預設 `top` Context 與 (b) Tampermonkey 擴充套件沙盒 Context 測試存取差異，並驗證於正確沙盒/Storage 刪除鍵值重整後 100% 自癒恢復預設 | 待回填 |

*專區狀態集合：`{待回填 ｜ 已回填-通過 ｜ 已回填-異常轉升格 3.3 缺陷並附 4 要素}`*

#### 3.3 🚨 發現之缺陷與異常清單 (Defects & Observations)
凡判定 `[FAIL]` 或回報異常者，必須附帶 **缺陷復現 4 要素**：
1. **具體代碼位置**：語意錨點格式（嚴禁出現行號）。
2. **最小復現邏輯推演**：觸發前置條件之具體輸入與步驟。
3. **實際行為 vs 預期行為**：代碼實體行為佐證與規格對比。
4. **置信度標記與證據鏈**：`🔴 確認缺陷` / `🟡 疑似風險` / `⚪ 需實機驗證/人審回報`。

#### 3.3.1 🧬 清單外白箱代碼缺陷 (Off-List Static Vulnerabilities)
承接 Phase 0（0.1 至 0.5 項）排查結果於此專屬區塊回報；若 0.1 至 0.5 均無異常，須逐項明示 `無異常` 並附白箱推演依據。

#### 3.4 最終 PASS / FAIL 簽核結論與發布建議
* **6-A 技術手冊封存條件**：當 3.2 表格內全量靜態案例均為 `[PASS]` / `[PASS (By-Design)]` / `[PASS (Retired)]`、無任何未決 `🟡` 且無清單外缺陷時，即簽發 **【6-A 技術手冊封存核准】**，正式解除 ENG 交付責任。
* **6-B 維運追蹤管理**：`3.2.1` 中標記「待回填」之 `MV-01` 至 `MV-05` 獨立納入 **【6-B 維運與動態追蹤待辦】**，不阻擋 6-A 封存進度。
* **雙門禁 Fallback**：若 3.2 或 3.3 / 3.3.1 存在未解決 `[FAIL]` 或未決 `🟡`，嚴禁啟動 6-A 封存，強制退回雙門禁暫緩簽核機制。

---

## 【叁、 執行輸入區 (Data Input)】

```Text
=== TARGET_VERSION: 2.9.1 ===
=== BASELINE_VERSION: 2.9.0 ===
=== TARGET_LANGUAGE: 繁體中文 ===
=== PROFILE_TYPE: Profile-WebScript ===
=== RETIREMENT_REQUESTED: NO ===
=== PRD_ACCEPTANCE_SUMMARY: 1. 頭部 @version 2.9.1 與 Modal Header (v2.9.1) 對齊；2. 擴充 4 組第三方素材邊界 GM Key 與型態自癒；3. 主面板標題精簡為「💡 AI 貼文擷取」並加入 [x] 素材雙向開關，維持 290px 單行不折行；4. 開啟開關時以自訂起訖標籤包覆擷取文本並於末端追加 0/1/2 個 \r\n（維持內部多行換行 100% 存活），關閉時與 v2.9.0 輸出完全相同；5. Modal 新增「🏷️ 第三方素材邊界自訂」分區含空標籤保護與恢復預設；6. 維持 CSS Specificity Guard（無 !important）與 v2.9.0 全量防迴歸。 ===
=== TARGET_CODE_START ===
{請 QA 實例直接讀取本輪已附帶之《Facebook 貼文與留言純文字擷取工具 2.9.1.txt》完整原始碼}
=== TARGET_CODE_END ===
```

---

> 🔔 **【肆、 跨輪次任務切換 Hook 就緒宣告】**：本輪【壹】初審與【貳】QATP 已輸出完成，後續若收到針對 `v2.9.1` 之《QA 報告》將依 PM 階段 4.5 執行白箱優先仲裁；若收到《v2.9.1 技術交接檔》將即刻切換至交接檔審查與階段 6-A / 6-B 分階簽核模式（嚴格執行 AST `A + B + C + D = N` 閉環核驗、語意錨點零行號檢查與安全港防線）。