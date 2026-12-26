#Requires AutoHotkey v2.0
#SingleInstance Ignore
; Version: 1.4.1.3


; ==============================================================================
; 🎨 專屬圖示載入 (圖檔與音效\il7nfw...ico)
; ==============================================================================
DllCall("shell32\SetCurrentProcessExplicitAppUserModelID", "WStr", "Probe.v1")


IcoFile := A_ScriptDir . "\圖檔與音效\il7nfw_fotor_agent_2026-12-13_ico_128x128.ico"
if FileExist(IcoFile) {
    TraySetIcon(IcoFile)
}


; ==============================================================================
; ⚙️ 配置讀取（純 UTF-8 無 BOM + Big5 無痛遷移，全碼禁用 IniRead / IniWrite）
; ==============================================================================
IniFile := A_ScriptDir . "\launcher_config.ini"


DefaultBraveExe   := "E:\備份\Desktop\瀏覽器\Brave\brave.exe"
DefaultFirefoxExe := "E:\備份\Desktop\瀏覽器\FirefoxPortable\FirefoxPortable.exe"


ConfigLines := []
ConfigMap   := Map()
ConfigMap.CaseSense := "Off"


LoadConfig(IniFile)


BraveExe          := GetConfigVal("Settings", "BraveExe", DefaultBraveExe)
BravePort         := ParsePort(GetConfigVal("Settings", "BravePort", "9222"), 9222)
FirefoxExe        := GetConfigVal("Settings", "FirefoxExe", DefaultFirefoxExe)
FirefoxPort       := ParsePort(GetConfigVal("Settings", "FirefoxPort", "9223"), 9223)
DefaultWatchDir   := GetConfigVal("Settings", "WatchDir", "F:\IDM下載")
DefaultExt        := GetConfigVal("Settings", "Extension", "js")
DefaultHotkey     := GetConfigVal("Settings", "Hotkey", "sc122")
DefaultSoundStart := GetConfigVal("Settings", "SoundStart", "圖檔與音效\clear-combo-7.mp3")
DefaultSoundDone  := GetConfigVal("Settings", "SoundDone", "圖檔與音效\Fanfare 1.wma")


if (Trim(BraveExe) == "")
    BraveExe := DefaultBraveExe
if (Trim(FirefoxExe) == "")
    FirefoxExe := DefaultFirefoxExe
if (Trim(DefaultHotkey) == "")
    DefaultHotkey := "sc122"
if (Trim(DefaultWatchDir) == "")
    DefaultWatchDir := "F:\IDM下載"
if (Trim(DefaultExt) == "")
    DefaultExt := "js"


; 引擎組態抽象結構（預留未來拆分 HotkeyBrave / HotkeyFirefox 擴充空間）
EngineRegistry := Map(
    "brave", {
        id: "brave",
        label: "Brave",
        port: BravePort,
        exe: BraveExe,
        hotkey: DefaultHotkey
    },
    "firefox", {
        id: "firefox",
        label: "Firefox",
        port: FirefoxPort,
        exe: FirefoxExe,
        hotkey: DefaultHotkey
    }
)


DispatcherJs        := A_ScriptDir . "\probe-dispatcher.js"
CurrentActiveHotkey := ""
CurrentEngine       := "brave" ; 生命週期鐵律：每次啟動固定預設選取 Brave
IsDispatching       := false
FirefoxVer          := GetFirefoxRealVersion(FirefoxExe)


; ==============================================================================
; 🖥️ GUI 介面建置（v1.4.1.3 不記憶同源目標網址列 + 雙引擎切換 + 多媒體鍵提示）
; ==============================================================================
MainGui := Gui("+AlwaysOnTop", "🚀 前哨探針‧最新檔案自動發射器 (雙引擎守護版 v1.4.1.3)")
MainGui.SetFont("s10", "Microsoft JhengHei")


; 1. 目錄配置
MainGui.Add("Text", "w480", "【監控下載資料夾】")
EditDir := MainGui.Add("Edit", "w390 r1", DefaultWatchDir)
BtnBrowseDir := MainGui.Add("Button", "x+10 w80", "瀏覽...")


; 1.5 指定目標網址列（嚴禁記憶：每次啟動空白，不讀寫 INI）
MainGui.Add("Text", "xm y+12 w480", "【指定目標網址 (選填，同源才覆寫，關閉即清空)】：")
EditTargetUrl := MainGui.Add("Edit", "xm y+4 w370 r1", "")
BtnPasteUrl   := MainGui.Add("Button", "x+6 w50", "貼上")
BtnClearUrl   := MainGui.Add("Button", "x+4 w50", "清空")


; 2. 副檔名與快捷鍵
MainGui.Add("Text", "xm y+15", "【目標副檔名】：")
DDLExt := MainGui.Add("DropDownList", "x+5 w90", ["js", "py", "ahk2", "ahk", "*"])
for index, item in ["js", "py", "ahk2", "ahk", "*"] {
    if (item = DefaultExt) {
        DDLExt.Choose(index)
        break
    }
}


MainGui.Add("Text", "x+15", "【快捷鍵】：")
EditHK := MainGui.Add("Edit", "x+5 w90 Center", DefaultHotkey)
BtnApplyHK := MainGui.Add("Button", "x+5 w75", "套用熱鍵")


HotkeyHintText := MainGui.Add("Text", "xm y+6 w480 cGray", FormatHotkeyHintLine(DefaultHotkey))


; 3. 雙音效配置 (留空即代表不發聲)
MainGui.Add("Text", "xm y+12", "【出門音效 (開始)】：")
EditSoundStart := MainGui.Add("Edit", "x+5 w220 r1", DefaultSoundStart)
BtnBrowseSnd1  := MainGui.Add("Button", "x+5 w60", "瀏覽")
BtnTestSnd1    := MainGui.Add("Button", "x+5 w65", "試聽 ▶")


MainGui.Add("Text", "xm y+10", "【回來音效 (完成)】：")
EditSoundDone  := MainGui.Add("Edit", "x+5 w220 r1", DefaultSoundDone)
BtnBrowseSnd2  := MainGui.Add("Button", "x+5 w60", "瀏覽")
BtnTestSnd2    := MainGui.Add("Button", "x+5 w65", "試聽 ▶")


; 4. 目標瀏覽器切換列（置於回來音效下方、發射按鈕正上方）
MainGui.Add("Text", "xm y+14", "【目標瀏覽器】：")
RadioBrave     := MainGui.Add("Radio", "x+6 yp Checked", "🦁 Brave (" . BravePort . ")")
RadioFirefox   := MainGui.Add("Radio", "x+10 yp", "🦊 Firefox (" . FirefoxPort . ")")
TextFirefoxVer := MainGui.Add("Text", "x+8 yp w100 cGray", FormatVersionBadge(FirefoxVer))


; 5. 發射按鈕與狀態欄
BtnLaunch  := MainGui.Add("Button", "xm y+16 w480 h45 Default", BuildLaunchButtonText(CurrentEngine, DefaultHotkey))
StatusText := MainGui.Add("Text", "xm y+10 w480 cGray", "狀態：初始化檢查中...")


; 事件綁定
BtnBrowseDir.OnEvent("Click", (*) => SelectFolder())
BtnPasteUrl.OnEvent("Click", (*) => PasteTargetUrl())
BtnClearUrl.OnEvent("Click", (*) => ClearTargetUrl())
BtnApplyHK.OnEvent("Click", (*) => ApplyHotkeyFromUI())
BtnBrowseSnd1.OnEvent("Click", (*) => SelectSoundFile(EditSoundStart))
BtnTestSnd1.OnEvent("Click", (*) => PlaySelectedSound(EditSoundStart.Value))
BtnBrowseSnd2.OnEvent("Click", (*) => SelectSoundFile(EditSoundDone))
BtnTestSnd2.OnEvent("Click", (*) => PlaySelectedSound(EditSoundDone.Value))
RadioBrave.OnEvent("Click", (*) => OnEngineChanged("brave"))
RadioFirefox.OnEvent("Click", (*) => OnEngineChanged("firefox"))
BtnLaunch.OnEvent("Click", (*) => TriggerDispatch())
MainGui.OnEvent("Close", (*) => SaveAndExit())


MainGui.Show()
RegisterNewHotkey(DefaultHotkey)


; 啟動時僅自檢 Brave 9222 除錯狀態（不彈窗問 Firefox）
if !EnsureBraveDebug(true) {
    UpdateStatus("⚠️ 注意：Brave 尚未開啟 " . BravePort . " 除錯模式（發射時將再次確認）", "Red")
} else {
    UpdateStatus("就緒待命中！快捷鍵 [" . CurrentActiveHotkey . "] (Brave " . BravePort . " 通道正常)", "Green")
}


