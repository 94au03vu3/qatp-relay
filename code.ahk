; Version: 4.0.2
; AHK v2 - 小說內容分析工具 v4.0.2
#Requires AutoHotkey v2.0
#Warn
#SingleInstance Force
SetTitleMatchMode(2)


; 於建立托盤與視窗前綁定獨立 AppUserModelID（免編譯獨立工作列分組）
DllCall("shell32\SetCurrentProcessExplicitAppUserModelID", "WStr", "NovelAnalyzer.v4")


/*
v4.0.2 Hotfix 摘要（基於 v4.0.1）：
- HF-06: SearchRegexPatterns 補齊 else（無匹配）分支 GetTickCount64 超時檢核與 break 2 中止
- HF-07: ReloadReplaceDictionary 對齊左側非空計數，ReadIntSetting 新增 maxVal 上界夾逼
- HF-08: 新增 SafeAppendRegexLog 防唯讀寫入失敗保護，確保主搜尋流程不斷裂且不誤報完成
*/


; ===================== 全局協議常數與狀態 =====================
global ReplaceSeparator := " <> "
global ConfigPath := A_ScriptDir . "\config.ini"
global Config := Map()
global g_ConfigWarning := ""


; Win32 圖示句柄（關閉時釋放）
global g_hIconBig := 0
global g_hIconSmall := 0


; 點擊複製管理與 Tooltip 20 槽位池
global g_clickableEditsMap := Map()
global tipCounter := 0
global hideTooltipFuncs := Map()


; 結構化執行結果快取（僅供全局報告渲染使用）
global TabResultsData := Map(
    "Tab2", {Results: [], Lines: []},
    "Tab4", {Results: [], Lines: []}
)


; 彈出視窗追蹤列表
global PopupWindows := []


; ===================== GUI 控制項（單一真理源） =====================
global MainGui := ""
global StatusText := ""
global TabControl := ""
global InputGroupBox := ""
global InputMethodCombo := ""
global FilePathEdit := ""
global BrowseBtn := ""
global ClosePopupsBtn := ""
global ReloadBtn := ""


; TAB 1 - 重複檢測
global Tab1_GroupBox := ""
global Tab1_SamplingEdit := ""
global Tab1_StringLengthEdit := ""
global Tab1_MinDuplicateEdit := ""
global Tab1_ResultEdit := ""
global Tab1_ProgressBar := ""


; TAB 2 - 關鍵字查找
global Tab2_DictCombo := ""
global Tab2_DictStatusText := ""
global Tab2_ContextRangeEdit := ""
global Tab2_QuoteCheckbox := ""
global Tab2_autoclipCheckbox := ""
global Tab2_CopyGlobalBtn := ""
global Tab2_GlobalExpandBtn := ""
global Tab2_ProgressBar := ""
global Tab2_ResultEdit := ""


; TAB 3 - 查找並替換
global Tab3_DictCombo := ""
global Tab3_DictStatusText := ""
global Tab3_AutoSaveCheckbox := ""
global Tab3_ProgressBar := ""
global Tab3_ReplacedLabel := ""
global Tab3_ResultEdit := ""
global Tab3_ReplacedText := ""


; TAB 4 - 以正則查找
global Tab4_DictCombo := ""
global Tab4_DictStatusText := ""
global Tab4_LogCheckbox := ""
global Tab4_ContextRangeEdit := ""
global Tab4_QuoteCheckbox := ""
global Tab4_autoclipCheckbox := ""
global Tab4_CopyGlobalBtn := ""
global Tab4_GlobalExpandBtn := ""
global Tab4_ProgressBar := ""
global Tab4_ResultEdit := ""


OnMessage(0x202, Handle_WM_LBUTTONUP)


; ===================== 純 UTF-8 無 BOM 檔案 I/O =====================
EnsureParentDir(filePath) {
    SplitPath(filePath, , &dir)
    if (dir != "" && !DirExist(dir)) {
        DirCreate(dir)
    }
}


WriteUtf8NoBom(filePath, content) {
    EnsureParentDir(filePath)
    f := FileOpen(filePath, "w", "UTF-8-RAW")
    if (!IsObject(f)) {
        throw Error("無法開啟檔案進行寫入：" . filePath)
    }
    try {
        f.Write(content)
    } finally {
        f.Close()
    }
}


AppendUtf8NoBom(filePath, content) {
    EnsureParentDir(filePath)
    FileAppend(content, filePath, "UTF-8-RAW")
}


SafeAppendRegexLog(logPath, text, &enableLog) {
    if (!enableLog) {
        return
    }
    try {
        AppendUtf8NoBom(logPath, text)
    } catch {
        enableLog := false
        ShowTooltip("⚠️ 診斷 Log 寫入失敗，已略過記錄", 2500)
    }
}


; ===================== 純 UTF-8 config.ini 解析與回退 =====================
GetDefaultConfigSchema() {
    schema := [
        {Section: "Paths", Keys: [
            {Key: "IconPath", Type: "str", Default: "相關資料\其他資料\書與蝶2.ico", AllowEmpty: true},
            {Key: "SoundSuccessPath", Type: "str", Default: "相關資料\其他資料\Fanfare 1.wma", AllowEmpty: true},
            {Key: "SoundErrorPath", Type: "str", Default: "相關資料\其他資料\error.wma", AllowEmpty: true},
            {Key: "NotepadPlusPlusPath", Type: "str", Default: "", AllowEmpty: true},
            {Key: "DictDir", Type: "str", Default: "相關資料\字典檔", AllowEmpty: false}
        ]},
        {Section: "Dictionaries", Keys: [
            {Key: "SearchDictMain", Type: "str", Default: "查找關鍵字.txt", AllowEmpty: false},
            {Key: "SearchDictAux", Type: "str", Default: "正則輔助字典.txt", AllowEmpty: false},
            {Key: "ReplaceDictMain", Type: "str", Default: "查找替換字典.txt", AllowEmpty: false},
            {Key: "ReplaceDictPhrase", Type: "str", Default: "短句替換字典.txt", AllowEmpty: false},
            {Key: "RegexDictMain", Type: "str", Default: "正則查找字典.txt", AllowEmpty: false},
            {Key: "RegexDict2", Type: "str", Default: "正則查找字典2.txt", AllowEmpty: false}
        ]},
        {Section: "Defaults", Keys: [
            {Key: "SamplingInterval", Type: "int", Default: "10", Min: 1, Max: 100000},
            {Key: "RandomStringLength", Type: "int", Default: "20", Min: 1, Max: 10000},
            {Key: "MinDuplicateLines", Type: "int", Default: "2", Min: 2, Max: 100000},
            {Key: "ProgressUpdateInterval", Type: "int", Default: "100", Min: 1, Max: 100000},
            {Key: "Tab2ContextRange", Type: "int", Default: "10", Min: 0, Max: 5000},
            {Key: "Tab4ContextRange", Type: "int", Default: "10", Min: 0, Max: 5000},
            {Key: "Tab2Quote", Type: "bool", Default: "0"},
            {Key: "Tab2AutoClip", Type: "bool", Default: "1"},
            {Key: "Tab3AutoSave", Type: "bool", Default: "1"},
            {Key: "Tab4Quote", Type: "bool", Default: "0"},
            {Key: "Tab4AutoClip", Type: "bool", Default: "1"},
            {Key: "Tab4EnableLog", Type: "bool", Default: "0"}
        ]},
        {Section: "Regex", Keys: [
            {Key: "MaxMatches", Type: "int", Default: "1000", Min: 1, Max: 1000000},
            {Key: "TimeoutMs", Type: "int", Default: "120000", Min: 1000, Max: 3600000},
            {Key: "ProgressInterval", Type: "int", Default: "100", Min: 1, Max: 100000}
        ]}
    ]
    return schema
}


LoadConfig() {
    global ConfigPath, Config, g_ConfigWarning


    g_ConfigWarning := ""
    schema := GetDefaultConfigSchema()
    rawSections := Map()
    sectionOrder := []
    needsWrite := !FileExist(ConfigPath)


    if (FileExist(ConfigPath)) {
        try {
            content := FileRead(ConfigPath, "UTF-8")
            lines := StrSplit(content, "`n", "`r")
            currentSection := ""


            for line in lines {
                trimmed := Trim(line)
                if (trimmed == "" || SubStr(trimmed, 1, 1) == ";" || SubStr(trimmed, 1, 1) == "#") {
                    continue
                }


                if (RegExMatch(trimmed, "^[^\S\r\n]*\[([^\[\]\r\n]+)\][^\S\r\n]*$", &m)) {
                    currentSection := Trim(m[1])
                    if (!rawSections.Has(currentSection)) {
                        rawSections[currentSection] := Map()
                        sectionOrder.Push(currentSection)
                    }
                    continue
                }


                eqPos := InStr(trimmed, "=")
                if (eqPos > 1 && currentSection != "") {
                    k := Trim(SubStr(trimmed, 1, eqPos - 1))
                    v := Trim(SubStr(trimmed, eqPos + 1))
                    if (k != "") {
                        rawSections[currentSection][k] := v
                    }
                }
            }
        } catch {
            needsWrite := true
        }
    }


    Config := Map()
    for secDef in schema {
        secName := secDef.Section
        Config[secName] := Map()
        existingSec := rawSections.Has(secName) ? rawSections[secName] : Map()


        for keyDef in secDef.Keys {
            k := keyDef.Key
            hasKey := existingSec.Has(k)
            val := hasKey ? existingSec[k] : ""


            if (!hasKey) {
                Config[secName][k] := keyDef.Default
                needsWrite := true
                continue
            }


            if (keyDef.Type == "int") {
                if (RegExMatch(val, "^\d{1,10}$") && Integer(val) >= keyDef.Min && Integer(val) <= keyDef.Max) {
                    Config[secName][k] := String(Integer(val))
                } else {
                    Config[secName][k] := keyDef.Default
                    needsWrite := true
                }
            } else if (keyDef.Type == "bool") {
                if (val == "0" || val == "1") {
                    Config[secName][k] := val
                } else {
                    Config[secName][k] := keyDef.Default
                    needsWrite := true
                }
            } else {
                if (!keyDef.AllowEmpty && val == "") {
                    Config[secName][k] := keyDef.Default
                    needsWrite := true
                } else {
                    Config[secName][k] := val
                }
            }
        }


        ; 保留使用者在該 Section 自訂的額外鍵值
        for extraKey, extraVal in existingSec {
            if (!Config[secName].Has(extraKey)) {
                Config[secName][extraKey] := extraVal
            }
        }
    }


    ; 保留使用者自訂的額外 Section
    for secName in sectionOrder {
        if (!Config.Has(secName)) {
            Config[secName] := rawSections[secName]
        }
    }


    if (needsWrite) {
        SaveConfig(schema)
    }
}


SaveConfig(schema := "") {
    global ConfigPath, Config, g_ConfigWarning


    if (!IsObject(schema)) {
        schema := GetDefaultConfigSchema()
    }


    out := "; 小說內容分析工具 v4.0.2 設定檔 (UTF-8 無 BOM)`r`n`r`n"
    writtenSections := Map()


    for secDef in schema {
        secName := secDef.Section
        writtenSections[secName] := true
        out .= "[" . secName . "]`r`n"


        writtenKeys := Map()
        for keyDef in secDef.Keys {
            k := keyDef.Key
            writtenKeys[k] := true
            val := Config[secName].Has(k) ? Config[secName][k] : keyDef.Default
            out .= k . "=" . val . "`r`n"
        }


        for extraKey, extraVal in Config[secName] {
            if (!writtenKeys.Has(extraKey)) {
                out .= extraKey . "=" . extraVal . "`r`n"
            }
        }
        out .= "`r`n"
    }


    for secName, secMap in Config {
        if (!writtenSections.Has(secName)) {
            out .= "[" . secName . "]`r`n"
            for k, v in secMap {
                out .= k . "=" . v . "`r`n"
            }
            out .= "`r`n"
        }
    }


    try {
        WriteUtf8NoBom(ConfigPath, out)
    } catch as e {
        g_ConfigWarning := "⚠️ 設定檔寫入失敗（僅套用記憶體預設值）"
    }
}


ResolvePath(relOrAbsPath) {
    if (relOrAbsPath == "") {
        return ""
    }
    if (RegExMatch(relOrAbsPath, "^([A-Za-z]:[\\/]|\\\\)")) {
        return relOrAbsPath
    }
    return A_ScriptDir . "\" . LTrim(relOrAbsPath, "\")
}


