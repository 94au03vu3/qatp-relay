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

# 【貳、 QA 測試驗證任務書 (QATP)】

> 🔒 **表頭規格預設值顯式定錨**：  
> **1. 目標版本號**：`3.10.2` ｜ **2. 目標語系**：`JavaScript (Tampermonkey Userscript / Vue.js SPA)` ｜ **3. By-Design 豁免清單**：`見下方第 1 小節清單` ｜ **4. Profile**：`Profile-WebScript`

> 🔒 **QATP 預判標籤總則與安全港閉環**：  
> ① 預判 `[FAIL]`（阻斷簽核）之允許集合，嚴格限縮於：P0 工安級、P1 架構安全級、法定契約項（功能虛報、數據造假、版本號未宣告/未遞增）。  
> ② **嚴格落實非失真安全港**：輔助性讓步延遲未列入主矩陣者（惟代碼本體根本欠缺必要讓步導致死循環/CPU 飆高者不適用安全港）、反向驗證中附帶合理豁免之跨軌項目、非實質變數命名差異或排版微瑕，一律列為 P3 工單衛生觀察項，嚴禁預判為 `[FAIL]`。  
> ③ 本 QATP 專職執行靜態白箱與實機核對驗收，不得將「PM 產製硬停門禁」誤用為阻斷 QA 工具補充查驗之依據。

---

### 0. 🧬 【強制優先】Phase 0：獨立白箱代碼靜態風險排查 (Static Code Audit)

QA 必須在展開 TC 表格前，獨立完成以下五大底層排查，並將發現記錄於【3.3.1】：
* **0.1 【Shell / CLI / 外部進程與路徑轉義漏洞排查】**：核驗 `fetchFinMindDataset`、`fetchMarketOpenApi`、`postMopsFormHtml`、`getGoogleSheetsCsvUrl` 與 `window.open` 所組裝之 URL 與表單參數是否均經過 `encodeURIComponent` 或白名單驗證，無未轉義參數拼接或跨站跳轉漏洞。
* **0.2 【字串與正則邊界吞噬排查】**：逐一審查全檔案正則字面量（特別是 `collectFinMindQualityWarnings` 新增之 `/^(?:ℹ️|⚠️)[^\S\r\n]*/`，以及 `institutional-target`、`trading-fee`、`parseParValueInfo`、`parseMopsNumericCell`、`parseCmNumericCell`），確認絕無「`.*`/`.*?` ＋ `s` (dotAll) 旗標」、「裸露 `\s*`/`\s+`」或「空交替分支 `/(?:|x)/`」；注意 JS 正則字面量 `\n` 屬合法轉義序列，嚴禁誤判為實體換行語法錯誤。
* **0.3 【系統資源競爭、死鎖、洩漏與跨執行緒 GUI 讀寫排查】**：核驗 `batchMonitorTimer`、`singleScrapePoller`、`watchdogTimer`、`poller` 之清理路徑，確認 `startRelayBatchScrape`、`startQuickModuleScrape`、`executeSinglePageScrape` 與 `GM_registerMenuCommand("🔓 清除卡住的批次任務")` 皆無定時器洩漏、跨分頁寫回競態（輪詢期嚴格唯讀 `cm_batch_task`）或未釋放之閉包執行鎖。
* **0.4 🚨 【全域頂層範圍語法崩潰與入口盲區排查 (Zero-Meltdown Audit)】**：獨立複查檔首至檔尾之頂層語法、IIFE 邊界、DOM 掛載前初始化保護、以及 `GM_registerMenuCommand` 與 `try-catch` 救援入口無條件存活狀態（若與【壹】項 0 發現同一缺陷，僅於【壹】項記錄，不重複計入 FAIL 統計）。
* **0.5 🛡️ 【災難救援與脫困指令執行環境能力邊界排查 (Runtime Context Feasibility)】**：審查雙層救援策略與宿主環境能力邊界——確認於一般頁面 Context 無法直接存取 `GM_*` 時，救援指示皆明確附帶 `try { GM_getValue(...); } catch (e)` 雙層容錯警告與 DevTools Context 切換至 Tampermonkey 擴充套件沙盒之指引，且冷啟動 180 秒孤兒任務清理與選單解鎖命令不依賴已損毀之 DOM 面板節點。

---

### 1. 🛡️ 【強制】架構妥協與驗收豁免須知 (By-Design Exceptions)