; ==============================================================================
; 🔀 引擎切換與版本探測（切換時禁止彈窗，僅秒測並更新狀態）
; ==============================================================================
OnEngineChanged(engineId) {
    global CurrentEngine, CurrentActiveHotkey, BravePort, FirefoxPort, FirefoxExe, FirefoxVer, TextFirefoxVer


    CurrentEngine := engineId
    hk := (CurrentActiveHotkey != "") ? CurrentActiveHotkey : EditHK.Value
    BtnLaunch.Text := BuildLaunchButtonText(CurrentEngine, hk)


    if (CurrentEngine == "firefox") {
        FirefoxVer := GetFirefoxRealVersion(FirefoxExe)
        TextFirefoxVer.Text := FormatVersionBadge(FirefoxVer)
        if (IsFirefoxPortAlive()) {
            UpdateStatus("就緒待命中！快捷鍵 [" . hk . "] (Firefox " . FirefoxPort . " 通道正常)", "Green")
        } else {
            UpdateStatus("Firefox " . FirefoxPort . " 未就緒（發射時將自動確認）", "Red")
        }
    } else {
        if (IsBravePortAlive()) {
            UpdateStatus("就緒待命中！快捷鍵 [" . hk . "] (Brave " . BravePort . " 通道正常)", "Green")
        } else {
            UpdateStatus("Brave " . BravePort . " 未就緒（發射時將自動確認）", "Red")
        }
    }
}


GetFirefoxRealVersion(exePath) {
    if (Trim(exePath) == "")
        return "版本未知"


    SplitPath(exePath, &fileName, &dirPath)
    candidates := []
    if (StrLower(fileName) != "firefox.exe") {
        candidates.Push(dirPath . "\App\firefox64\firefox.exe")
        candidates.Push(dirPath . "\App\firefox\firefox.exe")
    }
    candidates.Push(exePath)


    for _, path in candidates {
        if FileExist(path) {
            try {
                ver := Trim(FileGetVersion(path))
                if (ver != "")
                    return ver
            }
        }
    }
    return "版本未知"
}


FormatVersionBadge(verStr) {
    return (verStr == "版本未知" || verStr == "") ? "[版本未知]" : "[v" . verStr . "]"
}


; ==============================================================================
; 🛡️ 雙引擎除錯通道自檢與溫和重啟守護
; ==============================================================================
IsBravePortAlive() {
    global BravePort
    try {
        http := ComObject("WinHttp.WinHttpRequest.5.1")
        http.Open("GET", "http://127.0.0.1:" . BravePort . "/json/version", false)
        http.SetTimeouts(300, 300, 300, 300)
        http.Send()
        return (http.Status == 200)
    } catch {
        return false
    }
}


IsFirefoxPortAlive() {
    global FirefoxPort
    try {
        http := ComObject("WinHttp.WinHttpRequest.5.1")
        http.Open("GET", "http://127.0.0.1:" . FirefoxPort . "/", false)
        http.SetTimeouts(300, 300, 300, 300)
        http.Send()
        return (http.Status == 200)
    } catch {
        return false
    }
}


EnsureBraveDebug(isStartup := false) {
    global BraveExe, BravePort


    ; 1. 端口活著就直接秒過（耗時約 1~3ms）
    if (IsBravePortAlive())
        return true


    if !FileExist(BraveExe) {
        MsgBox("找不到免安裝版 Brave 執行檔：`n" . BraveExe, "路徑錯誤", 0x10 | 0x40000)
        return false
    }


    ; 2. 端口沒開，依 Brave 是否已運行分別詢問
    if ProcessExist("brave.exe") {
        msg := isStartup
            ? "偵測到 Brave 正在運行，但未開啟 " . BravePort . " 除錯端口。`n`n是否自動重啟 Brave 並開啟除錯模式？"
            : "偵測到 Brave 目前處於【未除錯狀態】（可能剛由排程重啟過）。`n`n是否立即重啟 Brave 開啟 " . BravePort . " 端口後繼續發射？"
        ans := MsgBox(msg, "Brave 除錯啟動檢查", 0x4 | 0x20 | 0x40000)
        if (ans = "No")
            return false


        UpdateStatus("🔄 正在溫和關閉並重啟 Brave (" . BravePort . ")...", "Blue")
        ; 先溫和關閉，放寬至 8 秒（40 x 200ms），減少髒關閉與保護網頁暫存
        try RunWait('taskkill /IM brave.exe', , 'Hide')
        loop 40 {
            if !ProcessExist("brave.exe")
                break
            Sleep(200)
        }
        ; 若逾時仍有殘留進程，跳出置頂確認詢問是否強制清理
        if ProcessExist("brave.exe") {
            forceAns := MsgBox(
                "Brave 溫和關閉超過 8 秒仍有殘留進程（可能出現關閉確認視窗或背景程序尚未釋放）。`n`n"
                . "是否強制結束殘留的 brave.exe 進程？`n"
                . "（選「否」將取消本次發射，方便您手動關閉保護資料）",
                "Brave 殘留進程確認",
                0x4 | 0x30 | 0x40000
            )
            if (forceAns != "Yes")
                return false


            loop 15 {
                if !ProcessExist("brave.exe")
                    break
                try ProcessClose("brave.exe")
                Sleep(200)
            }
            if ProcessExist("brave.exe") {
                MsgBox("仍有無法結束的 brave.exe 殘留進程，請手動關閉後再試。", "清理未完全", 0x30 | 0x40000)
                return false
            }
        }
    } else {
        msg := isStartup
            ? "Brave 尚未開啟（" . BravePort . " 除錯通道未就緒）。`n`n是否立即以除錯模式啟動 Brave？"
            : "Brave 尚未開啟，無法注入探針。`n`n是否立即以除錯模式啟動 Brave 後繼續發射？"
        ans := MsgBox(msg, "Brave 除錯啟動檢查", 0x4 | 0x20 | 0x40000)
        if (ans = "No")
            return false


        UpdateStatus("🚀 正在啟動除錯模式 Brave (Port " . BravePort . ")...", "Blue")
    }


    ; 3. 帶參數啟動免安裝版 Brave（鐵律：絕不混加 --user-data-dir）
    Run('"' . BraveExe . '" --remote-debugging-port=' . BravePort)


    ; 4. 等待端口就緒（最多 10 秒）
    loop 20 {
        Sleep(500)
        if (IsBravePortAlive()) {
            Sleep(1200) ; 給剛重啟的還原分頁一點就緒緩衝
            TrayTip("✅ Brave 除錯通道已就緒 (Port " . BravePort . ")", "前哨發射器", 1)
            return true
        }
    }


    MsgBox("Brave 已啟動，但 " . BravePort . " 端口逾時未響應，請檢查防火牆或殘留進程。", "連線逾時", 0x30 | 0x40000)
    return false
}


EnsureFirefoxDebug() {
    global FirefoxExe, FirefoxPort


    ; 1. 端口活著就直接秒過
    if (IsFirefoxPortAlive())
        return true


    if !FileExist(FirefoxExe) {
        MsgBox("找不到免安裝版 Firefox 執行檔：`n" . FirefoxExe, "路徑錯誤", 0x10 | 0x40000)
        return false
    }


    ; 2. 依 firefox.exe 進程狀態詢問（外殼啟動後會退出，固定偵測 firefox.exe）
    if ProcessExist("firefox.exe") {
        msg := "偵測到 Firefox 正在運行，但未開啟 " . FirefoxPort . " 除錯端口。`n`n是否溫和重啟 Firefox 並開啟 WebDriver BiDi (" . FirefoxPort . ") 後繼續發射？"
        ans := MsgBox(msg, "Firefox 除錯啟動檢查", 0x4 | 0x20 | 0x40000)
        if (ans = "No")
            return false


        UpdateStatus("🔄 正在溫和關閉並重啟 Firefox (" . FirefoxPort . ")...", "Blue")
        try RunWait('taskkill /IM firefox.exe', , 'Hide')
        loop 50 { ; 放寬至 10 秒，讓 FirefoxPortable 充裕寫回 Profile
            if !ProcessExist("firefox.exe")
                break
            Sleep(200)
        }


        ; 溫和關閉防呆：嚴禁強殺，保護未儲存分頁與帳號狀態
        if ProcessExist("firefox.exe") {
            MsgBox(
                "Firefox 關閉逾時（可能出現「關閉多個分頁」確認視窗或正在寫入設定檔）。`n`n"
                . "為保護您的未儲存分頁與帳號登入態，系統不會強制結束進程。`n"
                . "請手動關閉 Firefox 後再重新發射！",
                "請手動關閉 Firefox",
                0x30 | 0x40000
            )
            return false
        }
    } else {
        msg := "Firefox 尚未開啟（" . FirefoxPort . " 除錯通道未就緒）。`n`n是否立即以除錯模式啟動 Firefox 後繼續發射？"
        ans := MsgBox(msg, "Firefox 除錯啟動檢查", 0x4 | 0x20 | 0x40000)
        if (ans = "No")
            return false


        UpdateStatus("🚀 正在啟動除錯模式 Firefox (Port " . FirefoxPort . ")...", "Blue")
    }


    ; 3. 帶參數啟動免安裝版 Firefox
    Run('"' . FirefoxExe . '" --remote-debugging-port=' . FirefoxPort)


    ; 4. 等待端口就緒（最多 10 秒）
    loop 20 {
        Sleep(500)
        if (IsFirefoxPortAlive()) {
            Sleep(2000) ; 給剛重啟的還原分頁多一點緩衝，配合調度器端就緒檢查雙保險
            TrayTip("✅ Firefox 除錯通道已就緒 (Port " . FirefoxPort . ")", "前哨發射器", 1)
            return true
        }
    }


    MsgBox("Firefox 已啟動，但 " . FirefoxPort . " 端口逾時未響應，請檢查防火牆或殘留進程。", "連線逾時", 0x30 | 0x40000)
    return false
}