GetDictDir() {
    global Config
    dirPath := ResolvePath(Config["Paths"]["DictDir"])
    return RTrim(dirPath, "\")
}


; ===================== 資源、圖示、音效與編輯器探測 =====================
LoadResources() {
    global Config
    iconPath := ResolvePath(Config["Paths"]["IconPath"])
    if (iconPath != "" && FileExist(iconPath)) {
        try {
            TraySetIcon(iconPath)
        } catch {
        }
    }
}


ApplyWindowIcons(hwnd) {
    global Config, g_hIconBig, g_hIconSmall
    iconPath := ResolvePath(Config["Paths"]["IconPath"])
    if (iconPath == "" || !FileExist(iconPath)) {
        return
    }


    CleanupWindowIcons()


    try {
        cxBig := DllCall("GetSystemMetrics", "Int", 11, "Int")
        cyBig := DllCall("GetSystemMetrics", "Int", 12, "Int")
        cxSmall := DllCall("GetSystemMetrics", "Int", 49, "Int")
        cySmall := DllCall("GetSystemMetrics", "Int", 50, "Int")


        hBig := DllCall("LoadImage", "Ptr", 0, "Str", iconPath, "UInt", 1, "Int", cxBig, "Int", cyBig, "UInt", 0x10, "Ptr")
        hSmall := DllCall("LoadImage", "Ptr", 0, "Str", iconPath, "UInt", 1, "Int", cxSmall, "Int", cySmall, "UInt", 0x10, "Ptr")


        if (hBig) {
            g_hIconBig := hBig
            SendMessage(0x0080, 1, hBig, hwnd)
        }
        if (hSmall) {
            g_hIconSmall := hSmall
            SendMessage(0x0080, 0, hSmall, hwnd)
        }
    } catch {
    }
}


CleanupWindowIcons() {
    global g_hIconBig, g_hIconSmall
    if (g_hIconBig) {
        try DllCall("DestroyIcon", "Ptr", g_hIconBig)
        g_hIconBig := 0
    }
    if (g_hIconSmall) {
        try DllCall("DestroyIcon", "Ptr", g_hIconSmall)
        g_hIconSmall := 0
    }
}


PlaySound(type) {
    global Config


    if (type == "success") {
        soundPath := ResolvePath(Config["Paths"]["SoundSuccessPath"])
        if (soundPath != "" && FileExist(soundPath)) {
            try {
                SoundPlay(soundPath)
                return
            } catch {
            }
        }
        SoundPlay("*64")
    } else {
        soundPath := ResolvePath(Config["Paths"]["SoundErrorPath"])
        if (soundPath != "" && FileExist(soundPath)) {
            try {
                SoundPlay(soundPath)
                return
            } catch {
            }
        }
        SoundPlay("*16")
    }
}


ResolveEditorExecutable() {
    global Config


    ; 第一級：config.ini 指定路徑
    cfgPath := ResolvePath(Config["Paths"]["NotepadPlusPlusPath"])
    if (cfgPath != "" && FileExist(cfgPath)) {
        return cfgPath
    }


    ; 第二級：即時探測運行中之 Notepad++ 進程
    try {
        if (WinExist("ahk_exe notepad++.exe")) {
            procPath := WinGetProcessPath("ahk_exe notepad++.exe")
            if (procPath != "" && FileExist(procPath)) {
                return procPath
            }
        }
    } catch {
    }


    ; 第三級：平滑降級至系統記事本
    return "notepad.exe"
}


; ===================== 通用輔助與輸入快照 =====================
CountStringOccurrences(Text, SearchString) {
    if (SearchString == "") {
        return 0
    }
    Count := 0
    Pos := 1
    while ((Pos := InStr(Text, SearchString, false, Pos)) > 0) {
        Count++
        Pos += StrLen(SearchString)
    }
    return Count
}


FindMatchingLines(Lines, SearchString) {
    MatchingLines := []
    Loop Lines.Length {
        if (InStr(Lines[A_Index], SearchString)) {
            MatchingLines.Push(A_Index)
        }
    }
    return MatchingLines
}


StrRepeat(Str, Count) {
    Result := ""
    Loop Count {
        Result .= Str
    }
    return Result
}


ReadIntSetting(ctrl, fallbackVal, minVal := 1, maxVal := 0) {
    if (!IsObject(ctrl)) {
        return fallbackVal
    }
    txt := Trim(ctrl.Text)
    if (txt != "" && RegExMatch(txt, "^\d{1,10}$")) {
        val := Integer(txt)
        if (val < minVal) {
            val := minVal
        }
        if (maxVal > 0 && val > maxVal) {
            val := maxVal
        }
        return val
    }
    return fallbackVal
}


; ===================== 點擊複製與 Tooltip 池化器 =====================
Handle_WM_LBUTTONUP(wParam, lParam, uMsg, hWnd) {
    global g_clickableEditsMap
    if (g_clickableEditsMap.Has(hWnd)) {
        clickedCtrl := g_clickableEditsMap[hWnd]
        try {
            textToCopy := clickedCtrl.Value
            if (Trim(textToCopy) != "") {
                A_Clipboard := textToCopy
                ShowTooltip("已複製: " . SubStr(textToCopy, 1, 50) . (StrLen(textToCopy) > 50 ? "..." : ""))
            }
        } catch {
        }
    }
}


RegisterClickableEdit(editCtrl) {
    global g_clickableEditsMap
    g_clickableEditsMap[editCtrl.Hwnd] := editCtrl
}


UnregisterClickableEdit(editCtrl) {
    global g_clickableEditsMap
    if (IsObject(editCtrl)) {
        try {
            if (g_clickableEditsMap.Has(editCtrl.Hwnd)) {
                g_clickableEditsMap.Delete(editCtrl.Hwnd)
            }
        } catch {
        }
    }
}


PruneDestroyedClickableEdits() {
    global g_clickableEditsMap
    toDelete := []
    for hwnd, _ in g_clickableEditsMap {
        if (!DllCall("IsWindow", "Ptr", hwnd, "Int")) {
            toDelete.Push(hwnd)
        }
    }
    for hwnd in toDelete {
        g_clickableEditsMap.Delete(hwnd)
    }
}


ShowTooltip(message, duration := 1500, posX := "", posY := "", useDefaultPosition := true) {
    global tipCounter, hideTooltipFuncs


    tipCounter := Mod(tipCounter, 20) + 1
    currentTipId := tipCounter


    if (hideTooltipFuncs.Has(currentTipId)) {
        oldFunc := hideTooltipFuncs[currentTipId]
        if (IsObject(oldFunc)) {
            SetTimer(oldFunc, 0)
        }
        hideTooltipFuncs.Delete(currentTipId)
    }


    hideFunc := () => ToolTip(,,, currentTipId)
    hideTooltipFuncs[currentTipId] := hideFunc
    SetTimer(hideFunc, -Abs(duration))


    if (useDefaultPosition) {
        ToolTip(message,,, currentTipId)
    } else {
        ToolTip(message, posX, posY, currentTipId)
    }
}


CleanupAllTooltips() {
    global hideTooltipFuncs


    for id, hideFunc in hideTooltipFuncs {
        if (IsObject(hideFunc)) {
            SetTimer(hideFunc, 0)
        }
    }


    Loop 20 {
        ToolTip(,,, A_Index)
    }


    hideTooltipFuncs.Clear()
}


; ===================== 字典解析與分隔符清理 =====================
ParseDictionaryContent(Content, AllowSingleLineComment := false) {
    Result := Content


    ; 使用 InStr 索引切片移除 /* ... */ 區塊註解（免除正則災難性回溯風險）
    while (true) {
        StartPos := InStr(Result, "/*")
        if (StartPos == 0)
            break


        EndPos := InStr(Result, "*/", false, StartPos + 2)
        if (EndPos == 0)
            break


        Result := SubStr(Result, 1, StartPos - 1) . SubStr(Result, EndPos + 2)
    }


    Lines := StrSplit(Result, "`n", "`r")
    CleanLines := []


    for Line in Lines {
        Trimmed := Trim(Line)


        if (AllowSingleLineComment && SubStr(Trimmed, 1, 1) == ";") {
            continue
        }


        if (Trimmed != "") {
            CleanLines.Push(Trimmed)
        }
    }


    return CleanLines
}


; 僅壓縮單行內 < 與 > 之間的水平空白，嚴禁跨行吞噬
CleanSeparator(Line) {
    CleanedLine := Line
    Loop {
        OldLine := CleanedLine
        CleanedLine := RegExReplace(CleanedLine, "<[^\S\r\n]+>", "<>")
        if (CleanedLine == OldLine)
            break
    }
    return CleanedLine
}


; ===================== 字典檔選擇與編輯 =====================
GetCurrentSearchDictFile() {
    global Tab2_DictCombo, Config
    if (IsObject(Tab2_DictCombo) && Tab2_DictCombo.Text == "正則輔助") {
        return Config["Dictionaries"]["SearchDictAux"]
    }
    return Config["Dictionaries"]["SearchDictMain"]
}


GetCurrentReplaceDictFile() {
    global Tab3_DictCombo, Config
    if (IsObject(Tab3_DictCombo) && Tab3_DictCombo.Text == "短句替換") {
        return Config["Dictionaries"]["ReplaceDictPhrase"]
    }
    return Config["Dictionaries"]["ReplaceDictMain"]
}


GetCurrentRegexDictFile() {
    global Tab4_DictCombo, Config
    if (IsObject(Tab4_DictCombo) && Tab4_DictCombo.Text == "正則查找字典2") {
        return Config["Dictionaries"]["RegexDict2"]
    }
    return Config["Dictionaries"]["RegexDictMain"]
}


EditCurrentSearchDict(*) {
    EditDictionary(GetCurrentSearchDictFile())
}


EditCurrentReplaceDict(*) {
    EditDictionary(GetCurrentReplaceDictFile())
}


EditCurrentRegexDict(*) {
    EditDictionary(GetCurrentRegexDictFile())
}


EditDictionary(DictFileName) {
    global Config
    DictPath := GetDictDir() . "\" . DictFileName


    if (!FileExist(DictPath)) {
        if (DictFileName == Config["Dictionaries"]["SearchDictMain"]) {
            CreateSampleSearchDictionary(DictPath)
        } else if (DictFileName == Config["Dictionaries"]["SearchDictAux"]) {
            CreateSampleSearchDictionaryB(DictPath)
        } else if (DictFileName == Config["Dictionaries"]["ReplaceDictMain"]) {
            CreateSampleReplaceDictionary(DictPath)
        } else if (DictFileName == Config["Dictionaries"]["ReplaceDictPhrase"]) {
            CreateSampleReplaceDictionaryB(DictPath)
        } else {
            CreateSampleRegexDictionary(DictPath)
        }
    }


    EditorExe := ResolveEditorExecutable()
    try {
        Run('"' . EditorExe . '" "' . DictPath . '"')
    } catch {
        PlaySound("error")
        MsgBox("無法開啟編輯器編輯字典檔案：" . DictPath, "錯誤", 16)
    }
}


; ===================== 共用事件與清空函數 =====================
OnInputMethodChange(*) {
    global InputMethodCombo, FilePathEdit, BrowseBtn


    if (InputMethodCombo.Text == "選擇檔案") {
        FilePathEdit.Enabled := true
        BrowseBtn.Enabled := true
    } else {
        FilePathEdit.Enabled := false
        BrowseBtn.Enabled := false
        FilePathEdit.Text := ""
    }
}


OnBrowseFile(*) {
    global FilePathEdit
    SelectedFile := FileSelect(1, , "選擇小說檔案", "文字檔案 (*.txt)")
    if (SelectedFile != "") {
        FilePathEdit.Text := SelectedFile
    }
}


OnFileDropped(GuiObj, GuiCtrlObj, FileArray, X, Y) {
    global FilePathEdit, InputMethodCombo, BrowseBtn


    if (FileArray.Length > 0) {
        DroppedFile := FileArray[1]
        if (StrLower(SubStr(DroppedFile, -4)) == ".txt") {
            InputMethodCombo.Choose(2)
            FilePathEdit.Enabled := true
            BrowseBtn.Enabled := true
            FilePathEdit.Text := DroppedFile
            ShowTooltip("已載入檔案：" . DroppedFile, 2000)
        } else {
            ShowTooltip("請拖曳 .txt 文字檔案", 2000)
        }
    }
}


OnDictComboChange(*) {
    ReloadSearchDictionary()
}


OnReplaceDictComboChange(*) {
    ReloadReplaceDictionary()
}


OnRegexDictComboChange(*) {
    ReloadRegexDictionary()
}


OnGuiResize(GuiObj, MinMax, Width, Height) {
    global InputGroupBox, FilePathEdit, BrowseBtn, StatusText, ClosePopupsBtn, ReloadBtn, TabControl
    global Tab1_GroupBox, Tab1_ProgressBar, Tab1_ResultEdit
    global Tab2_ProgressBar, Tab2_ResultEdit
    global Tab3_ProgressBar, Tab3_ReplacedLabel, Tab3_ResultEdit, Tab3_ReplacedText
    global Tab4_ProgressBar, Tab4_ResultEdit


    if (MinMax == -1 || Width < 400 || Height < 350) {
        return
    }


    InputGroupBox.Move(10, 10, Width - 20, 60)
    FilePathEdit.Move(320, 29, Width - 430, 25)
    BrowseBtn.Move(Width - 100, 28, 80, 25)


    StatusText.Move(10, 76, Width - 280, 20)
    ClosePopupsBtn.Move(Width - 260, 73, 120, 25)
    ReloadBtn.Move(Width - 132, 73, 122, 25)


    TabControl.Move(10, 100, Width - 20, Height - 110)


    ; TAB 1
    Tab1_GroupBox.Move(20, 130, Width - 40, 80)
    Tab1_ProgressBar.Move(250, 183, Width - 280, 20)
    Tab1_ResultEdit.Move(20, 235, Width - 40, Height - 255)


    ; TAB 2
    Tab2_ProgressBar.Move(20, 245, Width - 40, 15)
    Tab2_ResultEdit.Move(20, 282, Width - 40, Height - 302)


    ; TAB 3
    Tab3_ProgressBar.Move(20, 219, Width - 40, 15)
    HalfW := (Width - 50) // 2
    Tab3_ReplacedLabel.Move(30 + HalfW, 239, Width - HalfW - 50)
    Tab3_ResultEdit.Move(20, 260, HalfW, Height - 280)
    Tab3_ReplacedText.Move(30 + HalfW, 260, Width - HalfW - 50, Height - 280)


    ; TAB 4
    Tab4_ProgressBar.Move(20, 245, Width - 40, 15)
    Tab4_ResultEdit.Move(20, 282, Width - 40, Height - 302)
}


ClearTab1Results(*) {
    global Tab1_ResultEdit, Tab1_ProgressBar, StatusText
    Tab1_ResultEdit.Text := ""
    Tab1_ProgressBar.Value := 0
    StatusText.Text := "就緒"
}


ClearTab2Results(*) {
    global Tab2_ResultEdit, Tab2_ProgressBar, Tab2_CopyGlobalBtn, Tab2_GlobalExpandBtn, TabResultsData, StatusText
    Tab2_ResultEdit.Text := ""
    Tab2_ProgressBar.Value := 0
    Tab2_CopyGlobalBtn.Enabled := false
    Tab2_GlobalExpandBtn.Enabled := false
    TabResultsData["Tab2"] := {Results: [], Lines: []}
    StatusText.Text := "就緒"
}


ClearTab3Results(*) {
    global Tab3_ResultEdit, Tab3_ReplacedText, Tab3_ProgressBar, StatusText
    Tab3_ResultEdit.Text := ""
    Tab3_ReplacedText.Text := ""
    Tab3_ProgressBar.Value := 0
    StatusText.Text := "就緒"
}


ClearTab4Results(*) {
    global Tab4_ResultEdit, Tab4_ProgressBar, Tab4_CopyGlobalBtn, Tab4_GlobalExpandBtn, TabResultsData, StatusText
    Tab4_ResultEdit.Text := ""
    Tab4_ProgressBar.Value := 0
    Tab4_CopyGlobalBtn.Enabled := false
    Tab4_GlobalExpandBtn.Enabled := false
    TabResultsData["Tab4"] := {Results: [], Lines: []}
    StatusText.Text := "就緒"
}


CopyReplacedText(*) {
    global Tab3_ReplacedText
    if (Tab3_ReplacedText.Text != "") {
        A_Clipboard := Tab3_ReplacedText.Text
        PlaySound("success")
        ShowTooltip("替換文本已複製到剪貼簿")
    }
}


; ===================== 文本快照讀取 =====================
GetInputText() {
    global InputMethodCombo, FilePathEdit


    if (InputMethodCombo.Text == "剪貼簿") {
        TextContent := A_Clipboard
        if (TextContent == "") {
            PlaySound("error")
            MsgBox("剪貼簿為空！請先複製要處理的文本。", "錯誤", 16)
            return ""
        }
        return TextContent
    }


    FilePath := Trim(FilePathEdit.Text)
    if (FilePath == "" || !FileExist(FilePath)) {
        PlaySound("error")
        MsgBox("請選擇有效的檔案路徑！", "錯誤", 16)
        return ""
    }


    TextContent := ""
    try {
        TextContent := FileRead(FilePath, "UTF-8")
    } catch {
        try {
            TextContent := FileRead(FilePath, "UTF-8-RAW")
        } catch {
            try {
                TextContent := FileRead(FilePath)
            } catch as e {
                PlaySound("error")
                MsgBox("讀取檔案失敗：" . e.Message, "錯誤", 16)
                return ""
            }
        }
    }


    if (TextContent == "") {
        PlaySound("error")
        MsgBox("檔案內容為空或無法讀取！", "錯誤", 16)
        return ""
    }


    return TextContent
}


; ===================== TAB 1: 重複檢測 =====================
StartDuplicateDetection(*) {
    global StatusText, Tab1_ResultEdit, Tab1_ProgressBar
    global Tab1_SamplingEdit, Tab1_StringLengthEdit, Tab1_MinDuplicateEdit, Config


    TextContent := GetInputText()
    if (TextContent == "")
        return


    samplingInterval := ReadIntSetting(Tab1_SamplingEdit, Integer(Config["Defaults"]["SamplingInterval"]), 1, 100000)
    randomStrLen := ReadIntSetting(Tab1_StringLengthEdit, Integer(Config["Defaults"]["RandomStringLength"]), 1, 10000)
    minDupLines := ReadIntSetting(Tab1_MinDuplicateEdit, Integer(Config["Defaults"]["MinDuplicateLines"]), 2, 100000)
    progressInterval := Integer(Config["Defaults"]["ProgressUpdateInterval"])


    Tab1_ResultEdit.Text := ""
    Tab1_ProgressBar.Value := 0
    StatusText.Text := "正在分析文本..."


    DetectionResult := DetectDuplicates(TextContent, samplingInterval, randomStrLen, minDupLines, progressInterval)
    DisplayDuplicateResults(DetectionResult)
}


DetectDuplicates(TextContent, SamplingInterval, RandomStringLength, MinDuplicateLines, ProgressUpdateInterval) {
    global StatusText, Tab1_ProgressBar


    Lines := StrSplit(TextContent, "`n", "`r")
    TotalLines := Lines.Length


    if (TotalLines < SamplingInterval) {
        Tab1_ProgressBar.Value := 100
        StatusText.Text := "文本行數過少，無需檢測"
        return Map()
    }


    StatusText.Text := "正在檢測重複內容... (共 " . TotalLines . " 行)"
    DuplicateStrings := Map()
    ProcessedCount := 0


    Loop {
        SampleLineIndex := (A_Index - 1) * SamplingInterval + 1
        if (SampleLineIndex > TotalLines)
            break


        CleanLine := Trim(Lines[SampleLineIndex])
        LineLength := StrLen(CleanLine)


        if (LineLength >= RandomStringLength) {
            MaxStartPos := LineLength - RandomStringLength + 1
            StartPos := Random(1, MaxStartPos)
            SampleString := SubStr(CleanLine, StartPos, RandomStringLength)


            MatchCount := CountStringOccurrences(TextContent, SampleString)
            if (MatchCount >= 2) {
                MatchingLines := FindMatchingLines(Lines, SampleString)
                if (MatchingLines.Length >= MinDuplicateLines) {
                    DuplicateStrings[SampleString] := {
                        Count: MatchCount,
                        Lines: MatchingLines,
                        SampleLine: SampleLineIndex
                    }
                }
            }
        }


        ProcessedCount++
        if (Mod(ProcessedCount, ProgressUpdateInterval) == 0) {
            Progress := Round((SampleLineIndex / TotalLines) * 100)
            Tab1_ProgressBar.Value := Progress
            StatusText.Text := "檢測進度: " . Progress . "% (處理第 " . SampleLineIndex . " 行)"
        }
    }


    Tab1_ProgressBar.Value := 100
    StatusText.Text := "重複檢測完成！找到 " . DuplicateStrings.Count . " 組重複內容"
    return DuplicateStrings
}


DisplayDuplicateResults(DuplicateStrings) {
    global Tab1_ResultEdit


    if (DuplicateStrings.Count == 0) {
        Tab1_ResultEdit.Text := "未發現重複內容。"
        PlaySound("success")
        return
    }


    ResultText := "=== 重複內容檢測結果 ===`r`n`r`n"
    Counter := 1


    for SampleString, Info in DuplicateStrings {
        ResultText .= "[" . Counter . "] 重複字串: " . SampleString . "`r`n"
        ResultText .= "    出現次數: " . Info.Count . "`r`n"
        ResultText .= "    抽樣行號: " . Info.SampleLine . "`r`n"
        ResultText .= "    重複行號: "


        Loop Min(Info.Lines.Length, 10) {
            ResultText .= Info.Lines[A_Index]
            if (A_Index < Min(Info.Lines.Length, 10))
                ResultText .= ", "
        }


        if (Info.Lines.Length > 10) {
            ResultText .= " ... (還有 " . (Info.Lines.Length - 10) . " 行)"
        }


        ResultText .= "`r`n" . StrRepeat("-", 60) . "`r`n"
        Counter++
    }


    ResultText .= "`r`n總計發現 " . DuplicateStrings.Count . " 組重複內容。"
    Tab1_ResultEdit.Text := ResultText
    PlaySound("success")
}


; ===================== TAB 2: 關鍵字查找 =====================
ReloadSearchDictionary(*) {
    global Tab2_DictStatusText, Config


    CurrentDict := GetCurrentSearchDictFile()
    DictPath := GetDictDir() . "\" . CurrentDict


    if (!FileExist(DictPath)) {
        Tab2_DictStatusText.Text := "字典檔案不存在：" . CurrentDict . " (將建立範例檔案)"
        if (CurrentDict == Config["Dictionaries"]["SearchDictAux"]) {
            CreateSampleSearchDictionaryB(DictPath)
        } else {
            CreateSampleSearchDictionary(DictPath)
        }
        return
    }


    try {
        DictContent := FileRead(DictPath, "UTF-8")
        CleanKeywords := ParseDictionaryContent(DictContent, false)
        Tab2_DictStatusText.Text := "字典檔案：" . CurrentDict . " (載入 " . CleanKeywords.Length . " 個關鍵字)"
    } catch {
        Tab2_DictStatusText.Text := "字典檔案讀取失敗：" . CurrentDict
    }
}


CreateSampleSearchDictionary(FilePath) {
    SampleContent := "/*`r`n範例關鍵字查找字典`r`n支持區塊註解`r`n*/`r`n"
    SampleContent .= "毒品`r`n政府`r`n特.務`r`n插 入`r`n毒pin`r`n"
    SampleContent .= "/*`r`n暫時不需要的關鍵字`r`n共產黨`r`n民主`r`n自由`r`n*/`r`n"


    try {
        WriteUtf8NoBom(FilePath, SampleContent)
        MsgBox("已建立範例字典檔案：" . FilePath . "`n請編輯該檔案添加您的關鍵字。", "提示", "Icon!")
    } catch {
        MsgBox("無法建立字典檔案：" . FilePath, "錯誤", 16)
    }
}


CreateSampleSearchDictionaryB(FilePath) {
    SampleContent := "/*`r`n正則輔助關鍵字字典`r`n用於輔助正則查找的關鍵字`r`n*/`r`n"
    SampleContent .= "乾`r`n幹`r`n做`r`n搞`r`n弄`r`n"
    SampleContent .= "/*`r`n暫時不需要的輔助關鍵字`r`n整`r`n修`r`n調`r`n*/`r`n"


    try {
        WriteUtf8NoBom(FilePath, SampleContent)
        MsgBox("已建立範例正則輔助字典檔案：" . FilePath . "`n請編輯該檔案添加您的輔助關鍵字。", "提示", "Icon!")
    } catch {
        MsgBox("無法建立字典檔案：" . FilePath, "錯誤", 16)
    }
}


StartKeywordSearch(*) {
    global StatusText, Tab2_ResultEdit, Tab2_ProgressBar, Tab2_CopyGlobalBtn, Tab2_GlobalExpandBtn, TabResultsData


    TextContent := GetInputText()
    if (TextContent == "")
        return


    CurrentDict := GetCurrentSearchDictFile()
    DictPath := GetDictDir() . "\" . CurrentDict
    if (!FileExist(DictPath)) {
        PlaySound("error")
        MsgBox("字典檔案不存在：" . CurrentDict, "錯誤", 16)
        return
    }


    try {
        DictContent := FileRead(DictPath, "UTF-8")
        CleanKeywords := ParseDictionaryContent(DictContent, false)
    } catch {
        PlaySound("error")
        MsgBox("無法讀取字典檔案：" . CurrentDict, "錯誤", 16)
        return
    }


    if (CleanKeywords.Length == 0) {
        PlaySound("error")
        MsgBox("字典檔案為空或無效！", "錯誤", 16)
        return
    }


    Tab2_ResultEdit.Text := ""
    Tab2_ProgressBar.Value := 0
    Tab2_CopyGlobalBtn.Enabled := false
    Tab2_GlobalExpandBtn.Enabled := false
    TabResultsData["Tab2"] := {Results: [], Lines: []}
    StatusText.Text := "正在查找關鍵字..."


    SearchData := SearchKeywords(TextContent, CleanKeywords)
    DisplaySearchResults(SearchData)
}


; 單遍掃描關鍵字並記錄精準位置
SearchKeywords(TextContent, Keywords) {
    global StatusText, Tab2_ProgressBar


    Lines := StrSplit(TextContent, "`n", "`r")
    SearchResults := []
    TotalKeywords := Keywords.Length


    Loop TotalKeywords {
        Keyword := Keywords[A_Index]
        Progress := Round((A_Index / TotalKeywords) * 100)
        Tab2_ProgressBar.Value := Progress
        StatusText.Text := "搜尋進度: " . Progress . "% - 搜尋: " . Keyword


        MatchResults := []
        LineNumbers := []
        KeywordLen := StrLen(Keyword)


        if (KeywordLen > 0) {
            for LineNum, LineText in Lines {
                Pos := 1
                LineMatched := false
                while ((Pos := InStr(LineText, Keyword, false, Pos)) > 0) {
                    MatchResults.Push({LineNum: LineNum, Pos: Pos})
                    if (!LineMatched) {
                        LineNumbers.Push(LineNum)
                        LineMatched := true
                    }
                    Pos += KeywordLen
                }
            }
        }


        if (MatchResults.Length > 0) {
            SearchResults.Push({
                Keyword: Keyword,
                Count: MatchResults.Length,
                Lines: LineNumbers,
                Matches: MatchResults
            })
        }
    }


    Tab2_ProgressBar.Value := 100
    StatusText.Text := "關鍵字搜尋完成！找到 " . SearchResults.Length . " 個關鍵字"
    return {Results: SearchResults, Lines: Lines}
}


; 精準上下文切片：第三參數必須為實際匹配字串（非附加標籤的 TargetWord）
GetContextText(Lines, LineNum, MatchedStr, TabType := "", CustomRange := "", MatchPos := 0) {
    global Config, Tab2_ContextRangeEdit, Tab4_ContextRangeEdit, Tab2_QuoteCheckbox, Tab4_QuoteCheckbox


    if (CustomRange != "") {
        UseContextRange := CustomRange
    } else if (TabType == "tab2") {
        UseContextRange := ReadIntSetting(Tab2_ContextRangeEdit, Integer(Config["Defaults"]["Tab2ContextRange"]), 0, 5000)
    } else if (TabType == "tab4") {
        UseContextRange := ReadIntSetting(Tab4_ContextRangeEdit, Integer(Config["Defaults"]["Tab4ContextRange"]), 0, 5000)
    } else {
        UseContextRange := 10
    }


    if (LineNum <= 0 || LineNum > Lines.Length)
        return ""


    CurrentLine := Lines[LineNum]
    StartPos := (MatchPos > 0) ? MatchPos : InStr(CurrentLine, MatchedStr)


    if (StartPos <= 0)
        return CurrentLine


    MatchLen := StrLen(MatchedStr)
    LineStart := Max(1, StartPos - UseContextRange)
    LineEnd := Min(StrLen(CurrentLine), StartPos + MatchLen + UseContextRange - 1)
    ContextText := SubStr(CurrentLine, LineStart, LineEnd - LineStart + 1)


    UseQuotes := false
    if (TabType == "tab2" && IsObject(Tab2_QuoteCheckbox)) {
        UseQuotes := (Tab2_QuoteCheckbox.Value == 1)
    } else if (TabType == "tab4" && IsObject(Tab4_QuoteCheckbox)) {
        UseQuotes := (Tab4_QuoteCheckbox.Value == 1)
    } else {
        UseQuotes := true
    }


    if (UseQuotes && MatchLen > 0) {
        RelPos := StartPos - LineStart + 1
        if (RelPos > 0 && RelPos + MatchLen - 1 <= StrLen(ContextText)) {
            ActualSlice := SubStr(ContextText, RelPos, MatchLen)
            ContextText := SubStr(ContextText, 1, RelPos - 1)
                         . '"' . ActualSlice . '"'
                         . SubStr(ContextText, RelPos + MatchLen)
        }
    }


    return ContextText
}


DisplaySearchResults(SearchData) {
    global Tab2_ResultEdit, Tab2_CopyGlobalBtn, Tab2_GlobalExpandBtn, Tab2_autoclipCheckbox, TabResultsData


    SearchResults := SearchData.Results
    TabResultsData["Tab2"].Results := SearchResults
    TabResultsData["Tab2"].Lines := SearchData.Lines


    if (SearchResults.Length == 0) {
        Tab2_ResultEdit.Text := "未找到任何關鍵字。"
        Tab2_CopyGlobalBtn.Enabled := false
        Tab2_GlobalExpandBtn.Enabled := false
        PlaySound("success")
        return
    }


    ResultText := "=== 關鍵字搜尋結果 ===`r`n`r`n"
    for Result in SearchResults {
        ResultText .= "關鍵字: " . Result.Keyword . "`r`n"
        ResultText .= "出現次數: " . Result.Count . "`r`n"
        ResultText .= "出現行號: "


        MaxShow := Min(Result.Lines.Length, 15)
        Loop MaxShow {
            ResultText .= Result.Lines[A_Index]
            if (A_Index < MaxShow)
                ResultText .= ", "
        }


        if (Result.Lines.Length > 15) {
            ResultText .= " ... (還有 " . (Result.Lines.Length - 15) . " 行)"
        }


        ResultText .= "`r`n" . StrRepeat("-", 50) . "`r`n"
    }


    Tab2_ResultEdit.Text := ResultText
    Tab2_CopyGlobalBtn.Enabled := true
    Tab2_GlobalExpandBtn.Enabled := true


    if (IsObject(Tab2_autoclipCheckbox) && Tab2_autoclipCheckbox.Value == 1) {
        A_Clipboard := BuildTab2GlobalReport()
        PlaySound("success")
        ShowTooltip("✅ 結果已複製到剪貼簿（已自動跳過彈窗）", 2000)
        return
    }


    ShowTab2GlobalPopup()
}


BuildTab2GlobalReport() {
    global TabResultsData


    CurrentSearchResults := TabResultsData["Tab2"].Results
    CurrentTextLines := TabResultsData["Tab2"].Lines
    DetailText := "=== 全局詳細搜尋結果 ===`r`n`r`n"


    for Result in CurrentSearchResults {
        DetailText .= "關鍵字: " . Result.Keyword . " (共" . Result.Count . "次)`r`n"
        DetailText .= StrRepeat("=", 50) . "`r`n"


        if (Result.HasOwnProp("Matches") && Result.Matches.Length > 0) {
            for MatchResult in Result.Matches {
                LineNum := MatchResult.LineNum
                MatchPos := MatchResult.Pos
                if (LineNum > 0 && LineNum <= CurrentTextLines.Length) {
                    ContextText := GetContextText(CurrentTextLines, LineNum, Result.Keyword, "tab2", "", MatchPos)
                    DetailText .= "第" . LineNum . "行: " . ContextText . "`r`n"
                }
            }
        } else {
            for LineNum in Result.Lines {
                if (LineNum > 0 && LineNum <= CurrentTextLines.Length) {
                    ContextText := GetContextText(CurrentTextLines, LineNum, Result.Keyword, "tab2")
                    DetailText .= "第" . LineNum . "行: " . ContextText . "`r`n"
                }
            }
        }
        DetailText .= "`r`n"
    }


    return DetailText
}


CopyTab2GlobalResults(*) {
    global TabResultsData
    if (!TabResultsData["Tab2"].Results.Length) {
        MsgBox("沒有可複製的結果！", "提示", "Icon!")
        return
    }


    A_Clipboard := BuildTab2GlobalReport()
    PlaySound("success")
    ShowTooltip("✅ 全局詳細結果已複製到剪貼簿", 2000)
}


ShowTab2GlobalPopup(*) {
    global TabResultsData


    if (!TabResultsData["Tab2"].Results.Length) {
        MsgBox("沒有可檢視的結果！", "提示", "Icon!")
        return
    }


    DetailText := BuildTab2GlobalReport()
    CreateGlobalPopupWindow("全局詳細搜尋結果", DetailText)
    PlaySound("success")
}


; ===================== TAB 3: 查找並替換 =====================
ReloadReplaceDictionary(*) {
    global Tab3_DictStatusText, Config, ReplaceSeparator


    CurrentDict := GetCurrentReplaceDictFile()
    DictPath := GetDictDir() . "\" . CurrentDict


    if (!FileExist(DictPath)) {
        Tab3_DictStatusText.Text := "字典檔案不存在：" . CurrentDict . " (將建立範例檔案)"
        if (CurrentDict == Config["Dictionaries"]["ReplaceDictPhrase"]) {
            CreateSampleReplaceDictionaryB(DictPath)
        } else {
            CreateSampleReplaceDictionary(DictPath)
        }
        return
    }


    try {
        DictContent := FileRead(DictPath, "UTF-8")
        Lines := ParseDictionaryContent(DictContent, false)
        ValidPairs := 0


        for Line in Lines {
            CleanedLine := CleanSeparator(Line)
            NormalizedLine := StrReplace(CleanedLine, "`t", " ")
            if (InStr(NormalizedLine, ReplaceSeparator)) {
                Parts := StrSplit(NormalizedLine, ReplaceSeparator, , 2)
                if (Parts.Length >= 2 && Trim(Parts[1]) != "") {
                    ValidPairs++
                }
            }
        }


        Tab3_DictStatusText.Text := "字典檔案：" . CurrentDict . " (載入 " . ValidPairs . " 組替換規則)"
    } catch {
        Tab3_DictStatusText.Text := "字典檔案讀取失敗：" . CurrentDict
    }
}


CreateSampleReplaceDictionary(FilePath) {
    global ReplaceSeparator


    SampleContent := "/*`r`n範例替換字典`r`n格式：原文" . ReplaceSeparator . "替換文字`r`n支持區塊註解`r`n*/`r`n"
    SampleContent .= "特.務" . ReplaceSeparator . "特務`r`n"
    SampleContent .= "插 入" . ReplaceSeparator . "插入`r`n"
    SampleContent .= "毒pin" . ReplaceSeparator . "毒品`r`n"
    SampleContent .= "/*`r`n暫時不需要的替換規則`r`n"
    SampleContent .= "碎发" . ReplaceSeparator . "碎髮`r`n"
    SampleContent .= "额发" . ReplaceSeparator . "額髮`r`n"
    SampleContent .= "*/`r`n"


    try {
        WriteUtf8NoBom(FilePath, SampleContent)
        MsgBox("已建立範例替換字典檔案：" . FilePath . "`n請編輯該檔案添加您的替換規則。", "提示", "Icon!")
    } catch {
        MsgBox("無法建立字典檔案：" . FilePath, "錯誤", 16)
    }
}


CreateSampleReplaceDictionaryB(FilePath) {
    global ReplaceSeparator


    SampleContent := "/*`r`n範例短句替換字典`r`n格式：原文" . ReplaceSeparator . "替換文字`r`n用於較長的短句替換`r`n*/`r`n"
    SampleContent .= "他 說" . ReplaceSeparator . "他說`r`n"
    SampleContent .= "她 說" . ReplaceSeparator . "她說`r`n"
    SampleContent .= "我 們" . ReplaceSeparator . "我們`r`n"
    SampleContent .= "你 們" . ReplaceSeparator . "你們`r`n"
    SampleContent .= "/*`r`n暫時不需要的短句替換規則`r`n"
    SampleContent .= "很 好" . ReplaceSeparator . "很好`r`n"
    SampleContent .= "非 常" . ReplaceSeparator . "非常`r`n"
    SampleContent .= "*/`r`n"


    try {
        WriteUtf8NoBom(FilePath, SampleContent)
        MsgBox("已建立範例短句替換字典檔案：" . FilePath . "`n請編輯該檔案加入您的短句替換規則。", "提示", "Icon!")
    } catch {
        MsgBox("無法建立字典檔案：" . FilePath, "錯誤", 16)
    }
}


StartKeywordReplace(*) {
    global StatusText, Tab3_ResultEdit, Tab3_ReplacedText, Tab3_ProgressBar
    global ReplaceSeparator, Tab3_DictCombo


    TextContent := GetInputText()
    if (TextContent == "")
        return


    CurrentDict := GetCurrentReplaceDictFile()
    DictPath := GetDictDir() . "\" . CurrentDict
    if (!FileExist(DictPath)) {
        PlaySound("error")
        MsgBox("字典檔案不存在：" . CurrentDict, "錯誤", 16)
        return
    }


    NeedLengthCheck := (Tab3_DictCombo.Text == "短句替換")


    try {
        DictContent := FileRead(DictPath, "UTF-8")
        Lines := ParseDictionaryContent(DictContent, false)
        ReplacePairs := []
        UnequalLengthPairs := []


        for Line in Lines {
            CleanedLine := CleanSeparator(Line)
            NormalizedLine := StrReplace(CleanedLine, "`t", " ")


            if (InStr(NormalizedLine, ReplaceSeparator)) {
                Parts := StrSplit(NormalizedLine, ReplaceSeparator, , 2)
                if (Parts.Length >= 2) {
                    SearchText := Trim(Parts[1])
                    ReplaceText := Trim(Parts[2])


                    if (SearchText != "") {
                        if (NeedLengthCheck) {
                            SearchTextNoSpace := StrReplace(SearchText, " ", "")
                            ReplaceTextNoSpace := StrReplace(ReplaceText, " ", "")


                            if (StrLen(SearchTextNoSpace) != StrLen(ReplaceTextNoSpace)) {
                                UnequalLengthPairs.Push({
                                    Search: SearchText,
                                    Replace: ReplaceText,
                                    SearchLen: StrLen(SearchTextNoSpace),
                                    ReplaceLen: StrLen(ReplaceTextNoSpace)
                                })
                            }
                        }


                        ReplacePairs.Push({Search: SearchText, Replace: ReplaceText})
                    }
                }
            }
        }
    } catch {
        PlaySound("error")
        MsgBox("無法讀取字典檔案：" . CurrentDict, "錯誤", 16)
        return
    }


    if (ReplacePairs.Length == 0) {
        PlaySound("error")
        MsgBox("字典檔案中無有效的替換規則！", "錯誤", 16)
        return
    }


    if (NeedLengthCheck && UnequalLengthPairs.Length > 0) {
        WarningMsg := "【短句替換模式】發現 " . UnequalLengthPairs.Length . " 組長度不等的替換規則：`n`n"


        DisplayCount := Min(UnequalLengthPairs.Length, 5)
        Loop DisplayCount {
            Pair := UnequalLengthPairs[A_Index]
            WarningMsg .= A_Index . ". 【" . Pair.Search . "】(" . Pair.SearchLen . "字) => 【" . Pair.Replace . "】(" . Pair.ReplaceLen . "字)`n"
        }


        if (UnequalLengthPairs.Length > 5) {
            WarningMsg .= "... 還有 " . (UnequalLengthPairs.Length - 5) . " 組未顯示`n"
        }


        WarningMsg .= "`n是否繼續執行替換？"


        Result := MsgBox(WarningMsg, "長度不等警告", "YesNo Icon!")
        if (Result == "No") {
            StatusText.Text := "替換已取消"
            PlaySound("error")
            return
        }
    }


    Tab3_ResultEdit.Text := ""
    Tab3_ReplacedText.Text := ""
    Tab3_ProgressBar.Value := 0
    StatusText.Text := "正在尋找並替換..."


    ReplaceResult := SearchAndReplace(TextContent, ReplacePairs)
    DisplayReplaceResults(ReplaceResult)
}


SearchAndReplace(TextContent, ReplacePairs) {
    global StatusText, Tab3_ProgressBar


    Lines := StrSplit(TextContent, "`n", "`r")
    SearchResults := []
    ReplacedText := TextContent
    TotalReplacements := 0


    Loop ReplacePairs.Length {
        Pair := ReplacePairs[A_Index]
        Progress := Round((A_Index / ReplacePairs.Length) * 100)
        Tab3_ProgressBar.Value := Progress
        StatusText.Text := "處理進度: " . Progress . "% - 處理: " . Pair.Search


        MatchCount := CountStringOccurrences(TextContent, Pair.Search)
        if (MatchCount > 0) {
            MatchingLines := FindMatchingLines(Lines, Pair.Search)
            SearchResults.Push({
                Search: Pair.Search,
                Replace: Pair.Replace,
                Count: MatchCount,
                Lines: MatchingLines
            })


            ReplacedText := StrReplace(ReplacedText, Pair.Search, Pair.Replace, , &ReplaceCount)
            TotalReplacements += ReplaceCount
        }
    }


    Tab3_ProgressBar.Value := 100
    StatusText.Text := "查找替換完成！找到 " . SearchResults.Length . " 個關鍵字，共替換 " . TotalReplacements . " 處"
    return {Results: SearchResults, ReplacedText: ReplacedText, TotalReplacements: TotalReplacements}
}


DisplayReplaceResults(ReplaceResult) {
    global Tab3_ResultEdit, Tab3_ReplacedText, Tab3_AutoSaveCheckbox
    global InputMethodCombo, FilePathEdit


    if (ReplaceResult.Results.Length == 0) {
        Tab3_ResultEdit.Text := "未找到任何需要替換的關鍵字。"
        PlaySound("error")
        return
    }


    if (ReplaceResult.TotalReplacements == 0) {
        Tab3_ResultEdit.Text := "字典檔案有規則，但文本中未找到匹配內容。"
        PlaySound("error")
        return
    }


    ResultText := "=== 查找替換結果 ===`r`n`r`n"
    for Result in ReplaceResult.Results {
        ResultText .= "原文: " . Result.Search . "`r`n"
        ResultText .= "替換: " . Result.Replace . "`r`n"
        ResultText .= "出現次數: " . Result.Count . "`r`n"
        ResultText .= "出現行號: "


        MaxShow := Min(Result.Lines.Length, 10)
        Loop MaxShow {
            ResultText .= Result.Lines[A_Index]
            if (A_Index < MaxShow)
                ResultText .= ", "
        }


        if (Result.Lines.Length > 10) {
            ResultText .= " ... (還有 " . (Result.Lines.Length - 10) . " 行)"
        }


        ResultText .= "`r`n" . StrRepeat("-", 40) . "`r`n"
    }


    ResultText .= "`r`n總計找到 " . ReplaceResult.Results.Length . " 個關鍵字，共替換 " . ReplaceResult.TotalReplacements . " 處。"
    Tab3_ResultEdit.Text := ResultText
    Tab3_ReplacedText.Text := ReplaceResult.ReplacedText


    if (IsObject(Tab3_AutoSaveCheckbox) && Tab3_AutoSaveCheckbox.Value == 1) {
        if (IsObject(InputMethodCombo) && InputMethodCombo.Text == "選擇檔案") {
            SavePath := Trim(FilePathEdit.Text)
            if (SavePath != "" && FileExist(SavePath)) {
                ; 空內容安全門禁
                if (ReplaceResult.ReplacedText == "") {
                    A_Clipboard := ""
                    PlaySound("error")
                    MsgBox("替換後文本為空，已中止覆蓋原檔以確保資料安全。", "安全門禁", 16)
                    return
                }


                ; 強制 .bak 備份前置門禁（備份失敗則嚴禁覆蓋原檔）
                BackupPath := SavePath . ".bak"
                try {
                    FileCopy(SavePath, BackupPath, 1)
                } catch as e {
                    A_Clipboard := ReplaceResult.ReplacedText
                    PlaySound("error")
                    MsgBox("備份原檔失敗（已中止覆蓋原檔）：" . e.Message . "`n`n替換結果已複製到剪貼簿，請手動保存。", "備份失敗", 16)
                    return
                }


                ; 純 UTF-8 無 BOM 暫存檔原子寫回
                TempPath := SavePath . ".tmp"
                try {
                    WriteUtf8NoBom(TempPath, ReplaceResult.ReplacedText)
                    FileMove(TempPath, SavePath, 1)
                    ShowTooltip("✅ 已自動存檔！備份：" . BackupPath, 3000)
                    PlaySound("success")
                    return
                } catch as e {
                    if (FileExist(TempPath)) {
                        try FileDelete(TempPath)
                    }
                    A_Clipboard := ReplaceResult.ReplacedText
                    PlaySound("error")
                    MsgBox("自動存檔失敗：" . e.Message . "`n`n已複製到剪貼簿，請手動保存。", "錯誤", 16)
                    return
                }
            } else {
                A_Clipboard := ReplaceResult.ReplacedText
                PlaySound("error")
                ShowTooltip("⚠️ 檔案路徑無效，已複製到剪貼簿", 2000)
                return
            }
        } else {
            A_Clipboard := ReplaceResult.ReplacedText
            PlaySound("success")
            ShowTooltip("⚠️ 剪貼簿模式無法自動存檔，已複製到剪貼簿", 2000)
            return
        }
    }


    A_Clipboard := ReplaceResult.ReplacedText
    PlaySound("success")
    ShowTooltip("替換完成！結果已自動複製到剪貼簿")
}


; ===================== TAB 4: 以正則查找 =====================
ReloadRegexDictionary(*) {
    global Tab4_DictStatusText


    CurrentDict := GetCurrentRegexDictFile()
    DictPath := GetDictDir() . "\" . CurrentDict


    if (!FileExist(DictPath)) {
        Tab4_DictStatusText.Text := "字典檔案不存在：" . CurrentDict . " (將建立範例檔案)"
        CreateSampleRegexDictionary(DictPath)
        return
    }


    try {
        DictContent := FileRead(DictPath, "UTF-8")
        CleanPatterns := ParseDictionaryContent(DictContent, true)
        Tab4_DictStatusText.Text := "字典檔案：" . CurrentDict . " (載入 " . CleanPatterns.Length . " 個正則表達式)"
    } catch {
        Tab4_DictStatusText.Text := "字典檔案讀取失敗：" . CurrentDict
    }
}


CreateSampleRegexDictionary(FilePath) {
    SampleContent := ";正則查找字典檔案範例`r`n"
    SampleContent .= ";支持;單行註解和/* */區塊註解`r`n"
    SampleContent .= "/*`r`n"
    SampleContent .= "使用Notepad++風格的正則表達式`r`n"
    SampleContent .= "格式：(?:排除詞1|排除詞2|...)(*SKIP)(*FAIL)|目標詞`r`n"
    SampleContent .= "*/`r`n"
    SampleContent .= "(?:乾(?:花|貨|巴|脆|裂|燥|澀)|(?:燻|晾|枯|抹|小?魚|蝦米|梅|葡萄)乾|不?一?乾{1,2}不?二?淨{1,2}|乾乾(?:巴巴|瘦瘦|脆脆)|乳臭未乾|吃乾飯|天乾物燥)(*SKIP)(*FAIL)|乾`r`n"
    SampleContent .= "(?:幹(?:什麼|啥|嘛|將|架|練|完|部|一票|過|勁|飯人|道|仗|的|哈|警|(?:大|好|壞|髒|正|蠢|人)?事|著?(?:粗|髒|累|重)?活|得?不?好)|(?:實|能|精|骨|軀|枝|樹|公|貴|苦|腦|[對跟][着著])幹)(*SKIP)(*FAIL)|幹`r`n"
    SampleContent .= ";以下為暫時註解掉的規則`r`n"
    SampleContent .= "/*`r`n"
    SampleContent .= "(?:其他排除詞)(*SKIP)(*FAIL)|其他目標`r`n"
    SampleContent .= "*/`r`n"


    try {
        WriteUtf8NoBom(FilePath, SampleContent)
        MsgBox("已建立範例正則字典檔案：" . FilePath . "`n請編輯該檔案添加您的正則表達式。", "提示", "Icon!")
    } catch {
        MsgBox("無法建立字典檔案：" . FilePath, "錯誤", 16)
    }
}


StartRegexSearch(*) {
    global StatusText, Tab4_ResultEdit, Tab4_ProgressBar, Tab4_CopyGlobalBtn, Tab4_GlobalExpandBtn, TabResultsData


    TextContent := GetInputText()
    if (TextContent == "")
        return


    CurrentDict := GetCurrentRegexDictFile()
    DictPath := GetDictDir() . "\" . CurrentDict
    if (!FileExist(DictPath)) {
        PlaySound("error")
        MsgBox("字典檔案不存在：" . CurrentDict, "錯誤", 16)
        return
    }


    try {
        DictContent := FileRead(DictPath, "UTF-8")
        RegexPatterns := ParseDictionaryContent(DictContent, true)
    } catch {
        PlaySound("error")
        MsgBox("無法讀取字典檔案：" . CurrentDict, "錯誤", 16)
        return
    }


    if (RegexPatterns.Length == 0) {
        PlaySound("error")
        MsgBox("字典檔案中無有效的正則表達式！", "錯誤", 16)
        return
    }


    Tab4_ResultEdit.Text := ""
    Tab4_ProgressBar.Value := 0
    Tab4_CopyGlobalBtn.Enabled := false
    Tab4_GlobalExpandBtn.Enabled := false
    TabResultsData["Tab4"] := {Results: [], Lines: []}
    StatusText.Text := "正在執行正則查找..."


    SearchData := SearchRegexPatterns(TextContent, RegexPatterns)
    DisplayRegexResults(SearchData)
}


SearchRegexPatterns(TextContent, RegexPatterns) {
    global StatusText, Tab4_ProgressBar, Tab4_LogCheckbox, Config


    Lines := StrSplit(TextContent, "`n", "`r")
    SearchResults := []


    MaxMatches := Integer(Config["Regex"]["MaxMatches"])
    TimeoutMs := Integer(Config["Regex"]["TimeoutMs"])
    ProgressInterval := Integer(Config["Regex"]["ProgressInterval"])
    EnableLog := IsObject(Tab4_LogCheckbox) ? (Tab4_LogCheckbox.Value == 1) : false
    LogPath := A_ScriptDir . "\regex_match_log.txt"


    if (EnableLog) {
        try FileDelete(LogPath)
        LogHeader := "=== 正則匹配診斷 Log ===`r`n"
                   . "開始時間: " . FormatTime(A_Now, "yyyy/MM/dd HH:mm:ss") . "`r`n"
                   . "總行數: " . Lines.Length . "`r`n`r`n"
        SafeAppendRegexLog(LogPath, LogHeader, &EnableLog)
    }


    Loop RegexPatterns.Length {
        Pattern := RegexPatterns[A_Index]
        Progress := Round((A_Index / RegexPatterns.Length) * 100)
        Tab4_ProgressBar.Value := Progress


        TargetWord := ExtractTargetFromPattern(Pattern)
        StatusText.Text := "正則搜尋進度: " . Progress . "% - 搜尋: " . TargetWord


        if (EnableLog) {
            SafeAppendRegexLog(LogPath, "----------------------------------------`r`n"
                . "正則 #" . A_Index . ": " . TargetWord . "`r`n"
                . "模式: " . Pattern . "`r`n`r`n", &EnableLog)
        }


        try {
            MatchResults := []
            MatchCount := 0
            LineNumbers := []
            LineNumbersSet := Map()
            StartTime := DllCall("kernel32\GetTickCount64", "UInt64")
            TimeoutReached := false


            Loop Lines.Length {
                LineNum := A_Index
                CurrentLine := Lines[LineNum]


                if (Mod(LineNum, ProgressInterval) == 0) {
                    StatusText.Text := "正則搜尋: " . TargetWord . " (處理第" . LineNum . "行)"
                }


                if ((DllCall("kernel32\GetTickCount64", "UInt64") - StartTime) > TimeoutMs) {
                    TimeoutReached := true
                    SafeAppendRegexLog(LogPath, "⚠️ 超時！處理到第 " . LineNum . " 行`r`n`r`n", &EnableLog)
                    break
                }


                Pos := 1
                LineLen := StrLen(CurrentLine)
                while (Pos <= LineLen) {
                    FoundPos := RegExMatch(CurrentLine, Pattern, &Match, Pos)
                    if (FoundPos > 0) {
                        MatchCount++
                        MatchedStr := Match[0]
                        MatchedLen := StrLen(MatchedStr)


                        if (EnableLog) {
                            ContextStart := Max(1, FoundPos - 20)
                            ContextEnd := Min(LineLen, FoundPos + MatchedLen + 20)
                            BeforeText := SubStr(CurrentLine, ContextStart, FoundPos - ContextStart)
                            AfterStart := FoundPos + MatchedLen
                            AfterLen := Max(0, ContextEnd - AfterStart + 1)
                            AfterText := (AfterLen > 0) ? SubStr(CurrentLine, AfterStart, AfterLen) : ""


                            LogEntry := "✓ 匹配 #" . MatchCount . "`r`n"
                                      . "  第 " . LineNum . " 行 (位置 " . FoundPos . ")`r`n"
                                      . "  匹配到: 【" . MatchedStr . "】`r`n"
                                      . "  前文: " . BeforeText . "`r`n"
                                      . "  後文: " . AfterText . "`r`n"
                                      . "  完整: " . BeforeText . "【" . MatchedStr . "】" . AfterText . "`r`n"
                            if (LineLen > 200) {
                                LogEntry .= "  完整行(前100字): " . SubStr(CurrentLine, 1, 100) . "...`r`n"
                            } else {
                                LogEntry .= "  完整行: " . CurrentLine . "`r`n"
                            }
                            LogEntry .= "`r`n"
                            SafeAppendRegexLog(LogPath, LogEntry, &EnableLog)
                        }


                        if (!LineNumbersSet.Has(LineNum)) {
                            LineNumbers.Push(LineNum)
                            LineNumbersSet[LineNum] := true
                        }


                        MatchResults.Push({
                            LineNum: LineNum,
                            Match: MatchedStr,
                            Pos: FoundPos
                        })


                        Pos := FoundPos + Max(1, MatchedLen)


                        if (MatchCount >= MaxMatches) {
                            TimeoutReached := true
                            SafeAppendRegexLog(LogPath, "⚠️ 達到最大匹配數限制！`r`n`r`n", &EnableLog)
                            break 2
                        }


                        if ((DllCall("kernel32\GetTickCount64", "UInt64") - StartTime) > TimeoutMs) {
                            TimeoutReached := true
                            SafeAppendRegexLog(LogPath, "⚠️ 超時！處理到第 " . LineNum . " 行`r`n`r`n", &EnableLog)
                            break 2
                        }
                    } else {
                        if ((DllCall("kernel32\GetTickCount64", "UInt64") - StartTime) > TimeoutMs) {
                            TimeoutReached := true
                            SafeAppendRegexLog(LogPath, "⚠️ 超時！處理到第 " . LineNum . " 行`r`n`r`n", &EnableLog)
                            break 2
                        }
                        break
                    }
                }
            }


            if (MatchCount > 0) {
                WarningMsg := TimeoutReached ? " ⚠️超時或達上限" : ""
                if (EnableLog) {
                    SafeAppendRegexLog(LogPath, "結果: 找到 " . MatchCount . " 個匹配" . WarningMsg . "`r`n`r`n", &EnableLog)
                }


                SearchResults.Push({
                    Pattern: Pattern,
                    TargetWord: TargetWord . WarningMsg,
                    Count: MatchCount,
                    Lines: LineNumbers,
                    Matches: MatchResults,
                    Warning: TimeoutReached ? "處理超時或達上限" : ""
                })
            } else {
                if (EnableLog) {
                    SafeAppendRegexLog(LogPath, "結果: 無匹配`r`n`r`n", &EnableLog)
                }
            }
        } catch Error as e {
            if (EnableLog) {
                SafeAppendRegexLog(LogPath, "❌ 錯誤: " . e.Message . "`r`n`r`n", &EnableLog)
            }


            SearchResults.Push({
                Pattern: Pattern,
                TargetWord: TargetWord . " ❌錯誤",
                Count: 0,
                Lines: [],
                Matches: [],
                Error: e.Message
            })
        }
    }


    Tab4_ProgressBar.Value := 100
    StatusText.Text := "正則查找完成！找到 " . SearchResults.Length . " 個匹配模式"


    if (EnableLog) {
        SafeAppendRegexLog(LogPath, "========================================`r`n"
            . "完成時間: " . FormatTime(A_Now, "yyyy/MM/dd HH:mm:ss") . "`r`n"
            . "Log 文件位置: " . LogPath . "`r`n", &EnableLog)
        if (EnableLog) {
            ShowTooltip("✅ Log 已生成：" . LogPath, 3000)
        }
    }


    return {Results: SearchResults, Lines: Lines}
}


ExtractTargetFromPattern(Pattern) {
    LastPipe := 0
    Pos := 1
    while ((Pos := InStr(Pattern, "|", false, Pos)) > 0) {
        LastPipe := Pos
        Pos++
    }


    if (LastPipe > 0) {
        return SubStr(Pattern, LastPipe + 1)
    }


    if (StrLen(Pattern) > 20) {
        return SubStr(Pattern, 1, 20) . "..."
    }
    return Pattern
}


DisplayRegexResults(SearchData) {
    global StatusText, Tab4_ResultEdit, Tab4_CopyGlobalBtn, Tab4_GlobalExpandBtn, Tab4_autoclipCheckbox, TabResultsData


    SearchResults := SearchData.Results
    TabResultsData["Tab4"].Results := SearchResults
    TabResultsData["Tab4"].Lines := SearchData.Lines


    if (SearchResults.Length == 0) {
        Tab4_ResultEdit.Text := "未找到任何匹配的正則表達式。"
        Tab4_CopyGlobalBtn.Enabled := false
        Tab4_GlobalExpandBtn.Enabled := false
        PlaySound("success")
        return
    }


    TotalMatches := 0
    ErrorCount := 0
    for Result in SearchResults {
        if (Result.HasOwnProp("Error")) {
            ErrorCount++
        } else {
            TotalMatches += Result.Count
        }
    }


    ResultText := "=== 正則查找結果 ===`r`n`r`n"
    if (TotalMatches > 5000) {
        ResultText .= "警告：找到大量匹配結果 (" . TotalMatches . " 個)，全局展開可能較慢`r`n`r`n"
    }


    for Result in SearchResults {
        if (Result.HasOwnProp("Error")) {
            ResultText .= "目標詞: " . Result.TargetWord . "`r`n"
            ResultText .= "錯誤: " . Result.Error . "`r`n"
            ResultText .= StrRepeat("-", 50) . "`r`n"
            continue
        }


        ResultText .= "目標詞: " . Result.TargetWord . "`r`n"
        ResultText .= "正則式:`r`n" . (StrLen(Result.Pattern) > 50 ? SubStr(Result.Pattern, 1, 50) . "..." : Result.Pattern) . "`r`n"
        ResultText .= "匹配次數: " . Result.Count . "`r`n"


        if (Result.Lines.Length > 0) {
            ResultText .= "匹配行號: "
            MaxShowLines := Min(Result.Lines.Length, 15)
            Loop MaxShowLines {
                ResultText .= Result.Lines[A_Index]
                if (A_Index < MaxShowLines)
                    ResultText .= ", "
            }
            if (Result.Lines.Length > 15) {
                ResultText .= " ... (還有 " . (Result.Lines.Length - 15) . " 行)"
            }
        }
        ResultText .= "`r`n" . StrRepeat("-", 50) . "`r`n"
    }


    Tab4_ResultEdit.Text := ResultText


    if (TotalMatches == 0) {
        Tab4_CopyGlobalBtn.Enabled := false
        Tab4_GlobalExpandBtn.Enabled := false
        StatusText.Text := "正則查找完成（無有效匹配，錯誤規則數：" . ErrorCount . "）"
        PlaySound(ErrorCount > 0 ? "error" : "success")
        return
    }


    Tab4_CopyGlobalBtn.Enabled := true
    Tab4_GlobalExpandBtn.Enabled := true
    StatusText.Text := "正則查找完成！共找到 " . TotalMatches . " 個匹配"


    if (IsObject(Tab4_autoclipCheckbox) && Tab4_autoclipCheckbox.Value == 1) {
        A_Clipboard := BuildTab4GlobalReport()
        PlaySound("success")
        ShowTooltip("✅ 結果已複製到剪貼簿（已自動跳過彈窗）", 2000)
        return
    }


    ShowTab4GlobalPopup()
}


BuildTab4GlobalReport() {
    global TabResultsData


    CurrentRegexResults := TabResultsData["Tab4"].Results
    CurrentRegexTextLines := TabResultsData["Tab4"].Lines
    DetailText := "=== 全局詳細正則搜尋結果 ===`r`n`r`n"


    for Result in CurrentRegexResults {
        if (Result.HasOwnProp("Error")) {
            DetailText .= "目標詞: " . Result.TargetWord . "`r`n"
            DetailText .= "錯誤: " . Result.Error . "`r`n`r`n"
            continue
        }


        DetailText .= "目標詞: " . Result.TargetWord . " (共" . Result.Count . "次)`r`n"
        DetailText .= "正則式:`r`n" . Result.Pattern . "`r`n"
        DetailText .= StrRepeat("=", 50) . "`r`n"


        if (Result.HasOwnProp("Matches") && Result.Matches.Length > 0) {
            for MatchResult in Result.Matches {
                LineNum := MatchResult.LineNum
                MatchPos := MatchResult.Pos
                MatchedStr := MatchResult.Match


                if (LineNum > 0 && LineNum <= CurrentRegexTextLines.Length) {
                    ContextText := GetContextText(CurrentRegexTextLines, LineNum, MatchedStr, "tab4", "", MatchPos)
                    DetailText .= "第" . LineNum . "行: " . ContextText . "`r`n"
                }
            }
        } else {
            for LineNum in Result.Lines {
                if (LineNum > 0 && LineNum <= CurrentRegexTextLines.Length) {
                    ContextText := GetContextText(CurrentRegexTextLines, LineNum, Result.TargetWord, "tab4")
                    DetailText .= "第" . LineNum . "行: " . ContextText . "`r`n"
                }
            }
        }
        DetailText .= "`r`n"
    }


    return DetailText
}


CopyTab4GlobalResults(*) {
    global TabResultsData
    if (!TabResultsData["Tab4"].Results.Length) {
        MsgBox("沒有可複製的結果！", "提示", "Icon!")
        return
    }


    A_Clipboard := BuildTab4GlobalReport()
    PlaySound("success")
    ShowTooltip("✅ 全局詳細結果已複製到剪貼簿", 2000)
}


ShowTab4GlobalPopup(*) {
    global TabResultsData


    if (!TabResultsData["Tab4"].Results.Length) {
        MsgBox("沒有可檢視的結果！", "提示", "Icon!")
        return
    }


    DetailText := BuildTab4GlobalReport()
    CreateGlobalPopupWindow("全局詳細正則搜尋結果", DetailText)
    PlaySound("success")
}


; ===================== 全局彈窗生命週期與幾何 =====================
CreateGlobalPopupWindow(Title, DetailText) {
    global PopupWindows


    GlobalExpandGui := Gui("+Resize +MinSize500x360", Title)
    GlobalExpandGui.SetFont("s12", "LXGW WenKai Light")
    PopupWindows.Push(GlobalExpandGui)


    ; 維護註解：首控制項須保持 ReadOnly 而非 Disabled，以確保彈窗取得鍵盤焦點並正常觸發 Escape 事件
    ResultEdit := GlobalExpandGui.Add("Edit", "x10 y10 w680 h390 VScroll ReadOnly")
    ResultEdit.SetFont("s10", "LXGW WenKai Light")
    ResultEdit.Text := DetailText
    RegisterClickableEdit(ResultEdit)


    CloseBtn := GlobalExpandGui.Add("Button", "x305 y410 w90 h30", "關閉")
    CloseBtn.OnEvent("Click", (*) => ClosePopupWindow(GlobalExpandGui, ResultEdit))
    GlobalExpandGui.OnEvent("Close", (*) => ClosePopupWindow(GlobalExpandGui, ResultEdit))
    GlobalExpandGui.OnEvent("Escape", (*) => ClosePopupWindow(GlobalExpandGui, ResultEdit))
    GlobalExpandGui.OnEvent("Size", (g, minMax, w, h) => OnPopupGuiResize(g, minMax, w, h, ResultEdit, CloseBtn))


    GlobalExpandGui.Show("w700 h450")
}


OnPopupGuiResize(GuiObj, MinMax, Width, Height, ResultEdit, CloseBtn) {
    if (MinMax == -1 || Width < 200 || Height < 150) {
        return
    }
    ResultEdit.Move(10, 10, Width - 20, Height - 60)
    CloseBtn.Move((Width - 90) // 2, Height - 40, 90, 30)
}


RemovePopupWindow(GuiObj) {
    global PopupWindows
    Loop PopupWindows.Length {
        if (PopupWindows[A_Index] == GuiObj) {
            PopupWindows.RemoveAt(A_Index)
            return
        }
    }
}


ClosePopupWindow(GuiObj, ResultEdit := "") {
    UnregisterClickableEdit(ResultEdit)
    RemovePopupWindow(GuiObj)
    try {
        GuiObj.Destroy()
    }
    PruneDestroyedClickableEdits()
}


CloseAllPopupWindows(*) {
    global PopupWindows


    if (PopupWindows.Length == 0) {
        ShowTooltip("目前沒有開啟的彈出窗口", 1500)
        return
    }


    ClosedCount := PopupWindows.Length
    Loop PopupWindows.Length {
        Index := PopupWindows.Length - A_Index + 1
        if (Index > 0 && Index <= PopupWindows.Length) {
            try {
                PopupWindows[Index].Destroy()
            }
        }
    }


    PopupWindows := []
    PruneDestroyedClickableEdits()
    ShowTooltip("已關閉 " . ClosedCount . " 個彈出窗口", 1500)
}


; ===================== 主視窗建立 =====================
CreateMainGUI() {
    global Config, g_ConfigWarning
    global MainGui, StatusText, TabControl, InputGroupBox, InputMethodCombo, FilePathEdit, BrowseBtn, ClosePopupsBtn, ReloadBtn
    global Tab1_GroupBox, Tab1_SamplingEdit, Tab1_StringLengthEdit, Tab1_MinDuplicateEdit, Tab1_ResultEdit, Tab1_ProgressBar
    global Tab2_DictCombo, Tab2_DictStatusText, Tab2_ContextRangeEdit, Tab2_QuoteCheckbox, Tab2_autoclipCheckbox, Tab2_CopyGlobalBtn, Tab2_GlobalExpandBtn, Tab2_ProgressBar, Tab2_ResultEdit
    global Tab3_DictCombo, Tab3_DictStatusText, Tab3_AutoSaveCheckbox, Tab3_ProgressBar, Tab3_ReplacedLabel, Tab3_ResultEdit, Tab3_ReplacedText
    global Tab4_DictCombo, Tab4_DictStatusText, Tab4_LogCheckbox, Tab4_ContextRangeEdit, Tab4_QuoteCheckbox, Tab4_autoclipCheckbox, Tab4_CopyGlobalBtn, Tab4_GlobalExpandBtn, Tab4_ProgressBar, Tab4_ResultEdit


    LoadResources()


    MainGui := Gui("+Resize +MinSize800x600", "小說內容分析工具 v4.0.2")
    MainGui.OnEvent("DropFiles", OnFileDropped)
    MainGui.SetFont("s12", "LXGW WenKai Light")


    ; 共用頂部區
    InputGroupBox := MainGui.Add("GroupBox", "x10 y10 w780 h60", "輸入設置")
    MainGui.Add("Text", "x20 y32 w80", "輸入方式：")
    InputMethodCombo := MainGui.Add("ComboBox", "x105 y29 w120 Choose1", ["剪貼簿", "選擇檔案"])
    InputMethodCombo.OnEvent("Change", OnInputMethodChange)


    MainGui.Add("Text", "x235 y32 w80", "檔案路徑：")
    FilePathEdit := MainGui.Add("Edit", "x320 y29 w370 Disabled")
    BrowseBtn := MainGui.Add("Button", "x700 y28 w80 h25 Disabled", "瀏覽...")
    BrowseBtn.OnEvent("Click", OnBrowseFile)


    StatusText := MainGui.Add("Text", "x10 y76 w520 h20", "就緒")
    ClosePopupsBtn := MainGui.Add("Button", "x540 y73 w120 h25", "關閉所有彈窗")
    ClosePopupsBtn.OnEvent("Click", CloseAllPopupWindows)


    ReloadBtn := MainGui.Add("Button", "x668 y73 w122 h25", "重新載入腳本")
    ReloadBtn.OnEvent("Click", (*) => Reload())


    TabControl := MainGui.Add("Tab3", "x10 y100 w780 h590", ["重複檢測", "關鍵字查找", "查找並替換", "以正則查找"])


    ; =========================== TAB 1: 重複檢測 ===========================
    TabControl.UseTab(1)


    Tab1_GroupBox := MainGui.Add("GroupBox", "x20 y130 w760 h80", "檢測設定")
    MainGui.Add("Text", "x30 y152 w115", "抽樣間隔(行)：")
    Tab1_SamplingEdit := MainGui.Add("Edit", "x145 y149 w55 Number", Config["Defaults"]["SamplingInterval"])


    MainGui.Add("Text", "x215 y152 w85", "字串長度：")
    Tab1_StringLengthEdit := MainGui.Add("Edit", "x300 y149 w55 Number", Config["Defaults"]["RandomStringLength"])


    MainGui.Add("Text", "x370 y152 w115", "最少重複行數：")
    Tab1_MinDuplicateEdit := MainGui.Add("Edit", "x485 y149 w45 Number", Config["Defaults"]["MinDuplicateLines"])


    StartDetectionBtn := MainGui.Add("Button", "x30 y180 w120 h25", "開始重複檢測")
    StartDetectionBtn.OnEvent("Click", StartDuplicateDetection)


    ClearTab1Btn := MainGui.Add("Button", "x160 y180 w80 h25", "清空結果")
    ClearTab1Btn.OnEvent("Click", ClearTab1Results)


    Tab1_ProgressBar := MainGui.Add("Progress", "x250 y183 w520 h20")


    MainGui.Add("Text", "x20 y215 w200", "檢測結果：")
    Tab1_ResultEdit := MainGui.Add("Edit", "x20 y235 w760 h445 VScroll ReadOnly")
    Tab1_ResultEdit.SetFont("s10", "LXGW WenKai Light")
    RegisterClickableEdit(Tab1_ResultEdit)


    ; =========================== TAB 2: 關鍵字查找 ===========================
    TabControl.UseTab(2)


    MainGui.Add("Text", "x20 y135 w215", "字典檔案選擇 (切換可重載)：")
    Tab2_DictCombo := MainGui.Add("ComboBox", "x240 y132 w160 Choose1", ["查找關鍵字", "正則輔助"])
    Tab2_DictCombo.OnEvent("Change", OnDictComboChange)


    Tab2_DictStatusText := MainGui.Add("Text", "x20 y160 w760 h20", "字典檔案：" . Config["Dictionaries"]["SearchDictMain"])


    MainGui.Add("Text", "x20 y187 w100", "前後字元數：")
    Tab2_ContextRangeEdit := MainGui.Add("Edit", "x125 y184 w50 Number", Config["Defaults"]["Tab2ContextRange"])


    Tab2_QuoteCheckbox := MainGui.Add("Checkbox", "x195 y185 w130 h22", "關鍵字加引號")
    Tab2_QuoteCheckbox.Value := Integer(Config["Defaults"]["Tab2Quote"])


    Tab2_autoclipCheckbox := MainGui.Add("Checkbox", "x335 y185 w130 h22", "自動複製結果")
    Tab2_autoclipCheckbox.Value := Integer(Config["Defaults"]["Tab2AutoClip"])


    StartSearchBtn := MainGui.Add("Button", "x20 y214 w95 h25", "開始查找")
    StartSearchBtn.OnEvent("Click", StartKeywordSearch)


    ClearTab2Btn := MainGui.Add("Button", "x123 y214 w85 h25", "清空結果")
    ClearTab2Btn.OnEvent("Click", ClearTab2Results)


    EditDictBtn := MainGui.Add("Button", "x216 y214 w85 h25", "編輯字典")
    EditDictBtn.OnEvent("Click", EditCurrentSearchDict)


    Tab2_CopyGlobalBtn := MainGui.Add("Button", "x309 y214 w115 h25 Disabled", "複製全局結果")
    Tab2_CopyGlobalBtn.OnEvent("Click", CopyTab2GlobalResults)


    Tab2_GlobalExpandBtn := MainGui.Add("Button", "x432 y214 w115 h25 Disabled", "彈窗檢視全局")
    Tab2_GlobalExpandBtn.OnEvent("Click", ShowTab2GlobalPopup)


    Tab2_ProgressBar := MainGui.Add("Progress", "x20 y245 w760 h15")


    MainGui.Add("Text", "x20 y263 w370", "查找結果：")
    Tab2_ResultEdit := MainGui.Add("Edit", "x20 y282 w760 h398 VScroll ReadOnly")
    Tab2_ResultEdit.SetFont("s10", "LXGW WenKai Light")
    RegisterClickableEdit(Tab2_ResultEdit)


    ; =========================== TAB 3: 查找並替換 ===========================
    TabControl.UseTab(3)


    MainGui.Add("Text", "x20 y135 w215", "字典檔案選擇 (切換可重載)：")
    Tab3_DictCombo := MainGui.Add("ComboBox", "x240 y132 w160 Choose1", ["一般替換", "短句替換"])
    Tab3_DictCombo.OnEvent("Change", OnReplaceDictComboChange)


    Tab3_DictStatusText := MainGui.Add("Text", "x20 y160 w580 h20", "字典檔案：" . Config["Dictionaries"]["ReplaceDictMain"])


    Tab3_AutoSaveCheckbox := MainGui.Add("Checkbox", "x620 y160 w150 h22", "替換後自動存檔")
    Tab3_AutoSaveCheckbox.Value := Integer(Config["Defaults"]["Tab3AutoSave"])


    StartReplaceBtn := MainGui.Add("Button", "x20 y188 w100 h25", "查找替換")
    StartReplaceBtn.OnEvent("Click", StartKeywordReplace)


    ClearTab3Btn := MainGui.Add("Button", "x128 y188 w85 h25", "清空結果")
    ClearTab3Btn.OnEvent("Click", ClearTab3Results)


    EditReplaceDictBtn := MainGui.Add("Button", "x221 y188 w85 h25", "編輯字典")
    EditReplaceDictBtn.OnEvent("Click", EditCurrentReplaceDict)


    CopyReplacedBtn := MainGui.Add("Button", "x314 y188 w120 h25", "複製替換文本")
    CopyReplacedBtn.OnEvent("Click", CopyReplacedText)


    Tab3_ProgressBar := MainGui.Add("Progress", "x20 y219 w760 h15")


    MainGui.Add("Text", "x20 y239 w370", "查找結果：")
    Tab3_ReplacedLabel := MainGui.Add("Text", "x405 y239 w370", "替換後文本：")
    Tab3_ResultEdit := MainGui.Add("Edit", "x20 y260 w375 h420 VScroll ReadOnly")
    Tab3_ReplacedText := MainGui.Add("Edit", "x405 y260 w375 h420 VScroll")
    Tab3_ResultEdit.SetFont("s10", "LXGW WenKai Light")
    Tab3_ReplacedText.SetFont("s10", "LXGW WenKai Light")
    RegisterClickableEdit(Tab3_ResultEdit)
    RegisterClickableEdit(Tab3_ReplacedText)


    ; =========================== TAB 4: 以正則查找 ===========================
    TabControl.UseTab(4)


    MainGui.Add("Text", "x20 y135 w215", "字典檔案選擇 (切換可重載)：")
    Tab4_DictCombo := MainGui.Add("ComboBox", "x240 y132 w160 Choose1", ["正則查找字典", "正則查找字典2"])
    Tab4_DictCombo.OnEvent("Change", OnRegexDictComboChange)


    Tab4_LogCheckbox := MainGui.Add("Checkbox", "x620 y133 w150 h22", "診斷Log開關")
    Tab4_LogCheckbox.Value := Integer(Config["Defaults"]["Tab4EnableLog"])


    Tab4_DictStatusText := MainGui.Add("Text", "x20 y160 w760 h20", "字典檔案：" . Config["Dictionaries"]["RegexDictMain"])


    MainGui.Add("Text", "x20 y187 w100", "前後字元數：")
    Tab4_ContextRangeEdit := MainGui.Add("Edit", "x125 y184 w50 Number", Config["Defaults"]["Tab4ContextRange"])


    Tab4_QuoteCheckbox := MainGui.Add("Checkbox", "x195 y185 w130 h22", "關鍵字加引號")
    Tab4_QuoteCheckbox.Value := Integer(Config["Defaults"]["Tab4Quote"])


    Tab4_autoclipCheckbox := MainGui.Add("Checkbox", "x335 y185 w130 h22", "自動複製結果")
    Tab4_autoclipCheckbox.Value := Integer(Config["Defaults"]["Tab4AutoClip"])


    StartRegexSearchBtn := MainGui.Add("Button", "x20 y214 w115 h25", "開始正則查找")
    StartRegexSearchBtn.OnEvent("Click", StartRegexSearch)


    ClearTab4Btn := MainGui.Add("Button", "x143 y214 w85 h25", "清空結果")
    ClearTab4Btn.OnEvent("Click", ClearTab4Results)


    EditRegexDictBtn := MainGui.Add("Button", "x236 y214 w85 h25", "編輯字典")
    EditRegexDictBtn.OnEvent("Click", EditCurrentRegexDict)


    Tab4_CopyGlobalBtn := MainGui.Add("Button", "x329 y214 w115 h25 Disabled", "複製全局結果")
    Tab4_CopyGlobalBtn.OnEvent("Click", CopyTab4GlobalResults)


    Tab4_GlobalExpandBtn := MainGui.Add("Button", "x452 y214 w115 h25 Disabled", "彈窗檢視全局")
    Tab4_GlobalExpandBtn.OnEvent("Click", ShowTab4GlobalPopup)


    Tab4_ProgressBar := MainGui.Add("Progress", "x20 y245 w760 h15")


    MainGui.Add("Text", "x20 y263 w370", "正則查找結果：")
    Tab4_ResultEdit := MainGui.Add("Edit", "x20 y282 w760 h398 VScroll ReadOnly")
    Tab4_ResultEdit.SetFont("s10", "LXGW WenKai Light")
    RegisterClickableEdit(Tab4_ResultEdit)


    TabControl.UseTab()


    MainGui.OnEvent("Close", GuiClose)
    MainGui.OnEvent("Size", OnGuiResize)
    ApplyWindowIcons(MainGui.Hwnd)
    MainGui.Show("w800 h700")


    if (g_ConfigWarning != "") {
        StatusText.Text := g_ConfigWarning
    }


    ReloadSearchDictionary()
    ReloadReplaceDictionary()
    ReloadRegexDictionary()
}


; ===================== 系統診斷熱鍵 =====================
#HotIf WinActive("小說內容分析工具")
^+d:: {
    global TabResultsData, hideTooltipFuncs, PopupWindows, g_clickableEditsMap
    global Config, Tab2_ContextRangeEdit, Tab4_ContextRangeEdit, Tab4_LogCheckbox


    DiagGui := Gui("+Resize +MinSize480x360", "系統診斷信息")
    DiagGui.SetFont("s10", "Consolas")


    ; 維護註解：首控制項須保持 ReadOnly 而非 Disabled，以確保診斷視窗取得鍵盤焦點並正常觸發 Escape 事件
    DiagEdit := DiagGui.Add("Edit", "x10 y10 w580 h380 VScroll ReadOnly")


    DiagText := "=== 系統診斷信息 ===`r`n`r`n"
    DiagText .= "【版本信息】`r`n"
    DiagText .= "AHK 版本: " . A_AhkVersion . "`r`n"
    DiagText .= "腳本版本: v4.0.2`r`n"
    DiagText .= "設定檔路徑: " . ConfigPath . "`r`n`r`n"


    DiagText .= "【記憶體與視窗狀態】`r`n"
    DiagText .= "Tooltip 槽位數: " . hideTooltipFuncs.Count . " / 20`r`n"
    DiagText .= "PopupWindows 計數: " . PopupWindows.Length . "`r`n"
    DiagText .= "點擊複製註冊數: " . g_clickableEditsMap.Count . "`r`n"
    DiagText .= "TAB2 快取結果數: " . TabResultsData["Tab2"].Results.Length . "`r`n"
    DiagText .= "TAB4 快取結果數: " . TabResultsData["Tab4"].Results.Length . "`r`n`r`n"


    DiagText .= "【配置參數（單一真理源）】`r`n"
    DiagText .= "正則超時時間: " . Config["Regex"]["TimeoutMs"] . " ms`r`n"
    DiagText .= "最大匹配數: " . Config["Regex"]["MaxMatches"] . "`r`n"
    DiagText .= "TAB2 前後字元數: " . ReadIntSetting(Tab2_ContextRangeEdit, Integer(Config["Defaults"]["Tab2ContextRange"]), 0, 5000) . "`r`n"
    DiagText .= "TAB4 前後字元數: " . ReadIntSetting(Tab4_ContextRangeEdit, Integer(Config["Defaults"]["Tab4ContextRange"]), 0, 5000) . "`r`n"
    DiagText .= "TAB4 Log 開關: " . ((IsObject(Tab4_LogCheckbox) && Tab4_LogCheckbox.Value == 1) ? "開啟" : "關閉") . "`r`n"
    DiagText .= "字典目錄: " . GetDictDir() . "`r`n"
    DiagText .= "編輯器解析: " . ResolveEditorExecutable() . "`r`n`r`n"


    DiagText .= "【v4.0.2 核心架構狀態】`r`n"
    DiagText .= "- 純 UTF-8 無 BOM (UTF-8-RAW) 寫入: 已啟用`r`n"
    DiagText .= "- 工作列獨立分組 (NovelAnalyzer.v4): 已啟用`r`n"
    DiagText .= "- 幽靈 GUI 零建立管線: 已啟用`r`n"
    DiagText .= "- TAB4 精準匹配片段上下文修復: 已啟用`r`n"
    DiagText .= "- TAB3 .bak 備份前置安全門禁: 已啟用`r`n"
    DiagText .= "- GetTickCount64 全分支高頻超時與設定上界防護: 已啟用`r`n"
    DiagText .= "- SafeAppendRegexLog 防唯讀容錯寫入: 已啟用`r`n"


    DiagEdit.Text := DiagText


    CloseBtn := DiagGui.Add("Button", "x250 y400 w100 h30", "關閉")
    CloseBtn.OnEvent("Click", (*) => DiagGui.Destroy())
    DiagGui.OnEvent("Close", (*) => DiagGui.Destroy())
    DiagGui.OnEvent("Escape", (*) => DiagGui.Destroy())
    DiagGui.OnEvent("Size", (g, minMax, w, h) => OnPopupGuiResize(g, minMax, w, h, DiagEdit, CloseBtn))


    DiagGui.Show("w600 h450")
}
#HotIf


; ===================== GUI 關閉生命週期 =====================
GuiClose(*) {
    CloseAllPopupWindows()
    CleanupAllTooltips()
    CleanupWindowIcons()
    ExitApp()
}


; ===================== 腳本啟動 =====================
LoadConfig()
CreateMainGUI()