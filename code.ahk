; Version: 2.0.1
; AHK v2 - 文本比對與屏蔽字還原工具 2.0.1
#Requires AutoHotkey v2.0
#Warn
#SingleInstance Force


; 獨立工作列 AppUserModelID（必須於任何 Gui 與托盤建立前呼叫）
DllCall("shell32\SetCurrentProcessExplicitAppUserModelID", "WStr", "MaskDiffTool.v2")


; ===================== 全局變量（非控制項鏡像狀態） =====================
global MainGui := ""
global TopGroupBox := ""
global TargetPathEdit := ""
global BrowseTargetBtn := ""
global ComparePathEdit := ""
global BrowseCompareBtn := ""
global SwapBtn := ""


global SearchStringEdit := ""
global ContextRangeEdit := ""
global TransSimpCheckbox := ""
global VariantMasksCheckbox := ""


global DualFileMappingRadio1 := ""
global DualFileMappingRadio2 := ""
global SingleFileRadio1 := ""
global SingleFileRadio2 := ""


global ClickCopyCheckbox := ""
global AutoCopyCleanCheckbox := ""
global DebugCheckbox := ""
global DebugExportBtn := ""


global StartBtn := ""
global ClearBtn := ""
global ExportBtn := ""
global CopyCleanBtn := ""
global ProgressBar := ""
global StatusText := ""


global TargetGroupBox := ""
global TargetTextEdit := ""
global CompareGroupBox := ""
global CompareTextEdit := ""
global DetailGroupBox := ""
global ResultDetailEdit := ""
global ReplaceGroupBox := ""
global ResultReplaceEdit := ""


global g_ConfigPath := A_ScriptDir "\config.ini"
global g_AppPaths := Map(
    "IconPath", A_ScriptDir "\MaskDiffTool.ico",
    "NotepadPlusPath", ""
)
global g_CustomIconLarge := 0
global g_CustomIconSmall := 0


global g_DictMap := Map()
global g_MultiDictMap := Map()
global g_MultiDictList := []
global g_DictIsStrictOneToOne := true
global g_DictStats := { LoadedFiles: 0, EntryCount: 0, SourceDesc: "未載入字典（純原文比對）" }


global g_IsComparing := false
global g_IsClosing := false
global g_DebugLog := ""
global g_ClickableEditsMap := Map()
global g_TipCounter := 0
global g_HideTooltipFuncs := Map()
global g_LastCompareStats := Map()
global g_LastCleanRules := []


; ===================== 點擊複製與 Tooltip 管理 =====================
OnMessage(0x202, Handle_WM_LBUTTONUP)


Handle_WM_LBUTTONUP(wParam, lParam, uMsg, hWnd) {
    global g_ClickableEditsMap, ClickCopyCheckbox, g_IsClosing
    if (g_IsClosing || !IsSet(ClickCopyCheckbox) || !IsObject(ClickCopyCheckbox)) {
        return
    }
    try {
        if (!ClickCopyCheckbox.Value) {
            return
        }
    } catch {
        return
    }
    if (g_ClickableEditsMap.Has(hWnd)) {
        clickedCtrl := g_ClickableEditsMap[hWnd]
        try {
            textToCopy := clickedCtrl.Value
        } catch {
            return
        }
        if (Trim(textToCopy) != "") {
            A_Clipboard := textToCopy
            ShowTooltip("已複製: " . SubStr(textToCopy, 1, 50) . (StrLen(textToCopy) > 50 ? "..." : ""))
        }
    }
}


OnClickCopyToggle(guiCtrlObj, *) {
    if (guiCtrlObj.Value) {
        ShowTooltip("✓ 點擊複製已啟用", 1000)
    } else {
        ShowTooltip("✗ 點擊複製已停用", 1000)
    }
}


OnAutoCopyToggle(guiCtrlObj, *) {
    if (guiCtrlObj.Value) {
        ShowTooltip("✓ 完成後將自動複製純淨 <> 規則", 1200)
    } else {
        ShowTooltip("✗ 自動複製純淨 <> 規則已停用", 1200)
    }
}


OnDebugToggle(guiCtrlObj, *) {
    if (guiCtrlObj.Value) {
        ShowTooltip("✓ 調試模式已啟用", 1000)
    } else {
        ShowTooltip("✗ 調試模式已停用", 1000)
    }
}


OnOptionToggle(guiCtrlObj, *) {
    SaveConfig()
}


ShowTooltip(message, duration := 1500) {
    global g_TipCounter, g_HideTooltipFuncs, g_IsClosing
    if (g_IsClosing) {
        return
    }
    g_TipCounter++
    currentTipId := g_TipCounter
    if (currentTipId > 20) {
        g_TipCounter := 1
        currentTipId := 1
    }
    hideFunc := () => ToolTip(, , , currentTipId)
    if (g_HideTooltipFuncs.Has(currentTipId) && IsObject(g_HideTooltipFuncs[currentTipId])) {
        SetTimer(g_HideTooltipFuncs[currentTipId], 0)
    }
    g_HideTooltipFuncs[currentTipId] := hideFunc
    SetTimer(hideFunc, -Abs(duration))
    ToolTip(message, , , currentTipId)
}


CancelAllTooltips() {
    global g_HideTooltipFuncs
    for tipId, timerFn in g_HideTooltipFuncs {
        if (IsObject(timerFn)) {
            SetTimer(timerFn, 0)
        }
        try {
            ToolTip(, , , tipId)
        }
    }
    g_HideTooltipFuncs := Map()
}


RegisterClickableEdit(editCtrl) {
    global g_ClickableEditsMap
    g_ClickableEditsMap[editCtrl.Hwnd] := editCtrl
}


; ===================== 圖示資源載入與釋放 =====================
LoadCustomIcon() {
    global MainGui, g_AppPaths, g_CustomIconLarge, g_CustomIconSmall
    if (!IsSet(MainGui) || !IsObject(MainGui)) {
        return
    }
    iconPath := g_AppPaths["IconPath"]
    if (iconPath == "" || !FileExist(iconPath)) {
        return
    }
    try {
        cxBig := SysGet(11)
        cyBig := SysGet(12)
        cxSmall := SysGet(49)
        cySmall := SysGet(50)
        hBig := DllCall("user32\LoadImageW", "Ptr", 0, "WStr", iconPath, "UInt", 1, "Int", cxBig, "Int", cyBig, "UInt", 0x10, "Ptr")
        hSmall := DllCall("user32\LoadImageW", "Ptr", 0, "WStr", iconPath, "UInt", 1, "Int", cxSmall, "Int", cySmall, "UInt", 0x10, "Ptr")
        if (hBig != 0) {
            g_CustomIconLarge := hBig
            SendMessage(0x0080, 1, hBig, MainGui.Hwnd)
        }
        if (hSmall != 0) {
            g_CustomIconSmall := hSmall
            SendMessage(0x0080, 0, hSmall, MainGui.Hwnd)
        }
    }
}


ReleaseCustomIcon() {
    global g_CustomIconLarge, g_CustomIconSmall
    if (g_CustomIconLarge != 0) {
        DllCall("user32\DestroyIcon", "Ptr", g_CustomIconLarge)
        g_CustomIconLarge := 0
    }
    if (g_CustomIconSmall != 0) {
        DllCall("user32\DestroyIcon", "Ptr", g_CustomIconSmall)
        g_CustomIconSmall := 0
    }
}


; ===================== 純 UTF-8 無 BOM 組態讀寫 =====================
ClampInt(val, minVal, maxVal, fallbackVal) {
    trimmed := Trim(String(val))
    if (trimmed == "" || !RegExMatch(trimmed, "^-?\d+$")) {
        return fallbackVal
    }
    num := Integer(trimmed)
    if (num < minVal) {
        return minVal
    }
    if (num > maxVal) {
        return maxVal
    }
    return num
}


LoadConfig() {
    global g_ConfigPath, g_AppPaths
    cfg := Map(
        "General.SearchString", "*",
        "General.ContextRange", 10,
        "General.DualDropMode", 1,
        "General.SingleDropTarget", 1,
        "Options.ClickCopy", 1,
        "Options.TransSimpMatch", 1,
        "Options.VariantMasks", 1,
        "Options.AutoCopyClean", 0,
        "Options.DebugMode", 0,
        "Paths.IconPath", A_ScriptDir "\MaskDiffTool.ico",
        "Paths.NotepadPlusPath", ""
    )


    if (FileExist(g_ConfigPath)) {
        try {
            rawIni := FileRead(g_ConfigPath, "UTF-8")
            rawIni := LTrim(rawIni, Chr(0xFEFF))
            currSection := ""
            for rawLine in StrSplit(rawIni, "`n", "`r") {
                line := Trim(rawLine)
                if (line == "" || SubStr(line, 1, 1) == ";" || SubStr(line, 1, 1) == "#") {
                    continue
                }
                if (SubStr(line, 1, 1) == "[" && SubStr(line, -1) == "]") {
                    currSection := Trim(SubStr(line, 2, StrLen(line) - 2))
                    continue
                }
                eqPos := InStr(line, "=")
                if (eqPos <= 1 || currSection == "") {
                    continue
                }
                keyName := Trim(SubStr(line, 1, eqPos - 1))
                keyVal := Trim(SubStr(line, eqPos + 1))
                fullKey := currSection . "." . keyName
                if (cfg.Has(fullKey)) {
                    if (fullKey == "General.SearchString") {
                        if (keyVal != "") {
                            cfg[fullKey] := keyVal
                        }
                    } else if (fullKey == "General.ContextRange") {
                        cfg[fullKey] := ClampInt(keyVal, 2, 50, 10)
                    } else if (fullKey == "General.DualDropMode" || fullKey == "General.SingleDropTarget") {
                        cfg[fullKey] := (keyVal == "2") ? 2 : 1
                    } else if (SubStr(fullKey, 1, 8) == "Options.") {
                        if (keyVal == "0" || keyVal == "1") {
                            cfg[fullKey] := Integer(keyVal)
                        }
                    } else if (fullKey == "Paths.IconPath") {
                        cfg[fullKey] := (keyVal != "") ? keyVal : (A_ScriptDir "\MaskDiffTool.ico")
                    } else if (fullKey == "Paths.NotepadPlusPath") {
                        cfg[fullKey] := keyVal
                    }
                }
            }
        }
    }


    g_AppPaths["IconPath"] := cfg["Paths.IconPath"]
    g_AppPaths["NotepadPlusPath"] := cfg["Paths.NotepadPlusPath"]
    return cfg
}