; ==============================================================================
; 🔊 智慧音效播放核心（留空不播、支援系統音與相對路徑）
; ==============================================================================
PlaySelectedSound(soundPath) {
    soundPath := Trim(soundPath)
    if (soundPath == "")
        return


    if (SubStr(soundPath, 1, 1) == "*") {
        SoundPlay(soundPath)
        return
    }


    fullPath := soundPath
    if !FileExist(fullPath) {
        fullPath := A_ScriptDir . "\" . soundPath
    }


    if FileExist(fullPath) {
        try {
            SoundPlay(fullPath)
        }
    }
}


; ==============================================================================
; 🚀 發射調度與進程生命週期同步（雙軌分流 + 互斥鎖 + 單選鎖定 + 剪貼簿專碼3）
; ==============================================================================
TriggerDispatch(*) {
    global CurrentEngine, BravePort, FirefoxPort, DispatcherJs, EditTargetUrl, IsDispatching
    global RadioBrave, RadioFirefox


    if (IsDispatching) {
        UpdateStatus("⏳ 已有探針執行中，請稍候完成後再發射！", "Blue")
        return
    }


    IsDispatching := true
    RadioBrave.Enabled := false
    RadioFirefox.Enabled := false
    try {
        activeEngine := CurrentEngine
        engineLabel  := (activeEngine == "firefox") ? "Firefox" : "Brave"
        targetPort   := (activeEngine == "firefox") ? FirefoxPort : BravePort


        watchDir := EditDir.Value
        ext := DDLExt.Text


        if !DirExist(watchDir) {
            UpdateStatus("❌ 目錄不存在：" . watchDir, "Red")
            return
        }


        latestTime := 0
        latestFile := ""
        searchPattern := RTrim(watchDir, "\") . "\*." . ext


        Loop Files, searchPattern, "F" {
            if (A_LoopFileTimeModified > latestTime) {
                latestTime := A_LoopFileTimeModified
                latestFile := A_LoopFileFullPath
            }
        }


        if (latestFile == "") {
            UpdateStatus("⚠️ 在目錄中找不到任何 *." . ext . " 檔案！", "Red")
            return
        }


        SplitPath(latestFile, &fileName, , &fileExt)
        lowerExt := StrLower(fileExt)
        usesDispatcher := (lowerExt != "ahk2" && lowerExt != "ahk" && lowerExt != "py")
        overrideUrl := StrReplace(StrReplace(StrReplace(Trim(EditTargetUrl.Value, ' `t`r`n"'), "`r", ""), "`n", ""), '"', "")


        ; 🛡️ 執行期檢查：凡交由 probe-dispatcher.js 調度之檔案，皆先檢查對應瀏覽器除錯通道
        if (usesDispatcher) {
            if (activeEngine == "firefox") {
                if !EnsureFirefoxDebug() {
                    UpdateStatus("⛔ 已取消發射：Firefox 未開啟 " . FirefoxPort . " 除錯端口", "Red")
                    return
                }
            } else {
                if !EnsureBraveDebug(false) {
                    UpdateStatus("⛔ 已取消發射：Brave 未開啟 " . BravePort . " 除錯端口", "Red")
                    return
                }
            }


            if !FileExist(DispatcherJs) {
                MsgBox("找不到調度器核心檔案：`n" . DispatcherJs, "錯誤", 0x10 | 0x40000)
                return
            }
        }


        UpdateStatus("🚀 [出發 ➔ " . engineLabel . "] 鎖定：" . fileName . " 執行中...", "Blue")


        ; 🔔 1. 播放「出門音效」
        PlaySelectedSound(EditSoundStart.Value)
        TrayTip("任務出發 (" . engineLabel . ")：`n" . fileName, "前哨執行中...", 1)


        ; ⏳ 2. 同步執行（調度器直呼 Node，非探針腳本採獨立安全執行）
        exitCode := 0
        if (usesDispatcher) {
            cmd := 'node "' . DispatcherJs . '" "' . latestFile . '" --engine=' . activeEngine . ' --port=' . targetPort
            if (overrideUrl != "") {
                cmd .= ' --override-url="' . overrideUrl . '"'
            }
            try {
                exitCode := RunWait(cmd, A_ScriptDir, "Hide")
            } catch as err {
                UpdateStatus("❌ 無法啟動 Node.js：" . err.Message, "Red")
                MsgBox("無法執行 Node.js 調度器，請確認環境已安裝 Node.js 並加入 PATH。`n`n詳細訊息：" . err.Message, "執行失敗", 0x10 | 0x40000)
                return
            }
        } else if (lowerExt == "ahk2" || lowerExt == "ahk") {
            try {
                exitCode := RunWait('"' . latestFile . '"', A_ScriptDir)
            } catch as err {
                UpdateStatus("❌ 無法啟動 AHK 腳本：" . err.Message, "Red")
                MsgBox("無法執行 AHK 腳本：`n" . latestFile . "`n`n詳細訊息：" . err.Message, "執行失敗", 0x10 | 0x40000)
                return
            }
        } else if (lowerExt == "py") {
            try {
                exitCode := RunWait(A_ComSpec . ' /c python "' . latestFile . '"', A_ScriptDir)
            } catch as err {
                UpdateStatus("❌ 無法啟動 Python 腳本：" . err.Message, "Red")
                MsgBox("無法執行 Python 腳本，請確認環境已安裝 Python 並加入 PATH。`n`n詳細訊息：" . err.Message, "執行失敗", 0x10 | 0x40000)
                return
            }
        }


        ; 🎺 3. 依是否由調度器執行分流狀態回報
        if (usesDispatcher) {
            if (exitCode == 0) {
                PlaySelectedSound(EditSoundDone.Value)
                UpdateStatus("🎉 [" . engineLabel . " 回來了] 已寫入剪貼簿！可直接 Ctrl+V 貼上", "Green")
                TrayTip("✅ " . engineLabel . " 探針完成！已覆蓋剪貼簿", "請 Ctrl+V 交卷", 1)
            } else if (exitCode == 3) {
                UpdateStatus("⚠️ [" . engineLabel . "] 探針完成但剪貼簿寫入失敗，請改開 probe_result.json", "Red")
                TrayTip("⚠️ " . engineLabel . " 剪貼簿寫入失敗", "請改開 probe_result.json 取用結果", 2)
            } else {
                UpdateStatus("❌ [" . engineLabel . "] 執行異常結束 (ExitCode: " . exitCode . ")", "Red")
            }
        } else {
            if (exitCode == 0) {
                PlaySelectedSound(EditSoundDone.Value)
                UpdateStatus("🎉 [" . engineLabel . "] 腳本執行完成（非探針調度，未更動剪貼簿）", "Green")
                TrayTip("✅ 腳本執行完成", fileName . " 已執行完畢（未更動剪貼簿）", 1)
            } else {
                UpdateStatus("❌ [" . engineLabel . "] 腳本執行異常結束 (ExitCode: " . exitCode . ")", "Red")
            }
        }
    } finally {
        RadioBrave.Enabled := true
        RadioFirefox.Enabled := true
        IsDispatching := false
    }
}


; ==============================================================================
; 🛠️ 目標網址列、熱鍵、多媒體鍵提示與 UI 輔助函式
; ==============================================================================
PasteTargetUrl() {
    global EditTargetUrl
    cleaned := StrReplace(StrReplace(StrReplace(Trim(A_Clipboard, " `t`r`n"), "`r", ""), "`n", ""), '"', "")
    EditTargetUrl.Value := cleaned
}


ClearTargetUrl() {
    global EditTargetUrl
    EditTargetUrl.Value := ""
}


NormalizeHotkeyKey(keyStr) {
    k := StrLower(Trim(keyStr))
    if (k == "")
        return ""


    if RegExMatch(k, "^([*~$]*)([\^\!\+\#]*)(.+)$", &m) {
        prefix := m[1]
        mods   := m[2]
        rest   := m[3]


        orderedPrefix := ""
        for _, p in ["*", "~", "$"] {
            if InStr(prefix, p)
                orderedPrefix .= p
        }


        orderedMods := ""
        for _, sym in ["^", "!", "+", "#"] {
            if InStr(mods, sym)
                orderedMods .= sym
        }
        return orderedPrefix . orderedMods . rest
    }
    return k
}


IsSameHotkeyBaseVariant(normA, normB) {
    if (normA == "" || normB == "")
        return false
    baseA := RegExReplace(normA, "^(\*?)[~$]+", "$1")
    baseB := RegExReplace(normB, "^(\*?)[~$]+", "$1")
    return (baseA == baseB)
}


GetHotkeyMediaMeta(keyStr) {
    clean := StrLower(Trim(keyStr))
    baseKey := RegExReplace(clean, "^[*~$\^\!\+\#]+", "")
    switch baseKey {
        case "sc122", "media_play_pause":
            return { icon: "⏯", label: "⏯ 播放/暫停" }
        case "sc110", "media_prev":
            return { icon: "⏮", label: "⏮ 上一首" }
        case "sc119", "media_next":
            return { icon: "⏭", label: "⏭ 下一首" }
        case "sc124", "media_stop":
            return { icon: "⏹", label: "⏹ 停止" }
        default:
            return { icon: "", label: "" }
    }
}


FormatHotkeyHintLine(keyStr) {
    k := Trim(keyStr)
    if (k == "")
        return "💡 熱鍵提示：未設定"
    meta := GetHotkeyMediaMeta(k)
    if (meta.label != "")
        return "💡 熱鍵提示：" . k . " ➔ " . meta.label
    return "💡 熱鍵提示：目前綁定 [" . k . "]"
}


BuildLaunchButtonText(engineId, keyStr) {
    engineLabel := (engineId == "firefox") ? "Firefox" : "Brave"
    k := Trim(keyStr)
    meta := GetHotkeyMediaMeta(k)
    hkDisplay := (meta.icon != "") ? (k . " " . meta.icon) : k
    return "🎯 立即發射至 " . engineLabel . " (" . hkDisplay . ")"
}


RegisterNewHotkey(keyStr) {
    global CurrentActiveHotkey, CurrentEngine, BtnLaunch, HotkeyHintText
    keyStr := Trim(keyStr)
    if (keyStr == "")
        return false


    oldHotkey := CurrentActiveHotkey
    normNew := NormalizeHotkeyKey(keyStr)
    normOld := NormalizeHotkeyKey(oldHotkey)


    try {
        Hotkey(keyStr, (*) => TriggerDispatch(), "On")
        offWarn := ""
        if (oldHotkey != "" && !IsSameHotkeyBaseVariant(normOld, normNew)) {
            try {
                Hotkey(oldHotkey, "Off")
            } catch as offErr {
                offWarn := "舊熱鍵 [" . oldHotkey . "] 停用失敗：" . offErr.Message
            }
        }
        CurrentActiveHotkey := keyStr
        BtnLaunch.Text := BuildLaunchButtonText(CurrentEngine, CurrentActiveHotkey)
        HotkeyHintText.Text := FormatHotkeyHintLine(CurrentActiveHotkey)
        if (offWarn != "") {
            UpdateStatus("⚠️ 新熱鍵 [" . CurrentActiveHotkey . "] 已綁定，但" . offWarn, "Red")
        } else {
            UpdateStatus("快捷鍵成功綁定為：[" . CurrentActiveHotkey . "]", "Green")
        }
        return true
    } catch {
        if (oldHotkey != "") {
            try Hotkey(oldHotkey, "On")
            CurrentActiveHotkey := oldHotkey
            UpdateStatus("❌ 快捷鍵語法錯誤或衝突：" . keyStr . "（已保留原熱鍵 [" . oldHotkey . "]）", "Red")
        } else {
            UpdateStatus("❌ 快捷鍵語法錯誤或衝突：" . keyStr, "Red")
        }
        return false
    }
}


ApplyHotkeyFromUI(*) {
    if RegisterNewHotkey(EditHK.Value) {
        SaveCurrentConfig()
        TrayTip("快捷鍵更新為：" . EditHK.Value, "前哨發射器", 1)
    }
}


SelectFolder() {
    selected := DirSelect("*" . EditDir.Value, 3, "請選取下載資料夾：")
    if (selected != "")
        EditDir.Value := selected
}


SelectSoundFile(editCtrl) {
    selected := FileSelect(3, A_ScriptDir . "\圖檔與音效", "選取音效檔案 (或按取消留空)", "音訊檔案 (*.wma; *.wav; *.mp3)")
    if (selected != "") {
        if InStr(selected, A_ScriptDir . "\") {
            selected := StrReplace(selected, A_ScriptDir . "\", "")
        }
        editCtrl.Value := selected
        PlaySelectedSound(selected)
    }
}


UpdateStatus(msg, color := "Black") {
    StatusText.SetFont("c" . color)
    StatusText.Text := "狀態：" . msg
}


ParsePort(valStr, fallbackPort) {
    v := Trim(valStr)
    if (RegExMatch(v, "^\d+$")) {
        p := Integer(v)
        if (p >= 1 && p <= 65535)
            return p
    }
    return fallbackPort
}


; ==============================================================================
; 📄 純 UTF-8 無 BOM 配置讀寫核心（含 Big5 自動偵測遷移與未知鍵保留）
; ==============================================================================
LoadConfig(iniPath) {
    global ConfigLines, ConfigMap
    ConfigLines := []
    ConfigMap := Map()
    ConfigMap.CaseSense := "Off"


    if !FileExist(iniPath)
        return


    needsMigrate := false
    text := ReadIniTextAuto(iniPath, &needsMigrate)
    if (text == "")
        return


    currentSection := ""
    Loop Parse, text, "`n", "`r" {
        line := A_LoopField
        trimmed := Trim(line)


        if (trimmed == "" || SubStr(trimmed, 1, 1) == ";" || SubStr(trimmed, 1, 1) == "#") {
            ConfigLines.Push({ type: "raw", section: currentSection, raw: line })
            continue
        }


        if RegExMatch(trimmed, "^\[([^\]]+)\]$", &secMatch) {
            currentSection := Trim(secMatch[1])
            EnsureSectionMap(currentSection)
            ConfigLines.Push({ type: "section", section: currentSection, raw: line })
            continue
        }


        eqPos := InStr(line, "=")
        if (eqPos > 0) {
            rawKey := Trim(SubStr(line, 1, eqPos - 1))
            rawVal := Trim(SubStr(line, eqPos + 1), " `t")
            if (rawKey != "") {
                secMap := EnsureSectionMap(currentSection)
                secMap[rawKey] := rawVal
                ConfigLines.Push({ type: "kv", section: currentSection, key: rawKey, raw: line })
                continue
            }
        }


        ConfigLines.Push({ type: "raw", section: currentSection, raw: line })
    }


    if (needsMigrate) {
        SaveConfig(iniPath, Map())
    }
}


ReadIniTextAuto(filePath, &needsMigrate) {
    needsMigrate := false
    f := FileOpen(filePath, "r")
    if !f
        return ""


    rawSize := f.Length
    if (rawSize <= 0) {
        f.Close()
        return ""
    }


    buf := Buffer(rawSize)
    bytesRead := f.RawRead(buf, rawSize)
    f.Close()
    if (bytesRead <= 0)
        return ""


    offset := 0
    hasUtf8Bom := false
    if (bytesRead >= 3 && NumGet(buf, 0, "UChar") == 0xEF && NumGet(buf, 1, "UChar") == 0xBB && NumGet(buf, 2, "UChar") == 0xBF) {
        offset := 3
        hasUtf8Bom := true
    }


    ptr := buf.Ptr + offset
    len := bytesRead - offset
    if (len <= 0) {
        if (hasUtf8Bom)
            needsMigrate := true
        return ""
    }


    cch := DllCall("kernel32\MultiByteToWideChar", "UInt", 65001, "UInt", 0x00000008, "Ptr", ptr, "Int", len, "Ptr", 0, "Int", 0, "Int")
    if (cch > 0) {
        wbuf := Buffer(cch * 2)
        DllCall("kernel32\MultiByteToWideChar", "UInt", 65001, "UInt", 0x00000008, "Ptr", ptr, "Int", len, "Ptr", wbuf, "Int", cch, "Int")
        text := StrGet(wbuf, cch, "UTF-16")
        if (hasUtf8Bom || (SubStr(text, 1, 1) == Chr(0xFEFF))) {
            needsMigrate := true
            text := LTrim(text, Chr(0xFEFF))
        }
        return text
    }


    cchAnsi := DllCall("kernel32\MultiByteToWideChar", "UInt", 0, "UInt", 0, "Ptr", buf.Ptr, "Int", bytesRead, "Ptr", 0, "Int", 0, "Int")
    if (cchAnsi > 0) {
        wbuf := Buffer(cchAnsi * 2)
        DllCall("kernel32\MultiByteToWideChar", "UInt", 0, "UInt", 0, "Ptr", buf.Ptr, "Int", bytesRead, "Ptr", wbuf, "Int", cchAnsi, "Int")
        needsMigrate := true
        return LTrim(StrGet(wbuf, cchAnsi, "UTF-16"), Chr(0xFEFF))
    }


    return ""
}


EnsureSectionMap(secName) {
    global ConfigMap
    if !ConfigMap.Has(secName) {
        m := Map()
        m.CaseSense := "Off"
        ConfigMap[secName] := m
    }
    return ConfigMap[secName]
}


GetConfigVal(secName, keyName, defaultVal := "") {
    global ConfigMap
    if ConfigMap.Has(secName) {
        secMap := ConfigMap[secName]
        if secMap.Has(keyName)
            return secMap[keyName]
    }
    return defaultVal
}


SaveConfig(iniPath, updatesBySection) {
    global ConfigLines, ConfigMap


    pendingBySection := Map()
    pendingBySection.CaseSense := "Off"


    for secName, kvMap in updatesBySection {
        secMap := EnsureSectionMap(secName)
        pend := Map()
        pend.CaseSense := "Off"
        for k, v in kvMap {
            secMap[k] := v
            pend[k] := v
        }
        pendingBySection[secName] := pend
    }


    outLines := []
    seenSections := Map()
    seenSections.CaseSense := "Off"
    currentSection := ""


    FlushPendingForSection := (secName) => (
        (secName != "" && pendingBySection.Has(secName) && pendingBySection[secName].Count > 0)
            ? AppendPendingLines(outLines, pendingBySection[secName])
            : 0
    )


    for _, item in ConfigLines {
        if (item.type == "section") {
            FlushPendingForSection(currentSection)
            currentSection := item.section
            seenSections[currentSection] := true
            outLines.Push(item.raw)
        } else if (item.type == "kv") {
            sec := item.section
            k := item.key
            if (pendingBySection.Has(sec) && pendingBySection[sec].Has(k)) {
                outLines.Push(k . "=" . pendingBySection[sec][k])
                pendingBySection[sec].Delete(k)
            } else {
                outLines.Push(item.raw)
            }
        } else {
            outLines.Push(item.raw)
        }
    }
    FlushPendingForSection(currentSection)


    for secName, pend in pendingBySection {
        if (pend.Count > 0) {
            if !seenSections.Has(secName) {
                if (outLines.Length > 0 && Trim(outLines[outLines.Length]) != "")
                    outLines.Push("")
                outLines.Push("[" . secName . "]")
            }
            AppendPendingLines(outLines, pend)
        }
    }


    outText := ""
    for idx, line in outLines {
        outText .= (idx > 1 ? "`r`n" : "") . line
    }
    if (outText != "" && SubStr(outText, -1) != "`n")
        outText .= "`r`n"


    tmpPath := iniPath . ".tmp"
    f := FileOpen(tmpPath, "w", "UTF-8-RAW")
    if !f
        throw Error("無法寫入暫存配置檔：" . tmpPath)
    f.Write(outText)
    f.Close()


    FileMove(tmpPath, iniPath, 1)
    LoadConfigOnlyInMemory(outText)
}


AppendPendingLines(outLines, pendMap) {
    toRemove := []
    for k, v in pendMap {
        outLines.Push(k . "=" . v)
        toRemove.Push(k)
    }
    for _, k in toRemove {
        pendMap.Delete(k)
    }
}


LoadConfigOnlyInMemory(text) {
    global ConfigLines, ConfigMap
    ConfigLines := []
    ConfigMap := Map()
    ConfigMap.CaseSense := "Off"


    currentSection := ""
    Loop Parse, text, "`n", "`r" {
        line := A_LoopField
        trimmed := Trim(line)
        if (trimmed == "" || SubStr(trimmed, 1, 1) == ";" || SubStr(trimmed, 1, 1) == "#") {
            ConfigLines.Push({ type: "raw", section: currentSection, raw: line })
            continue
        }
        if RegExMatch(trimmed, "^\[([^\]]+)\]$", &secMatch) {
            currentSection := Trim(secMatch[1])
            EnsureSectionMap(currentSection)
            ConfigLines.Push({ type: "section", section: currentSection, raw: line })
            continue
        }
        eqPos := InStr(line, "=")
        if (eqPos > 0) {
            rawKey := Trim(SubStr(line, 1, eqPos - 1))
            rawVal := Trim(SubStr(line, eqPos + 1), " `t")
            if (rawKey != "") {
                secMap := EnsureSectionMap(currentSection)
                secMap[rawKey] := rawVal
                ConfigLines.Push({ type: "kv", section: currentSection, key: rawKey, raw: line })
                continue
            }
        }
        ConfigLines.Push({ type: "raw", section: currentSection, raw: line })
    }
}


SaveCurrentConfig() {
    global IniFile, BraveExe, BravePort, FirefoxExe, FirefoxPort
    global EditDir, DDLExt, CurrentActiveHotkey, EditHK, EditSoundStart, EditSoundDone


    hkToSave := (Trim(CurrentActiveHotkey) != "") ? CurrentActiveHotkey : Trim(EditHK.Value)


    settingsUpdates := Map()
    settingsUpdates.CaseSense := "Off"
    settingsUpdates["WatchDir"]    := EditDir.Value
    settingsUpdates["Extension"]   := DDLExt.Text
    settingsUpdates["Hotkey"]      := hkToSave
    settingsUpdates["SoundStart"]  := EditSoundStart.Value
    settingsUpdates["SoundDone"]   := EditSoundDone.Value
    settingsUpdates["BraveExe"]    := BraveExe
    settingsUpdates["BravePort"]   := String(BravePort)
    settingsUpdates["FirefoxExe"]  := FirefoxExe
    settingsUpdates["FirefoxPort"] := String(FirefoxPort)


    updates := Map()
    updates.CaseSense := "Off"
    updates["Settings"] := settingsUpdates


    SaveConfig(IniFile, updates)
}


SaveAndExit() {
    try {
        SaveCurrentConfig()
    }
    ExitApp()
}


===


@echo off
:: Version: 1.4.1.3
chcp 65001 >nul
start "" "%~dp0最新檔案極速發射器.ahk2"
if "%~1"=="" exit /b 0
node "%~dp0probe-dispatcher.js" "%~1"
if %errorlevel% equ 2 exit /b 0
if errorlevel 1 pause


===


// probe-dispatcher.js (v1.4.1.3 靶標防盲打、安全序列化與寫檔保護版)
// @version      1.4.1.3
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');


const OUTPUT_FILE = path.join(__dirname, 'probe_result.json');
const REPORT_FILE = path.join(__dirname, 'last_report.txt');


// -----------------------------------------------------------------------------
// 1. CLI 參數解析（完全向下相容 v1.2 / v1.3 呼叫，新增 --override-url）
// -----------------------------------------------------------------------------
function parseCliArgs(argv) {
  let scriptPath = null;
  let engine = 'brave';
  let port = null;
  let overrideUrl = '';


  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--engine=')) {
      engine = arg.slice('--engine='.length).trim().toLowerCase();
    } else if (arg === '--engine' && i + 1 < argv.length) {
      engine = argv[++i].trim().toLowerCase();
    } else if (arg.startsWith('--port=')) {
      port = parseInt(arg.slice('--port='.length).trim(), 10);
    } else if (arg === '--port' && i + 1 < argv.length) {
      port = parseInt(argv[++i].trim(), 10);
    } else if (arg.startsWith('--override-url=')) {
      overrideUrl = arg.slice('--override-url='.length).trim();
    } else if (arg === '--override-url' && i + 1 < argv.length) {
      overrideUrl = argv[++i].trim();
    } else if (!arg.startsWith('--') && !scriptPath) {
      scriptPath = arg;
    }
  }


  if (engine !== 'brave' && engine !== 'firefox') {
    console.error(`❌ [錯誤] 不支援的引擎參數：${engine}（僅支援 brave / firefox）`);
    process.exit(1);
  }


  if (!port || Number.isNaN(port) || port < 1 || port > 65535) {
    port = engine === 'firefox' ? 9223 : 9222;
  }


  return { scriptPath, engine, port, overrideUrl };
}