1. **獨立單抓不機會性爬取同頁 DOM【By-Design】**：點擊 `#cm-btn-finmind-single` 或僅勾選 `finmind_supp` 執行獨立補件時，維持純背景 API 與 `runStandaloneFinMindValidation` 單源自洽及品質診斷，不跨功能抓取當前分頁殘留 DOM 表格；非 `/stock/{id}` 或 `00` 開頭 ETF 路徑由 `if (!match)` 與 `if (stockId.startsWith('00'))` 直接攔截提示。  
   * *合法對稱面*：不依賴當前頁面頁籤種類而改變單抓行為，保證純背景 API 輸出確定性；代價為未勾選 CMoney 模組時僅提供單源會計自洽與 MOPS 品質警示，不提供跨源比對。  
   * *不可豁免鐵律自查*：無衝突（不影響 Zero-Meltdown 與目標情境資料完整性）。
2. **有息負債合計雙源校驗 5% 閾值與金融業排除【By-Design】**：`runDualSourceValidation` 錨點 2 僅對非金融業 (`!isFinIndustry`) 比對 CMoney `r[7]..r[10]` 加總與 FinMind `totalInterestDebt`，容許 `<= 5%`（或 `absDiff <= 5`）微差，金融業（含金控、銀行、保險、`台中銀`）依業務口徑直接跳過並附註 `notes`。  
   * *合法對稱面*：對製造業／一般產業攔截應付短期票券／商業本票漏計或口徑不一；對金融業避免存款／拆款負債引發假陽性警報。  
   * *不可豁免鐵律自查*：無衝突。
3. **有效季零資本支出補 `0` 與數值 `0`/`"-"` 共存邊界【By-Design】**：保留 `SCRIPT-FIX-01` 對有效連續季 (`ocfSingle !== null`) 缺失資本支出補 `capexSingle = 0` 以算出真實 `FCF`，同時保留 `fmtThousand(null)` 回傳 `"-"` 及 `pickRowNumericValue` 嚴格排除 `r.value === ""` 之規範；跳季缺報 (`ocfSingle === null`) 嚴格維持 `capexSingle = null` 輸出 `"-"`.  
   * *合法對稱面*：既可為零資本支出之連續有效季計算 `FCF`，亦不會將缺報季或空白字串偽造為 `0`。  
   * *不可豁免鐵律自查*：無衝突。
4. **暫緩需求範圍外排除 (`OBS-P3-04` / `OBS-P3-05`) 與金融業三副表遮罩【By-Design】**：興櫃轉上市櫃首年 H2/Q4 容錯 (`OBS-P3-04`)、合約資產／投資性不動產 MOPS 探勘 (`OBS-P3-05`) 維持納入未來 Backlog；金融業於損益白箱副表 3 欄遮罩為 `"-"`，現流 ICF 與 5 年簡表 Capex/FCF 遮罩為 `"- (金融業不適用)"`；ETF 情境不顯示 `finmind_supp`。  
   * *合法對稱面*：對非目標語系與非目標標的（ETF／金融業非金融科目）執行預期性過濾與口徑遮罩。  
   * *不可豁免鐵律自查*：無衝突。
5. **非目標軌道指標豁免【By-Design】**：`Profile-WebScript` 僅審查 Web/Userscript 生態指標（DOM、XHR/Fetch 攔截、TM `GM_*` API、CSP/Trusted Types）；Python（`sys.setrecursionlimit`、`utf-8-sig`）與 AHK（Win32 HWND、IME、`SetKeyDelay`）專屬特性不適用於本專案。  
   * *合法對稱面*：本專案屬於 🌐 Track 1，跨軌指標非本腳本職責。  
   * *不可豁免鐵律自查*：無衝突。

---

### 2. 四大維度測試案例清單 (Test Cases)

#### 🌟 維度一：新功能驗收 (TC-NEW-xx)