SaveConfig() {
    global g_ConfigPath, g_AppPaths
    global SearchStringEdit, ContextRangeEdit, DualFileMappingRadio1, SingleFileRadio1
    global ClickCopyCheckbox, TransSimpCheckbox, VariantMasksCheckbox, AutoCopyCleanCheckbox, DebugCheckbox


    if (!IsSet(SearchStringEdit) || !IsObject(SearchStringEdit)) {
        return
    }


    searchVal := Trim(SearchStringEdit.Value)
    if (searchVal == "") {
        searchVal := "*"
    }
    ctxVal := ClampInt(ContextRangeEdit.Value, 2, 50, 10)
    dualVal := (DualFileMappingRadio1.Value == 1) ? 1 : 2
    singleVal := (SingleFileRadio1.Value == 1) ? 1 : 2
    clickCopyVal := ClickCopyCheckbox.Value ? 1 : 0
    transSimpVal := TransSimpCheckbox.Value ? 1 : 0
    variantVal := VariantMasksCheckbox.Value ? 1 : 0
    autoCopyVal := AutoCopyCleanCheckbox.Value ? 1 : 0
    debugVal := DebugCheckbox.Value ? 1 : 0


    iniOut := "[General]`r`n"
    iniOut .= "SearchString=" . searchVal . "`r`n"
    iniOut .= "ContextRange=" . ctxVal . "`r`n"
    iniOut .= "DualDropMode=" . dualVal . "`r`n"
    iniOut .= "SingleDropTarget=" . singleVal . "`r`n"
    iniOut .= "`r`n"
    iniOut .= "[Options]`r`n"
    iniOut .= "ClickCopy=" . clickCopyVal . "`r`n"
    iniOut .= "TransSimpMatch=" . transSimpVal . "`r`n"
    iniOut .= "VariantMasks=" . variantVal . "`r`n"
    iniOut .= "AutoCopyClean=" . autoCopyVal . "`r`n"
    iniOut .= "DebugMode=" . debugVal . "`r`n"
    iniOut .= "`r`n"
    iniOut .= "[Paths]`r`n"
    iniOut .= "IconPath=" . g_AppPaths["IconPath"] . "`r`n"
    iniOut .= "NotepadPlusPath=" . g_AppPaths["NotepadPlusPath"] . "`r`n"


    tmpPath := g_ConfigPath . ".tmp"
    try {
        if (FileExist(tmpPath)) {
            FileDelete(tmpPath)
        }
        FileAppend(iniOut, tmpPath, "UTF-8-RAW")
        FileMove(tmpPath, g_ConfigPath, 1)
    } catch {
        try {
            if (FileExist(tmpPath)) {
                FileDelete(tmpPath)
            }
        }
    }
}


; ===================== 外部繁簡字典探索與正規化（零內建字表） =====================
SortStringArray(arr) {
    n := arr.Length
    if (n <= 1) {
        return arr
    }
    i := 2
    while (i <= n) {
        keyItem := arr[i]
        j := i - 1
        while (j >= 1 && StrCompare(arr[j], keyItem) > 0) {
            arr[j + 1] := arr[j]
            j--
        }
        arr[j + 1] := keyItem
        i++
    }
    return arr
}


ParseDictFile(dictPath) {
    global g_DictMap, g_MultiDictMap, g_DictIsStrictOneToOne
    try {
        content := FileRead(dictPath, "UTF-8")
    } catch {
        return false
    }


    stats := CalcEncodingScore(content)
    if (stats.FFFDCount > 0 || stats.C1Count > 0) {
        bestEnc := "UTF-8"
        bestContent := content
        bestStats := stats
        for encName in ["CP936", "CP950"] {
            try {
                candContent := FileRead(dictPath, encName)
                candStats := CalcEncodingScore(candContent)
                if ((candStats.FFFDCount < bestStats.FFFDCount && candStats.Score >= bestStats.Score)
                    || (candStats.FFFDCount <= bestStats.FFFDCount && candStats.Score > bestStats.Score)) {
                    bestEnc := encName
                    bestContent := candContent
                    bestStats := candStats
                }
            }
        }
        if (bestEnc != "UTF-8") {
            content := bestContent
            AddDebugLog("字典檔自動轉碼讀取 (" . bestEnc . "): " . dictPath)
        }
    }


    content := LTrim(content, Chr(0xFEFF))
    for rawLine in StrSplit(content, "`n", "`r") {
        trimmed := Trim(rawLine)
        if (trimmed == "" || SubStr(trimmed, 1, 1) == ";") {
            continue
        }
        eqPos := InStr(trimmed, "=")
        if (eqPos <= 1) {
            continue
        }
        trad := Trim(SubStr(trimmed, 1, eqPos - 1))
        simp := Trim(SubStr(trimmed, eqPos + 1))
        if (trad != "" && simp != "" && trad !== simp) {
            if (StrLen(trad) == 1) {
                g_DictMap[trad] := simp
                if (StrLen(simp) != 1) {
                    g_DictIsStrictOneToOne := false
                }
            } else {
                g_MultiDictMap[trad] := simp
                g_DictIsStrictOneToOne := false
            }
        }
    }
    return true
}