const { scriptPath, engine, port, overrideUrl } = parseCliArgs(process.argv.slice(2));


if (!scriptPath || !fs.existsSync(scriptPath)) {
  console.error('❌ [錯誤] 請提供有效的探針檔案路徑！');
  process.exit(1);
}


const probeCode = fs.readFileSync(scriptPath, 'utf8');


// -----------------------------------------------------------------------------
// 2. 解析探針首部宣告 (@targetUrl / @targetStock) + 同源覆寫防呆 + 根網域判定
// -----------------------------------------------------------------------------
function resolveTargetMeta(code, overrideUrlRaw) {
  const headerSnippet = code.split('\n').slice(0, 25).join('\n');
  const stockMatch = headerSnippet.match(/@targetStock\s+([a-zA-Z0-9]+)/);
  const urlMatch = headerSnippet.match(/@targetUrl\s+([^\s\r\n]+)/);


  const hasExplicitStock = Boolean(stockMatch);
  const hasExplicitTargetUrl = Boolean(urlMatch);


  const targetStock = stockMatch ? stockMatch[1] : null;
  let targetUrl = urlMatch ? urlMatch[1] : null;


  // 鐵律 5：只有「單獨給 @targetStock、沒給 @targetUrl」時，才預設對應 CMoney
  if (targetStock && !targetUrl) {
    targetUrl = `https://www.cmoney.tw/forum/stock/${targetStock}`;
  }


  let targetUrlObj = null;
  if (targetUrl) {
    try {
      targetUrlObj = new URL(targetUrl);
    } catch (e) {
      console.warn(`⚠️ [警告] @targetUrl 格式無效，將改用目前分頁：${targetUrl}`);
    }
  }


  // 發射器指定網址同源覆寫防呆（嚴禁修改磁碟上的 .js 原檔）
  const trimmedOverride = (overrideUrlRaw || '').trim();
  if (trimmedOverride) {
    if (!hasExplicitTargetUrl || !targetUrlObj) {
      if (hasExplicitStock) {
        console.warn('⚠️ [略過覆寫] 探針僅宣告 @targetStock，未宣告 @targetUrl，維持原始目標。');
      } else if (!hasExplicitTargetUrl) {
        console.warn('⚠️ [略過覆寫] 探針為無標籤純盲打模式，安全略過發射器指定網址。');
      } else {
        console.warn('⚠️ [略過覆寫] 探針原始 @targetUrl 無效，安全略過發射器指定網址。');
      }
    } else {
      let overrideUrlObj = null;
      try {
        overrideUrlObj = new URL(trimmedOverride);
      } catch {
        console.warn(`⚠️ [略過覆寫] 發射器指定網址格式無效，維持探針原始目標：${trimmedOverride}`);
      }


      if (overrideUrlObj) {
        if (
          overrideUrlObj.origin !== 'null' &&
          overrideUrlObj.origin === targetUrlObj.origin
        ) {
          targetUrl = overrideUrlObj.href;
          targetUrlObj = overrideUrlObj;
          console.log(`🔁 [同源覆寫] 使用發射器指定網址：${targetUrl}`);
        } else {
          console.warn(
            `⚠️ [異源略過] 發射器網址 (${overrideUrlObj.origin}) 與探針目標 (${targetUrlObj.origin}) 不同源，安全略過覆寫！`
          );
        }
      }
    }
  }


  // 根網域防洗頁判定：僅對如 https://muse.ai、https://claude.ai 等純根網域為 true
  const isRootOnlyTarget = Boolean(
    targetUrlObj &&
      targetUrlObj.pathname === '/' &&
      !targetUrlObj.search &&
      !targetUrlObj.hash
  );


  return { targetStock, targetUrl, targetUrlObj, isRootOnlyTarget };
}