* **TC-NEW-01：獨立補件「單源自洽與品質檢驗」邏輯與靜音消除驗證**
  * **測試情境**：驗證獨立點擊 `#cm-btn-finmind-single` 或於批次回勾僅選 `finmind_supp` 時，徹底取代舊版「已略過」單行靜音，正確執行空表檢查與最新季資負會計恆等式自洽檢查。
  * **操作步驟 / 推演條件**：
    1. 檢查 `runStandaloneFinMindValidation` 實作：輸入 (a) `finStatements` 與 `dividend` 為空陣列之模擬物件；(b) 最新季資負表 `totalAssets = 100000`、`totalLiab = 40000`、`totalEquity = 50000`（差額 `10000 > 1%`）之模擬物件；(c) 會計恆等式成立（差額 `<= Math.max(5, totalAssets * 0.01)`）且無任何品質警示之健康物件；(d) 會計恆等式成立但含 `(現流補位)` 或 MOPS 降級之物件。
    2. 檢查 `#74 startRelayBatchScrape` 獨立分支與 `#80 createUI` 中 `#cm-btn-finmind-single` 事件處理器是否統一呼叫 `runStandaloneFinMindValidation` 並將 `standaloneVal.lines` 傳入 `formatFinMindSection`。
  * **預期結果**：
    - 不再輸出單調 `"ℹ️ 【雙源自動校驗】：已略過（本次僅執行 FinMind 獨立補件，未勾選 CMoney 對照模組）"`。
    - 情境 (a) 輸出 `🚨 【單源數據缺漏】：FinMind 核心表單回傳為空（損益表、股利政策），請人工核查！` 且首行轉為 `🚨 【單源自洽與品質檢驗】...`。
    - 情境 (b) 輸出 `🚨 【單源自洽異常】：<qKey> 總資產 (100,000) ≠ 總負債 + 總權益 (90,000)，請人工核查！` 且首行轉為 `🚨 【單源自洽與品質檢驗】...`。
    - 情境 (c) 首行輸出 `🛡️ 【單源自洽與品質檢驗】：PASS（未勾選 CMoney 模組，已完成 FinMind 單源自洽與 MOPS 端點完整性檢查）`。
    - 情境 (d) 首行輸出 `⚠️ 【單源自洽與品質檢驗】：核心表單會計自洽 PASS，但偵測到補位、勾稽或 MOPS 端點降級項目（未勾選 CMoney 模組，無跨源比對）`。
  * **代碼 AST 語意錨點**：`runStandaloneFinMindValidation` 函式體、`startRelayBatchScrape` 內 緊鄰 `if (cmoneyModules.length === 0 && finmindChecked)` 處、`createUI` 內 緊鄰 `fmSingleBtn.onclick` 處。

* **TC-NEW-02：全域表頭三大品質警示彙整與金融業防誤觸發驗證**
  * **測試情境**：驗證 `collectFinMindQualityWarnings` 與 `formatFinMindSection` 於單抓與雙引擎批次模式下，皆能於報告書表頭彙整三大品質警示，且金融業不會誤觸發利息費用補位警報。
  * **操作步驟 / 推演條件**：
    1. 檢查 `fetchAllFinMindData` 組裝 `mopsStatus` 物件之邏輯，確認 5 個布林旗標計算精確。
    2. 構造測試情境：
       - 一般產業近 5 季損益表缺 `interestExpense` 且 `cashFlow.quarters` 對應季度具 `interestExpense`；
       - 金融業 (`isFinancialIndustry: true`) 相同條件；
       - `cashFlow.cffCheckWarning = "ℹ️ 2026/Q1 籌資現金流勾稽差額 12,345 仟元（可能含庫藏股或其他籌資項目）"`；
       - `q0.mopsSupplemented === false` 或 `bsMeta.leaseLiabTotal === null` 或 `mopsStatus.cfRequestFailed === true`；
       - `majorEvents.mopsTimedOutAll === true`。
  * **預期結果**：
    - 一般產業損益補位時表頭緊接 `validationLines` 後輸出：`⚠️ 【數據品質警示】：損益表財務成本實值缺漏，已由現流表單季支付利息補位（不含資本化利息）。`；金融業則不輸出此警示。
    - `cffCheckWarning` 經正則 `/^(?:ℹ️|⚠️)[^\S\r\n]*/` 剝除前導圖標後，表頭輸出 `⚠️ 【籌資勾稽提醒】：2026/Q1 籌資現金流勾稽差額 12,345 仟元（可能含庫藏股或其他籌資項目）`（不重複殘留 `ℹ️`）。
    - MOPS 租賃／借償失敗時輸出 `⚠️ 【MOPS 端點降級】：租賃負債或單季借償細項未取得，維持估算口徑。`；重訊逾時時輸出 `⚠️ 【MOPS 重訊降級】：近3個月 MOPS 重訊端點逾時，本次略過歷史重訊。`。
    - 獨立單抓模式下 `formatFinMindSection` 僅印出 1 遍上述品質警示，絕無重複輸出。
  * **代碼 AST 語意錨點**：`fetchAllFinMindData` 內 緊鄰 `const mopsStatus =` 處、`collectFinMindQualityWarnings` 函式體、`formatFinMindSection` 內 緊鄰 `const headerQualityWarnings = collectFinMindQualityWarnings(fmData);` 處。