LoadExternalDicts() {
    global g_DictMap, g_MultiDictMap, g_MultiDictList, g_DictIsStrictOneToOne, g_DictStats
    g_DictMap := Map()
    g_MultiDictMap := Map()
    g_MultiDictList := []
    g_DictIsStrictOneToOne := true
    loadedFiles := 0


    dictsDir := A_ScriptDir "\dicts"
    if (DirExist(dictsDir)) {
        fileNames := []
        Loop Files, dictsDir "\*.txt" {
            fileNames.Push(A_LoopFileName)
        }
        if (fileNames.Length > 0) {
            SortStringArray(fileNames)
            for fName in fileNames {
                if (ParseDictFile(dictsDir "\" fName)) {
                    loadedFiles++
                }
            }
        }
    }


    if (loadedFiles == 0) {
        singleDict := A_ScriptDir "\t2s_dict.txt"
        if (FileExist(singleDict)) {
            if (ParseDictFile(singleDict)) {
                loadedFiles := 1
            }
        }
    }


    if (g_MultiDictMap.Count > 0) {
        for k, v in g_MultiDictMap {
            g_MultiDictList.Push({ Trad: k, Simp: v })
        }
        mLen := g_MultiDictList.Length
        i := 2
        while (i <= mLen) {
            currItem := g_MultiDictList[i]
            j := i - 1
            while (j >= 1 && StrLen(g_MultiDictList[j].Trad) < StrLen(currItem.Trad)) {
                g_MultiDictList[j + 1] := g_MultiDictList[j]
                j--
            }
            g_MultiDictList[j + 1] := currItem
            i++
        }
    }


    totalEntries := g_DictMap.Count + g_MultiDictList.Length
    if (totalEntries == 0) {
        g_DictStats := { LoadedFiles: 0, EntryCount: 0, SourceDesc: "未載入字典（純原文比對）" }
    } else {
        g_DictStats := {
            LoadedFiles: loadedFiles,
            EntryCount: totalEntries,
            SourceDesc: "已載入字典 (" . loadedFiles . " 檔 / " . totalEntries . " 條)"
        }
    }
}


NormalizeWithDict(str, useTransSimp) {
    global g_DictMap, g_MultiDictList
    if (!useTransSimp || str == "" || (g_DictMap.Count == 0 && g_MultiDictList.Length == 0)) {
        return str
    }
    workStr := str
    if (g_MultiDictList.Length > 0) {
        for entry in g_MultiDictList {
            if (InStr(workStr, entry.Trad, true)) {
                workStr := StrReplace(workStr, entry.Trad, entry.Simp, true)
            }
        }
    }
    if (g_DictMap.Count == 0) {
        return workStr
    }
    out := ""
    Loop Parse workStr {
        ch := A_LoopField
        out .= g_DictMap.Has(ch) ? g_DictMap[ch] : ch
    }
    return out
}


BuildNormWithPosMap(cleanStr, useTransSimp) {
    global g_DictMap, g_MultiDictList, g_DictIsStrictOneToOne
    if (!useTransSimp || cleanStr == "" || (g_DictMap.Count == 0 && g_MultiDictList.Length == 0)) {
        return { Norm: cleanStr, NormToCleanMap: "" }
    }
    if (g_DictIsStrictOneToOne && g_MultiDictList.Length == 0) {
        return { Norm: NormalizeWithDict(cleanStr, true), NormToCleanMap: "" }
    }


    normStr := ""
    normToCleanMap := []
    pos := 1
    totalLen := StrLen(cleanStr)
    while (pos <= totalLen) {
        matchedMulti := false
        if (g_MultiDictList.Length > 0) {
            for entry in g_MultiDictList {
                tLen := StrLen(entry.Trad)
                if (pos + tLen - 1 <= totalLen && SubStr(cleanStr, pos, tLen) == entry.Trad) {
                    Loop Parse entry.Simp {
                        normStr .= A_LoopField
                        normToCleanMap.Push({ Start: pos, End: pos + tLen - 1 })
                    }
                    pos += tLen
                    matchedMulti := true
                    break
                }
            }
        }
        if (matchedMulti) {
            continue
        }
        ch := SubStr(cleanStr, pos, 1)
        mapped := g_DictMap.Has(ch) ? g_DictMap[ch] : ch
        Loop Parse mapped {
            normStr .= A_LoopField
            normToCleanMap.Push({ Start: pos, End: pos })
        }
        pos++
    }
    return { Norm: normStr, NormToCleanMap: normToCleanMap }
}


SliceCleanFromNormRange(cleanStr, normToCleanMap, normPos, normLen) {
    if (normLen <= 0) {
        return ""
    }
    if (!IsObject(normToCleanMap)) {
        return SubStr(cleanStr, normPos, normLen)
    }
    if (normPos < 1 || normPos > normToCleanMap.Length) {
        return ""
    }
    endNorm := Min(normToCleanMap.Length, normPos + normLen - 1)
    cStart := normToCleanMap[normPos].Start
    cEnd := normToCleanMap[endNorm].End
    if (cEnd < cStart) {
        return ""
    }
    return SubStr(cleanStr, cStart, cEnd - cStart + 1)
}


; ===================== 拖曳檔案與選檔功能 =====================
OnFileDropped(guiObj, guiCtrlObj, fileArray, x, y) {
    global TargetPathEdit, ComparePathEdit, DualFileMappingRadio1, SingleFileRadio1


    if (fileArray.Length == 0) {
        return
    }


    txtFiles := []
    for fPath in fileArray {
        SplitPath(fPath, , , &outExt)
        if (StrLower(outExt) == "txt") {
            txtFiles.Push(fPath)
        }
    }


    if (txtFiles.Length == 0) {
        ShowTooltip("請拖曳 .txt 文字檔案", 2000)
        return
    }


    if (txtFiles.Length == 1) {
        droppedFile := txtFiles[1]
        SplitPath(droppedFile, &fileName)
        if (SingleFileRadio1.Value == 1) {
            TargetPathEdit.Value := droppedFile
            ShowTooltip("已載入至目標檔案: " . fileName, 2000)
        } else {
            ComparePathEdit.Value := droppedFile
            ShowTooltip("已載入至比對檔案: " . fileName, 2000)
        }
    } else {
        file1 := txtFiles[1]
        file2 := txtFiles[2]
        SplitPath(file1, &name1)
        SplitPath(file2, &name2)
        if (DualFileMappingRadio1.Value == 1) {
            TargetPathEdit.Value := file1
            ComparePathEdit.Value := file2
            ShowTooltip("已載入: 目標=" . name1 . " | 比對=" . name2, 2500)
        } else {
            ComparePathEdit.Value := file1
            TargetPathEdit.Value := file2
            ShowTooltip("已載入: 目標=" . name2 . " | 比對=" . name1, 2500)
        }
    }
}


OnBrowseTargetFile(*) {
    global TargetPathEdit
    selectedFile := FileSelect(1, , "選擇目標文本檔案", "文字檔案 (*.txt)")
    if (selectedFile != "") {
        TargetPathEdit.Value := selectedFile
    }
}


OnBrowseCompareFile(*) {
    global ComparePathEdit
    selectedFile := FileSelect(1, , "選擇比對文本檔案", "文字檔案 (*.txt)")
    if (selectedFile != "") {
        ComparePathEdit.Value := selectedFile
    }
}


OnSwapFiles(*) {
    global TargetPathEdit, ComparePathEdit, TargetTextEdit, CompareTextEdit, g_IsComparing


    if (g_IsComparing) {
        ShowTooltip("比對執行中，請稍候...", 1200)
        return
    }


    tempPath := TargetPathEdit.Value
    TargetPathEdit.Value := ComparePathEdit.Value
    ComparePathEdit.Value := tempPath


    tempBody := TargetTextEdit.Value
    TargetTextEdit.Value := CompareTextEdit.Value
    CompareTextEdit.Value := tempBody


    ShowTooltip("已交換目標與比對源（路徑與文本）", 1500)
}


; ===================== Notepad++ 三級探測開啟 =====================
ResolveNotepadPlusPath() {
    global g_AppPaths


    cfgPath := Trim(g_AppPaths["NotepadPlusPath"])
    if (cfgPath != "" && FileExist(cfgPath)) {
        return cfgPath
    }


    try {
        procPath := WinGetProcessPath("ahk_exe notepad++.exe")
        if (procPath != "" && FileExist(procPath)) {
            return procPath
        }
    }


    candidates := [
        EnvGet("ProgramFiles") "\Notepad++\notepad++.exe",
        EnvGet("ProgramFiles(x86)") "\Notepad++\notepad++.exe",
        A_ProgramFiles "\Notepad++\notepad++.exe"
    ]
    for candPath in candidates {
        if (candPath != "" && FileExist(candPath)) {
            return candPath
        }
    }


    return A_WinDir "\System32\notepad.exe"
}


OpenFileWithEditor(targetFile) {
    editorPath := ResolveNotepadPlusPath()
    try {
        Run('"' . editorPath . '" "' . targetFile . '"')
    } catch as err {
        try {
            Run('"' . A_WinDir . '\System32\notepad.exe" "' . targetFile . '"')
        } catch {
            MsgBox("開啟檔案失敗: " . err.Message, "錯誤", "Icon!")
        }
    }
}


; ===================== 四級編碼自動偵測讀取 =====================
CalcEncodingScore(txt) {
    chineseCount := 0
    fffdCount := 0
    c1Count := 0
    sampleLen := Min(5000, StrLen(txt))
    Loop Parse SubStr(txt, 1, sampleLen) {
        code := Ord(A_LoopField)
        if (code >= 0x4E00 && code <= 0x9FFF) {
            chineseCount++
        } else if (code == 0xFFFD) {
            fffdCount++
        } else if (code >= 0x80 && code <= 0x9F) {
            c1Count++
        }
    }
    score := (chineseCount * 10) - (fffdCount * 100) - (c1Count * 50)
    return { Score: score, FFFDCount: fffdCount, C1Count: c1Count, ChineseCount: chineseCount }
}


ReadTextFromPathOrEdit(pathEdit, textEdit, &outEncoding) {
    filePath := Trim(pathEdit.Value)
    editContent := textEdit.Value
    outEncoding := "文本框"


    if (filePath == "") {
        return (Trim(editContent) == "") ? "" : editContent
    }


    if (!FileExist(filePath)) {
        if (Trim(editContent) == "") {
            SplitPath(filePath, &missingName)
            MsgBox("找不到檔案：" . missingName . "`n路徑：" . filePath . "`n請檢查路徑是否正確，或直接在下方文本框貼上內容。", "錯誤", "Icon!")
            return ""
        }
        return editContent
    }


    lastErr := ""


    ; 1. 檢查 BOM 前綴（顯式以 CP0 讀取且強制指標歸零）
    b0 := -1, b1 := -1, b2 := -1
    try {
        fObj := FileOpen(filePath, "r", "CP0")
        if (IsObject(fObj)) {
            fObj.Pos := 0
            if (fObj.Length >= 1) {
                b0 := fObj.ReadUChar()
            }
            if (fObj.Length >= 2) {
                b1 := fObj.ReadUChar()
            }
            if (fObj.Length >= 3) {
                b2 := fObj.ReadUChar()
            }
            fObj.Close()
        }
    } catch as err {
        lastErr := "BOM偵測: " . err.Message
    }


    if (b0 == 0xFE && b1 == 0xFF) {
        SplitPath(filePath, &beFileName)
        MsgBox("偵測到 UTF-16 BE 編碼，請轉換為 UTF-8 或 UTF-16 LE 後再讀。`n`n檔案：" . beFileName, "編碼不支援", "Icon!")
        return ""
    }


    try {
        if (b0 == 0xEF && b1 == 0xBB && b2 == 0xBF) {
            outEncoding := "UTF-8-BOM"
            return FileRead(filePath, "UTF-8")
        }
        if (b0 == 0xFF && b1 == 0xFE) {
            outEncoding := "UTF-16-LE"
            return FileRead(filePath, "UTF-16")
        }
    } catch as err {
        lastErr := (lastErr == "" ? "" : lastErr . " | ") . "BOM讀取: " . err.Message
    }


    ; 2. 無 BOM：UTF-8-RAW -> CP936 -> CP950 評分鏈（不清空已有 lastErr）
    candidates := []


    try {
        utf8Content := FileRead(filePath, "UTF-8-RAW")
        utf8Stats := CalcEncodingScore(utf8Content)
        if (utf8Stats.FFFDCount == 0 && utf8Stats.C1Count == 0) {
            outEncoding := "UTF-8"
            return utf8Content
        }
        candidates.Push({ Enc: "UTF-8", Text: utf8Content, Stats: utf8Stats })
    } catch as err {
        lastErr := (lastErr == "" ? "" : lastErr . " | ") . "UTF-8-RAW: " . err.Message
    }


    for encName in ["CP936", "CP950"] {
        try {
            candText := FileRead(filePath, encName)
            candStats := CalcEncodingScore(candText)
            candidates.Push({ Enc: encName, Text: candText, Stats: candStats })
        } catch as err {
            lastErr := (lastErr == "" ? "" : lastErr . " | ") . encName . ": " . err.Message
        }
    }


    if (candidates.Length > 0) {
        bestCand := candidates[1]
        for cand in candidates {
            if (cand.Stats.Score > bestCand.Stats.Score) {
                bestCand := cand
            }
        }


        if (bestCand.Stats.Score < 0 || bestCand.Stats.FFFDCount > 3 || bestCand.Stats.C1Count > 5) {
            SplitPath(filePath, &warnFileName)
            ans := MsgBox(
                "警告：檔案可能存在未知編碼或嚴重亂碼！`n`n"
                "檔案：" . warnFileName . "`n"
                "最佳嘗試編碼：" . bestCand.Enc . "`n"
                "建議將檔案轉換為 UTF-8 編碼後再試。`n`n"
                "是否仍使用此內容繼續？",
                "編碼警告",
                "YesNo Icon!"
            )
            if (ans == "No") {
                return ""
            }
        }


        outEncoding := bestCand.Enc
        return bestCand.Text
    }


    if (Trim(editContent) != "") {
        ShowTooltip("檔案讀取失敗，改用文本框內容", 2000)
        outEncoding := "文本框"
        return editContent
    }


    MsgBox("無法讀取檔案：" . filePath . "`n`n最後錯誤: " . lastErr . "`n`n建議：請直接複製檔案內容到下方文本框使用。", "讀取失敗", "Icon!")
    return ""
}


; ===================== 輔助與調試日誌函數 =====================
StrRepeat(str, count) {
    res := ""
    Loop count {
        res .= str
    }
    return res
}


StrJoin(arr, delimiter) {
    res := ""
    Loop arr.Length {
        res .= arr[A_Index]
        if (A_Index < arr.Length) {
            res .= delimiter
        }
    }
    return res
}


AddDebugLog(message) {
    global DebugCheckbox, g_DebugLog
    if (IsSet(DebugCheckbox) && IsObject(DebugCheckbox) && DebugCheckbox.Value) {
        g_DebugLog .= FormatTime(A_Now, "HH:mm:ss") . " | " . message . "`r`n"
    }
}


ClearDebugLog() {
    global g_DebugLog
    g_DebugLog := ""
}


ExportDebugLog(*) {
    global g_DebugLog
    if (Trim(g_DebugLog) == "") {
        MsgBox("沒有調試日誌可匯出！請先啟用調試模式並執行比對。", "提示", "Icon!")
        return
    }


    timeStamp := FormatTime(A_Now, "yyyyMMdd_HHmmss")
    defaultName := "調試日誌_" . timeStamp . ".txt"
    savePath := FileSelect("S16", defaultName, "儲存調試日誌", "文字檔案 (*.txt)")
    if (savePath == "") {
        return
    }
    if (StrLower(SubStr(savePath, -4)) != ".txt") {
        savePath .= ".txt"
    }


    tmpPath := savePath . ".tmp"
    try {
        if (FileExist(tmpPath)) {
            FileDelete(tmpPath)
        }
        FileAppend(g_DebugLog, tmpPath, "UTF-8-RAW")
        FileMove(tmpPath, savePath, 1)
        ShowTooltip("調試日誌已匯出至: " . savePath, 2500)
        ans := MsgBox("匯出成功！`n`n是否開啟檔案？", "匯出完成", "YesNo Icon?")
        if (ans == "Yes") {
            OpenFileWithEditor(savePath)
        }
    } catch as err {
        try {
            if (FileExist(tmpPath)) {
                FileDelete(tmpPath)
            }
        }
        MsgBox("匯出失敗: " . err.Message, "錯誤", "Icon!")
    }
}


; ===================== 文本清理與位置映射 =====================
IsWhitespaceChar(ch) {
    code := Ord(ch)
    if (code == 0x20 || code == 0x09 || code == 0x0D || code == 0x0A
        || code == 0x3000 || code == 0x00A0 || code == 0x202F || code == 0x205F
        || (code >= 0x2002 && code <= 0x200A) || code == 0x200B || code == 0xFEFF) {
        return true
    }
    return false
}


RemoveAllWhitespace(txt) {
    cleanStr := ""
    Loop Parse txt {
        if (!IsWhitespaceChar(A_LoopField)) {
            cleanStr .= A_LoopField
        }
    }
    return cleanStr
}


CleanWithPosMap(rawLine) {
    cleanStr := ""
    posMap := []
    Loop Parse rawLine {
        if (!IsWhitespaceChar(A_LoopField)) {
            cleanStr .= A_LoopField
            posMap.Push(A_Index)
        }
    }
    return { Clean: cleanStr, PosMap: posMap }
}


HasAtLeastOneChinese(txt) {
    Loop Parse txt {
        code := Ord(A_LoopField)
        if (code >= 0x4E00 && code <= 0x9FFF) {
            return true
        }
    }
    return false
}


; ===================== 屏蔽符號解析、偽還原過濾與安全正則 =====================
BuildMaskTokens(searchRaw, useVariants) {
    tokens := []
    seen := Map()


    if (InStr(searchRaw, ",") || InStr(searchRaw, "、")) {
        normalizedSep := StrReplace(searchRaw, "、", ",")
        for part in StrSplit(normalizedSep, ",") {
            tok := Trim(part)
            if (tok != "" && !seen.Has(tok)) {
                seen[tok] := true
                tokens.Push(tok)
            }
        }
    } else {
        tok := Trim(searchRaw)
        if (tok != "") {
            seen[tok] := true
            tokens.Push(tok)
        }
    }


    if (useVariants) {
        for vChar in ["□", "■", "×", "※"] {
            if (!seen.Has(vChar)) {
                seen[vChar] := true
                tokens.Push(vChar)
            }
        }
    }


    n := tokens.Length
    i := 2
    while (i <= n) {
        currTok := tokens[i]
        j := i - 1
        while (j >= 1 && StrLen(tokens[j]) < StrLen(currTok)) {
            tokens[j + 1] := tokens[j]
            j--
        }
        tokens[j + 1] := currTok
        i++
    }
    return tokens
}


ContainsMaskSymbol(txt, maskTokens) {
    if (RegExMatch(txt, "[*□■×※]")) {
        return true
    }
    for tok in maskTokens {
        if (InStr(txt, tok, true)) {
            return true
        }
    }
    return false
}


MatchMaskTokenAt(cleanStr, pos, maskTokens) {
    totalLen := StrLen(cleanStr)
    for tok in maskTokens {
        tLen := StrLen(tok)
        if (pos + tLen - 1 <= totalLen && SubStr(cleanStr, pos, tLen) == tok) {
            return tLen
        }
    }
    return 0
}


ExtractMaskBlocks(cleanStr, maskTokens) {
    blocks := []
    totalLen := StrLen(cleanStr)
    pos := 1
    while (pos <= totalLen) {
        mLen := MatchMaskTokenAt(cleanStr, pos, maskTokens)
        if (mLen == 0) {
            pos++
            continue
        }
        blockStart := pos
        pos += mLen
        while (pos <= totalLen) {
            nextLen := MatchMaskTokenAt(cleanStr, pos, maskTokens)
            if (nextLen == 0) {
                break
            }
            pos += nextLen
        }
        blockEnd := pos - 1
        blocks.Push({
            StartClean: blockStart,
            EndClean: blockEnd,
            MaskLen: blockEnd - blockStart + 1
        })
    }
    return blocks
}


RegExEscapeWithPunctuation(str) {
    doubleQuote := Chr(34)
    singleQuote := Chr(39)
    leftDoubleQuote := Chr(8220)
    rightDoubleQuote := Chr(8221)
    leftSingleQuote := Chr(8216)
    rightSingleQuote := Chr(8217)


    str := StrReplace(str, "\", "\\")
    str := StrReplace(str, "[", "\[")
    str := StrReplace(str, "]", "\]")
    str := StrReplace(str, ".", "\.")
    str := StrReplace(str, "*", "\*")
    str := StrReplace(str, "+", "\+")
    str := StrReplace(str, "?", "\?")
    str := StrReplace(str, "^", "\^")
    str := StrReplace(str, "$", "\$")
    str := StrReplace(str, "|", "\|")
    str := StrReplace(str, "(", "\(")
    str := StrReplace(str, ")", "\)")
    str := StrReplace(str, "{", "\{")
    str := StrReplace(str, "}", "\}")


    MARK_QUESTION := Chr(0xE000)
    MARK_EXCLAIM := Chr(0xE001)
    MARK_COMMA := Chr(0xE002)
    MARK_PERIOD := Chr(0xE003)
    MARK_COLON := Chr(0xE004)
    MARK_SEMICOLON := Chr(0xE005)
    MARK_DQUOTE := Chr(0xE006)
    MARK_SQUOTE := Chr(0xE007)
    MARK_LPAREN := Chr(0xE008)
    MARK_RPAREN := Chr(0xE009)
    MARK_BACKSLASH := Chr(0xE00A)


    str := StrReplace(str, "\\", MARK_BACKSLASH)


    str := StrReplace(str, "\?", MARK_QUESTION)
    str := StrReplace(str, "？", MARK_QUESTION)


    str := StrReplace(str, "!", MARK_EXCLAIM)
    str := StrReplace(str, "！", MARK_EXCLAIM)


    str := StrReplace(str, ",", MARK_COMMA)
    str := StrReplace(str, "，", MARK_COMMA)


    str := StrReplace(str, "\.", MARK_PERIOD)
    str := StrReplace(str, "。", MARK_PERIOD)


    str := StrReplace(str, ":", MARK_COLON)
    str := StrReplace(str, "：", MARK_COLON)


    str := StrReplace(str, ";", MARK_SEMICOLON)
    str := StrReplace(str, "；", MARK_SEMICOLON)


    str := StrReplace(str, doubleQuote, MARK_DQUOTE)
    str := StrReplace(str, "「", MARK_DQUOTE)
    str := StrReplace(str, "」", MARK_DQUOTE)
    str := StrReplace(str, leftDoubleQuote, MARK_DQUOTE)
    str := StrReplace(str, rightDoubleQuote, MARK_DQUOTE)


    str := StrReplace(str, singleQuote, MARK_SQUOTE)
    str := StrReplace(str, "『", MARK_SQUOTE)
    str := StrReplace(str, "』", MARK_SQUOTE)
    str := StrReplace(str, leftSingleQuote, MARK_SQUOTE)
    str := StrReplace(str, rightSingleQuote, MARK_SQUOTE)


    str := StrReplace(str, "\(", MARK_LPAREN)
    str := StrReplace(str, "（", MARK_LPAREN)
    str := StrReplace(str, "\)", MARK_RPAREN)
    str := StrReplace(str, "）", MARK_RPAREN)


    str := StrReplace(str, MARK_QUESTION, "[?？]")
    str := StrReplace(str, MARK_EXCLAIM, "[!！]")
    str := StrReplace(str, MARK_COMMA, "[,，]")
    str := StrReplace(str, MARK_PERIOD, "[.。]")
    str := StrReplace(str, MARK_COLON, "[:：]")
    str := StrReplace(str, MARK_SEMICOLON, "[;；]")
    str := StrReplace(str, MARK_DQUOTE, "[" . doubleQuote . "「」" . leftDoubleQuote . rightDoubleQuote . "]")
    str := StrReplace(str, MARK_SQUOTE, "[" . singleQuote . "『』" . leftSingleQuote . rightSingleQuote . "]")
    str := StrReplace(str, MARK_LPAREN, "[\(（]")
    str := StrReplace(str, MARK_RPAREN, "[\)）]")
    str := StrReplace(str, MARK_BACKSLASH, "\\")


    return str
}


; ===================== 核心兩段式比對引擎 =====================
BuildCompareIndex(compareLines, useTransSimp) {
    singleIndex := []
    crossWindows := []


    Loop compareLines.Length {
        lineIdx := A_Index
        rawLine := compareLines[lineIdx]
        cleanLine := RemoveAllWhitespace(rawLine)
        if (StrLen(cleanLine) < 2 || !HasAtLeastOneChinese(cleanLine)) {
            continue
        }
        normInfo := BuildNormWithPosMap(cleanLine, useTransSimp)
        singleIndex.Push({
            LineNum: lineIdx,
            RawLine: rawLine,
            CleanLine: cleanLine,
            NormLine: normInfo.Norm,
            NormToCleanMap: normInfo.NormToCleanMap
        })
    }


    idxCount := singleIndex.Length
    if (idxCount >= 2) {
        i := 1
        while (i <= idxCount - 1) {
            c1 := singleIndex[i]
            c2 := singleIndex[i + 1]
            cleanWin := c1.CleanLine . c2.CleanLine
            normWinInfo := BuildNormWithPosMap(cleanWin, useTransSimp)
            crossWindows.Push({
                StartLine: c1.LineNum,
                EndLine: c2.LineNum,
                SpanSize: 2,
                RawSpan: c1.RawLine . "`r`n" . c2.RawLine,
                CleanWindow: cleanWin,
                NormWindow: normWinInfo.Norm,
                NormToCleanMap: normWinInfo.NormToCleanMap
            })
            if (i <= idxCount - 2) {
                c3 := singleIndex[i + 2]
                cleanWin3 := cleanWin . c3.CleanLine
                normWinInfo3 := BuildNormWithPosMap(cleanWin3, useTransSimp)
                crossWindows.Push({
                    StartLine: c1.LineNum,
                    EndLine: c3.LineNum,
                    SpanSize: 3,
                    RawSpan: c1.RawLine . "`r`n" . c2.RawLine . "`r`n" . c3.RawLine,
                    CleanWindow: cleanWin3,
                    NormWindow: normWinInfo3.Norm,
                    NormToCleanMap: normWinInfo3.NormToCleanMap
                })
            }
            i++
        }
    }


    return { SingleIndex: singleIndex, CrossWindows: crossWindows }
}


SearchSingleBlock(beforeClean, afterClean, maskLen, ctxRange, useTransSimp, indexBundle) {
    beforeNorm := NormalizeWithDict(beforeClean, useTransSimp)
    afterNorm := NormalizeWithDict(afterClean, useTransSimp)


    beforePat := RegExEscapeWithPunctuation(beforeNorm)
    afterPat := RegExEscapeWithPunctuation(afterNorm)


    pattern := ""
    displayPattern := ""
    if (StrLen(beforeClean) > 0 && StrLen(afterClean) > 0) {
        maxCap := Max(30, maskLen + ctxRange + 15)
        pattern := beforePat . "(.{1," . maxCap . "}?)" . afterPat
        displayPattern := beforeClean . ".*?" . afterClean
    } else if (StrLen(beforeClean) > 0) {
        maxCap := Max(20, maskLen + 15)
        pattern := beforePat . "(.{1," . maxCap . "})"
        displayPattern := beforeClean . ".*"
    } else {
        maxCap := Max(20, maskLen + 15)
        pattern := "(.{1," . maxCap . "}?)" . afterPat
        displayPattern := ".*?" . afterClean
    }


    bestMatch := ""
    bestScore := 0
    bestLenDiff := 999999
    bestSpanSize := 99


    ; 第 1 段：單行優先檢索
    for cand in indexBundle.SingleIndex {
        try {
            if (!RegExMatch(cand.NormLine, pattern, &rxMatch)) {
                continue
            }
        } catch as rxErr {
            AddDebugLog("正則例外(單行): " . rxErr.Message . " | Pattern=" . pattern)
            continue
        }


        capPos := rxMatch.Pos(1)
        capLen := rxMatch.Len(1)
        replacedText := SliceCleanFromNormRange(cand.CleanLine, cand.NormToCleanMap, capPos, capLen)
        if (replacedText == "") {
            continue
        }


        score := 1
        if (StrLen(beforeNorm) > 0 && InStr(cand.NormLine, beforeNorm, true)) {
            score += StrLen(beforeNorm) * 2
        }
        if (StrLen(afterNorm) > 0 && InStr(cand.NormLine, afterNorm, true)) {
            score += StrLen(afterNorm) * 2
        }
        if (StrLen(beforeClean) > 0 && InStr(cand.CleanLine, beforeClean, true)) {
            score += 1
        }
        if (StrLen(afterClean) > 0 && InStr(cand.CleanLine, afterClean, true)) {
            score += 1
        }


        lenDiff := Abs(StrLen(replacedText) - maskLen)
        if (score > bestScore || (score == bestScore && lenDiff < bestLenDiff)) {
            mPos0 := rxMatch.Pos(0)
            mLen0 := rxMatch.Len(0)
            matchedBeforeClean := SliceCleanFromNormRange(cand.CleanLine, cand.NormToCleanMap, mPos0, capPos - mPos0)
            matchedAfterClean := SliceCleanFromNormRange(cand.CleanLine, cand.NormToCleanMap, capPos + capLen, (mPos0 + mLen0) - (capPos + capLen))


            bestScore := score
            bestLenDiff := lenDiff
            bestMatch := {
                IsCrossLine: false,
                LineLabel: "第 " . cand.LineNum . " 行",
                RawDisplay: cand.RawLine,
                ReplacedText: replacedText,
                MatchedBeforeClean: matchedBeforeClean,
                MatchedAfterClean: matchedAfterClean,
                DisplayPattern: displayPattern,
                Score: score
            }
        }
    }


    if (IsObject(bestMatch)) {
        return bestMatch
    }


    ; 第 2 段：跨行滑動視窗檢索（僅於單行 0 命中時啟用）
    for win in indexBundle.CrossWindows {
        try {
            if (!RegExMatch(win.NormWindow, pattern, &rxMatch)) {
                continue
            }
        } catch as rxErr {
            AddDebugLog("正則例外(跨行): " . rxErr.Message . " | Pattern=" . pattern)
            continue
        }


        capPos := rxMatch.Pos(1)
        capLen := rxMatch.Len(1)
        replacedText := SliceCleanFromNormRange(win.CleanWindow, win.NormToCleanMap, capPos, capLen)
        if (replacedText == "") {
            continue
        }


        score := 1
        if (StrLen(beforeNorm) > 0 && InStr(win.NormWindow, beforeNorm, true)) {
            score += StrLen(beforeNorm) * 2
        }
        if (StrLen(afterNorm) > 0 && InStr(win.NormWindow, afterNorm, true)) {
            score += StrLen(afterNorm) * 2
        }
        if (StrLen(beforeClean) > 0 && InStr(win.CleanWindow, beforeClean, true)) {
            score += 1
        }
        if (StrLen(afterClean) > 0 && InStr(win.CleanWindow, afterClean, true)) {
            score += 1
        }


        lenDiff := Abs(StrLen(replacedText) - maskLen)
        isBetter := false
        if (score > bestScore) {
            isBetter := true
        } else if (score == bestScore) {
            if (win.SpanSize < bestSpanSize || (win.SpanSize == bestSpanSize && lenDiff < bestLenDiff)) {
                isBetter := true
            }
        }


        if (isBetter) {
            mPos0 := rxMatch.Pos(0)
            mLen0 := rxMatch.Len(0)
            matchedBeforeClean := SliceCleanFromNormRange(win.CleanWindow, win.NormToCleanMap, mPos0, capPos - mPos0)
            matchedAfterClean := SliceCleanFromNormRange(win.CleanWindow, win.NormToCleanMap, capPos + capLen, (mPos0 + mLen0) - (capPos + capLen))


            bestScore := score
            bestLenDiff := lenDiff
            bestSpanSize := win.SpanSize
            bestMatch := {
                IsCrossLine: true,
                LineLabel: "[跨行匹配: 第 " . win.StartLine . "-" . win.EndLine . " 行]",
                RawDisplay: "[跨行匹配: 第 " . win.StartLine . "-" . win.EndLine . " 行] " . StrReplace(StrReplace(win.RawSpan, "`r", ""), "`n", " "),
                ReplacedText: replacedText,
                MatchedBeforeClean: matchedBeforeClean,
                MatchedAfterClean: matchedAfterClean,
                DisplayPattern: displayPattern,
                Score: score
            }
        }
    }


    if (IsObject(bestMatch)) {
        return bestMatch
    }


    return {
        IsCrossLine: false,
        LineLabel: "",
        RawDisplay: "(未找到匹配行)",
        ReplacedText: "",
        MatchedBeforeClean: "",
        MatchedAfterClean: "",
        DisplayPattern: displayPattern,
        Score: 0
    }
}


CompareTexts(targetText, compareText, searchRaw, ctxRange, useTransSimp, useVariants) {
    global MainGui, StatusText, ProgressBar, g_LastCompareStats, g_DictStats, g_IsClosing


    maskTokens := BuildMaskTokens(searchRaw, useVariants)
    AddDebugLog("========== 開始比對 v2.0.1 ==========")
    AddDebugLog("搜尋 Token: [" . StrJoin(maskTokens, ", ") . "]")
    AddDebugLog("前後字元數: " . ctxRange . " | 繁簡互通: " . (useTransSimp ? "開" : "關") . " | 變體符: " . (useVariants ? "開" : "關"))


    targetLines := StrSplit(targetText, "`n", "`r")
    compareLines := StrSplit(compareText, "`n", "`r")
    AddDebugLog("目標總行數: " . targetLines.Length . " | 比對總行數: " . compareLines.Length)


    if (!g_IsClosing && IsSet(MainGui) && IsObject(MainGui)) {
        StatusText.Text := "正在建立比對索引..."
        ProgressBar.Value := 5
    }
    indexBundle := BuildCompareIndex(compareLines, useTransSimp)
    AddDebugLog("有效單行索引數: " . indexBundle.SingleIndex.Length . " | 跨行視窗數: " . indexBundle.CrossWindows.Length)


    results := []
    totalLines := targetLines.Length
    matchedMaskLines := 0
    updateInterval := Max(10, totalLines // 90)


    Loop totalLines {
        lineNum := A_Index
        targetLine := targetLines[lineNum]


        if (Mod(lineNum, updateInterval) == 0 || lineNum == totalLines) {
            if (g_IsClosing || !IsSet(MainGui) || !IsObject(MainGui)) {
                return results
            }
            prog := 10 + Round((lineNum / totalLines) * 85)
            ProgressBar.Value := prog
            StatusText.Text := "比對進度: " . prog . "% (第 " . lineNum . " / " . totalLines . " 行)"
            Sleep(-1)
            if (g_IsClosing || !IsSet(MainGui) || !IsObject(MainGui)) {
                return results
            }
        }


        cleanBundle := CleanWithPosMap(targetLine)
        cleanTarget := cleanBundle.Clean
        posMap := cleanBundle.PosMap
        if (cleanTarget == "") {
            continue
        }


        blocks := ExtractMaskBlocks(cleanTarget, maskTokens)
        if (blocks.Length == 0) {
            continue
        }


        matchedMaskLines++
        AddDebugLog("--- 第 " . lineNum . " 行 (共 " . blocks.Length . " 個屏蔽區塊) ---")


        lineDiffs := []
        lineNotes := []
        compareDisplays := []
        compareSeen := Map()
        searchPatterns := []
        hasAnyMatch := false
        uniqueLinePairs := Map()


        blkCount := blocks.Length
        for idx, blk in blocks {
            leftBound := (idx > 1) ? (blocks[idx - 1].EndClean + 1) : 1
            rightBound := (idx < blkCount) ? (blocks[idx + 1].StartClean - 1) : StrLen(cleanTarget)


            beforeStartClean := Max(leftBound, blk.StartClean - ctxRange)
            beforeEndClean := blk.StartClean - 1
            beforeLen := Max(0, beforeEndClean - beforeStartClean + 1)
            beforeClean := (beforeLen > 0) ? SubStr(cleanTarget, beforeStartClean, beforeLen) : ""


            afterStartClean := blk.EndClean + 1
            afterEndClean := Min(rightBound, blk.EndClean + ctxRange)
            afterLen := Max(0, afterEndClean - afterStartClean + 1)
            afterClean := (afterLen > 0) ? SubStr(cleanTarget, afterStartClean, afterLen) : ""


            if (StrLen(beforeClean) + StrLen(afterClean) < 2) {
                AddDebugLog("區塊 #" . idx . " 前後文過短，無法定位")
                lineNotes.Push("區塊 #" . idx . ": (前後文過短，無法定位)")
                continue
            }


            hit := SearchSingleBlock(beforeClean, afterClean, blk.MaskLen, ctxRange, useTransSimp, indexBundle)
            if (hit.DisplayPattern != "") {
                searchPatterns.Push(hit.DisplayPattern)
            }


            if (hit.Score == 0) {
                AddDebugLog("區塊 #" . idx . " 未找到匹配行 | 條件: " . hit.DisplayPattern)
                lineNotes.Push("區塊 #" . idx . ": (未找到匹配行)")
                continue
            }


            hasAnyMatch := true
            if (!compareSeen.Has(hit.RawDisplay)) {
                compareSeen[hit.RawDisplay] := true
                compareDisplays.Push(hit.RawDisplay)
            }


            if (ContainsMaskSymbol(hit.ReplacedText, maskTokens)) {
                AddDebugLog("區塊 #" . idx . " 觸發偽還原過濾: [" . hit.ReplacedText . "]")
                lineNotes.Push("⚠️ [比對源仍為屏蔽符] (" . hit.ReplacedText . ")")
                continue
            }


            origMaskStart := posMap[blk.StartClean]
            origMaskEnd := posMap[blk.EndClean]
            origMask := SubStr(targetLine, origMaskStart, origMaskEnd - origMaskStart + 1)


            if (beforeLen > 0) {
                origBeforeStart := posMap[beforeStartClean]
                origBefore := SubStr(targetLine, origBeforeStart, origMaskStart - origBeforeStart)
            } else {
                origBefore := ""
            }


            if (afterLen > 0) {
                origAfterEnd := posMap[afterEndClean]
                origAfter := SubStr(targetLine, origMaskEnd + 1, origAfterEnd - origMaskEnd)
            } else {
                origAfter := ""
            }


            targetContext := origBefore . origMask . origAfter
            compareContext := origBefore . hit.ReplacedText . origAfter


            if (targetContext == compareContext) {
                continue
            }


            hasSimpTradDiff := false
            if (useTransSimp) {
                bNorm := NormalizeWithDict(beforeClean, true)
                aNorm := NormalizeWithDict(afterClean, true)
                rNorm := NormalizeWithDict(hit.ReplacedText, true)
                mbNorm := NormalizeWithDict(hit.MatchedBeforeClean, true)
                maNorm := NormalizeWithDict(hit.MatchedAfterClean, true)
                if ((bNorm !== beforeClean && hit.MatchedBeforeClean !== beforeClean)
                    || (aNorm !== afterClean && hit.MatchedAfterClean !== afterClean)
                    || (mbNorm !== hit.MatchedBeforeClean && hit.MatchedBeforeClean !== beforeClean)
                    || (maNorm !== hit.MatchedAfterClean && hit.MatchedAfterClean !== afterClean)
                    || (rNorm !== hit.ReplacedText)) {
                    hasSimpTradDiff := true
                }
            }


            uniqueKey := targetContext . "|" . compareContext
            if (!uniqueLinePairs.Has(uniqueKey)) {
                uniqueLinePairs[uniqueKey] := true
                lineDiffs.Push({
                    TargetContext: targetContext,
                    CompareContext: compareContext,
                    ReplacedText: hit.ReplacedText,
                    HasSimpTradDiff: hasSimpTradDiff
                })
                if (hasSimpTradDiff) {
                    lineNotes.Push("ℹ️ [含繁簡差異] (" . hit.ReplacedText . ")")
                }
            }
        }


        compareLineStr := (compareDisplays.Length > 0) ? StrJoin(compareDisplays, " | ") : "(未找到匹配行)"
        results.Push({
            TargetLineNum: lineNum,
            TargetLine: targetLine,
            CompareLine: compareLineStr,
            SearchPattern: StrJoin(searchPatterns, " || "),
            HasMatch: hasAnyMatch,
            Differences: lineDiffs,
            Notes: lineNotes
        })
    }


    g_LastCompareStats["TotalLines"] := totalLines
    g_LastCompareStats["MatchedLines"] := matchedMaskLines
    g_LastCompareStats["ResultCount"] := results.Length


    if (!g_IsClosing && IsSet(MainGui) && IsObject(MainGui)) {
        ProgressBar.Value := 100
        StatusText.Text := "比對完成！包含屏蔽字行數: " . matchedMaskLines . " | " . g_DictStats.SourceDesc
    }
    AddDebugLog("========== 比對完成 ==========")


    return results
}


; ===================== 報表生成與純淨規則彙整 =====================
GenerateDetailReport(results) {
    global g_LastCompareStats, g_DictStats


    report := "=== 詳細比對報表 ===`r`n"
    report .= "處理時間: " . FormatTime(A_Now, "yyyy-MM-dd HH:mm:ss") . "`r`n"
    if (g_LastCompareStats.Has("TargetEnc") && g_LastCompareStats.Has("CompareEnc")) {
        report .= "檔案編碼: [目標:" . g_LastCompareStats["TargetEnc"] . " | 比對:" . g_LastCompareStats["CompareEnc"] . "]`r`n"
    }
    report .= "字典狀態: " . g_DictStats.SourceDesc . "`r`n"
    if (g_LastCompareStats.Has("TotalLines")) {
        report .= "總行數: " . g_LastCompareStats["TotalLines"] . " | 包含屏蔽字: " . g_LastCompareStats["MatchedLines"] . "`r`n"
    }
    report .= "`r`n"


    if (results.Length == 0) {
        report .= "未找到任何包含屏蔽符的項目。`r`n"
        return report
    }


    counter := 1
    totalDifferences := 0


    for res in results {
        report .= "[" . counter . "] 第 " . res.TargetLineNum . " 行`r`n"
        report .= "目標文本: " . res.TargetLine . "`r`n"
        report .= "比對文本: " . res.CompareLine . "`r`n"


        if (res.SearchPattern != "") {
            report .= "搜尋條件: " . res.SearchPattern . "`r`n"
        }


        if (res.Notes.Length > 0) {
            for noteItem in res.Notes {
                report .= "備註: " . noteItem . "`r`n"
            }
        }


        if (!res.HasMatch) {
            report .= "狀態: 未找到匹配行`r`n"
        } else if (res.Differences.Length == 0) {
            report .= "狀態: 找到匹配但無有效還原差異`r`n"
        } else {
            diffTexts := []
            for diff in res.Differences {
                diffTexts.Push(diff.ReplacedText)
                totalDifferences++
            }
            report .= "發現差異: " . StrJoin(diffTexts, "、") . "`r`n"
            for diff in res.Differences {
                suffix := diff.HasSimpTradDiff ? "  ℹ️ [含繁簡差異]" : ""
                report .= "  替換: " . diff.TargetContext . " <> " . diff.CompareContext . suffix . "`r`n"
            }
        }


        report .= StrRepeat("-", 60) . "`r`n"
        counter++
    }


    report .= "`r`n總計: 找到 " . results.Length . " 個包含目標字串的行，其中 " . totalDifferences . " 處有效還原差異"
    return report
}


GenerateReplaceReport(results) {
    global g_LastCleanRules
    g_LastCleanRules := []


    report := "=== 替換報表 ===`r`n"
    report .= "生成時間: " . FormatTime(A_Now, "yyyy-MM-dd HH:mm:ss") . "`r`n`r`n"


    if (results.Length == 0) {
        report .= "未找到任何需要替換的項目。`r`n"
        return report
    }


    uniqueReplacements := Map()
    for res in results {
        if (!res.HasMatch || res.Differences.Length == 0) {
            continue
        }
        for diff in res.Differences {
            if (diff.ReplacedText != "" && Trim(diff.ReplacedText) != "") {
                replaceStr := diff.TargetContext . " <> " . diff.CompareContext
                if (!uniqueReplacements.Has(replaceStr)) {
                    uniqueReplacements[replaceStr] := true
                    g_LastCleanRules.Push(replaceStr)
                }
            }
        }
    }


    if (g_LastCleanRules.Length == 0) {
        report .= "未找到任何需要替換的項目。`r`n"
    } else {
        for ruleStr in g_LastCleanRules {
            report .= ruleStr . "`r`n"
        }
        report .= "`r`n總計: " . g_LastCleanRules.Length . " 處需要替換（已去重）"
    }


    return report
}


; ===================== 匯出與純淨規則複製 =====================
CopyCleanRules(isAuto := false) {
    global g_LastCleanRules
    if (g_LastCleanRules.Length == 0) {
        if (!isAuto) {
            MsgBox("目前沒有可複製的純淨 <> 規則！請先執行比對。", "提示", "Icon!")
        }
        return
    }
    cleanText := StrJoin(g_LastCleanRules, "`r`n")
    A_Clipboard := cleanText
    ShowTooltip("✓ 已複製 " . g_LastCleanRules.Length . " 條純淨 <> 規則", 2000)
}


ExportResults(*) {
    global ResultDetailEdit, ResultReplaceEdit


    detailContent := Trim(ResultDetailEdit.Value)
    replaceContent := Trim(ResultReplaceEdit.Value)


    if (detailContent == "" && replaceContent == "") {
        MsgBox("沒有可匯出的結果！請先執行比對。", "提示", "Icon!")
        return
    }


    timeStamp := FormatTime(A_Now, "yyyyMMdd_HHmmss")
    defaultName := "比對結果_" . timeStamp . ".txt"
    savePath := FileSelect("S16", defaultName, "儲存比對結果", "文字檔案 (*.txt)")
    if (savePath == "") {
        return
    }
    if (StrLower(SubStr(savePath, -4)) != ".txt") {
        savePath .= ".txt"
    }


    outputContent := ""
    outputContent .= "═══════════════════════════════════════════════════════════`r`n"
    outputContent .= "文本比對結果報表`r`n"
    outputContent .= "生成時間: " . FormatTime(A_Now, "yyyy-MM-dd HH:mm:ss") . "`r`n"
    outputContent .= "═══════════════════════════════════════════════════════════`r`n`r`n"
    if (detailContent != "") {
        outputContent .= detailContent . "`r`n`r`n"
    }
    outputContent .= "═══════════════════════════════════════════════════════════`r`n`r`n"
    if (replaceContent != "") {
        outputContent .= replaceContent . "`r`n"
    }


    tmpPath := savePath . ".tmp"
    try {
        if (FileExist(tmpPath)) {
            FileDelete(tmpPath)
        }
        FileAppend(outputContent, tmpPath, "UTF-8-RAW")
        FileMove(tmpPath, savePath, 1)
        ShowTooltip("結果已匯出至: " . savePath, 2500)
        ans := MsgBox("匯出成功！`n`n是否開啟檔案？", "匯出完成", "YesNo Icon?")
        if (ans == "Yes") {
            OpenFileWithEditor(savePath)
        }
    } catch as err {
        try {
            if (FileExist(tmpPath)) {
                FileDelete(tmpPath)
            }
        }
        MsgBox("匯出失敗: " . err.Message, "錯誤", "Icon!")
    }
}


; ===================== GUI 事件處理 =====================
GetClampedContextRange() {
    global ContextRangeEdit
    val := ClampInt(ContextRangeEdit.Value, 2, 50, 10)
    if (String(ContextRangeEdit.Value) != String(val)) {
        ContextRangeEdit.Value := String(val)
    }
    return val
}


OnContextRangeBlur(guiCtrl, *) {
    GetClampedContextRange()
}


StartComparison(*) {
    global MainGui, g_IsComparing, g_IsClosing, StartBtn, SearchStringEdit, TargetPathEdit, ComparePathEdit
    global TargetTextEdit, CompareTextEdit, TransSimpCheckbox, VariantMasksCheckbox, AutoCopyCleanCheckbox
    global ResultDetailEdit, ResultReplaceEdit, ProgressBar, StatusText
    global g_LastCompareStats, g_LastCleanRules, g_DictStats


    if (g_IsClosing) {
        return
    }
    if (g_IsComparing) {
        ShowTooltip("正在執行比對中，請稍候...", 1200)
        return
    }


    g_IsComparing := true
    StartBtn.Enabled := false


    try {
        ClearDebugLog()
        SaveConfig()


        snapSearchRaw := Trim(SearchStringEdit.Value)
        if (snapSearchRaw == "") {
            MsgBox("請輸入搜尋字串！", "錯誤", "Icon!")
            return
        }
        snapContextRange := GetClampedContextRange()
        snapUseTransSimp := TransSimpCheckbox.Value ? true : false
        snapUseVariants := VariantMasksCheckbox.Value ? true : false
        snapAutoCopyClean := AutoCopyCleanCheckbox.Value ? true : false


        targetEnc := ""
        compareEnc := ""
        snapTargetText := ReadTextFromPathOrEdit(TargetPathEdit, TargetTextEdit, &targetEnc)
        if (snapTargetText == "") {
            MsgBox("請輸入或選擇目標文本！", "錯誤", "Icon!")
            return
        }
        snapCompareText := ReadTextFromPathOrEdit(ComparePathEdit, CompareTextEdit, &compareEnc)
        if (snapCompareText == "") {
            MsgBox("請輸入或選擇比對文本！", "錯誤", "Icon!")
            return
        }


        if (g_IsClosing || !IsSet(MainGui) || !IsObject(MainGui)) {
            return
        }


        ResultDetailEdit.Value := ""
        ResultReplaceEdit.Value := ""
        g_LastCompareStats := Map()
        g_LastCompareStats["TargetEnc"] := targetEnc
        g_LastCompareStats["CompareEnc"] := compareEnc
        g_LastCleanRules := []
        ProgressBar.Value := 0


        startTick := A_TickCount
        compareResults := CompareTexts(snapTargetText, snapCompareText, snapSearchRaw, snapContextRange, snapUseTransSimp, snapUseVariants)


        if (g_IsClosing || !IsSet(MainGui) || !IsObject(MainGui)) {
            return
        }


        elapsedSec := (A_TickCount - startTick) / 1000
        g_LastCompareStats["ElapsedTime"] := elapsedSec


        detailReport := GenerateDetailReport(compareResults)
        replaceReport := GenerateReplaceReport(compareResults)


        if (g_IsClosing || !IsSet(MainGui) || !IsObject(MainGui)) {
            return
        }


        ResultDetailEdit.Value := detailReport
        ResultReplaceEdit.Value := replaceReport
        StatusText.Text := "比對完成 (" . Round(elapsedSec, 2) . "秒) | [目標:" . targetEnc . " | 比對:" . compareEnc . "] | " . g_DictStats.SourceDesc


        if (snapAutoCopyClean) {
            CopyCleanRules(true)
        } else {
            ShowTooltip("比對完成！耗時 " . Round(elapsedSec, 2) . " 秒", 2000)
        }
    } finally {
        g_IsComparing := false
        if (!g_IsClosing && IsSet(StartBtn) && IsObject(StartBtn)) {
            try {
                StartBtn.Enabled := true
            }
        }
    }
}


ClearAll(*) {
    global TargetPathEdit, ComparePathEdit, TargetTextEdit, CompareTextEdit
    global ResultDetailEdit, ResultReplaceEdit, StatusText, ProgressBar
    global g_LastCompareStats, g_LastCleanRules, g_DictStats, g_IsComparing


    if (g_IsComparing) {
        ShowTooltip("比對執行中，請稍候...", 1200)
        return
    }


    TargetPathEdit.Value := ""
    ComparePathEdit.Value := ""
    TargetTextEdit.Value := ""
    CompareTextEdit.Value := ""
    ResultDetailEdit.Value := ""
    ResultReplaceEdit.Value := ""
    ProgressBar.Value := 0
    g_LastCompareStats := Map()
    g_LastCleanRules := []
    ClearDebugLog()
    StatusText.Text := "就緒 | " . g_DictStats.SourceDesc . " | 提示：可直接拖曳 .txt 檔案到本視窗"
}


; ===================== 熱鍵設定 =====================
#HotIf (IsSet(MainGui) && IsObject(MainGui) && WinActive(MainGui.Hwnd))
^Enter::
{
    StartComparison()
}
^l::
{
    ClearAll()
}
^e::
{
    ExportResults()
}
^s::
{
    OnSwapFiles()
}
^d::
{
    ExportDebugLog()
}
#HotIf


; ===================== GUI 建立與動態縮放 =====================
OnGuiResize(thisGui, minMax, width, height) {
    global TopGroupBox, TargetPathEdit, BrowseTargetBtn, ComparePathEdit, BrowseCompareBtn, SwapBtn
    global ProgressBar, StatusText
    global TargetGroupBox, TargetTextEdit, CompareGroupBox, CompareTextEdit
    global DetailGroupBox, ResultDetailEdit, ReplaceGroupBox, ResultReplaceEdit
    global g_IsClosing


    if (minMax == -1 || g_IsClosing) {
        return
    }


    TopGroupBox.Move(10, 10, width - 20, 195)
    TargetPathEdit.Move(105, 31, width - 295)
    BrowseTargetBtn.Move(width - 180, 30)
    ComparePathEdit.Move(105, 60, width - 295)
    BrowseCompareBtn.Move(width - 180, 59)
    SwapBtn.Move(width - 95, 30)


    ProgressBar.Move(490, 216, Max(100, width - 500))
    StatusText.Move(10, 244, width - 20)


    topBottom := 270
    availH := Max(240, height - topBottom - 10)
    rowH := Floor((availH - 10) / 2)
    halfW := Floor((width - 30) / 2)
    rightX := 20 + halfW
    row2Y := topBottom + rowH + 10


    TargetGroupBox.Move(10, topBottom, halfW, rowH)
    TargetTextEdit.Move(20, topBottom + 22, halfW - 20, rowH - 32)


    CompareGroupBox.Move(rightX, topBottom, halfW, rowH)
    CompareTextEdit.Move(rightX + 10, topBottom + 22, halfW - 20, rowH - 32)


    DetailGroupBox.Move(10, row2Y, halfW, rowH)
    ResultDetailEdit.Move(20, row2Y + 22, halfW - 20, rowH - 32)


    ReplaceGroupBox.Move(rightX, row2Y, halfW, rowH)
    ResultReplaceEdit.Move(rightX + 10, row2Y + 22, halfW - 20, rowH - 32)
}


OnGuiClose(*) {
    global MainGui, g_IsClosing
    if (g_IsClosing) {
        return
    }
    g_IsClosing := true
    OnMessage(0x202, Handle_WM_LBUTTONUP, 0)
    CancelAllTooltips()
    SaveConfig()
    ReleaseCustomIcon()
    if (IsSet(MainGui) && IsObject(MainGui)) {
        guiToDestroy := MainGui
        MainGui := ""
        guiToDestroy.Destroy()
    }
    ExitApp()
}


CreateMainGUI() {
    global MainGui, TopGroupBox, TargetPathEdit, BrowseTargetBtn
    global ComparePathEdit, BrowseCompareBtn, SwapBtn
    global SearchStringEdit, ContextRangeEdit
    global TransSimpCheckbox, VariantMasksCheckbox
    global DualFileMappingRadio1, DualFileMappingRadio2
    global SingleFileRadio1, SingleFileRadio2
    global ClickCopyCheckbox, AutoCopyCleanCheckbox
    global DebugCheckbox, DebugExportBtn
    global StartBtn, ClearBtn, ExportBtn, CopyCleanBtn, ProgressBar, StatusText
    global TargetGroupBox, TargetTextEdit, CompareGroupBox, CompareTextEdit
    global DetailGroupBox, ResultDetailEdit, ReplaceGroupBox, ResultReplaceEdit
    global g_DictStats


    cfg := LoadConfig()


    MainGui := Gui("+Resize +MinSize1050x750", "文本比對與屏蔽字還原工具 2.0.1")
    MainGui.SetFont("s10", "Microsoft YaHei UI")
    MainGui.OnEvent("DropFiles", OnFileDropped)
    MainGui.OnEvent("Size", OnGuiResize)
    MainGui.OnEvent("Close", OnGuiClose)


    TopGroupBox := MainGui.Add("GroupBox", "x10 y10 w1030 h195", "比對設定與拖曳選項")


    MainGui.Add("Text", "x20 y34 w80 h20", "目標路徑：")
    TargetPathEdit := MainGui.Add("Edit", "x105 y31 w755 h24")
    BrowseTargetBtn := MainGui.Add("Button", "x870 y30 w75 h25", "瀏覽")
    BrowseTargetBtn.OnEvent("Click", OnBrowseTargetFile)


    MainGui.Add("Text", "x20 y63 w80 h20", "比對路徑：")
    ComparePathEdit := MainGui.Add("Edit", "x105 y60 w755 h24")
    BrowseCompareBtn := MainGui.Add("Button", "x870 y59 w75 h25", "瀏覽")
    BrowseCompareBtn.OnEvent("Click", OnBrowseCompareFile)


    SwapBtn := MainGui.Add("Button", "x955 y30 w75 h54", "交換↕")
    SwapBtn.OnEvent("Click", OnSwapFiles)


    MainGui.Add("Text", "x20 y94 w80 h20", "搜尋字串：")
    SearchStringEdit := MainGui.Add("Edit", "x105 y91 w110 h24", cfg["General.SearchString"])


    MainGui.Add("Text", "x230 y94 w95 h20", "前後字元數：")
    ContextRangeEdit := MainGui.Add("Edit", "x325 y91 w55 h24 Number", String(cfg["General.ContextRange"]))
    ContextRangeEdit.OnEvent("LoseFocus", OnContextRangeBlur)


    TransSimpCheckbox := MainGui.Add("Checkbox", "x400 y93 w130 h22", "繁簡互通比對")
    TransSimpCheckbox.Value := cfg["Options.TransSimpMatch"]
    TransSimpCheckbox.OnEvent("Click", OnOptionToggle)


    VariantMasksCheckbox := MainGui.Add("Checkbox", "x540 y93 w220 h22", "偵測變體屏蔽符(□■×※)")
    VariantMasksCheckbox.Value := cfg["Options.VariantMasks"]
    VariantMasksCheckbox.OnEvent("Click", OnOptionToggle)


    MainGui.Add("GroupBox", "x20 y124 w365 h70", "【拖曳設定】")
    MainGui.Add("Text", "x30 y144 w180 h18", "雙檔拖曳時的對應方式:")
    DualFileMappingRadio1 := MainGui.Add("Radio", "x30 y166 w170 h18 Group", "第1個→目標，第2個→比對")
    DualFileMappingRadio2 := MainGui.Add("Radio", "x205 y166 w175 h18", "第1個→比對，第2個→目標")
    if (cfg["General.DualDropMode"] == 2) {
        DualFileMappingRadio2.Value := 1
    } else {
        DualFileMappingRadio1.Value := 1
    }


    MainGui.Add("GroupBox", "x395 y124 w165 h70", "【單檔拖曳】")
    MainGui.Add("Text", "x405 y144 w145 h18", "單個檔案優先填入位置:")
    SingleFileRadio1 := MainGui.Add("Radio", "x405 y166 w70 h18 Group", "目標")
    SingleFileRadio2 := MainGui.Add("Radio", "x480 y166 w70 h18", "比對")
    if (cfg["General.SingleDropTarget"] == 2) {
        SingleFileRadio2.Value := 1
    } else {
        SingleFileRadio1.Value := 1
    }


    MainGui.Add("GroupBox", "x570 y124 w225 h70", "【複製與輸出】")
    ClickCopyCheckbox := MainGui.Add("Checkbox", "x580 y144 w160 h20", "點擊複製結果")
    ClickCopyCheckbox.Value := cfg["Options.ClickCopy"]
    ClickCopyCheckbox.OnEvent("Click", OnClickCopyToggle)


    AutoCopyCleanCheckbox := MainGui.Add("Checkbox", "x580 y168 w205 h20", "完成後自動複製純淨規則")
    AutoCopyCleanCheckbox.Value := cfg["Options.AutoCopyClean"]
    AutoCopyCleanCheckbox.OnEvent("Click", OnAutoCopyToggle)


    MainGui.Add("GroupBox", "x805 y124 w225 h70", "【進階設定】")
    DebugCheckbox := MainGui.Add("Checkbox", "x815 y144 w100 h20", "調試模式")
    DebugCheckbox.Value := cfg["Options.DebugMode"]
    DebugCheckbox.OnEvent("Click", OnDebugToggle)


    DebugExportBtn := MainGui.Add("Button", "x815 y167 w200 h23", "匯出調試日誌 (Ctrl+D)")
    DebugExportBtn.OnEvent("Click", ExportDebugLog)


    LoadExternalDicts()


    StartBtn := MainGui.Add("Button", "x10 y213 w95 h26", "開始比對")
    StartBtn.OnEvent("Click", StartComparison)


    ClearBtn := MainGui.Add("Button", "x115 y213 w95 h26", "清空所有")
    ClearBtn.OnEvent("Click", ClearAll)


    ExportBtn := MainGui.Add("Button", "x220 y213 w95 h26", "匯出結果")
    ExportBtn.OnEvent("Click", ExportResults)


    CopyCleanBtn := MainGui.Add("Button", "x325 y213 w155 h26", "複製純淨 <> 規則")
    CopyCleanBtn.OnEvent("Click", (*) => CopyCleanRules(false))


    ProgressBar := MainGui.Add("Progress", "x490 y216 w550 h20")
    StatusText := MainGui.Add("Text", "x10 y244 w1030 h20", "就緒 | " . g_DictStats.SourceDesc . " | 提示：可拖曳 .txt 檔案 | 快捷鍵：Ctrl+Enter 開始，Ctrl+L 清空，Ctrl+E 匯出，Ctrl+S 交換，Ctrl+D 調試")


    TargetGroupBox := MainGui.Add("GroupBox", "x10 y270 w510 h245", "目標文本（含屏蔽字母板）")
    TargetTextEdit := MainGui.Add("Edit", "x20 y292 w490 h213 VScroll Multi")


    CompareGroupBox := MainGui.Add("GroupBox", "x530 y270 w510 h245", "比對文本（完整參照源）")
    CompareTextEdit := MainGui.Add("Edit", "x540 y292 w490 h213 VScroll Multi")


    DetailGroupBox := MainGui.Add("GroupBox", "x10 y525 w510 h245", "詳細報表（點擊可複製）")
    ResultDetailEdit := MainGui.Add("Edit", "x20 y547 w490 h213 VScroll Multi ReadOnly")
    RegisterClickableEdit(ResultDetailEdit)


    ReplaceGroupBox := MainGui.Add("GroupBox", "x530 y525 w510 h245", "替換報表（點擊可複製）")
    ResultReplaceEdit := MainGui.Add("Edit", "x540 y547 w490 h213 VScroll Multi ReadOnly")
    RegisterClickableEdit(ResultReplaceEdit)


    LoadCustomIcon()
    MainGui.Show("w1050 h780")
}


; ===================== 腳本啟動 =====================
CreateMainGUI()