const { targetStock, targetUrl, targetUrlObj, isRootOnlyTarget } = resolveTargetMeta(
  probeCode,
  overrideUrl
);


// -----------------------------------------------------------------------------
// 3. 共用工具：網址匹配階梯、雙軌落地與 Base64 安全剪貼簿寫入
// -----------------------------------------------------------------------------
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}


function isCMoneyHost(hostname) {
  if (!hostname || typeof hostname !== 'string') return false;
  const h = hostname.toLowerCase();
  return h === 'cmoney.tw' || h.endsWith('.cmoney.tw');
}


function matchExactUrl(tabUrl, urlObj, stock) {
  if (!tabUrl || !urlObj) return false;
  const isCMoneyTarget = isCMoneyHost(urlObj.hostname);
  const targetBase = `${urlObj.origin}${urlObj.pathname}`.replace(/\/$/, '');


  let u;
  try {
    u = new URL(tabUrl);
  } catch {
    return false;
  }


  if (isCMoneyTarget && stock) {
    if (!isCMoneyHost(u.hostname)) return false;
    return (
      u.pathname.endsWith('/stock/' + stock) ||
      u.pathname.includes('/stock/' + stock + '/') ||
      u.pathname.includes('/' + stock + '/')
    );
  }


  const pBase = `${u.origin}${u.pathname}`.replace(/\/$/, '');
  if (pBase !== targetBase) return false;
  if (urlObj.search && u.search !== urlObj.search) return false;
  if (urlObj.hash) {
    return u.hash === urlObj.hash;
  }
  return true;
}