* **TC-NEW-03：雙源校驗擴充「有息負債合計」比對錨點驗證**
  * **測試情境**：驗證 `runDualSourceValidation` 錨點 2 正確讀取 CMoney 資負表 13 欄中第 8～11 欄（0-based `r[7]..r[10]`）加總並比對 FinMind `totalInterestDebt`。
  * **操作步驟 / 推演條件**：
    1. 對照 `MODULE_REGISTRY['balance-sheet'].domParserFn` 之 13 欄表頭順序，驗證 `r[7]`、`r[8]`、`r[9]`、`r[10]` 是否精確對應 `短期借款`、`應付短期票券`、`一年內到期長期負債`、`長期負債`。
    2. 推演以下 5 組輸入對：
       - (a) CMoney 缺計應付短期票券（CM 4 欄合計 `1,000,000`，FM `totalInterestDebt = 1,798,000`，相對差異 `44.38% > 5%`）；
       - (b) 微小分類/進位差（CM `100,000` vs FM `103,000`，相對差異 `2.91% <= 5%`）；
       - (c) 一有值一缺值（CM `500,000` vs FM `null`，或 CM `null` vs FM `500,000`）；
       - (d) 正負號相反；
       - (e) 金融業標的 (`isFinancialIndustry: true`)。
  * **預期結果**：
    - (a) 觸發 `🚨` 警報，包含 `[資負 <targetQ>] 有息負債合計：CMoney = 1,000,000 vs FinMind = 1,798,000（差異 > 5%（44.38%），疑似漏計應付短期票券或口徑不一）`，`hasAnomalies = true` 且抑制 `🛡️ PASS`。
    - (b) 不觸發警報，通過校驗。
    - (c) 觸發 `🚨` 警報（reason 含 `一有值一缺值，疑似漏計應付短期票券或口徑不一`）。
    - (d) 觸發 `🚨` 警報（reason 為 `正負號相反`）。
    - (e) 跳過有息負債合計比對，於 `notes` 加入 `"金融業略過有息負債合計口徑比對"`，絕不誤報 `🚨`。
  * **代碼 AST 語意錨點**：`runDualSourceValidation` 內 緊鄰 `// 錨點 2：資產負債表 (balance-sheet)` 之 `debtParts` 及 `field: "有息負債合計"` 區段、`MODULE_REGISTRY['balance-sheet'].domParserFn` 內 緊鄰 `res.push("日期\t現金及約當現金` 處。

* **TC-NEW-04：區隔財報數值 `0` 與上游未收錄 `null` (`"-"`) 及符號附註驗證**
  * **測試情境**：驗證系統能防止空字串隱性轉 `0`、忠實區分 API 回傳 `0` 與無該鍵之 `null`，並於資負表與現流表末尾附註說明。
  * **操作步驟 / 推演條件**：
    1. 檢視 `pickRowNumericValue`、`normalizeBalanceSheet` (`clRows`) 與 `normalizeCashFlow` (`debtRows`) 對 `r.value === ""`、`r.value === 0`、`r.value === null` 與缺失鍵之處理。
    2. 檢視 `toThousandVal` 與 `fmtThousand` 轉換鏈。
    3. 檢視 `formatFinMindSection` 資負表與現流表區塊尾端輸出語句。
  * **預期結果**：
    - `r.value === ""` 被安全忽略並回傳 `null` ➔ 輸出 `"-"`；`r.value === 0` 通過 `r.value !== ""` 驗證回傳 `0` ➔ 經 `toThousandVal` 與 `fmtThousand` 輸出 `"0"`。
    - 資負表區段尾端（緊接白箱補充細項附註後）及現流表區段尾端（緊接 ICF 白箱檢核後）均輸出：`ℹ️ 符號說明："0" 代表財報列報為零；"-" 代表該端點未單獨收錄或無資料。`。
  * **代碼 AST 語意錨點**：`pickRowNumericValue` 函式體、`formatFinMindSection` 內 緊鄰 `ℹ️ 符號說明：` 兩處。

* **TC-NEW-05：版本常數、快取版本淘汰與 UI 標題更新驗證**
  * **測試情境**：驗證版號升級一致性與舊版 `sessionStorage` 快取淘汰能力。
  * **操作步驟 / 推演條件**：比對 Header `@version`、`FM_CACHE_VERSION`、`getFinMindCache` 比對條件及 `createUI` 面板標題。
  * **預期結果**：三處版號皆為 `3.10.2`；舊版 `v3.10.1` 快取因 `parsed.cacheVer !== '3.10.2'` 自動失效重抓並寫入 `mopsStatus`。
  * **代碼 AST 語意錨點**：檔首 `@version`、`initMainApp` 內 緊鄰 `FM_CACHE_VERSION =` 處、`getFinMindCache` 函式體、`createUI` 內 緊鄰 `<span>數據助手` 處。

