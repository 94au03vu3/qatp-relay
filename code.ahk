; 文本標題處理工具 (章節整理 + 有聲小說整理 + 內文檢查 + 章節標題管理) - GUI版 v3.0.0
; Version: 3.0.0
#Requires AutoHotkey v2.0
#SingleInstance Force
#Warn


DllCall("shell32\SetCurrentProcessExplicitAppUserModelID", "WStr", "TextTitleProcessor.v3")


; ==================== 配置管理類 ====================
class Config {
    ; 章節處理配置
    static Chapter := {
        EnableZeroPadding: true,
        AddSpaceAfter: true,
        PrefixText: "第",
        SuffixPattern: "章|話|集",
        NumberLeftWrap: "（",
        NumberRightWrap: "）",
        SequencePaddingDigits: 2
    }


    ; 音頻處理配置
    static Audio := {
        PaddingDigits: 3,
        AddSpaceAfterBookName: true,
        EnableTitleSequencing: true,
        SequencePaddingDigits: 2,
        MinConsecutiveCount: 2,
        SequenceLeftWrap: "（",
        SequenceRightWrap: "）",
        BookEpisodeRegex: "^(.+?)\s+(\d+)(?:\s+(.*))?$"
    }


    ; 特殊標記
    static SpecialSuffixes := [
        "（完結）", "（完）", "（番外）", "（序章）",
        "（終章）", "（後記）", "（前言）", "（楔子）"
    ]
}


; ==================== 工具函數類 ====================
class TextUtils {
    static PadNumber(Number, TargetLength) {
        NumStr := String(Number)
        while (StrLen(NumStr) < TargetLength) {
            NumStr := "0" . NumStr
        }
        return NumStr
    }


    static IsInteger(Value) {
        try {
            Integer(Value)
            return true
        } catch {
            return false
        }
    }


    static Array2String(Arr, Delimiter := "") {
        Result := ""
        Loop Arr.Length {
            Result .= Arr[A_Index]
            if (A_Index < Arr.Length) {
                Result .= Delimiter
            }
        }
        return Result
    }


    static CountLines(Text) {
        if (Text == "") {
            return 0
        }
        Lines := StrSplit(Text, "`n", "`r")
        return Lines.Length
    }
}


; ==================== 全局變量 ====================
global g_ConfigPath := A_ScriptDir . "\config.ini"
global g_Config := ""
global g_clickableEditsMap := Map()
global g_LastMissingReport := ""
global g_IsClosing := false
global g_MainIconH := 0
global g_ExportIconH := 0


global MainGui := ""
global TabCtrl := ""
global g_ToastGui := ""
global g_StatusBgCtrl := ""
global g_StatusLampCtrl := ""
global g_StatusTextCtrl := ""
global g_ToastEnabledCheckbox := ""


; 頁籤 1~2 控件變量
global ChapterUpDownCheckbox := ""
global ChapterExecuteBtn := ""
global UpDownCheckbox := ""
global AudioExecuteBtn := ""


; 頁籤 3 內文檢查控件變量
global RegexPresetDropdown := ""
global RegexPresetSaveBtn := ""
global RegexPresetDeleteBtn := ""
global ContentCheckRegexEdit := ""
global ContentCheckMinLengthEdit := ""
global ContentCheckExecuteBtn := ""
global ContentCheckResultEdit := ""


; 頁籤 4 章節標題管理控件變量
global ChapterMgmtModeChapterRadio := ""
global ChapterMgmtModeUrlRadio := ""
global ChapterMgmtExportBtn := ""
global ChapterMgmtReorderBtn := ""


; 頁籤 4 匯出/匯入會話變量
global ExportImportGui := ""
global ExportHintText := ""
global ChapterListEdit := ""
global CopyBtn := ""
global ImportBtn := ""
global CloseBtn := ""
global ExportFooterText := ""
global OriginalTextForExport := ""
global ExtractedChaptersForExport := []
global CurrentChapterExportMode := "chapter"


; ==================== 註冊消息處理 ====================
OnMessage(0x0202, Handle_WM_LBUTTONUP)


; ==================== 啟動程序 ====================
LoadConfig()
CreateGUI()


; ==================== 配置讀寫與容錯模組 (UTF-8-RAW) ====================
BuildDefaultConfig() {
    Cfg := {
        Paths: {
            IconPath: "相關資料\其他資料\文本標題處理工具.ico",
            SoundSuccessPath: "",
            SoundErrorPath: "",
            NotepadPlusPlusPath: ""
        },
        Theme: {
            BgColor: "a1a0d1",
            TextColor: "141428",
            AccentColor: "10255A",
            WarnColor: "7A0019",
            MutedColor: "2E2E48",
            StatusBgColor: "1E1E38",
            StatusTextColor: "F4F3FF",
            ToastBgColor: "1E1E38",
            ToastTextColor: "F4F3FF"
        },
        Toast: {
            Enabled: 1,
            DurationMs: 1500,
            SoundEnabled: 1
        },
        Defaults: {
            ChapterUpDown: 1,
            AudioUpDown: 1,
            ContentCheckMinLength: 10,
            LastRegexPreset: "正則1（含標題）"
        },
        RegexPresets: Map(),
        RegexPresetsOrder: [],
        RawSections: Map(),
        SectionOrder: ["Paths", "Theme", "Toast", "Defaults", "RegexPresets"],
        KeyOrder: Map()
    }


    EnsureDefaultRegexPresets(Cfg)
    return Cfg
}


EnsureDefaultRegexPresets(Cfg, RestoreAll := true) {
    DefaultPreset1 := "^\s*(簡介|內容簡介|序|推薦序|楔子|尾聲|後記|^坑深|番外|[第第卷][0123456789一二三四五六七八九十零?百千兩]*[卷部章節])(?!分)\s*([^課].*|)$"
    DefaultPreset2 := "^\s*(簡介|內容簡介|序|推薦序|楔子|尾聲|後記|^坑深|番外|[第第卷][0123456789一二三四五六七八九十零?百千兩]*[卷部章節])(?!分)\s*$"


    if (!Cfg.RegexPresets.Has("正則1（含標題）")) {
        Cfg.RegexPresets["正則1（含標題）"] := DefaultPreset1
        Cfg.RegexPresetsOrder.Push("正則1（含標題）")
    }
    if (RestoreAll && !Cfg.RegexPresets.Has("正則2（僅標題行）")) {
        Cfg.RegexPresets["正則2（僅標題行）"] := DefaultPreset2
        Cfg.RegexPresetsOrder.Push("正則2（僅標題行）")
    }
}


ValidateHexColor(Val, Fallback) {
    Clean := LTrim(Trim(String(Val), " `t`r`n"), "#")
    if (RegExMatch(Clean, "^[0-9A-Fa-f]{6}$")) {
        return Clean
    }
    return Fallback
}


ValidateIntRange(Val, MinVal, MaxVal, Fallback) {
    Str := Trim(String(Val), " `t`r`n")
    if (!RegExMatch(Str, "^-?\d+$")) {
        return Fallback
    }
    try {
        Num := Integer(Str)
        if (Num >= MinVal && Num <= MaxVal) {
            return Num
        }
    } catch {
    }
    return Fallback
}


LoadConfig() {
    global g_ConfigPath, g_Config


    g_Config := BuildDefaultConfig()


    if (!FileExist(g_ConfigPath)) {
        SaveConfig()
        return
    }


    RawText := ""
    try {
        RawText := FileRead(g_ConfigPath, "UTF-8")
    } catch {
        SaveConfig()
        return
    }


    HadBOM := (StrLen(RawText) > 0 && Ord(SubStr(RawText, 1, 1)) == 0xFEFF)
    RawText := LTrim(RawText, Chr(0xFEFF))


    CurrentSection := ""
    Lines := StrSplit(RawText, "`n", "`r")


    for Line in Lines {
        Trimmed := Trim(Line, " `t`r`n")
        if (Trimmed == "") {
            continue
        }
        FirstChar := SubStr(Trimmed, 1, 1)
        if (FirstChar == ";" || FirstChar == "#") {
            continue
        }


        if (RegExMatch(Trimmed, "^\[([^\[\]]+)\]$", &SecMatch)) {
            CurrentSection := Trim(SecMatch[1])
            if (!g_Config.RawSections.Has(CurrentSection)) {
                g_Config.RawSections[CurrentSection] := Map()
                g_Config.KeyOrder[CurrentSection] := []
                FoundSec := false
                for SecName in g_Config.SectionOrder {
                    if (SecName == CurrentSection) {
                        FoundSec := true
                        break
                    }
                }
                if (!FoundSec) {
                    g_Config.SectionOrder.Push(CurrentSection)
                }
            }
            continue
        }


        if (CurrentSection != "") {
            EqPos := InStr(Trimmed, "=")
            if (EqPos > 1) {
                Key := Trim(SubStr(Trimmed, 1, EqPos - 1))
                Val := Trim(SubStr(Trimmed, EqPos + 1), " `t`r`n")
                if (Key == "" || InStr(Key, "[") || InStr(Key, "]")) {
                    continue
                }
                if (!g_Config.RawSections[CurrentSection].Has(Key)) {
                    g_Config.KeyOrder[CurrentSection].Push(Key)
                }
                g_Config.RawSections[CurrentSection][Key] := Val
            }
        }
    }


    NeedsRepair := HadBOM


    ; 驗證 [Paths]
    if (g_Config.RawSections.Has("Paths")) {
        Sec := g_Config.RawSections["Paths"]
        if (Sec.Has("IconPath")) {
            g_Config.Paths.IconPath := Sec["IconPath"]
        } else {
            NeedsRepair := true
        }
        if (Sec.Has("SoundSuccessPath")) {
            g_Config.Paths.SoundSuccessPath := Sec["SoundSuccessPath"]
        } else {
            NeedsRepair := true
        }
        if (Sec.Has("SoundErrorPath")) {
            g_Config.Paths.SoundErrorPath := Sec["SoundErrorPath"]
        } else {
            NeedsRepair := true
        }
        if (Sec.Has("NotepadPlusPlusPath")) {
            g_Config.Paths.NotepadPlusPlusPath := Sec["NotepadPlusPlusPath"]
        } else {
            NeedsRepair := true
        }
    } else {
        NeedsRepair := true
    }


    ; 驗證 [Theme]
    if (g_Config.RawSections.Has("Theme")) {
        Sec := g_Config.RawSections["Theme"]
        ThemeKeys := ["BgColor", "TextColor", "AccentColor", "WarnColor", "MutedColor", "StatusBgColor", "StatusTextColor", "ToastBgColor", "ToastTextColor"]
        for K in ThemeKeys {
            if (Sec.Has(K)) {
                ValidColor := ValidateHexColor(Sec[K], g_Config.Theme.%K%)
                if (ValidColor != Sec[K]) {
                    NeedsRepair := true
                }
                g_Config.Theme.%K% := ValidColor
            } else {
                NeedsRepair := true
            }
        }
    } else {
        NeedsRepair := true
    }


    ; 驗證 [Toast]
    if (g_Config.RawSections.Has("Toast")) {
        Sec := g_Config.RawSections["Toast"]
        if (Sec.Has("Enabled")) {
            Val := ValidateIntRange(Sec["Enabled"], 0, 1, g_Config.Toast.Enabled)
            if (String(Val) != Sec["Enabled"]) {
                NeedsRepair := true
            }
            g_Config.Toast.Enabled := Val
        } else {
            NeedsRepair := true
        }
        if (Sec.Has("DurationMs")) {
            Val := ValidateIntRange(Sec["DurationMs"], 0, 10000, g_Config.Toast.DurationMs)
            if (String(Val) != Sec["DurationMs"]) {
                NeedsRepair := true
            }
            g_Config.Toast.DurationMs := Val
        } else {
            NeedsRepair := true
        }
        if (Sec.Has("SoundEnabled")) {
            Val := ValidateIntRange(Sec["SoundEnabled"], 0, 1, g_Config.Toast.SoundEnabled)
            if (String(Val) != Sec["SoundEnabled"]) {
                NeedsRepair := true
            }
            g_Config.Toast.SoundEnabled := Val
        } else {
            NeedsRepair := true
        }
    } else {
        NeedsRepair := true
    }


    ; 驗證 [Defaults]
    if (g_Config.RawSections.Has("Defaults")) {
        Sec := g_Config.RawSections["Defaults"]
        if (Sec.Has("ChapterUpDown")) {
            Val := ValidateIntRange(Sec["ChapterUpDown"], 0, 1, g_Config.Defaults.ChapterUpDown)
            if (String(Val) != Sec["ChapterUpDown"]) {
                NeedsRepair := true
            }
            g_Config.Defaults.ChapterUpDown := Val
        } else {
            NeedsRepair := true
        }
        if (Sec.Has("AudioUpDown")) {
            Val := ValidateIntRange(Sec["AudioUpDown"], 0, 1, g_Config.Defaults.AudioUpDown)
            if (String(Val) != Sec["AudioUpDown"]) {
                NeedsRepair := true
            }
            g_Config.Defaults.AudioUpDown := Val
        } else {
            NeedsRepair := true
        }
        if (Sec.Has("ContentCheckMinLength")) {
            Val := ValidateIntRange(Sec["ContentCheckMinLength"], 0, 999999, g_Config.Defaults.ContentCheckMinLength)
            if (String(Val) != Sec["ContentCheckMinLength"]) {
                NeedsRepair := true
            }
            g_Config.Defaults.ContentCheckMinLength := Val
        } else {
            NeedsRepair := true
        }
        if (Sec.Has("LastRegexPreset") && Trim(Sec["LastRegexPreset"]) != "") {
            g_Config.Defaults.LastRegexPreset := Trim(Sec["LastRegexPreset"])
        } else {
            NeedsRepair := true
        }
    } else {
        NeedsRepair := true
    }


    ; 驗證 [RegexPresets]
    if (g_Config.RawSections.Has("RegexPresets")) {
        LoadedPresets := Map()
        LoadedOrder := []
        for K in g_Config.KeyOrder["RegexPresets"] {
            V := g_Config.RawSections["RegexPresets"][K]
            if (!InStr(K, "=") && !InStr(K, "[") && !InStr(K, "]") && V != "") {
                LoadedPresets[K] := V
                LoadedOrder.Push(K)
            }
        }
        if (LoadedPresets.Count > 0) {
            g_Config.RegexPresets := LoadedPresets
            g_Config.RegexPresetsOrder := LoadedOrder
        } else {
            g_Config.RegexPresets := Map()
            g_Config.RegexPresetsOrder := []
            EnsureDefaultRegexPresets(g_Config, true)
            NeedsRepair := true
        }
    } else {
        NeedsRepair := true
    }


    if (!g_Config.RegexPresets.Has(g_Config.Defaults.LastRegexPreset)) {
        g_Config.Defaults.LastRegexPreset := g_Config.RegexPresetsOrder[1]
        NeedsRepair := true
    }


    if (NeedsRepair) {
        SaveConfig()
    }
}