function matchSameDomain(tabUrl, urlObj) {
  if (!tabUrl || !urlObj) return false;
  const targetHost = urlObj.hostname;
  const isCMoneyTarget = isCMoneyHost(targetHost);


  try {
    const u = new URL(tabUrl);
    return isCMoneyTarget ? isCMoneyHost(u.hostname) : u.hostname === targetHost;
  } catch {
    return false;
  }
}


function finalizeResult(probeResult) {
  if (probeResult === undefined) {
    console.warn('⚠️ [警告] 探針回傳值為 undefined！請檢查探針末端是否正確 return res;');
  }


  let jsonText;
  try {
    jsonText =
      probeResult === undefined
        ? 'null'
        : JSON.stringify(
            probeResult,
            (_key, v) => (typeof v === 'bigint' ? v.toString() : v),
            2
          );
    fs.writeFileSync(OUTPUT_FILE, jsonText, 'utf8');
    console.log(`💾 [備份] 狀態 JSON 已儲存至：${OUTPUT_FILE}`);
  } catch (writeErr) {
    console.error(
      `❌ [寫檔失敗] 無法序列化或寫入 probe_result.json：${writeErr?.message || writeErr}`
    );
    process.exit(1);
  }


  const capturedReport =
    probeResult?.data?.capturedReport ||
    probeResult?.capturedReport ||
    probeResult?.data?.reportText;


  try {
    if (capturedReport && typeof capturedReport === 'string') {
      fs.writeFileSync(REPORT_FILE, capturedReport, 'utf8');
      console.log(
        `📄 [防吞噬落地] 原始報告書已儲存至：${REPORT_FILE} (${capturedReport.length} 字元)`
      );
    } else {
      fs.rmSync(REPORT_FILE, { force: true });
      console.log('🧹 [清理] 本輪無報告書內容，已清除過期 last_report.txt（若存在）。');
    }
  } catch (reportErr) {
    console.warn(
      `⚠️ [警告] 無法寫入或清理 last_report.txt（可能被其他程式鎖定）：${reportErr?.message || reportErr}`
    );
  }


  copyToClipboard(jsonText, (clipboardOk) => {
    if (clipboardOk === true) {
      console.log('📋 [5/5] ✅【已自動寫入系統剪貼簿！】');
      console.log('👉 現在可以直接回到 AI 對話框按下 Ctrl + V 貼上結果！');
      process.exit(0);
    } else {
      console.warn('⚠️ [5/5] 剪貼簿寫入失敗，請改為直接取用本地 probe_result.json！');
      process.exit(3);
    }
  });
}


function copyToClipboard(text, callback) {
  const b64 = Buffer.from(String(text ?? ''), 'utf8').toString('base64');
  const psScript = [
    'try {',
    '  $rawIn = [Console]::In.ReadToEnd();',
    '  $b64 = if ($null -ne $rawIn) { $rawIn.Trim() } else { "" };',
    '  if ($b64.Length -le 0) { exit 1 }',
    '  $decoded = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($b64));',
    '  Set-Clipboard -Value $decoded -ErrorAction Stop;',
    '} catch {',
    '  exit 1;',
    '}'
  ].join(' ');


  const ps = spawn('powershell', ['-NoProfile', '-Command', psScript]);


  let doneCalled = false;
  let spawnFailed = false;
  let stdinFailed = false;


  const psTimeout = setTimeout(() => {
    console.warn('⚠️ PowerShell 剪貼簿寫入逾時 (10000ms)，強制終止子進程...');
    try {
      ps.kill();
    } catch (_) {}
    finish(false);
  }, 10000);


  const finish = (ok) => {
    if (!doneCalled) {
      doneCalled = true;
      clearTimeout(psTimeout);
      if (callback) callback(Boolean(ok));
    }
  };


  ps.stdin.on('error', (err) => {
    stdinFailed = true;
    console.warn('⚠️ 寫入剪貼簿管線異常：', err.message);
  });


  ps.on('error', (err) => {
    spawnFailed = true;
    console.warn('⚠️ 無法啟動 PowerShell 寫入剪貼簿：', err.message);
    finish(false);
  });


  ps.on('close', (code) => {
    if (code !== 0) {
      console.warn(`⚠️ 剪貼簿寫入異常 (ExitCode: ${code})，但本地 probe_result.json 已就緒。`);
    }
    finish(!spawnFailed && !stdinFailed && code === 0);
  });


  ps.stdin.write(b64);
  ps.stdin.end();
}