* **TC-NEW-06：換行存活性驗證 (Newline Vitality Verification)**
  * **測試情境**：驗證多段落真實財報文字與新增 `cffCheckWarning` 清洗前後之換行與定界符結構完整存活。
  * **操作步驟 / 推演條件**：
    1. 以多季多段結構之模擬 `fmData`（含 5 年簡表、8 季損益、5 季損益白箱、8 季資負、5 季資負白箱、8 季現流、5 季 ICF 白箱、股利、減資、重訊）執行 `formatFinMindSection` 與 `collectFinMindQualityWarnings`（含帶前導 `ℹ️ ` 之 `cffCheckWarning`）。
    2. 統計輸出陣列 `.join('\n')` 之總行數、LF (`\n`) 數量及 `\t` 欄寬一致性。
  * **預期結果**：`collectFinMindQualityWarnings` 僅剝除開頭圖標與水平空白，零破壞任何 `\n` 換行符；`formatFinMindSection` 輸出總行數與各區段表格 `\t` / `\n` 結構 100% 完整存活，無任何壓扁單行現象。
  * **代碼 AST 語意錨點**：`collectFinMindQualityWarnings` 內 緊鄰 `cffCheckWarning.replace` 處、`formatFinMindSection` 全函式輸出陣列組裝邏輯。

---

#### 🔄 維度二：關鍵防禦機制實體存活審查 (AST Defense Invariant Audit) (TC-REG-xx)

* **TC-REG-01：`v3.10.1` 三張白箱副表、`HF-3101-BS-01` 邊界與面額解析存活**
  * **驗證目標**：確認 `parseParValueInfo`、損益白箱 4 欄（含 `'TAX'` 與 `(現流補位)`）、資負白箱 11 欄（非流動科目無 `nameExcludes: ['流動']`、主表 `otherReceivable` 不含 `OtherCurrentFinancialAssets`、主表 `amortizedRaw` 無無保護二次 fallback）與現流 ICF 白箱 4 欄 100% 存活。
  * **代碼 AST 語意錨點**：`parseParValueInfo`、`normalizeFinStatements`、`normalizeBalanceSheet`、`normalizeCashFlow`、`formatFinMindSection` 相關區段。

* **TC-REG-02：資負 14 欄主表結構、CMoney 13 欄及 600ms 輪切與 `flattenTableGrid` 存活**
  * **驗證目標**：確認 FinMind 資負主表維持 14 欄、CMoney `balance-sheet` 維持 13 欄與 `資產 ➔ 負債 ➔ 股東權益 ➔ 資產` 各 `600ms` 輪切與 `長期負債` `!t.includes("一年內")` 排除；`flattenTableGrid` 維持 `maxBodyLen` 裁切寬度。
  * **代碼 AST 語意錨點**：`flattenTableGrid`、`MODULE_REGISTRY['balance-sheet'].domParserFn`、`formatFinMindSection` 資負 14 欄輸出。

* **TC-REG-03：現流季報/半年報首期分流、跳季連續性守衛與 `SCRIPT-FIX-01`~`10` 存活**
  * **驗證目標**：確認 `hasQuarterlyHistory`、`isContinuousPrev = prev !== null && (curQ - prevQ === 1)`、`ocfSingle !== null && capexSingle === null` 補 `0`、`TaiwanStockDividendResult` 5 日除重軟降級、`cff > 0` 假警報抑制、庫藏股扣除流通股數、雙市場掛牌日回溯與部門營收 Q4 勾稽 100% 存活。
  * **代碼 AST 語意錨點**：`normalizeCashFlow`、`normalizeDividend`、`fetchCompanyMarketMeta`、`fetchAllFinMindData`、`MODULE_REGISTRY['revenue-source'].domParserFn`。

* **TC-REG-04：清洗正則安全性與 HTML 轉義消毒複掃**
  * **驗證目標**：全檔案所有正則不得含 `.*`/`.*?` 與 `s` flag 共構、無裸 `\s*`/`\s+`、無空分支；`escapeHtml` 持續覆蓋 UI 輸入與 Worker 遮罩 `MODULE_REGISTRY[currentModKey].label`。
  * **代碼 AST 語意錨點**：`escapeHtml`、`collectFinMindQualityWarnings`、`parseParValueInfo`、`MODULE_REGISTRY['institutional-target']`、`MODULE_REGISTRY['trading-fee']`。

* **TC-REG-05：動態外觀樣式表權重級聯防呆 (CSS Specificity Guard) 與三檔字級相容驗證**
  * **驗證目標**：檢查 `injectStyles()` 確認對 `#cm-main-panel` 之 `top`/`left`、`#acc-etf`/`#acc-finance`/`.cm-stock-only-cb` 之 `display`、`--cm-fs`/`--cm-hfs`、`centerW`/`drawerW`、`selectMaxW`、`.cm-conf-input` 之 `3.4em` 及按鈕態樣未施加 `!important` 鎖死；確認 `#cm-btn`、`.cm-profile-area`、`#cm-single-wrapper`、`#cm-panel-head`、`#cm-status-bar` 保留 `flex-shrink: 0 !important;`；在 `font_offset = 0 / 4 / 8` 三檔下無截斷或重疊。
  * **代碼 AST 語意錨點**：`getDynamicUIParams`、`injectStyles`、`createUI`。