SaveConfig() {
    global g_ConfigPath, g_Config


    if (!IsObject(g_Config)) {
        return false
    }


    SyncSectionKeys := Map(
        "Paths", ["IconPath", "SoundSuccessPath", "SoundErrorPath", "NotepadPlusPlusPath"],
        "Theme", ["BgColor", "TextColor", "AccentColor", "WarnColor", "MutedColor", "StatusBgColor", "StatusTextColor", "ToastBgColor", "ToastTextColor"],
        "Toast", ["Enabled", "DurationMs", "SoundEnabled"],
        "Defaults", ["ChapterUpDown", "AudioUpDown", "ContentCheckMinLength", "LastRegexPreset"]
    )


    for SecName, Keys in SyncSectionKeys {
        if (!g_Config.RawSections.Has(SecName)) {
            g_Config.RawSections[SecName] := Map()
            g_Config.KeyOrder[SecName] := []
        }
        for K in Keys {
            Val := String(g_Config.%SecName%.%K%)
            if (!g_Config.RawSections[SecName].Has(K)) {
                g_Config.KeyOrder[SecName].Push(K)
            }
            g_Config.RawSections[SecName][K] := Val
        }
    }


    ; 同步 RegexPresets
    g_Config.RawSections["RegexPresets"] := Map()
    g_Config.KeyOrder["RegexPresets"] := []
    for K in g_Config.RegexPresetsOrder {
        if (g_Config.RegexPresets.Has(K)) {
            g_Config.RawSections["RegexPresets"][K] := g_Config.RegexPresets[K]
            g_Config.KeyOrder["RegexPresets"].Push(K)
        }
    }


    OutLines := []
    for SecName in g_Config.SectionOrder {
        if (!g_Config.RawSections.Has(SecName)) {
            continue
        }
        OutLines.Push("[" . SecName . "]")
        SecMap := g_Config.RawSections[SecName]


        if (SyncSectionKeys.Has(SecName)) {
            WrittenKeys := Map()
            for K in SyncSectionKeys[SecName] {
                OutLines.Push(K . "=" . SecMap[K])
                WrittenKeys[K] := true
            }
            for K in g_Config.KeyOrder[SecName] {
                if (!WrittenKeys.Has(K) && SecMap.Has(K)) {
                    OutLines.Push(K . "=" . SecMap[K])
                }
            }
        } else {
            for K in g_Config.KeyOrder[SecName] {
                if (SecMap.Has(K)) {
                    OutLines.Push(K . "=" . SecMap[K])
                }
            }
        }
        OutLines.Push("")
    }


    OutText := TextUtils.Array2String(OutLines, "`r`n")
    TmpPath := g_ConfigPath . ".tmp"


    try {
        if (FileExist(TmpPath)) {
            FileDelete(TmpPath)
        }
        FileObj := FileOpen(TmpPath, "w", "UTF-8-RAW")
        FileObj.Write(OutText)
        FileObj.Close()
        FileMove(TmpPath, g_ConfigPath, 1)
        return true
    } catch {
        return false
    }
}


; ==================== 圖示、音效與編輯器基礎設施 ====================
ResolvePath(PathStr) {
    p := Trim(String(PathStr))
    if (p == "") {
        return ""
    }
    if (!RegExMatch(p, "^([A-Za-z]:\\|\\\\)")) {
        return A_ScriptDir . "\" . LTrim(p, "\")
    }
    return p
}


LoadCustomIcon(TargetHwnd := 0) {
    global g_Config
    IconPath := ResolvePath(g_Config.Paths.IconPath)
    if (IconPath == "" || !FileExist(IconPath)) {
        return 0
    }
    hIcon := 0
    try {
        hIcon := DllCall("user32\LoadImageW", "Ptr", 0, "WStr", IconPath, "UInt", 1, "Int", 0, "Int", 0, "UInt", 0x0050, "Ptr")
        if (hIcon) {
            if (TargetHwnd) {
                SendMessage(0x0080, 0, hIcon, TargetHwnd)
                SendMessage(0x0080, 1, hIcon, TargetHwnd)
            }
            try TraySetIcon(IconPath)
        }
    } catch {
    }
    return hIcon
}


ReleaseCustomIcon(&hIcon) {
    if (hIcon) {
        try DllCall("user32\DestroyIcon", "Ptr", hIcon)
        hIcon := 0
    }
}


PlaySound(SoundType := "success") {
    global g_Config
    if (g_Config.Toast.SoundEnabled != 1) {
        return
    }
    try {
        CustomPath := (SoundType == "error") ? g_Config.Paths.SoundErrorPath : g_Config.Paths.SoundSuccessPath
        Resolved := ResolvePath(CustomPath)
        if (Resolved != "" && FileExist(Resolved)) {
            SoundPlay(Resolved)
        } else {
            SoundPlay(SoundType == "error" ? "*16" : "*64")
        }
    } catch {
    }
}


DetectNotepadPlusPlusPath() {
    global g_Config


    CfgPath := ResolvePath(g_Config.Paths.NotepadPlusPlusPath)
    if (CfgPath != "" && FileExist(CfgPath)) {
        return CfgPath
    }


    try {
        RunningPath := WinGetProcessPath("ahk_exe notepad++.exe")
        if (RunningPath != "" && FileExist(RunningPath)) {
            return RunningPath
        }
    } catch {
    }


    Candidate1 := A_ProgramFiles . "\Notepad++\notepad++.exe"
    if (FileExist(Candidate1)) {
        return Candidate1
    }


    ProgFilesX86 := EnvGet("ProgramFiles(x86)")
    if (ProgFilesX86 != "") {
        Candidate2 := ProgFilesX86 . "\Notepad++\notepad++.exe"
        if (FileExist(Candidate2)) {
            return Candidate2
        }
    }


    return "notepad.exe"
}