// -----------------------------------------------------------------------------
// 4A. Brave CDP 調度引擎 (Port 9222)
// -----------------------------------------------------------------------------
async function runBrave(cdpPort) {
  console.log(`🚀 [1/5] 連線 Brave CDP (Port ${cdpPort})...`);
  if (targetStock) console.log(`🎯 [靶標股號] ${targetStock}`);
  if (targetUrl) console.log(`🔗 [目標網址] ${targetUrl}`);


  let res;
  try {
    res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`, {
      signal: AbortSignal.timeout(5000)
    });
  } catch (err) {
    if (err?.name === 'TimeoutError') {
      console.error(`❌ [連線逾時] 127.0.0.1:${cdpPort} 回應超過 5 秒逾時！請檢查 Brave 狀態。`);
      process.exit(1);
    }
    console.error(`❌ [連線失敗] 無法連線至 127.0.0.1:${cdpPort}！請先開啟除錯模式 Brave。`);
    process.exit(2);
  }


  if (!res.ok) {
    console.error(`❌ [CDP 異常] /json/list 回傳 HTTP ${res.status} ${res.statusText}`);
    process.exit(1);
  }


  let tabs;
  try {
    tabs = await res.json();
  } catch (err) {
    console.error('❌ [CDP 異常] /json/list 回應非有效 JSON：', err?.message || err);
    process.exit(1);
  }


  if (!Array.isArray(tabs)) {
    console.error('❌ [CDP 異常] /json/list 回傳格式非陣列！');
    process.exit(1);
  }


  const pages = tabs.filter((t) => t.type === 'page');
  let targetTab = null;
  let needNavigate = false;


  // 三級網域隔離匹配階梯
  if (targetUrlObj) {
    const targetHost = targetUrlObj.hostname;


    // 階梯 1：精準命中（直接注入，不重新載入）
    targetTab = pages.find((p) => matchExactUrl(p.url, targetUrlObj, targetStock));


    // 階梯 2：同網域現有分頁（若為純根網域探針，不踢回首頁，直接原地注入）
    if (!targetTab) {
      targetTab = pages.find((p) => matchSameDomain(p.url, targetUrlObj));
      if (targetTab) {
        if (isRootOnlyTarget) {
          needNavigate = false;
          console.log(
            `🛡️ [階梯 2 根網域防洗頁] 鎖定同網域現有分頁 (${targetHost})，保留當前子頁原地注入（不跳回首頁）`
          );
        } else {
          needNavigate = true;
          console.log(`🔄 [階梯 2] 鎖定同網域現有分頁 (${targetHost})，準備跳轉...`);
        }
      }
    }


    // 階梯 3：跨站自動開新分頁（禁止有目標卻跌入盲打）
    if (!targetTab) {
      console.log(`🌐 [階梯 3] 未發現 ${targetHost} 分頁，自動建立新分頁...`);
      try {
        const newTabRes = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, {
          method: 'PUT',
          signal: AbortSignal.timeout(5000)
        });
        if (!newTabRes.ok) {
          throw new Error(`HTTP ${newTabRes.status} ${newTabRes.statusText}`);
        }
        targetTab = await newTabRes.json();
        needNavigate = true;
      } catch (e) {
        console.error('❌ [階梯 3] 新建分頁失敗：', e?.message || e);
      }
    }


    if (!targetTab || !targetTab.webSocketDebuggerUrl) {
      console.error('❌ [階梯 3] 無法建立目標分頁，中止注入以防誤射他站分頁！');
      process.exit(1);
    }
  }


  // 無標籤盲打回退（僅限無宣告任何目標時使用；Brave /json/list 活躍頁已排在最前）
  if (!targetTab && !targetUrlObj) {
    targetTab =
      pages.find(
        (p) =>
          p.url &&
          !p.url.startsWith('brave://') &&
          !p.url.startsWith('chrome://') &&
          !p.url.startsWith('devtools://') &&
          !p.url.startsWith('chrome-extension://')
      ) || pages[0];
  }


  if (!targetTab || !targetTab.webSocketDebuggerUrl) {
    console.error('❌ 找不到合適的 Brave 分頁可供注入！');
    process.exit(1);
  }


  const tabTitle = targetTab.title || targetTab.url || '新分頁';
  console.log(`🎯 [2/5] 鎖定分頁：[${tabTitle.substring(0, 35)}...]`);


  const ws = new WebSocket(targetTab.webSocketDebuggerUrl);
  let messageId = 1;
  let navCmdId = null;
  let navAcked = false;
  let earlyLoadFired = false;
  let probeExecuted = false;
  let probeDone = false;


  const WATCHDOG_TIMEOUT_MS = 90000;
  const watchdogTimer = setTimeout(() => {
    if (!probeDone) {
      probeDone = true;
      console.error(`❌ [執行逾時] Brave CDP 流程超過 ${WATCHDOG_TIMEOUT_MS / 1000} 秒未完成，強制終止！`);
      try {
        ws.close();
      } catch (_) {}
      process.exit(1);
    }
  }, WATCHDOG_TIMEOUT_MS);


  const scheduleProbeOnce = (reasonMsg = '✅ 目標頁面載入完成，等待 1.5 秒渲染就緒...') => {
    if (probeExecuted) return;
    probeExecuted = true;
    console.log(reasonMsg);
    setTimeout(() => executeCdpProbe(ws), 1500);
  };


  ws.onopen = () => {
    // 解除背景節流：強制將目標分頁拉至前景活躍態
    ws.send(JSON.stringify({ id: messageId++, method: 'Page.bringToFront' }));


    if (needNavigate && targetUrl) {
      console.log('⚡ [3/5] 導航至目標網址，等待頁面載入完成...');
      ws.send(JSON.stringify({ id: messageId++, method: 'Page.enable' }));
      navCmdId = messageId++;
      ws.send(
        JSON.stringify({
          id: navCmdId,
          method: 'Page.navigate',
          params: { url: targetUrl }
        })
      );
    } else {
      probeExecuted = true;
      executeCdpProbe(ws);
    }
  };


  ws.onmessage = (event) => {
    let response;
    try {
      response = JSON.parse(event.data);
    } catch {
      return;
    }


    if (navCmdId !== null && response.id === navCmdId) {
      if (response.error || response.result?.errorText) {
        clearTimeout(watchdogTimer);
        probeDone = true;
        console.error('❌ [頁面導航失敗]：', response.error || response.result?.errorText);
        try {
          ws.close();
        } catch (_) {}
        process.exit(1);
      }


      navAcked = true;
      if (!response.result?.loaderId || earlyLoadFired) {
        scheduleProbeOnce('✅ 目標頁面載入切換完成，等待 1.5 秒渲染就緒...');
      }
      return;
    }


    if (response.method === 'Page.loadEventFired' && !probeExecuted) {
      if (!needNavigate || navAcked) {
        scheduleProbeOnce('✅ 目標頁面載入完成，等待 1.5 秒渲染就緒...');
      } else {
        earlyLoadFired = true;
      }
      return;
    }


    if (response.method === 'Page.navigatedWithinDocument' && !probeExecuted && (!needNavigate || navAcked)) {
      scheduleProbeOnce('✅ 目標頁面同頁路由切換完成，等待 1.5 秒渲染就緒...');
      return;
    }


    if (response.id === 999) {
      clearTimeout(watchdogTimer);


      if (response.error || response.result?.exceptionDetails) {
        probeDone = true;
        try {
          ws.close();
        } catch (_) {}
        console.error('❌ [探針執行錯誤]：');
        console.dir(response.error || response.result?.exceptionDetails, { depth: null });
        process.exit(1);
      }


      probeDone = true;
      try {
        ws.close();
      } catch (_) {}
      const probeResult = response.result?.result?.value;
      finalizeResult(probeResult);
    }
  };


  ws.onerror = (err) => {
    clearTimeout(watchdogTimer);
    probeDone = true;
    console.error('❌ WebSocket 連線異常：', err);
    process.exit(1);
  };


  ws.onclose = () => {
    if (!probeDone) {
      clearTimeout(watchdogTimer);
      probeDone = true;
      console.error('❌ [連線中斷] Brave CDP WebSocket 提前關閉，未取得探針結果！');
      process.exit(1);
    }
  };
}


function executeCdpProbe(ws) {
  if (ws.readyState !== WebSocket.OPEN) {
    console.error('❌ [連線異常] WebSocket 已關閉，無法發射探針！');
    process.exit(1);
  }
  console.log('⚡ [4/5] 探針發射注入中 (等待非同步探勘完成)...');
  // 鐵律 1：直接傳入 probeCode 原文字串，嚴禁外層加包 IIFE
  const payload = {
    id: 999,
    method: 'Runtime.evaluate',
    params: {
      expression: probeCode,
      awaitPromise: true,
      returnByValue: true
    }
  };
  ws.send(JSON.stringify(payload));
}


// -----------------------------------------------------------------------------
// 4B. Firefox WebDriver BiDi 調度引擎 (Port 9223)
// -----------------------------------------------------------------------------
class BiDiClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }


  connect(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;


      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch (_) {}
        reject(new Error(`連線 Firefox WebDriver BiDi (${this.wsUrl}) 逾時`));
      }, timeoutMs);


      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };


      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }


        if (msg.id !== undefined && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);


          if (msg.type === 'error' || msg.error) {
            const errMsg = `${msg.error || 'BiDiError'}: ${msg.message || ''}`.trim();
            entry.reject(new Error(errMsg));
          } else {
            entry.resolve(msg.result || {});
          }
        }
      };


      ws.onerror = (err) => {
        clearTimeout(timer);
        const e = new Error(err?.message || 'Firefox BiDi WebSocket 連線異常');
        this.rejectAll(e);
        reject(e);
      };


      ws.onclose = () => {
        this.rejectAll(new Error('Firefox BiDi WebSocket 已關閉'));
      };
    });
  }


  send(method, params = {}, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`WebSocket 未連線，無法送出 ${method}`));
        return;
      }


      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`BiDi 指令 ${method} 逾時 (${timeoutMs}ms)`));
      }, timeoutMs);


      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }


  rejectAll(err) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }


  close() {
    this.rejectAll(new Error('BiDiClient 已關閉'));
    if (this.ws) {
      try {
        this.ws.close();
      } catch (_) {}
      this.ws = null;
    }
  }
}


// 完整遞迴解碼 Firefox WebDriver BiDi RemoteValue 為標準 JS 值
function decodeRemoteValue(rv) {
  if (rv === null || rv === undefined || typeof rv !== 'object') {
    return rv;
  }


  switch (rv.type) {
    case 'undefined':
      return undefined;
    case 'null':
      return null;
    case 'string':
    case 'boolean':
      return rv.value;
    case 'number': {
      if (typeof rv.value === 'number') return rv.value;
      if (rv.value === '-0') return 0;
      if (rv.value === 'NaN') return NaN;
      if (rv.value === 'Infinity') return Infinity;
      if (rv.value === '-Infinity') return -Infinity;
      return Number(rv.value);
    }
    case 'bigint':
    case 'date':
      return rv.value;
    case 'regexp':
      return rv.value
        ? `/${rv.value.pattern || ''}/${rv.value.flags || ''}`
        : '[RemoteValue:regexp]';
    case 'array':
    case 'set':
      return Array.isArray(rv.value) ? rv.value.map(decodeRemoteValue) : [];
    case 'object':
    case 'map': {
      const obj = {};
      if (Array.isArray(rv.value)) {
        for (const entry of rv.value) {
          if (!Array.isArray(entry) || entry.length < 2) continue;
          const rawKey = entry[0];
          const key =
            rawKey && typeof rawKey === 'object' && 'type' in rawKey
              ? String(decodeRemoteValue(rawKey))
              : String(rawKey);
          obj[key] = decodeRemoteValue(entry[1]);
        }
      }
      return obj;
    }
    default:
      return `[RemoteValue:${rv.type || 'unknown'}]`;
  }
}


function isFirefoxWebUrl(urlStr) {
  if (!urlStr) return false;
  return (
    !urlStr.startsWith('about:') &&
    !urlStr.startsWith('chrome:') &&
    !urlStr.startsWith('moz-extension:') &&
    !urlStr.startsWith('resource:') &&
    !urlStr.startsWith('view-source:')
  );
}


// 從多個候選分頁中優先鎖定當前前景可視分頁（找不到才回退第一個）
async function pickVisibleOrFirstContext(client, candidatePages) {
  if (!candidatePages || candidatePages.length === 0) return null;
  if (candidatePages.length === 1) return candidatePages[0];


  for (const ctx of candidatePages) {
    try {
      const visRes = await client.send(
        'script.evaluate',
        {
          expression: 'document.visibilityState',
          target: { context: ctx.context },
          awaitPromise: false
        },
        3000
      );
      if (visRes?.type === 'success' && visRes.result?.value === 'visible') {
        return ctx;
      }
    } catch (_) {
      // 忽略尚不可評估或受保護之分頁
    }
  }
  return candidatePages[0];
}


// 等待還原中的現有分頁離開 about:blank 並達到 readyState === 'complete'
async function waitFirefoxContextReady(client, contextId, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let waited = false;
  let lastHref = '';
  while (Date.now() < deadline) {
    try {
      const stateRes = await client.send(
        'script.evaluate',
        {
          expression: '({ href: location.href, readyState: document.readyState })',
          target: { context: contextId },
          awaitPromise: false,
          serializationOptions: { maxObjectDepth: 1 }
        },
        3000
      );
      if (stateRes?.type === 'success') {
        const info = decodeRemoteValue(stateRes.result);
        if (typeof info?.href === 'string') {
          lastHref = info.href;
        }
        if (info?.href && info.href !== 'about:blank' && info?.readyState === 'complete') {
          if (waited) {
            console.log('✅ 還原分頁已載入完成，等待 1 秒 SPA 就緒...');
            await sleep(1000);
          }
          return { ready: true, lastHref };
        }
      }
    } catch (_) {
      // 頁面還原跳轉瞬間 realm 可能正在重建，忽略並重試
    }
    if (!waited) {
      console.log('⏳ [3/5] 偵測到分頁尚在還原載入中，等待就緒...');
    }
    waited = true;
    await sleep(400);
  }
  return { ready: false, lastHref };
}


async function runFirefox(bidiPort) {
  console.log(`🦊 [1/5] 連線 Firefox WebDriver BiDi (Port ${bidiPort})...`);
  if (targetStock) console.log(`🎯 [靶標股號] ${targetStock}`);
  if (targetUrl) console.log(`🔗 [目標網址] ${targetUrl}`);


  const client = new BiDiClient(`ws://127.0.0.1:${bidiPort}/session`);
  try {
    await client.connect(5000);
  } catch (err) {
    console.error(
      `❌ [連線失敗] 無法連線至 ws://127.0.0.1:${bidiPort}/session！請先開啟除錯模式 Firefox。`
    );
    process.exit(2);
  }


  let sessionStarted = false;
  let probeResult;


  try {
    // 1. 建立單一 BiDi Session 並雙重驗證 browserVersion
    const sessionRes = await client.send('session.new', { capabilities: {} }, 10000);
    sessionStarted = true;
    const browserVer = sessionRes?.capabilities?.browserVersion || 'unknown';
    console.log(`ℹ️ [BiDi Session] Firefox 版本確認：${browserVer}`);


    // 2. 取得頂層分頁樹（注意：未喚醒休眠分頁不會列出，且順序為分頁列順序）
    const treeRes = await client.send('browsingContext.getTree', { maxDepth: 0 }, 10000);
    const pages = (treeRes.contexts || []).filter((c) => !c.parent);


    let targetContext = null;
    let needNavigate = false;


    if (targetUrlObj) {
      const targetHost = targetUrlObj.hostname;


      // 階梯 1：精準命中（原地注入不重整）
      targetContext = pages.find((c) => matchExactUrl(c.url, targetUrlObj, targetStock));


      // 階梯 2：同網域現有分頁（若為純根網域探針，優先選可視前景頁並原地注入，不跳回首頁）
      if (!targetContext) {
        const sameDomainPages = pages.filter((c) => matchSameDomain(c.url, targetUrlObj));
        if (sameDomainPages.length > 0) {
          targetContext = await pickVisibleOrFirstContext(client, sameDomainPages);
          if (isRootOnlyTarget) {
            needNavigate = false;
            console.log(
              `🛡️ [階梯 2 根網域防洗頁] 鎖定同網域現有分頁 (${targetHost})，保留當前子頁原地注入（不跳回首頁）`
            );
          } else {
            needNavigate = true;
            console.log(`🔄 [階梯 2] 鎖定同網域現有分頁 (${targetHost})，準備跳轉...`);
          }
        }
      }


      // 階梯 3：未開啟目標網站（含目標分頁仍休眠未載入）-> 開新分頁
      if (!targetContext) {
        console.log(`🌐 [階梯 3] 未發現已載入的 ${targetHost} 分頁，自動建立新分頁...`);
        const created = await client.send('browsingContext.create', { type: 'tab' }, 10000);
        targetContext = { context: created.context, url: 'about:blank' };
        needNavigate = true;
      }
    }


    // 盲打回退（關鍵防錯：禁止直取 contexts[0]，須先偵測 document.visibilityState === "visible"）
    if (!targetContext) {
      const webContexts = pages.filter((c) => isFirefoxWebUrl(c.url));
      targetContext = (await pickVisibleOrFirstContext(client, webContexts)) || pages[0];
    }


    if (!targetContext || !targetContext.context) {
      throw new Error('找不到合適的 Firefox 分頁可供注入！');
    }


    const tabPreview = targetContext.url || '新分頁';
    console.log(`🎯 [2/5] 鎖定分頁：[${tabPreview.substring(0, 45)}...]`);


    // 3. 強制切至前景解除節流
    await client.send(
      'browsingContext.activate',
      { context: targetContext.context },
      5000
    );


    // 4. 若需要導航，等待 complete 後再緩衝 1.5 秒；若未導航，確認還原分頁已載完
    if (needNavigate && targetUrl) {
      console.log('⚡ [3/5] 導航至目標網址，等待頁面載入完成...');
      await client.send(
        'browsingContext.navigate',
        {
          context: targetContext.context,
          url: targetUrl,
          wait: 'complete'
        },
        45000
      );
      console.log('✅ 目標頁面載入完成，等待 1.5 秒渲染就緒...');
      await sleep(1500);
    } else if (targetUrlObj && targetUrlObj.href !== 'about:blank') {
      const readyState = await waitFirefoxContextReady(client, targetContext.context, 20000);
      if (!readyState.ready) {
        if (!readyState.lastHref || readyState.lastHref === 'about:blank') {
          throw new Error('Firefox 分頁還原逾時且仍停留於 about:blank，中止注入！');
        }
        console.warn(
          `⚠️ [警告] 分頁 (${readyState.lastHref}) 等待 20 秒仍未達 complete，嘗試繼續注入...`
        );
      }
    }


    // 5. 原文直傳注入（禁止外包 IIFE），並帶 serializationOptions: { maxObjectDepth: null }
    console.log('⚡ [4/5] 探針發射注入中 (等待非同步探勘完成)...');
    const evalRes = await client.send(
      'script.evaluate',
      {
        expression: probeCode,
        target: { context: targetContext.context },
        awaitPromise: true,
        serializationOptions: { maxObjectDepth: null }
      },
      60000
    );


    if (evalRes?.type === 'exception' || evalRes?.exceptionDetails) {
      console.error('❌ [探針執行錯誤]：');
      console.dir(evalRes.exceptionDetails || evalRes, { depth: null });
      throw new Error('Firefox 探針執行拋出例外');
    }


    probeResult = decodeRemoteValue(evalRes?.result);
  } finally {
    // 鐵律：Firefox BiDi 僅允許單一 active session，必須確保釋放連線（不關瀏覽器）
    if (sessionStarted) {
      try {
        await client.send('session.end', {}, 3000);
      } catch (endErr) {
        console.warn('⚠️ [警告] session.end 釋放異常：', endErr.message);
      }
    }
    client.close();
  }


  finalizeResult(probeResult);
}


// -----------------------------------------------------------------------------
// 5. 主入口分流
// -----------------------------------------------------------------------------
async function main() {
  if (engine === 'firefox') {
    await runFirefox(port);
  } else {
    await runBrave(port);
  }
}


main().catch((err) => {
  console.error('❌ [調度異常]：', err?.message || err);
  process.exit(1);
});