* **TC-REG-06：Userscript 雙層脫困驗證 (`QP-Track1-DualLayer-Rescue`)**
  * **驗證目標**：驗證交接手冊／Console 救援 SOP 支援雙層 Context 執行（於 DevTools 預設 Context 偵測 `ReferenceError` 時輸出降級警告並引導切換至擴充套件沙盒 Context；於擴充套件沙盒 Context 執行 `GM_setValue` 優先寫入與快取清除），且選單命令 `"🔄 重置面板位置 (尋回 UI)"` 與 `"🔓 清除卡住的批次任務"` 於一般環境異常時可正常觸發脫困。
  * **代碼 AST 語意錨點**：`initMainApp` 內 緊鄰 `GM_registerMenuCommand` 兩處與 `orphanTask` 清理處。

---

#### ⚠️ 維度三：架構風險與極端情境識別 (TC-RISK-xx)

* **TC-RISK-01：雙引擎並行超時與 MOPS/FinMind 降級隔離**
  * **推演驗證**：雙引擎模式下 FinMind 逾 `15000ms` 或發生格式化異常時，主分頁捕獲例外後輸出 `buildFinMindDegradedEndLine` 與降級提示，CMoney 主體彙整 100% 保留寫入剪貼簿；MOPS `ajax_t164sb05` 或 `ajax_t164sb03` 逾時時，`mopsStatus` 標記失敗並於表頭提示 `⚠️ 【MOPS 端點降級】`，不連坐中斷 FinMind 5 大核心表。
  * **代碼 AST 語意錨點**：`startRelayBatchScrape` 內 緊鄰 `fmState` 與 `try { const validation =` 處、`fetchAllFinMindData` 內 `mopsStatus` 處。

* **TC-RISK-02：跨分頁接力 Worker 防踩踏、30 秒 Watchdog 與 180 秒孤兒任務清理**
  * **推演驗證**：確認 `startRelayBatchScrape` 與 `startQuickModuleScrape` 於 `batchMonitorTimer` 1000ms 輪詢期間嚴格唯讀 `cm_batch_task`（僅停滯逾 180 秒或完賽時寫回）；Worker `watchdogTimer` 維持 `30000ms` 且末模組設 `active = false` 後單次原子寫回關閉；冷啟動自動清除無 `startedAt` 或逾 180 秒之孤兒 `cm_batch_task`。
  * **代碼 AST 語意錨點**：`startRelayBatchScrape`、`startQuickModuleScrape`、`checkAndExecuteWorkerTask`、`initMainApp` 內 `orphanTask` 處。

* **TC-RISK-03：失焦複製防禦與 `.cm-btn-pulse` 呼吸燈動效**
  * **推演驗證**：獨立補件 (`#cm-btn-finmind-single` 與 `#74` 獨立分支)、快捷單抓與批次彙整結束時，皆經 `writeClipboardWithFocusGuard` 寫入 `GM_setClipboard` 與降級 `navigator.clipboard`；視窗未聚焦 (`!document.hasFocus()`) 時必為 `#cm-btn-recopy` 加入 `.cm-btn-pulse`，點擊 `#cm-btn-recopy` 後移除動效。
  * **代碼 AST 語意錨點**：`writeClipboardWithFocusGuard`、`finishScrape`、`createUI` 內 `#cm-btn-recopy` 點擊事件。

* **TC-RISK-04：高頻連點互斥鎖與按鈕解耦驗證**
  * **推演驗證**：`#cm-btn-finmind-single` 使用專屬 `isFinMindSingleBtnRunning` + `activeStandaloneFmRunId`，不鎖死也不受批次或快捷單抓干擾；而 `isStandaloneFinMindRunning`、`isQuickKlineRunning` 與 `cm_batch_task.active` 相互互斥並同步禁用 `#cm-btn-batch-exec` 與三顆快捷 `[⚡單抓]` 鈕；異常/降級/超時任一路徑均確定釋放按鈕狀態。
  * **代碼 AST 語意錨點**：`createUI` 內 `fmSingleBtn.onclick`、`startQuickModuleScrape`、`startRelayBatchScrape`、`updateVisibility`。

---

#### 🏛️ 維度四：靜態資料庫殘缺自癒推演 (Static Mock Data-Flow Trace) (TC-DEBT-xx)