; ==================== GUI 創建與縮放模組 ====================
CreateGUI() {
    global


    MainGui := Gui("+Resize +MinSize410x450", "文本標題處理工具 v3.0.0")
    MainGui.BackColor := g_Config.Theme.BgColor
    MainGui.SetFont("s10 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.OnEvent("Close", CloseMainApp)
    MainGui.OnEvent("Size", OnMainGuiSize)


    ; 創建標籤頁控制項 (-Theme 消除白底反差)
    TabCtrl := MainGui.Add("Tab3", "x10 y10 w400 h411 -Theme", ["章節整理", "音頻整理", "內文檢查", "章節標題管理"])


    ; ==================== 頁籤 1：章節整理 ====================
    TabCtrl.UseTab(1)
    MainGui.SetFont("s10 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y50 BackgroundTrans", "章節處理功能：")


    MainGui.SetFont("s9 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y75 w350 BackgroundTrans", "• 中文數字（含「兩」）轉阿拉伯數字 + 補零")
    MainGui.Add("Text", "x30 y95 w350 BackgroundTrans", "• 正則去重（支援全形空白、== 分隔線與特殊獨立標題）")
    MainGui.Add("Text", "x30 y115 w350 BackgroundTrans", "• 處理重複標題（自動加序號，支援4集以上）")
    MainGui.Add("Text", "x30 y135 w350 BackgroundTrans", "• 正文防護（>60字或含「。」保留縮排不誤傷）")
    MainGui.Add("Text", "x30 y155 w350 BackgroundTrans", "• 清理多餘空行（3+→2）並檢測缺漏章節")


    ChapterUpDownOpt := "x30 y182 w110 -Theme Background" . g_Config.Theme.BgColor . (g_Config.Defaults.ChapterUpDown == 1 ? " Checked" : "")
    ChapterUpDownCheckbox := MainGui.Add("Checkbox", ChapterUpDownOpt, "轉換上下集")


    MainGui.SetFont("s11 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    ChapterExecuteBtn := MainGui.Add("Button", "x30 y212 w360 h40", "執行章節處理")
    ChapterExecuteBtn.OnEvent("Click", ExecuteChapterFunction)


    MainGui.SetFont("s8 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y260 w360 h52 BackgroundTrans", "範例：`n第兩百零五章標題 → 第205章 標題`n番外1 / == / 番外1 → 自動去除重複")


    MainGui.SetFont("s8 c" . g_Config.Theme.AccentColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y318 w360 h65 BackgroundTrans",
        "提示：「轉換上下集」僅適用於不含內文之連續同標題重複；`n" .
        "若需批次修改含內文之章節標題，請使用「章節標題管理」頁籤。")
    MainGui.SetFont("s9 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")


    ; ==================== 頁籤 2：音頻整理 ====================
    TabCtrl.UseTab(2)
    MainGui.SetFont("s10 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y50 BackgroundTrans", "有聲小說處理：")


    MainGui.SetFont("s9 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y75 w350 BackgroundTrans", "• 自動判斷補零位數（根據最大集數）")
    MainGui.Add("Text", "x30 y95 w350 BackgroundTrans", "• 統一集數補零格式")
    MainGui.Add("Text", "x30 y115 w350 BackgroundTrans", "• 處理標題序號（番外1→番外（01））")


    AudioUpDownOpt := "x30 y145 w110 -Theme Background" . g_Config.Theme.BgColor . (g_Config.Defaults.AudioUpDown == 1 ? " Checked" : "")
    UpDownCheckbox := MainGui.Add("Checkbox", AudioUpDownOpt, "轉換上下集")


    MainGui.SetFont("s11 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    AudioExecuteBtn := MainGui.Add("Button", "x30 y175 w360 h40", "執行音頻處理")
    AudioExecuteBtn.OnEvent("Click", ExecuteAudioFunction)


    MainGui.SetFont("s8 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y225 w360 h80 BackgroundTrans", "轉換規則：`n• 2集（01）（02）→（上）（下）`n• 3集（01）（02）（03）→（上）（中）（下）`n`n補零位數自動判斷：`n  ≤99 → 2位 | ≤999 → 3位 | >999 → 4位")


    MainGui.SetFont("s8 c" . g_Config.Theme.AccentColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y310 w360 h50 BackgroundTrans", "功能：`n• 自動檢測缺漏集數並報告`n• 處理連續重複標題（加序號或轉上下集）")
    MainGui.SetFont("s9 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")


    ; ==================== 頁籤 3：內文檢查 ====================
    TabCtrl.UseTab(3)


    MainGui.SetFont("s9 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y45 BackgroundTrans", "正則範本：")


    MainGui.SetFont("s9 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    RegexPresetDropdown := MainGui.Add("DropDownList", "x30 y68 w220")
    RegexPresetDropdown.OnEvent("Change", OnRegexPresetChange)


    RegexPresetSaveBtn := MainGui.Add("Button", "x255 y67 w75 h24", "儲存/覆蓋")
    RegexPresetSaveBtn.OnEvent("Click", OnRegexPresetSave)


    RegexPresetDeleteBtn := MainGui.Add("Button", "x335 y67 w55 h24", "刪除")
    RegexPresetDeleteBtn.OnEvent("Click", OnRegexPresetDelete)


    MainGui.SetFont("s9 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y100 BackgroundTrans", "正則表達式：")


    MainGui.SetFont("s9 c" . g_Config.Theme.TextColor, "Consolas")
    ContentCheckRegexEdit := MainGui.Add("Edit", "x30 y120 w360 h52 Multi")


    MainGui.SetFont("s9 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y183 BackgroundTrans", "最小內文字數：")


    MainGui.SetFont("s9 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    ContentCheckMinLengthEdit := MainGui.Add("Edit", "x130 y180 w50 h24 Number", g_Config.Defaults.ContentCheckMinLength)
    MainGui.Add("Text", "x185 y183 BackgroundTrans", "字（小於此字數將被標記）")


    MainGui.SetFont("s8 c" . g_Config.Theme.AccentColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y210 w360 h30 BackgroundTrans", "說明：複製要檢查的文本到剪貼簿，點擊「執行檢查」，`n工具會找出符合正則的標題並檢查內文字數是否足夠。")


    MainGui.SetFont("s11 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    ContentCheckExecuteBtn := MainGui.Add("Button", "x30 y244 w360 h36", "執行檢查（從剪貼簿讀取）")
    ContentCheckExecuteBtn.OnEvent("Click", ExecuteContentCheck)


    MainGui.SetFont("s9 bold c" . g_Config.Theme.WarnColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y286 BackgroundTrans", "檢查報告（點擊下方區域即可複製）：")


    MainGui.SetFont("s9 c" . g_Config.Theme.TextColor, "Consolas")
    ContentCheckResultEdit := MainGui.Add("Edit", "x30 y306 w360 h103 Multi ReadOnly -Wrap +VScroll")
    RegisterClickableEdit(ContentCheckResultEdit)


    ; 載入範本下拉選單
    PopulateRegexPresetDropdown(g_Config.Defaults.LastRegexPreset)


    ; ==================== 頁籤 4：章節標題管理 ====================
    TabCtrl.UseTab(4)


    MainGui.SetFont("s10 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y45 BackgroundTrans", "章節標題管理工具：")


    MainGui.SetFont("s9 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y70 BackgroundTrans", "功能 1：章節標題匯出/匯入")


    MainGui.SetFont("s8 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y90 w350 h42 BackgroundTrans",
        "• 提取所有章節標題到新窗口`n" .
        "• 複製出去用 Notepad++ 修改`n" .
        "• 修改後匯入，自動替換原文本")


    ChapterMgmtModeChapterRadio := MainGui.Add("Radio", "x30 y134 w140 -Theme Background" . g_Config.Theme.BgColor . " Checked", "第xx章（原格式）")
    ChapterMgmtModeUrlRadio := MainGui.Add("Radio", "x180 y134 w170 -Theme Background" . g_Config.Theme.BgColor, "Added Url \d*")


    MainGui.SetFont("s10 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    ChapterMgmtExportBtn := MainGui.Add("Button", "x30 y158 w360 h34", "匯出章節標題清單")
    ChapterMgmtExportBtn.OnEvent("Click", ExportChapterListMain)


    MainGui.Add("Text", "x30 y200 w360 h2 +0x10")


    MainGui.SetFont("s9 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y210 BackgroundTrans", "功能 2：章節序號重新配置")


    MainGui.SetFont("s8 c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y230 w350 h42 BackgroundTrans",
        "• 解決作者章節號寫錯的問題`n" .
        "• 重新按順序編號所有章節`n" .
        "• 自動判斷補零位數")


    MainGui.SetFont("s10 bold c" . g_Config.Theme.TextColor, "LXGW WenKai Light")
    ChapterMgmtReorderBtn := MainGui.Add("Button", "x30 y276 w360 h34", "重新配置章節序號")
    ChapterMgmtReorderBtn.OnEvent("Click", ReorderChapterNumbersMain)


    MainGui.SetFont("s8 c" . g_Config.Theme.MutedColor, "LXGW WenKai Light")
    MainGui.Add("Text", "x30 y320 w360 h40 BackgroundTrans",
        "提示：所有操作都從剪貼簿讀取，結果也輸出到剪貼簿。`n" .
        "匯出/匯入會開啟新窗口顯示章節清單。")


    TabCtrl.UseTab()


    ; ==================== 底部常駐狀態列 ====================
    g_StatusBgCtrl := MainGui.Add("Text", "x0 y429 w420 h40 Disabled Background" . g_Config.Theme.StatusBgColor, "")


    MainGui.SetFont("s12 bold c94A3B8", "LXGW WenKai Light")
    g_StatusLampCtrl := MainGui.Add("Text", "x12 y429 w22 h40 +0x200 Background" . g_Config.Theme.StatusBgColor, "●")
    g_StatusLampCtrl.OnEvent("Click", CopyMissingReportOnClick)


    MainGui.SetFont("s11 bold c" . g_Config.Theme.StatusTextColor, "LXGW WenKai Light")
    g_StatusTextCtrl := MainGui.Add("Text", "x36 y429 w265 h40 +0x200 +0x8000 Background" . g_Config.Theme.StatusBgColor, "就緒")
    g_StatusTextCtrl.OnEvent("Click", CopyMissingReportOnClick)


    MainGui.SetFont("s9 c" . g_Config.Theme.StatusTextColor, "LXGW WenKai Light")
    ToastChkOpt := "x315 y438 w95 h22 -Theme Background" . g_Config.Theme.StatusBgColor . (g_Config.Toast.Enabled == 1 ? " Checked" : "")
    g_ToastEnabledCheckbox := MainGui.Add("Checkbox", ToastChkOpt, "吐司提示")
    g_ToastEnabledCheckbox.OnEvent("Click", OnToastEnabledToggle)


    g_MainIconH := LoadCustomIcon(MainGui.Hwnd)
    MainGui.Show("w420 h475")
}


OnMainGuiSize(GuiObj, MinMax, Width, Height) {
    global g_IsClosing, TabCtrl, g_StatusBgCtrl, g_StatusLampCtrl, g_StatusTextCtrl, g_ToastEnabledCheckbox
    global RegexPresetDropdown, RegexPresetSaveBtn, RegexPresetDeleteBtn
    global ContentCheckRegexEdit, ContentCheckExecuteBtn, ContentCheckResultEdit
    global ChapterExecuteBtn, AudioExecuteBtn, ChapterMgmtExportBtn, ChapterMgmtReorderBtn


    if (g_IsClosing || MinMax == 1) {
        return
    }


    TabW := Max(200, Width - 20)
    TabH := Max(200, Height - 64)
    TabCtrl.Move(10, 10, TabW, TabH)


    CtrlW := Max(200, Width - 60)
    TabBottom := 10 + TabH


    ; 頁籤 1 / 2 / 4 按鈕隨動寬度
    ChapterExecuteBtn.Move(, , CtrlW)
    AudioExecuteBtn.Move(, , CtrlW)
    ChapterMgmtExportBtn.Move(, , CtrlW)
    ChapterMgmtReorderBtn.Move(, , CtrlW)


    ; 頁籤 3 控制項隨動佈局
    DropW := Max(80, CtrlW - 140)
    RegexPresetDropdown.Move(30, 68, DropW)
    RegexPresetSaveBtn.Move(30 + DropW + 5, 67, 75, 24)
    RegexPresetDeleteBtn.Move(30 + DropW + 85, 67, 55, 24)


    ContentCheckRegexEdit.Move(30, 120, CtrlW, 52)
    ContentCheckExecuteBtn.Move(30, 244, CtrlW, 36)
    ResultH := Max(70, TabBottom - 306 - 12)
    ContentCheckResultEdit.Move(30, 306, CtrlW, ResultH)


    ; 底部常駐狀態列固定釘選
    StatusY := Height - 46
    g_StatusBgCtrl.Move(0, StatusY, Width, 40)
    g_StatusLampCtrl.Move(12, StatusY, 22, 40)
    g_StatusTextCtrl.Move(36, StatusY, Max(120, Width - 155), 40)
    g_ToastEnabledCheckbox.Move(Width - 105, StatusY + 9, 95, 22)
}


CloseMainApp(*) {
    global g_IsClosing, g_ToastGui, ExportImportGui, MainGui, g_MainIconH, g_ExportIconH


    g_IsClosing := true
    SetTimer(HideToastCallback, 0)
    SetTimer(HideToolTip, 0)


    if (IsObject(g_ToastGui)) {
        try g_ToastGui.Destroy()
        g_ToastGui := ""
    }
    if (IsObject(ExportImportGui)) {
        try ExportImportGui.Destroy()
        ExportImportGui := ""
    }
    if (IsObject(MainGui)) {
        try MainGui.Destroy()
        MainGui := ""
    }


    ReleaseCustomIcon(&g_ExportIconH)
    ReleaseCustomIcon(&g_MainIconH)
    ExitApp()
}


; ==================== 狀態列與非阻塞上緣吐司模組 ====================
SetStatus(State, StatusText, ToastText := "") {
    global g_IsClosing, g_StatusLampCtrl, g_StatusTextCtrl, g_LastMissingReport


    if (g_IsClosing) {
        return
    }


    LampColor := "94A3B8"
    SoundType := ""


    if (State == "ok") {
        LampColor := "4ADE80"
        SoundType := "success"
        g_LastMissingReport := ""
    } else if (State == "warn") {
        LampColor := "FACC15"
        SoundType := "success"
    } else if (State == "err") {
        LampColor := "F87171"
        SoundType := "error"
        g_LastMissingReport := ""
    } else {
        g_LastMissingReport := ""
    }


    if (IsObject(g_StatusLampCtrl)) {
        g_StatusLampCtrl.SetFont("s12 bold c" . LampColor, "LXGW WenKai Light")
    }
    if (IsObject(g_StatusTextCtrl)) {
        g_StatusTextCtrl.Value := StatusText
    }


    if (SoundType != "") {
        PlaySound(SoundType)
    }


    if (State != "ready" && ToastText != "") {
        ShowToast(ToastText)
    }
}


CopyMissingReportOnClick(*) {
    global g_LastMissingReport
    if (g_LastMissingReport != "") {
        A_Clipboard := g_LastMissingReport
        ShowToast("已複製完整缺漏報告至剪貼簿！")
    }
}


ShowToast(Message) {
    global g_IsClosing, g_Config, g_ToastGui, MainGui


    if (g_IsClosing || g_Config.Toast.Enabled != 1 || g_Config.Toast.DurationMs <= 0 || Message == "") {
        return
    }


    SetTimer(HideToastCallback, 0)
    if (IsObject(g_ToastGui)) {
        try g_ToastGui.Destroy()
        g_ToastGui := ""
    }


    g_ToastGui := Gui("+AlwaysOnTop -Caption +ToolWindow +E0x08000020")
    g_ToastGui.BackColor := g_Config.Theme.ToastBgColor
    g_ToastGui.MarginX := 16
    g_ToastGui.MarginY := 10
    g_ToastGui.SetFont("s10 bold c" . g_Config.Theme.ToastTextColor, "LXGW WenKai Light")
    g_ToastGui.Add("Text", "BackgroundTrans", Message)
    g_ToastGui.Show("Hide AutoSize")


    TW := 260
    TH := 38
    try g_ToastGui.GetPos(, , &TW, &TH)


    GX := 0
    GY := 0
    GW := 420
    try {
        MainGui.GetPos(&GX, &GY, &GW)
        ToastX := GX + Round((GW - TW) / 2)
        ToastY := GY - TH - 8
    } catch {
        ToastX := Round((A_ScreenWidth - TW) / 2)
        ToastY := 20
    }


    if (ToastY < 8) {
        ToastY := 8
    }
    if (ToastX < 8) {
        ToastX := 8
    }
    if (ToastX + TW > A_ScreenWidth - 8) {
        ToastX := Max(8, A_ScreenWidth - TW - 8)
    }


    g_ToastGui.Show("NoActivate x" . ToastX . " y" . ToastY)
    try WinSetTransparent(230, g_ToastGui.Hwnd)


    SetTimer(HideToastCallback, -g_Config.Toast.DurationMs)
}


HideToastCallback(*) {
    global g_IsClosing, g_ToastGui
    if (g_IsClosing) {
        return
    }
    if (IsObject(g_ToastGui)) {
        try g_ToastGui.Destroy()
        g_ToastGui := ""
    }
}


OnToastEnabledToggle(*) {
    global g_Config, g_ToastEnabledCheckbox
    g_Config.Toast.Enabled := g_ToastEnabledCheckbox.Value ? 1 : 0
    SaveConfig()
}


; ==================== 頁籤 3 正則範本管理 ====================
PopulateRegexPresetDropdown(SelectedName := "") {
    global g_Config, RegexPresetDropdown, ContentCheckRegexEdit


    Names := []
    TargetIdx := 1
    ActualName := ""


    for K in g_Config.RegexPresetsOrder {
        if (g_Config.RegexPresets.Has(K)) {
            Names.Push(K)
            if (K == SelectedName) {
                TargetIdx := Names.Length
                ActualName := K
            }
        }
    }


    if (Names.Length == 0) {
        EnsureDefaultRegexPresets(g_Config, true)
        for K in g_Config.RegexPresetsOrder {
            Names.Push(K)
        }
    }


    if (ActualName == "") {
        TargetIdx := 1
        ActualName := Names[1]
    }


    RegexPresetDropdown.Delete()
    RegexPresetDropdown.Add(Names)
    RegexPresetDropdown.Choose(TargetIdx)


    ContentCheckRegexEdit.Value := g_Config.RegexPresets[ActualName]
    g_Config.Defaults.LastRegexPreset := ActualName
}


OnRegexPresetChange(*) {
    global g_Config, RegexPresetDropdown, ContentCheckRegexEdit


    SelectedName := RegexPresetDropdown.Text
    if (SelectedName != "" && g_Config.RegexPresets.Has(SelectedName)) {
        ContentCheckRegexEdit.Value := g_Config.RegexPresets[SelectedName]
        g_Config.Defaults.LastRegexPreset := SelectedName
        SaveConfig()
    }
}


OnRegexPresetSave(*) {
    global g_Config, RegexPresetDropdown, ContentCheckRegexEdit


    CurrentName := RegexPresetDropdown.Text
    RegexText := Trim(StrReplace(StrReplace(ContentCheckRegexEdit.Value, "`r", ""), "`n", ""))
    if (RegexText == "") {
        SetStatus("err", "錯誤：正則表達式為空！", "正則表達式為空，無法儲存！")
        return
    }


    IB := InputBox("請輸入正則範本名稱（若與現有名稱相同將覆蓋）：", "儲存 / 覆蓋正則範本", "w360 h140", CurrentName)
    if (IB.Result != "OK") {
        return
    }


    PresetName := Trim(IB.Value)
    if (PresetName == "" || InStr(PresetName, "=") || InStr(PresetName, "[") || InStr(PresetName, "]")) {
        SetStatus("err", "錯誤：範本名稱不可為空或含 = [ ]", "範本名稱無效（不可為空或含 = [ ]）")
        return
    }


    if (!g_Config.RegexPresets.Has(PresetName)) {
        g_Config.RegexPresetsOrder.Push(PresetName)
    }
    g_Config.RegexPresets[PresetName] := RegexText
    g_Config.Defaults.LastRegexPreset := PresetName


    PopulateRegexPresetDropdown(PresetName)
    SaveConfig()
    SetStatus("ok", "已儲存正則範本：" . PresetName, "已儲存正則範本：" . PresetName)
}


OnRegexPresetDelete(*) {
    global g_Config, RegexPresetDropdown


    SelectedName := RegexPresetDropdown.Text
    if (SelectedName == "" || !g_Config.RegexPresets.Has(SelectedName)) {
        return
    }


    g_Config.RegexPresets.Delete(SelectedName)
    NewOrder := []
    for K in g_Config.RegexPresetsOrder {
        if (K != SelectedName) {
            NewOrder.Push(K)
        }
    }
    g_Config.RegexPresetsOrder := NewOrder


    if (g_Config.RegexPresets.Count == 0) {
        EnsureDefaultRegexPresets(g_Config, false)
    }


    NextName := g_Config.RegexPresetsOrder[1]
    PopulateRegexPresetDropdown(NextName)
    SaveConfig()
    SetStatus("ok", "已刪除正則範本：" . SelectedName, "已刪除正則範本：" . SelectedName)
}


; ==================== 主執行函數 ====================
ExecuteChapterFunction(*) {
    global ChapterUpDownCheckbox


    InputText := A_Clipboard
    if (InputText == "") {
        SetStatus("err", "錯誤：剪貼簿為空！", "剪貼簿為空！")
        return
    }


    UseUpDown := ChapterUpDownCheckbox.Value


    ; 階段 0：預處理（清理「只有空格的空行」）
    ProcessedText := PreprocessEmptyLines(InputText)


    ; 階段 1：轉數字處理（中文轉數字 + 補零，支援行首空白與「兩」字）
    ProcessedText := ProcessChapterNumbers(ProcessedText)


    ; 階段 2：正則去重（支援全形空白、== 分隔線與特殊獨立標題）
    ProcessedText := RemoveDuplicateChaptersRegex(ProcessedText)


    ; 階段 3：處理剩餘重複標題（加序號，支援4集以上）
    ProcessedText := ProcessChapterTitleSequences(ProcessedText)


    ; 階段 4：上下集轉換（可選）
    if (UseUpDown) {
        ProcessedText := ConvertToUpDownFormat_Unified(ProcessedText, "chapter")
    }


    ; 階段 5：清理多餘空行（3個以上換行 → 2個換行）
    ProcessedText := RegExReplace(ProcessedText, "(\r\n){3,}", "`r`n`r`n")


    ; 階段 6：統計缺漏
    MissingSummary := ""
    MissingReport := CheckMissingChapters(ProcessedText, &MissingSummary)
    FinalizeProcessing(ProcessedText, MissingReport, "章節", MissingSummary)
}


ExecuteAudioFunction(*) {
    global UpDownCheckbox


    InputText := A_Clipboard
    if (InputText == "") {
        SetStatus("err", "錯誤：剪貼簿為空！", "剪貼簿為空！")
        return
    }


    UseUpDown := UpDownCheckbox.Value


    Config.Audio.PaddingDigits := DetermineEpisodePaddingDigits(InputText)


    Result := ProcessAudiobookTitlesWithCheck(InputText)
    ProcessedText := Result.ProcessedText
    MissingReport := Result.MissingReport
    MissingSummary := Result.MissingSummary


    if (UseUpDown) {
        ProcessedText := ConvertToUpDownFormat_Unified(ProcessedText, "audio")
    }


    FinalizeProcessing(ProcessedText, MissingReport, "音頻", MissingSummary)
}


ExecuteContentCheck(*) {
    global ContentCheckRegexEdit, ContentCheckMinLengthEdit, ContentCheckResultEdit


    InputText := A_Clipboard
    if (InputText == "") {
        ContentCheckResultEdit.Value := "❌ 錯誤：剪貼簿為空！`n`n請先複製要檢查的文本到剪貼簿。"
        SetStatus("err", "錯誤：剪貼簿為空！", "剪貼簿為空！")
        return
    }


    RegexPattern := Trim(ContentCheckRegexEdit.Value, " `t`r`n")
    if (RegexPattern == "") {
        ContentCheckResultEdit.Value := "❌ 錯誤：正則表達式為空！"
        SetStatus("err", "錯誤：正則表達式為空！", "正則表達式為空！")
        return
    }


    MinLengthStr := Trim(ContentCheckMinLengthEdit.Value)
    if (!RegExMatch(MinLengthStr, "^\d+$")) {
        ContentCheckResultEdit.Value := "❌ 錯誤：最小字數必須是非負整數！"
        SetStatus("err", "錯誤：最小字數必須是非負整數！", "最小字數格式無效！")
        return
    }
    MinLength := Integer(MinLengthStr)


    Result := CheckChapterContent(InputText, RegexPattern, MinLength)
    ContentCheckResultEdit.Value := Result.Report


    if (Result.HasProp("IsError") && Result.IsError) {
        SetStatus("err", "檢查失敗：正則或格式錯誤", "檢查失敗，請查看結果區")
    } else if (Result.HasProp("InsufficientCount") && Result.InsufficientCount > 0) {
        SetStatus("warn", "內文檢查完成：共 " . Result.TotalChapters . " 章，" . Result.InsufficientCount . " 章不足", "檢查完成：" . Result.InsufficientCount . " 章內文不足")
    } else if (Result.HasProp("TotalChapters")) {
        SetStatus("ok", "內文檢查完成：共 " . Result.TotalChapters . " 章，全數正常", "檢查完成：全部 " . Result.TotalChapters . " 章內文充足")
    } else {
        SetStatus("err", "未找到符合正則的章節標題", "未找到符合正則的章節標題")
    }
}


; ==================== 正文防誤傷與預處理模組 ====================
IsBodyNarrativeLine(TrimmedLine) {
    return (StrLen(TrimmedLine) > 60 || InStr(TrimmedLine, "。") > 0)
}


PreprocessEmptyLines(InputText) {
    return RegExReplace(InputText, "m)^[ \t\x{3000}]+$", "")
}


; ==================== 正則去重 (雙分支防誤傷增強版) ====================
RemoveDuplicateChaptersRegex(InputText) {
    if (InputText == "") {
        return ""
    }


    Lines := StrSplit(InputText, "`n", "`r")
    ProcessedLines := []
    SkipLines := Map()


    SuffixPattern := Config.Chapter.SuffixPattern
    ChapterRegex := "^[ \t\x{3000}]*第(\d+)(?:" . SuffixPattern . ")[^\S\r\n]*([^\r\n]*)$"
    SpecialRegex := "^[ \t\x{3000}]*(內容簡介|簡介|推薦序|序章|序|楔子|終章|尾聲|後記|番外)(?:[^\S\r\n]*\d+(?:[^\S\r\n]*[：:\-][^\r\n]*)?|[^\S\r\n]*[：:\-][^\r\n]*|[^\S\r\n]+[^\r\n]*)?$"
    SepRegex := "^=+$"


    i := 1
    while (i <= Lines.Length) {
        CurrentLine := Lines[i]
        CurrentLineTrimmed := Trim(CurrentLine, " `t`r`n　")


        if (CurrentLineTrimmed == "" || IsBodyNarrativeLine(CurrentLineTrimmed)) {
            i++
            continue
        }


        TitleType1 := ""
        ChapterNum1 := 0
        Title1 := ""


        if (InStr(CurrentLineTrimmed, Config.Chapter.PrefixText) && RegExMatch(CurrentLineTrimmed, ChapterRegex, &Match1)) {
            TitleType1 := "A"
            ChapterNum1 := Integer(Match1[1])
            Title1 := Trim(Match1[2], " `t　")
        } else if (RegExMatch(CurrentLineTrimmed, SpecialRegex)) {
            TitleType1 := "B"
        }


        if (TitleType1 != "") {
            j := i + 1
            OnlyEmptyLinesBetween := true
            LinesBetweenToSkip := []


            while (j <= Lines.Length) {
                CheckLine := Lines[j]
                CheckLineTrimmed := Trim(CheckLine, " `t`r`n　")


                if (CheckLineTrimmed == "" || RegExMatch(CheckLineTrimmed, SepRegex)) {
                    LinesBetweenToSkip.Push(j)
                    j++
                    continue
                }


                TitleType2 := ""
                ChapterNum2 := 0
                Title2 := ""


                if (!IsBodyNarrativeLine(CheckLineTrimmed)) {
                    if (InStr(CheckLineTrimmed, Config.Chapter.PrefixText) && RegExMatch(CheckLineTrimmed, ChapterRegex, &Match2)) {
                        TitleType2 := "A"
                        ChapterNum2 := Integer(Match2[1])
                        Title2 := Trim(Match2[2], " `t　")
                    } else if (RegExMatch(CheckLineTrimmed, SpecialRegex)) {
                        TitleType2 := "B"
                    }
                }


                if (TitleType2 != "") {
                    IsDup := false
                    if (TitleType1 == "A" && TitleType2 == "A") {
                        IsDup := (ChapterNum1 == ChapterNum2 && Title1 == Title2)
                    } else if (TitleType1 == "B" && TitleType2 == "B") {
                        IsDup := (CurrentLineTrimmed == CheckLineTrimmed)
                    }


                    if (IsDup && OnlyEmptyLinesBetween) {
                        SkipLines[j] := true
                        for lineIndex in LinesBetweenToSkip {
                            SkipLines[lineIndex] := true
                        }
                    }
                    break
                } else {
                    OnlyEmptyLinesBetween := false
                    j++
                }
            }
        }
        i++
    }


    Loop Lines.Length {
        if (SkipLines.Has(A_Index)) {
            continue
        }
        ProcessedLines.Push(Lines[A_Index])
    }


    return TextUtils.Array2String(ProcessedLines, "`r`n")
}


; ==================== 章節處理模組 ====================
ProcessChapterNumbers(InputText) {
    if (InputText == "") {
        return ""
    }


    ChapterPaddingDigits := DetermineChapterPaddingDigits(InputText)
    Lines := StrSplit(InputText, "`n", "`r")
    Phase1Lines := []


    ChineseNumRegexPart := "([一二三四五六七八九零十百千兩]+)"
    ChineseToArabicRegex := "^[ \t\x{3000}]*" . Config.Chapter.PrefixText . ChineseNumRegexPart . "(" . Config.Chapter.SuffixPattern . ")(.*)$"


    Loop Lines.Length {
        CurrentLine := Lines[A_Index]
        Trimmed := Trim(CurrentLine, " `t`r`n　")
        NewLine := CurrentLine


        if (Trimmed != "" && !IsBodyNarrativeLine(Trimmed) && InStr(Trimmed, Config.Chapter.PrefixText)) {
            if (RegExMatch(CurrentLine, ChineseToArabicRegex, &Match)) {
                ChineseNumberStr := Match[1]
                ChapterSuffixWord := Match[2]
                ChapterTitle := Match[3]


                ArabicNumber := ConvertChineseToArabic(ChineseNumberStr)
                if (ArabicNumber != "") {
                    FormattedNumberStr := ArabicNumber
                    if (Config.Chapter.EnableZeroPadding) {
                        FormattedNumberStr := TextUtils.PadNumber(ArabicNumber, ChapterPaddingDigits)
                    }


                    if (Config.Chapter.AddSpaceAfter && ChapterTitle != "" && !RegExMatch(ChapterTitle, "^[\s\x{3000}]")) {
                        ChapterTitle := " " . ChapterTitle
                    }


                    NewLine := Config.Chapter.PrefixText . FormattedNumberStr . ChapterSuffixWord . ChapterTitle
                }
            }
        }
        Phase1Lines.Push(NewLine)
    }


    Phase2Lines := []
    ArabicNumRegexPart := "(\d+)"
    ArabicToPaddedRegex := "^[ \t\x{3000}]*" . Config.Chapter.PrefixText . ArabicNumRegexPart . "(" . Config.Chapter.SuffixPattern . ")(.*)$"


    Loop Phase1Lines.Length {
        CurrentLine_P2 := Phase1Lines[A_Index]
        Trimmed_P2 := Trim(CurrentLine_P2, " `t`r`n　")
        NewLine_P2 := CurrentLine_P2


        if (Trimmed_P2 != "" && !IsBodyNarrativeLine(Trimmed_P2) && InStr(Trimmed_P2, Config.Chapter.PrefixText)) {
            if (RegExMatch(CurrentLine_P2, ArabicToPaddedRegex, &Match_P2)) {
                OriginalArabicNumStr := Match_P2[1]
                ChapterSuffixWord_P2 := Match_P2[2]
                ChapterTitle_P2 := Match_P2[3]


                PaddedNumberStr := OriginalArabicNumStr
                if (Config.Chapter.EnableZeroPadding) {
                    PaddedNumberStr := TextUtils.PadNumber(OriginalArabicNumStr, ChapterPaddingDigits)
                }


                if (Config.Chapter.AddSpaceAfter && ChapterTitle_P2 != "" && !RegExMatch(ChapterTitle_P2, "^[\s\x{3000}]")) {
                    ChapterTitle_P2 := " " . ChapterTitle_P2
                }


                NewLine_P2 := Config.Chapter.PrefixText . PaddedNumberStr . ChapterSuffixWord_P2 . ChapterTitle_P2
            }
        }
        Phase2Lines.Push(NewLine_P2)
    }


    return TextUtils.Array2String(Phase2Lines, "`r`n")
}


ConvertChineseToArabic(ChineseStr) {
    ChineseNumbers := Map(
        "零", 0, "○", 0,
        "一", 1, "二", 2, "兩", 2, "三", 3, "四", 4, "五", 5,
        "六", 6, "七", 7, "八", 8, "九", 9,
        "十", 10, "百", 100, "千", 1000
    )


    if (ChineseStr == "") {
        return ""
    }


    if (RegExMatch(ChineseStr, "^\d+$")) {
        return ChineseStr
    }


    if (ChineseStr == "十") {
        return "10"
    }


    if (RegExMatch(ChineseStr, "^十([一二三四五六七八九兩])$", &Match)) {
        if (ChineseNumbers.Has(Match[1])) {
            return String(10 + ChineseNumbers[Match[1]])
        }
    }


    if (RegExMatch(ChineseStr, "^([一二三四五六七八九兩])十$", &Match)) {
        if (ChineseNumbers.Has(Match[1])) {
            return String(ChineseNumbers[Match[1]] * 10)
        }
    }


    if (RegExMatch(ChineseStr, "^([一二三四五六七八九兩])十([一二三四五六七八九兩])$", &Match)) {
        if (ChineseNumbers.Has(Match[1]) && ChineseNumbers.Has(Match[2])) {
            return String(ChineseNumbers[Match[1]] * 10 + ChineseNumbers[Match[2]])
        }
    }


    Result := 0
    CurrentSection := 0
    i := 1


    while (i <= StrLen(ChineseStr)) {
        Char := SubStr(ChineseStr, i, 1)


        if (!ChineseNumbers.Has(Char)) {
            i++
            continue
        }


        Value := ChineseNumbers[Char]


        if (Value < 10) {
            CurrentSection := Value
        } else if (Value == 10) {
            if (CurrentSection == 0) {
                CurrentSection := 1
            }
            Result += CurrentSection * 10
            CurrentSection := 0
        } else if (Value == 100) {
            if (CurrentSection == 0) {
                CurrentSection := 1
            }
            Result += CurrentSection * 100
            CurrentSection := 0
        } else if (Value == 1000) {
            if (CurrentSection == 0) {
                CurrentSection := 1
            }
            Result += CurrentSection * 1000
            CurrentSection := 0
        }


        i++
    }


    Result += CurrentSection
    return String(Result)
}


ProcessChapterTitleSequences(InputText) {
    if (InputText == "") {
        return ""
    }


    Lines := StrSplit(InputText, "`n", "`r")
    ParsedData := []


    SuffixPattern := Config.Chapter.SuffixPattern
    BasicChapterRegex := "^(第\d+(?:" . SuffixPattern . "))\s*(.*)$"


    for RawLine in Lines {
        CurrentLine := Trim(RawLine, " `t`r`n　")
        if (CurrentLine == "") {
            ParsedData.Push({
                OriginalLine: "",
                IsEmptyLine: true
            })
            continue
        }


        if (!IsBodyNarrativeLine(CurrentLine) && InStr(CurrentLine, Config.Chapter.PrefixText) && RegExMatch(CurrentLine, BasicChapterRegex, &Match)) {
            ChapterPart := Match[1]
            RestOfLine := Trim(Match[2], " `t　")


            MainTitle := RestOfLine
            NumberInParens := ""
            HasNumberInParens := false


            if (RegExMatch(RestOfLine, "^(.*?)（(\d+|上|中|下|終)）$", &ParenMatch)) {
                MainTitle := Trim(ParenMatch[1])
                NumberInParens := ParenMatch[2]
                HasNumberInParens := true
            }


            ParsedData.Push({
                ChapterPart: ChapterPart,
                MainTitle: MainTitle,
                NumberInParens: NumberInParens,
                HasNumberInParens: HasNumberInParens,
                OriginalLine: CurrentLine,
                ProcessedLine: CurrentLine
            })
        } else {
            ParsedData.Push({
                OriginalLine: RawLine,
                IsUnparsed: true,
                ProcessedLine: RawLine
            })
        }
    }


    ProcessChapterDuplicateTitles(ParsedData)


    OutputLines := []
    for Item in ParsedData {
        if (Item.HasProp("IsEmptyLine") && Item.IsEmptyLine) {
            OutputLines.Push("")
        } else {
            OutputLines.Push(Item.ProcessedLine)
        }
    }


    return TextUtils.Array2String(OutputLines, "`r`n")
}


ProcessChapterDuplicateTitles(ParsedData) {
    i := 1
    while (i <= ParsedData.Length) {
        if (ParsedData[i].HasProp("IsEmptyLine") ||
            ParsedData[i].HasProp("IsUnparsed") ||
            ParsedData[i].HasNumberInParens) {
            i++
            continue
        }


        CurrentTitle := ParsedData[i].MainTitle
        if (CurrentTitle == "") {
            i++
            continue
        }


        ConsecutiveGroup := [ParsedData[i]]


        j := i + 1
        while (j <= ParsedData.Length) {
            if (ParsedData[j].HasProp("IsEmptyLine") || ParsedData[j].HasProp("IsUnparsed")) {
                j++
                continue
            }


            if (ParsedData[j].HasNumberInParens || ParsedData[j].MainTitle != CurrentTitle) {
                break
            }


            ConsecutiveGroup.Push(ParsedData[j])
            j++
        }


        if (ConsecutiveGroup.Length >= 2) {
            Loop ConsecutiveGroup.Length {
                Item := ConsecutiveGroup[A_Index]


                PaddedNum := TextUtils.PadNumber(A_Index, Config.Chapter.SequencePaddingDigits)
                Suffix := Config.Chapter.NumberLeftWrap . PaddedNum . Config.Chapter.NumberRightWrap


                if (Item.MainTitle != "") {
                    Item.ProcessedLine := Item.ChapterPart . " " . Item.MainTitle . Suffix
                } else {
                    Item.ProcessedLine := Item.ChapterPart . Suffix
                }
            }
        }


        i := j
    }
}


; ==================== 音頻處理模組 ====================
ProcessAudiobookTitlesWithCheck(InputText) {
    ProcessedText := ProcessAudiobookTitles(InputText)
    MissingSummary := ""
    MissingReport := CheckMissingEpisodes(ProcessedText, &MissingSummary)


    return {
        ProcessedText: ProcessedText,
        MissingReport: MissingReport,
        MissingSummary: MissingSummary
    }
}


ProcessAudiobookTitles(InputText) {
    if (InputText == "") {
        return ""
    }


    ProcessedText := ProcessEpisodeNumberPadding(InputText)
    FinalText := ProcessTitleSequences_Main(ProcessedText)


    return FinalText
}


ProcessEpisodeNumberPadding(InputText) {
    Lines := StrSplit(Trim(InputText), "`n", "`r")
    OutputLines := []


    EpisodeRegex1 := "^(.+?)\s+(\d+)(?:\s+(.*))?$"
    EpisodeRegex2 := "^(.+?)(\d+)集(?:\s+(.*))?$"


    for Line in Lines {
        CurrentLine := Trim(Line)
        if (CurrentLine == "") {
            OutputLines.Push("")
            continue
        }


        if (RegExMatch(CurrentLine, EpisodeRegex1, &Match1)) {
            BookName := Trim(Match1[1])
            EpisodeNum := Match1[2]
            Title := Match1.Count >= 3 ? Trim(Match1[3]) : ""


            PaddedEpisode := TextUtils.PadNumber(EpisodeNum, Config.Audio.PaddingDigits)


            SpaceAfterBook := Config.Audio.AddSpaceAfterBookName ? " " : ""
            if (Title == "") {
                NewLine := BookName . SpaceAfterBook . PaddedEpisode
            } else {
                NewLine := BookName . SpaceAfterBook . PaddedEpisode . " " . Title
            }
            OutputLines.Push(NewLine)
        } else if (RegExMatch(CurrentLine, EpisodeRegex2, &Match2)) {
            BookName := Trim(Match2[1])
            EpisodeNum := Match2[2]
            Title := Match2.Count >= 3 ? Trim(Match2[3]) : ""


            PaddedEpisode := TextUtils.PadNumber(EpisodeNum, Config.Audio.PaddingDigits)


            SpaceAfterBook := Config.Audio.AddSpaceAfterBookName ? " " : ""
            if (Title == "") {
                NewLine := BookName . SpaceAfterBook . PaddedEpisode
            } else {
                NewLine := BookName . SpaceAfterBook . PaddedEpisode . " " . Title
            }
            OutputLines.Push(NewLine)
        } else {
            OutputLines.Push(CurrentLine)
        }
    }


    return TextUtils.Array2String(OutputLines, "`r`n")
}


ProcessTitleSequences_Main(InputText) {
    if (InputText == "") {
        return ""
    }


    Lines := StrSplit(Trim(InputText), "`n", "`r")
    ParsedData := []


    Loop Lines.Length {
        CurrentLine := Trim(Lines[A_Index])
        if (CurrentLine == "") {
            ParsedData.Push({
                OriginalTitle: "",
                IsEmptyLine: true,
                OriginalIndex: A_Index
            })
            continue
        }


        if (RegExMatch(CurrentLine, Config.Audio.BookEpisodeRegex, &Match)) {
            BookName := Trim(Match[1])
            EpisodeNum := Match[2]
            FullTitle := Match.Count >= 3 ? Trim(Match[3]) : ""


            TitleParts := AnalyzeTitleForSequence(FullTitle)


            ParsedData.Push({
                BookName: BookName,
                Episode: EpisodeNum,
                OriginalTitle: FullTitle,
                MainTitle: TitleParts.Main,
                SequenceNumber: TitleParts.Number,
                HasSequenceNumber: TitleParts.HasNumber,
                SpecialSuffix: TitleParts.SpecialSuffix,
                IsEmptyTitle: (FullTitle == ""),
                OriginalIndex: A_Index,
                ProcessedTitle: FullTitle
            })
        } else {
            ParsedData.Push({
                BookName: "",
                Episode: "",
                OriginalTitle: CurrentLine,
                OriginalIndex: A_Index,
                IsUnparsed: true
            })
        }
    }


    if (Config.Audio.EnableTitleSequencing) {
        ProcessTitleSequences(ParsedData)
    }


    OutputLines := []
    for Item in ParsedData {
        if (Item.HasProp("IsEmptyLine") && Item.IsEmptyLine) {
            OutputLines.Push("")
        } else if (Item.HasProp("IsUnparsed") && Item.IsUnparsed) {
            OutputLines.Push(Item.OriginalTitle)
        } else {
            SpaceAfterBook := Config.Audio.AddSpaceAfterBookName ? " " : ""
            FinalTitle := Item.ProcessedTitle


            if (Item.IsEmptyTitle) {
                NewLine := Item.BookName . SpaceAfterBook . Item.Episode
            } else {
                NewLine := Item.BookName . SpaceAfterBook . Item.Episode . " " . FinalTitle
            }
            OutputLines.Push(NewLine)
        }
    }


    return TextUtils.Array2String(OutputLines, "`r`n")
}


AnalyzeTitleForSequence(Title) {
    if (Title == "") {
        return {
            Main: "",
            Number: "",
            HasNumber: false,
            SpecialSuffix: ""
        }
    }


    SpecialSuffix := ""
    TitleWithoutSuffix := Title


    for Suffix in Config.SpecialSuffixes {
        if (InStr(Title, Suffix)) {
            SpecialSuffix := Suffix
            TitleWithoutSuffix := StrReplace(Title, Suffix, "")
            TitleWithoutSuffix := Trim(TitleWithoutSuffix)
            break
        }
    }


    if (RegExMatch(TitleWithoutSuffix, "^(.+?)(\d{1,2})$", &Match)) {
        MainTitlePart := Trim(Match[1])
        NumberPart := Match[2]


        if (Integer(NumberPart) <= 99 && MainTitlePart != "") {
            return {
                Main: MainTitlePart,
                Number: NumberPart,
                HasNumber: true,
                SpecialSuffix: SpecialSuffix
            }
        }
    }


    return {
        Main: TitleWithoutSuffix,
        Number: "",
        HasNumber: false,
        SpecialSuffix: SpecialSuffix
    }
}


ProcessTitleSequences(ParsedData) {
    ProcessExplicitSequences(ParsedData)
    ProcessDuplicateTitles(ParsedData)
}


ProcessExplicitSequences(ParsedData) {
    i := 1
    while (i <= ParsedData.Length) {
        if (ParsedData[i].HasProp("IsUnparsed") ||
            ParsedData[i].HasProp("IsEmptyLine") ||
            ParsedData[i].IsEmptyTitle ||
            !ParsedData[i].HasSequenceNumber) {
            i++
            continue
        }


        CurrentMainTitle := ParsedData[i].MainTitle
        SequenceGroup := [{
            Index: i,
            Number: Integer(ParsedData[i].SequenceNumber),
            SpecialSuffix: ParsedData[i].SpecialSuffix,
            Item: ParsedData[i]
        }]


        j := i + 1
        while (j <= ParsedData.Length) {
            if (ParsedData[j].HasProp("IsUnparsed") || ParsedData[j].HasProp("IsEmptyLine")) {
                j++
                continue
            }


            if (ParsedData[j].IsEmptyTitle || !ParsedData[j].HasSequenceNumber) {
                break
            }


            if (ParsedData[j].MainTitle != CurrentMainTitle) {
                break
            }


            SequenceGroup.Push({
                Index: j,
                Number: Integer(ParsedData[j].SequenceNumber),
                SpecialSuffix: ParsedData[j].SpecialSuffix,
                Item: ParsedData[j]
            })
            j++
        }


        if (SequenceGroup.Length >= Config.Audio.MinConsecutiveCount) {
            SortSequenceGroup(SequenceGroup)


            if (IsConsecutiveSequence(SequenceGroup)) {
                for GroupItem in SequenceGroup {
                    Idx := GroupItem.Index
                    PaddedNum := TextUtils.PadNumber(GroupItem.Number, Config.Audio.SequencePaddingDigits)


                    ProcessedTitle := CurrentMainTitle
                    ProcessedTitle .= Config.Audio.SequenceLeftWrap . PaddedNum . Config.Audio.SequenceRightWrap


                    if (GroupItem.SpecialSuffix != "") {
                        ProcessedTitle .= GroupItem.SpecialSuffix
                    }


                    ParsedData[Idx].ProcessedTitle := ProcessedTitle
                }
            }
        }


        i := j
    }
}


SortSequenceGroup(SequenceGroup) {
    Loop SequenceGroup.Length - 1 {
        Loop SequenceGroup.Length - A_Index {
            if (SequenceGroup[A_Index].Number > SequenceGroup[A_Index + 1].Number) {
                temp := SequenceGroup[A_Index]
                SequenceGroup[A_Index] := SequenceGroup[A_Index + 1]
                SequenceGroup[A_Index + 1] := temp
            }
        }
    }
}


IsConsecutiveSequence(SequenceGroup) {
    if (SequenceGroup.Length >= 2) {
        Loop SequenceGroup.Length - 1 {
            if (SequenceGroup[A_Index + 1].Number != SequenceGroup[A_Index].Number + 1) {
                return false
            }
        }
    }
    return true
}


ProcessDuplicateTitles(ParsedData) {
    i := 1
    while (i <= ParsedData.Length) {
        if (ParsedData[i].HasProp("IsUnparsed") ||
            ParsedData[i].HasProp("IsEmptyLine") ||
            ParsedData[i].IsEmptyTitle ||
            ParsedData[i].HasSequenceNumber) {
            i++
            continue
        }


        CurrentTitle := ParsedData[i].OriginalTitle
        ConsecutiveGroup := [ParsedData[i]]


        j := i + 1
        while (j <= ParsedData.Length) {
            if (ParsedData[j].HasProp("IsUnparsed") || ParsedData[j].HasProp("IsEmptyLine")) {
                j++
                continue
            }


            if (ParsedData[j].IsEmptyTitle || ParsedData[j].HasSequenceNumber) {
                break
            }


            if (ParsedData[j].OriginalTitle != CurrentTitle) {
                break
            }


            ConsecutiveGroup.Push(ParsedData[j])
            j++
        }


        if (ConsecutiveGroup.Length >= Config.Audio.MinConsecutiveCount) {
            Loop ConsecutiveGroup.Length {
                Item := ConsecutiveGroup[A_Index]


                PaddedNum := TextUtils.PadNumber(A_Index, Config.Audio.SequencePaddingDigits)
                Suffix := Config.Audio.SequenceLeftWrap . PaddedNum . Config.Audio.SequenceRightWrap


                Item.ProcessedTitle := CurrentTitle . Suffix
            }
        }


        i := j
    }
}


; ==================== 內文檢查模組 ====================
CheckChapterContent(InputText, RegexPattern, MinLength) {
    Lines := StrSplit(InputText, "`n", "`r")
    Chapters := []


    Loop Lines.Length {
        CurrentLine := Trim(Lines[A_Index], " `t`r`n　")


        if (CurrentLine == "") {
            continue
        }


        try {
            if (RegExMatch(CurrentLine, RegexPattern)) {
                Chapters.Push({
                    LineNumber: A_Index,
                    Title: CurrentLine,
                    ContentLength: 0,
                    HasEnoughContent: false
                })
            }
        } catch as err {
            return {
                Report: "❌ 正則表達式錯誤：`n" . err.Message,
                IsError: true
            }
        }
    }


    if (Chapters.Length == 0) {
        return {
            Report: "⚠️ 未找到符合正則表達式的章節標題`n`n請檢查：`n1. 文本格式是否正確`n2. 正則表達式是否正確"
        }
    }


    Loop Chapters.Length {
        CurrentChapter := Chapters[A_Index]
        StartLine := CurrentChapter.LineNumber


        EndLine := Lines.Length
        if (A_Index < Chapters.Length) {
            EndLine := Chapters[A_Index + 1].LineNumber - 1
        }


        ContentText := ""
        Loop EndLine - StartLine {
            CheckLineNum := StartLine + A_Index
            if (CheckLineNum > Lines.Length) {
                break
            }


            CheckLine := Trim(Lines[CheckLineNum], " `t`r`n　")
            if (CheckLine != "") {
                ContentText .= CheckLine
            }
        }


        ContentLength := StrLen(RegExReplace(ContentText, "[\s\x{3000}]", ""))
        CurrentChapter.ContentLength := ContentLength
        CurrentChapter.HasEnoughContent := (ContentLength >= MinLength)
    }


    Report := ""
    Report .= "========== 章節內文檢查報告 ==========`n`n"
    Report .= "檢查時間：" . FormatTime(, "yyyy-MM-dd HH:mm:ss") . "`n"
    Report .= "最小字數閾值：" . MinLength . " 字`n"
    Report .= "總章節數：" . Chapters.Length . "`n"


    InsufficientChapters := []
    for Chapter in Chapters {
        if (!Chapter.HasEnoughContent) {
            InsufficientChapters.Push(Chapter)
        }
    }


    Report .= "內文不足：" . InsufficientChapters.Length . " 個`n"
    Report .= "正常章節：" . (Chapters.Length - InsufficientChapters.Length) . " 個`n"
    Report .= "`n"


    if (InsufficientChapters.Length > 0) {
        Report .= "========================================`n"
        Report .= "❌ 以下章節內文不足（< " . MinLength . " 字）：`n"
        Report .= "========================================`n`n"


        for Chapter in InsufficientChapters {
            Report .= "行 " . Chapter.LineNumber . "（" . Chapter.ContentLength . " 字）：" . Chapter.Title . "`n"
        }
    } else {
        Report .= "========================================`n"
        Report .= "✅ 所有章節內文充足，無異常！`n"
        Report .= "========================================`n"
    }


    return {
        Report: Report,
        TotalChapters: Chapters.Length,
        InsufficientCount: InsufficientChapters.Length
    }
}


; ==================== 章節標題管理模組 ====================
ExportChapterListMain(*) {
    global OriginalTextForExport, ExtractedChaptersForExport, ChapterMgmtModeUrlRadio, CurrentChapterExportMode


    OriginalTextForExport := A_Clipboard
    if (OriginalTextForExport == "") {
        SetStatus("err", "錯誤：剪貼簿為空！", "剪貼簿為空！請先複製要處理的文本。")
        return
    }


    CurrentChapterExportMode := ChapterMgmtModeUrlRadio.Value ? "url" : "chapter"
    ExtractedChaptersForExport := ExtractChapterTitlesForExport(OriginalTextForExport, CurrentChapterExportMode)


    if (ExtractedChaptersForExport.Length == 0) {
        FormatHint := (CurrentChapterExportMode == "url") ? "Added Url \d*" : "第xxx章 ..."
        SetStatus("err", "未找到章節標題（" . FormatHint . "）", "未找到任何章節標題（" . FormatHint . "）")
        return
    }


    CreateExportImportGUIWindow(ExtractedChaptersForExport)
    SetStatus("ok", "已匯出 " . ExtractedChaptersForExport.Length . " 個章節標題", "已匯出 " . ExtractedChaptersForExport.Length . " 個標題")
}


ExtractChapterTitlesForExport(InputText, ExtractMode := "chapter") {
    Lines := StrSplit(InputText, "`n", "`r")
    Chapters := []


    SuffixPattern := Config.Chapter.SuffixPattern
    if (ExtractMode == "url") {
        TargetRegex := "^Added Url[^\S\r\n]*(\d*)$"
    } else {
        TargetRegex := "^第(\d+)(?:" . SuffixPattern . ")[^\S\r\n]*(.*)$"
    }


    Loop Lines.Length {
        CurrentLine := Trim(Lines[A_Index], " `t`r`n　")
        if (CurrentLine == "") {
            continue
        }


        if (RegExMatch(CurrentLine, TargetRegex, &Match)) {
            ChapterNumber := (Match.Count >= 1) ? Match[1] : ""
            ChapterTitle := (Match.Count >= 2) ? Trim(Match[2]) : ""


            Chapters.Push({
                OriginalLine: CurrentLine,
                ChapterNumber: ChapterNumber,
                ChapterTitle: ChapterTitle,
                LineIndex: A_Index
            })
        }
    }


    return Chapters
}


CreateExportImportGUIWindow(Chapters) {
    global g_Config, ExportImportGui, ExportHintText, ChapterListEdit, CopyBtn, ImportBtn, CloseBtn, ExportFooterText, g_ExportIconH


    CloseExportImportGui()


    ExportImportGui := Gui("+Resize +MinSize520x420", "章節標題清單（共 " . Chapters.Length . " 章）")
    ExportImportGui.BackColor := g_Config.Theme.BgColor
    ExportImportGui.SetFont("s9 bold c" . g_Config.Theme.TextColor, "Microsoft YaHei")
    ExportImportGui.OnEvent("Close", CloseExportImportGui)
    ExportImportGui.OnEvent("Size", OnExportGuiSize)


    ExportHintText := ExportImportGui.Add("Text", "x10 y10 w580 BackgroundTrans",
        "📋 說明：下方是提取的章節清單，可以直接編輯或複製到 Notepad++ 修改")


    ExportImportGui.SetFont("s9 c" . g_Config.Theme.TextColor, "Consolas")
    ChapterListText := BuildChapterListTextForExport(Chapters)
    ChapterListEdit := ExportImportGui.Add("Edit", "x10 y40 w580 h380 Multi +VScroll", ChapterListText)


    ExportImportGui.SetFont("s10 bold c" . g_Config.Theme.TextColor, "Microsoft YaHei")


    CopyBtn := ExportImportGui.Add("Button", "x10 y430 w186 h40", "📋 複製匯出")
    CopyBtn.OnEvent("Click", (*) => CopyChapterListToClipboard())


    ImportBtn := ExportImportGui.Add("Button", "x206 y430 w186 h40", "📥 從剪貼簿匯入")
    ImportBtn.OnEvent("Click", (*) => ImportChapterListFromClipboard())


    CloseBtn := ExportImportGui.Add("Button", "x402 y430 w188 h40", "❌ 關閉")
    CloseBtn.OnEvent("Click", CloseExportImportGui)


    ExportImportGui.SetFont("s8 c" . g_Config.Theme.MutedColor, "Microsoft YaHei")
    ExportFooterText := ExportImportGui.Add("Text", "x10 y480 w580 BackgroundTrans",
        "提示：修改後點擊「從剪貼簿匯入」，將自動替換原文本中的章節標題")


    g_ExportIconH := LoadCustomIcon(ExportImportGui.Hwnd)
    ExportImportGui.Show("w600 h510")
}


OnExportGuiSize(GuiObj, MinMax, Width, Height) {
    global g_IsClosing, ExportHintText, ChapterListEdit, CopyBtn, ImportBtn, CloseBtn, ExportFooterText


    if (g_IsClosing || MinMax == 1) {
        return
    }


    ContentW := Max(200, Width - 20)
    EditH := Max(150, Height - 130)
    BtnY := Height - 80


    ExportHintText.Move(10, 10, ContentW)
    ChapterListEdit.Move(10, 40, ContentW, EditH)


    BtnW := Floor((Width - 40) / 3)
    Btn3X := 10 + (BtnW + 10) * 2
    Btn3W := Max(80, Width - 10 - Btn3X)


    CopyBtn.Move(10, BtnY, BtnW, 40)
    ImportBtn.Move(10 + BtnW + 10, BtnY, BtnW, 40)
    CloseBtn.Move(Btn3X, BtnY, Btn3W, 40)


    ExportFooterText.Move(10, Height - 30, ContentW)
}


CloseExportImportGui(*) {
    global ExportImportGui, g_ExportIconH
    if (IsObject(ExportImportGui)) {
        try ExportImportGui.Destroy()
        ExportImportGui := ""
    }
    ReleaseCustomIcon(&g_ExportIconH)
}


BuildChapterListTextForExport(Chapters) {
    Lines := []
    for Chapter in Chapters {
        Lines.Push(Chapter.OriginalLine)
    }
    return TextUtils.Array2String(Lines, "`r`n")
}


CopyChapterListToClipboard() {
    global ChapterListEdit


    CurrentText := ChapterListEdit.Value
    A_Clipboard := CurrentText


    ShowSafeToolTip("✅ 已複製到剪貼簿！", 1500)
    ShowToast("已複製章節標題清單至剪貼簿！")
}


ImportChapterListFromClipboard() {
    global OriginalTextForExport, ExtractedChaptersForExport, CurrentChapterExportMode


    ModifiedList := A_Clipboard
    if (ModifiedList == "") {
        SetStatus("err", "錯誤：剪貼簿為空！", "剪貼簿為空！請先複製修改後的章節清單。")
        return
    }


    ModifiedChapters := ParseModifiedChapterList(ModifiedList, CurrentChapterExportMode)


    if (ModifiedChapters.Length == 0) {
        FormatHint := (CurrentChapterExportMode == "url") ? "非空標題行" : "第xxx章 ..."
        SetStatus("err", "無法解析修改後的清單！", "無法解析清單（格式：" . FormatHint . "）")
        return
    }


    if (ModifiedChapters.Length != ExtractedChaptersForExport.Length) {
        Result := MsgBox(
            "⚠️ 警告：章節數量不匹配！`n`n" .
            "原始章節數：" . ExtractedChaptersForExport.Length . "`n" .
            "修改後章節數：" . ModifiedChapters.Length . "`n`n" .
            "是否繼續？（可能導致部分章節無法匹配）",
            "數量不匹配", "YesNo Icon!"
        )


        if (Result == "No") {
            SetStatus("ready", "已取消匯入")
            return
        }
    }


    NewText := ReplaceChapterTitlesInOriginal(OriginalTextForExport, ExtractedChaptersForExport, ModifiedChapters)
    A_Clipboard := NewText


    ReplacedCount := Min(ExtractedChaptersForExport.Length, ModifiedChapters.Length)
    CloseExportImportGui()
    SetStatus("ok", "匯入完成：已替換 " . ReplacedCount . " 筆標題", "匯入完成！結果已複製到剪貼簿。")
}


ParseModifiedChapterList(ModifiedList, ExtractMode := "chapter") {
    Lines := StrSplit(ModifiedList, "`n", "`r")
    Chapters := []


    SuffixPattern := Config.Chapter.SuffixPattern
    ChapterRegex := "^第(\d+)(?:" . SuffixPattern . ")[^\S\r\n]*(.*)$"


    for Line in Lines {
        CurrentLine := Trim(Line, " `t`r`n　")
        if (CurrentLine == "") {
            continue
        }


        if (ExtractMode == "url") {
            Chapters.Push({
                OriginalLine: CurrentLine,
                ChapterNumber: "",
                ChapterTitle: CurrentLine
            })
        } else if (RegExMatch(CurrentLine, ChapterRegex, &Match)) {
            ChapterNumber := (Match.Count >= 1) ? Match[1] : ""
            ChapterTitle := (Match.Count >= 2) ? Trim(Match[2]) : ""


            Chapters.Push({
                OriginalLine: CurrentLine,
                ChapterNumber: ChapterNumber,
                ChapterTitle: ChapterTitle
            })
        }
    }


    return Chapters
}


ReplaceChapterTitlesInOriginal(OriginalText, OldChapters, NewChapters) {
    Lines := StrSplit(OriginalText, "`n", "`r")


    OldChapterMap := Map()
    Loop OldChapters.Length {
        ChapterIndex := A_Index
        LineIndex := OldChapters[ChapterIndex].LineIndex
        OldChapterMap[LineIndex] := ChapterIndex
    }


    Loop Lines.Length {
        LineIndex := A_Index
        if (OldChapterMap.Has(LineIndex)) {
            ChapterIndex := OldChapterMap[LineIndex]
            if (ChapterIndex <= NewChapters.Length) {
                Lines[LineIndex] := NewChapters[ChapterIndex].OriginalLine
            }
        }
    }


    return TextUtils.Array2String(Lines, "`r`n")
}


ReorderChapterNumbersMain(*) {
    InputText := A_Clipboard
    if (InputText == "") {
        SetStatus("err", "錯誤：剪貼簿為空！", "剪貼簿為空！請先複製要處理的文本。")
        return
    }


    Lines := StrSplit(InputText, "`n", "`r")


    SuffixPattern := Config.Chapter.SuffixPattern
    ChapterRegex := "^第(\d+)(?:" . SuffixPattern . ")\s*(.*)$"


    ChapterCount := 0


    for Line in Lines {
        CurrentLine := Trim(Line, " `t`r`n　")
        if (CurrentLine == "" || IsBodyNarrativeLine(CurrentLine)) {
            continue
        }


        if (RegExMatch(CurrentLine, ChapterRegex)) {
            ChapterCount++
        }
    }


    if (ChapterCount == 0) {
        SetStatus("err", "未找到任何章節標題！", "未找到任何章節標題（第xxx章 ...）")
        return
    }


    PaddingDigits := 2
    if (ChapterCount > 99 && ChapterCount <= 999) {
        PaddingDigits := 3
    } else if (ChapterCount > 999) {
        PaddingDigits := 4
    }


    NewChapterIndex := 1
    NewLines := []


    for RawLine in Lines {
        CurrentLine := Trim(RawLine, " `t`r`n　")


        if (CurrentLine == "") {
            NewLines.Push("")
            continue
        }


        if (!IsBodyNarrativeLine(CurrentLine) && RegExMatch(CurrentLine, ChapterRegex, &Match)) {
            ChapterTitle := Trim(Match[2], " `t　")
            NewNumber := TextUtils.PadNumber(NewChapterIndex, PaddingDigits)


            if (RegExMatch(CurrentLine, "第\d+(" . SuffixPattern . ")", &SuffixMatch)) {
                Suffix := SuffixMatch[1]
            } else {
                Suffix := "章"
            }


            if (ChapterTitle == "") {
                NewLine := "第" . NewNumber . Suffix
            } else {
                NewLine := "第" . NewNumber . Suffix . " " . ChapterTitle
            }


            NewLines.Push(NewLine)
            NewChapterIndex++
        } else {
            NewLines.Push(RawLine)
        }
    }


    OutputText := TextUtils.Array2String(NewLines, "`r`n")
    A_Clipboard := OutputText


    SetStatus("ok", "序號重排完成：共 " . ChapterCount . " 章（" . PaddingDigits . " 位）", "重排完成！共 " . ChapterCount . " 章已複製到剪貼簿。")
}


; ==================== 上下集轉換模組（共用） ====================
ConvertToUpDownFormat_Unified(InputText, FormatType := "audio") {
    if (InputText == "") {
        return ""
    }


    Lines := StrSplit(InputText, "`n", "`r")
    ParsedData := []


    if (FormatType == "chapter") {
        ParsedData := ParseChapterFormatForUpDown(Lines)
    } else {
        ParsedData := ParseAudioFormatForUpDown(Lines)
    }


    ProcessUnifiedUpDownConversion(ParsedData)


    OutputLines := []
    for Item in ParsedData {
        OutputLines.Push(RebuildLineFromParsedData(Item, FormatType))
    }


    return TextUtils.Array2String(OutputLines, "`r`n")
}


ParseChapterFormatForUpDown(Lines) {
    ParsedData := []
    SuffixPattern := Config.Chapter.SuffixPattern


    ChapterRegex := "^(第\d+(?:" . SuffixPattern . "))\s+(.+?)（(\d+)）$"


    Loop Lines.Length {
        RawLine := Lines[A_Index]
        CurrentLine := Trim(RawLine, " `t`r`n　")
        if (CurrentLine == "") {
            ParsedData.Push({
                OriginalLine: "",
                IsEmptyLine: true,
                OriginalIndex: A_Index
            })
            continue
        }


        if (!IsBodyNarrativeLine(CurrentLine) && RegExMatch(CurrentLine, ChapterRegex, &Match)) {
            ChapterPart := Match[1]
            MainTitle := Trim(Match[2])
            NumberInParens := Match[3]


            ParsedData.Push({
                Prefix: ChapterPart,
                MainTitle: MainTitle,
                NumberInParens: NumberInParens,
                HasNumberInParens: true,
                OriginalLine: CurrentLine,
                OriginalIndex: A_Index,
                ProcessedTitle: MainTitle
            })
        } else {
            ParsedData.Push({
                OriginalLine: RawLine,
                OriginalIndex: A_Index,
                IsUnparsed: true
            })
        }
    }


    return ParsedData
}


ParseAudioFormatForUpDown(Lines) {
    ParsedData := []


    Loop Lines.Length {
        RawLine := Lines[A_Index]
        CurrentLine := Trim(RawLine, " `t`r`n　")
        if (CurrentLine == "") {
            ParsedData.Push({
                OriginalLine: "",
                IsEmptyLine: true,
                OriginalIndex: A_Index
            })
            continue
        }


        if (RegExMatch(CurrentLine, Config.Audio.BookEpisodeRegex, &Match)) {
            BookName := Trim(Match[1])
            EpisodeNum := Match[2]
            FullTitle := Match.Count >= 3 ? Trim(Match[3]) : ""


            TitleParts := AnalyzeTitleForUpDown(FullTitle)


            ParsedData.Push({
                Prefix: BookName,
                Episode: EpisodeNum,
                MainTitle: TitleParts.Main,
                NumberInParens: TitleParts.Number,
                HasNumberInParens: TitleParts.HasNumber,
                OriginalLine: CurrentLine,
                OriginalIndex: A_Index,
                ProcessedTitle: TitleParts.Main
            })
        } else {
            ParsedData.Push({
                OriginalLine: RawLine,
                OriginalIndex: A_Index,
                IsUnparsed: true
            })
        }
    }


    return ParsedData
}


AnalyzeTitleForUpDown(Title) {
    if (Title == "") {
        return {
            Main: "",
            Number: "",
            HasNumber: false
        }
    }


    if (RegExMatch(Title, "^(.+?)（(\d{1,2})）$", &Match)) {
        MainTitlePart := Trim(Match[1])
        NumberPart := Match[2]


        if (Integer(NumberPart) <= 99 && MainTitlePart != "") {
            return {
                Main: MainTitlePart,
                Number: NumberPart,
                HasNumber: true
            }
        }
    }


    return {
        Main: Title,
        Number: "",
        HasNumber: false
    }
}


ProcessUnifiedUpDownConversion(ParsedData) {
    i := 1
    while (i <= ParsedData.Length) {
        if (ParsedData[i].HasProp("IsUnparsed") ||
            ParsedData[i].HasProp("IsEmptyLine") ||
            !ParsedData[i].HasProp("HasNumberInParens") ||
            !ParsedData[i].HasNumberInParens) {
            i++
            continue
        }


        if (!RegExMatch(ParsedData[i].NumberInParens, "^\d+$")) {
            i++
            continue
        }


        CurrentMainTitle := ParsedData[i].MainTitle
        ConsecutiveGroup := [{
            Index: i,
            Number: Integer(ParsedData[i].NumberInParens),
            Item: ParsedData[i]
        }]


        j := i + 1
        while (j <= ParsedData.Length) {
            if (ParsedData[j].HasProp("IsEmptyLine")) {
                j++
                continue
            }


            if (ParsedData[j].HasProp("IsUnparsed")) {
                break
            }


            if (!ParsedData[j].HasProp("HasNumberInParens") || !ParsedData[j].HasNumberInParens) {
                break
            }


            if (!RegExMatch(ParsedData[j].NumberInParens, "^\d+$")) {
                break
            }


            if (ParsedData[j].MainTitle != CurrentMainTitle) {
                break
            }


            ConsecutiveGroup.Push({
                Index: j,
                Number: Integer(ParsedData[j].NumberInParens),
                Item: ParsedData[j]
            })
            j++
        }


        if (ConsecutiveGroup.Length >= 2 && ConsecutiveGroup.Length <= 3) {
            SortConsecutiveGroup(ConsecutiveGroup)


            if (IsConsecutiveFromOne(ConsecutiveGroup)) {
                ApplyUpDownLabels(ConsecutiveGroup, CurrentMainTitle)
            }
        }


        i := j
    }
}


SortConsecutiveGroup(ConsecutiveGroup) {
    Loop ConsecutiveGroup.Length - 1 {
        Loop ConsecutiveGroup.Length - A_Index {
            if (ConsecutiveGroup[A_Index].Number > ConsecutiveGroup[A_Index + 1].Number) {
                temp := ConsecutiveGroup[A_Index]
                ConsecutiveGroup[A_Index] := ConsecutiveGroup[A_Index + 1]
                ConsecutiveGroup[A_Index + 1] := temp
            }
        }
    }
}


IsConsecutiveFromOne(ConsecutiveGroup) {
    if (ConsecutiveGroup[1].Number != 1) {
        return false
    }


    Loop ConsecutiveGroup.Length - 1 {
        if (ConsecutiveGroup[A_Index + 1].Number != ConsecutiveGroup[A_Index].Number + 1) {
            return false
        }
    }


    return true
}


ApplyUpDownLabels(ConsecutiveGroup, MainTitle) {
    for GroupItem in ConsecutiveGroup {
        ProcessedTitle := MainTitle
        if (ConsecutiveGroup.Length == 2) {
            ProcessedTitle .= (GroupItem.Number == 1) ? "（上）" : "（下）"
        } else if (ConsecutiveGroup.Length == 3) {
            if (GroupItem.Number == 1) {
                ProcessedTitle .= "（上）"
            } else if (GroupItem.Number == 2) {
                ProcessedTitle .= "（中）"
            } else {
                ProcessedTitle .= "（下）"
            }
        }


        GroupItem.Item.ProcessedTitle := ProcessedTitle
    }
}


RebuildLineFromParsedData(Item, FormatType) {
    if (Item.HasProp("IsEmptyLine") && Item.IsEmptyLine) {
        return ""
    } else if (Item.HasProp("IsUnparsed") && Item.IsUnparsed) {
        return Item.OriginalLine
    }


    if (FormatType == "chapter") {
        if (Item.ProcessedTitle == Item.MainTitle && Item.HasNumberInParens) {
            return Item.Prefix . " " . Item.MainTitle . "（" . Item.NumberInParens . "）"
        } else {
            return Item.Prefix . " " . Item.ProcessedTitle
        }
    } else {
        SpaceAfterBook := Config.Audio.AddSpaceAfterBookName ? " " : ""


        if (Item.ProcessedTitle == Item.MainTitle && Item.HasNumberInParens) {
            FinalTitle := Item.MainTitle . "（" . Item.NumberInParens . "）"
        } else {
            FinalTitle := Item.ProcessedTitle
        }


        if (FinalTitle == "") {
            return Item.Prefix . SpaceAfterBook . Item.Episode
        } else {
            return Item.Prefix . SpaceAfterBook . Item.Episode . " " . FinalTitle
        }
    }
}


; ==================== 檢查與統計模組 (O(N) 優化) ====================
CheckMissingItems(ProcessedText, CheckType, &OutSummary := "") {
    OutSummary := ""
    Lines := StrSplit(Trim(ProcessedText), "`n", "`r")
    FoundSet := Map()
    TotalMatches := 0
    MaxItem := 0


    if (CheckType == "chapter") {
        SuffixPattern := Config.Chapter.SuffixPattern
        ItemRegex := "^第(\d+)(" . SuffixPattern . ")"


        for Line in Lines {
            CurrentLine := Trim(Line, " `t`r`n　")
            if (CurrentLine == "" || IsBodyNarrativeLine(CurrentLine) || !InStr(CurrentLine, Config.Chapter.PrefixText)) {
                continue
            }


            if (RegExMatch(CurrentLine, ItemRegex, &Match)) {
                if (Match.Count >= 1 && Match[1] != "") {
                    try {
                        ItemNum := Integer(Match[1])
                        FoundSet[ItemNum] := true
                        TotalMatches++
                        if (ItemNum > MaxItem) {
                            MaxItem := ItemNum
                        }
                    } catch {
                        continue
                    }
                }
            }
        }


        if (TotalMatches == 0) {
            return ""
        }


        MissingItems := []
        Loop MaxItem {
            if (!FoundSet.Has(A_Index)) {
                MissingItems.Push(A_Index)
            }
        }


        Report := "章節統計報告：`r`n"
        Report .= "找到章節數：" . TotalMatches . " 個`r`n"
        Report .= "最後一章：第" . MaxItem . "章`r`n"


        if (MissingItems.Length > 0) {
            Report .= "`r`n❌ 發現缺漏章節：`r`n"
            MissingStr := ""
            ShortStr := ""
            for Idx, MissingNum in MissingItems {
                if (MissingStr != "") {
                    MissingStr .= ", "
                }
                MissingStr .= "第" . MissingNum . "章"
                if (Idx <= 3) {
                    ShortStr .= (ShortStr != "" ? ", " : "") . "第" . MissingNum
                }
            }
            if (MissingItems.Length > 3) {
                ShortStr .= "..."
            }
            OutSummary := "缺 " . MissingItems.Length . " 章：" . ShortStr . "【點此複製報告】"


            Report .= MissingStr . "`r`n"
            Report .= "共缺少：" . MissingItems.Length . " 章"
        } else {
            Report .= "`r`n✅ 章節完整，無缺漏"
        }
    } else if (CheckType == "episode") {
        EpisodeRegex1 := "^(.+?)\s+(\d+)(?:\s+(.*))?$"
        EpisodeRegex2 := "^(.+?)(\d+)集(?:\s+(.*))?$"


        for Line in Lines {
            CurrentLine := Trim(Line, " `t`r`n　")
            if (CurrentLine == "") {
                continue
            }


            ItemNum := 0
            if (RegExMatch(CurrentLine, EpisodeRegex1, &Match)) {
                ItemNum := Integer(Match[2])
            } else if (RegExMatch(CurrentLine, EpisodeRegex2, &Match)) {
                ItemNum := Integer(Match[2])
            }


            if (ItemNum > 0) {
                FoundSet[ItemNum] := true
                TotalMatches++
                if (ItemNum > MaxItem) {
                    MaxItem := ItemNum
                }
            }
        }


        if (TotalMatches == 0) {
            return ""
        }


        MissingItems := []
        Loop MaxItem {
            if (!FoundSet.Has(A_Index)) {
                MissingItems.Push(A_Index)
            }
        }


        Report := "集數統計報告：`r`n"
        Report .= "總行數：" . Lines.Length . " 行`r`n"
        Report .= "找到集數：" . TotalMatches . " 個`r`n"
        Report .= "最後一集：第" . MaxItem . "集`r`n"
        Report .= "補零位數：" . Config.Audio.PaddingDigits . " 位`r`n"


        if (MissingItems.Length > 0) {
            Report .= "`r`n❌ 發現缺漏集數：`r`n"
            MissingStr := ""
            ShortStr := ""
            for Idx, MissingNum in MissingItems {
                if (MissingStr != "") {
                    MissingStr .= ", "
                }
                MissingStr .= "第" . MissingNum . "集"
                if (Idx <= 3) {
                    ShortStr .= (ShortStr != "" ? ", " : "") . "第" . MissingNum
                }
            }
            if (MissingItems.Length > 3) {
                ShortStr .= "..."
            }
            OutSummary := "缺 " . MissingItems.Length . " 集：" . ShortStr . "【點此複製報告】"


            Report .= MissingStr . "`r`n"
            Report .= "共缺少：" . MissingItems.Length . " 集"
        } else {
            Report .= "`r`n✅ 集數完整，無缺漏"
        }
    }


    return Report
}


CheckMissingChapters(ProcessedText, &OutSummary := "") {
    return CheckMissingItems(ProcessedText, "chapter", &OutSummary)
}


CheckMissingEpisodes(ProcessedText, &OutSummary := "") {
    return CheckMissingItems(ProcessedText, "episode", &OutSummary)
}


DetermineChapterPaddingDigits(InputText) {
    Lines := StrSplit(Trim(InputText), "`n", "`r")
    MaxChapter := 0


    SuffixPattern := Config.Chapter.SuffixPattern
    ArabicChapterRegex := "^第(\d+)(" . SuffixPattern . ")"
    ChineseChapterRegex := "^第([一二三四五六七八九零十百千兩]+)(" . SuffixPattern . ")"


    for Line in Lines {
        CurrentLine := Trim(Line, " `t`r`n　")
        if (CurrentLine == "" || IsBodyNarrativeLine(CurrentLine) || !InStr(CurrentLine, Config.Chapter.PrefixText)) {
            continue
        }


        ChapterNum := 0


        if (RegExMatch(CurrentLine, ArabicChapterRegex, &Match)) {
            if (Match.Count >= 1 && Match[1] != "") {
                try {
                    ChapterNum := Integer(Match[1])
                } catch {
                    continue
                }
            }
        } else if (RegExMatch(CurrentLine, ChineseChapterRegex, &Match)) {
            if (Match.Count >= 1 && Match[1] != "") {
                ArabicNum := ConvertChineseToArabic(Match[1])
                if (ArabicNum != "") {
                    try {
                        ChapterNum := Integer(ArabicNum)
                    } catch {
                        continue
                    }
                }
            }
        }


        if (ChapterNum > MaxChapter) {
            MaxChapter := ChapterNum
        }
    }


    if (MaxChapter <= 99) {
        return 2
    } else if (MaxChapter <= 999) {
        return 3
    } else {
        return 4
    }
}


DetermineEpisodePaddingDigits(InputText) {
    Lines := StrSplit(Trim(InputText), "`n", "`r")
    MaxEpisode := 0


    for Line in Lines {
        CurrentLine := Trim(Line)
        if (CurrentLine == "") {
            continue
        }


        if (RegExMatch(CurrentLine, "^(.+?)\s+(\d+)(?:\s+(.*))?$", &Match) ||
            RegExMatch(CurrentLine, "^(.+?)(\d+)集(?:\s+(.*))?$", &Match)) {
            EpisodeNum := Integer(Match[2])
            if (EpisodeNum > MaxEpisode) {
                MaxEpisode := EpisodeNum
            }
        }
    }


    if (MaxEpisode <= 99) {
        return 2
    } else if (MaxEpisode <= 999) {
        return 3
    } else {
        return 4
    }
}


FinalizeProcessing(ProcessedText, MissingReport, ProcessTypeLabel, MissingSummary := "") {
    global g_LastMissingReport


    A_Clipboard := ProcessedText


    if (MissingSummary != "") {
        g_LastMissingReport := MissingReport
        SetStatus("warn", MissingSummary, ProcessTypeLabel . "處理完成（" . MissingSummary . "）")
    } else {
        g_LastMissingReport := ""
        SetStatus("ok", ProcessTypeLabel . "處理完成！已複製到剪貼簿", ProcessTypeLabel . "處理完成！已複製到剪貼簿")
    }
}


; ==================== 點擊複製與安全 ToolTip 模組 ====================
RegisterClickableEdit(EditCtrl) {
    global g_clickableEditsMap
    g_clickableEditsMap[EditCtrl.Hwnd] := EditCtrl
}


Handle_WM_LBUTTONUP(wParam, lParam, uMsg, hWnd) {
    global g_clickableEditsMap
    if (g_clickableEditsMap.Has(hWnd)) {
        clickedCtrl := g_clickableEditsMap[hWnd]
        textToCopy := clickedCtrl.Value
        if (Trim(textToCopy) != "") {
            A_Clipboard := textToCopy
            ShowSafeToolTip("已複製到剪貼簿！")
            ShowToast("已複製檢查報告至剪貼簿！")
        }
    }
}


ShowSafeToolTip(Text := "", Duration := 2000) {
    global g_IsClosing
    if (g_IsClosing) {
        return
    }
    SetTimer(HideToolTip, 0)
    if (Text == "") {
        try ToolTip()
        return
    }


    ToolTip(Text)
    SetTimer(HideToolTip, -Max(100, Duration))
}


HideToolTip(*) {
    global g_IsClosing
    if (g_IsClosing) {
        return
    }
    try {
        ToolTip()
    }
}