* **TC-DEBT-01：舊版 `v3.10.1` 快取淘汰與 `mopsStatus` 缺失兜底推演**
  * **推演條件**：模擬 `sessionStorage` 殘留 `cacheVer: '3.10.1'` 之快取物件，或模擬 `fmData.mopsStatus === undefined` 傳入 `collectFinMindQualityWarnings` 與 `formatFinMindSection`。
  * **預期結果**：`getFinMindCache` 因版號不符拒絕命中舊快取；`collectFinMindQualityWarnings` 對缺失 `mopsStatus` 不拋出 `TypeError`，且透過 `q0` / `leaseLiabTotal` 條件安全運行。
  * **代碼 AST 語意錨點**：`getFinMindCache`、`collectFinMindQualityWarnings`。

* **TC-DEBT-02：極端殘缺持久化儲存與兩階段原子匯入推演**
  * **推演條件**：模擬 `panel_pos = null`、`white_list = undefined`（`cm_div_whitelist = ["2330"]`）、`cm_scrape_categories = []`、`cm_hk_single = 123` 及 `applyJsonData({ categories: "invalid" }, true)`。
  * **預期結果**：啟動分別兜底 `{ top: 150, left: 200 }`、`"2330"`、深拷貝 `DEFAULT_CATEGORIES` 覆寫自癒；`matchHotkey` 回傳 `false` 不拋錯；`applyJsonData` 於階段一預檢攔截並零寫入既有 Token 與設定。
  * **代碼 AST 語意錨點**：`initMainApp` 啟動讀取區、`isValidCategoriesStructure`、`applyJsonData`、`setupHotkeySystem`。

* **TC-DEBT-03：全量變數讀寫活性與 Write-Only 檢查**
  * **推演條件**：掃描本版新增與既有一切變數及物件屬性（`mopsStatus` 5 屬性、`cmRow.debtTotal`、`hasWarnings`、`FM_CACHE_VERSION`、`cm_div_whitelist` 等）。
  * **預期結果**：所有寫入之屬性與變數均具備明確讀取消費點，零 Write-Only 殭屍變數（註：於 `#74` 獨立分支結尾處 `if (sb && document.hasFocus()) sb.innerText = statusText; else if (sb && !document.hasFocus()) sb.innerText = statusText;` 雖屬重複條件分支但仍實質賦值 DOM，僅列入 P3 工單衛生觀察項，非 Write-Only 變數）。
  * **代碼 AST 語意錨點**：`fetchAllFinMindData`、`collectFinMindQualityWarnings`、`runStandaloneFinMindValidation`、`runDualSourceValidation`、`startRelayBatchScrape`。

---

### 3. 驗收報告格式要求 (Mandatory Output Schema)

#### 3.1 測試環境與涵蓋範圍總覽
* 顯式確認四項規格定錨：`目標版本號 = 3.10.2` ｜ `目標語系 = JavaScript (Tampermonkey Userscript)` ｜ `By-Design 豁免清單 = 見第 1 小節 5 項` ｜ `Profile = Profile-WebScript`。
* 彙報 Phase 0（0.1 至 0.5 項）排查結果與四大維度總體覆蓋摘要。

#### 3.2 四大維度逐項檢驗表格
| 案例編號 | 檢驗項目與語意錨點 | 靜態推演 / 實證分析 | 四態終審標籤 (`[PASS]` / `[PASS (By-Design)]` / `[PASS (Retired)]` / `[FAIL]` / `[🟡 未決待處置]`) |
| :--- | :--- | :--- | :--- |
| `TC-NEW-01` ~ `TC-DEBT-03` | *(逐項全量展開，嚴禁省略或合併)* | *(對應邏輯驗證與邊界陳述)* | *(嚴禁使用 `[HOLD]`)* |

#### 3.2.1 🕹️ 人類實機操作核對專區 (Manual Live Verification Area)
| 實機項目編號 | 驗證操作目標 | 實體代碼對應邏輯錨點 | 實機回填要求 | 當前專區狀態 |
| :--- | :--- | :--- | :--- | :--- |
| **MV-01** | `2330` 獨立單抓表頭品質警示實測 | `#cm-btn-finmind-single` ➔ `runStandaloneFinMindValidation` ➔ `formatFinMindSection` | 於台積電頁面點擊 `#cm-btn-finmind-single`，貼回報告書前 15 行（驗證無「已略過」靜音，且 `(現流補位)` 告警正確出現在表頭） | 待回填 |
| **MV-02** | 雙引擎彙整「有息負債合計」5% 校驗實測 | `runDualSourceValidation` 錨點 2 `有息負債合計` 檢查區段 | 選取具應付短期票券差異標的（或正常製造業標的＋一檔金控如 `2881`）執行「全方位財報掃描」，貼回報告開頭校驗結果區（驗證差異 `> 5%` 觸發 `🚨` 警報且金控標的略過不誤報） | 待回填 |
| **MV-03** | `0` vs `"-"` 符號附註與 `v3.10.1` 快取淘汰實測 | `getFinMindCache` (`FM_CACHE_VERSION = '3.10.2'`) 與 `formatFinMindSection` 符號說明 | 貼回資負表及現流表末尾附註文字，並驗證舊版快取升級後自動重抓刷新 `mopsStatus` | 待回填 |
| **MV-04** | 三檔字級與動態樣式權重實機驗證 | `getDynamicUIParams`、`injectStyles`、`makeDraggable`、`toggleSideDrawer` | 切換 `font_offset = 0 / 4 / 8` 並拖曳面板及開合抽屜／切換 Token 顯示，確認無截字及無 `!important` 鎖死 | 待回填 |
| **MV-05** (`QP-Track1-DualLayer-Rescue`) | Userscript 雙層脫困雙 Context 實測 | `initMainApp` `GM_registerMenuCommand` 與 Console 雙層救援範本 | 分別於 Chrome F12 Console「`top` 預設 Context」與「Tampermonkey 擴充套件沙盒 Context」執行救援測試語句，貼回 Console 截圖或輸出日誌驗證降級警示與 `GM_*` 生效 | 待回填 |

#### 3.3 🚨 發現之缺陷與異常清單 (Defects & Observations)
* 凡判定 `[FAIL]` 或回報異常者，必須附帶缺陷復現 4 要素（具體代碼位置語意錨點、最小復現邏輯推演、實際行為 vs 預期行為、置信度標記 🔴/🟡/⚪）。
* 安全港備註：`#74` 獨立分支中重複寫法 `if (sb && document.hasFocus()) sb.innerText = statusText; else if (sb && !document.hasFocus()) sb.innerText = statusText;` 屬等價賦值冗餘（不影響任何功能與資料），列為 P3 工單衛生觀察項，嚴禁判 `[FAIL]`。

#### 3.3.1 🧬 清單外白箱代碼缺陷 (Off-List Static Vulnerabilities)
* 專屬匯報 Phase 0（0.1 至 0.5 項）所發現之清單外漏洞或風險。

#### 3.4 最終 PASS / FAIL 簽核結論與發布建議
* 嚴格遵循 **6-A / 6-B 分階段簽核機制**：
  * 當 3.2 表格全量靜態 TC 均達四態閉環（`[PASS]`/`[PASS (By-Design)]`/`[PASS (Retired)]`）且無未決之 🟡 標記時，即刻簽發 **【6-A 技術手冊封存核准】**，解除 ENG 交付責任並移入 3.2.1 `MV-01`～`MV-05` 至 **【6-B 維運追蹤待辦】**。
  * 若存在任何 `[FAIL]` 或 `[🟡 未決待處置]`，嚴禁簽發 6-A，依雙門禁 Fallback 退回修復或補證。

---

# 【叁、 執行輸入區 (Data Input)】

```Text
=== TARGET_VERSION: 3.10.2 ===
=== BASELINE_VERSION: 3.10.1 ===
=== TARGET_LANGUAGE: JavaScript (Tampermonkey Userscript) ===
=== PROFILE_TYPE: Profile-WebScript ===
=== RETIREMENT_REQUESTED: NO ===
=== PRD_ACCEPTANCE_SUMMARY: 1.獨立補件單源自洽(空表與資負會計恆等式檢查)+全域表頭三大品質警示(現流利息補位且排除金融業、cffCheckWarning提昇、MOPS降級提示)；2.雙源校驗錨點2擴充有息負債合計(CM r[7]..r[10] vs FM totalInterestDebt，5%相對閾值，金融業豁免)；3.pickRowNumericValue排除空字串區隔0與null("-")並於資負與現流表尾加註符號說明；4.版本號、FM_CACHE_VERSION與UI標題升版至3.10.2且保留v3.10.1全數防迴歸防線。 ===
=== TARGET_CODE_START ===
{請將隨本任務書附帶上傳之《股市爆料同學會-輔助工具 3.10.2.txt》完整原始碼貼入此處送交 QA 執行白箱與實機核對}
=== TARGET_CODE_END ===
```

---

# 【肆、 跨輪次任務切換解除鎖定協定 (Task Switch Hook)】

本輪 QATP 驗收報告完成且後續接收到技術交接檔特徵文本時，將即時解除鎖定並切換為技術交接文檔審查模式，依軌道等式 `A + B + C + D = N`（及語意錨點無行號、寫讀活性、29 項反向指標、雙層救援 Context 可行性與安全港條款）進行審計並產出《技術交接文檔簽核報告》。