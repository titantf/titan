; Tauri NSIS installer hooks for Titan Launcher (bundle.windows.nsis.installerHooks
; in tauri.conf.json).
;
; Installer art: scripts/installer-art/render.mjs draws it from SVG, and the .svg
; next to each bitmap is the source. bundle.windows.nsis.sidebarImage is the
; 164x314 sidebar on the welcome and finish pages, headerImage the 150x57 banner
; on every other page, the uninstaller's included. Modern UI stretches each
; bitmap to its control, so at 125%, 150% and 200% display scale the 1x art would
; come out blocky: the functions below swap in the copy drawn at the window's
; scale. ${__FILEDIR__} is this file's folder (src-tauri\windows), so the paths
; do not depend on where makensis runs. On Windows before 10 1607 there is no
; GetDpiForWindow, the call yields no number and the 1x art stays.
!define TITAN_ART_DIR "${__FILEDIR__}"

; The launcher was called Titan Desktop until 0.2.5 (#723), and Tauri names the
; install folder, the uninstall entry and the shortcuts after the product. An
; update keeps the folder the app is in, and takes over the rest, so there is
; never a second app, entry or shortcut. Names spelled out: this file is
; included before the template defines PRODUCTNAME.
!define TITAN_OLD_NAME "Titan Desktop"
!define TITAN_OLD_EXE "titan-desktop.exe"
!define TITAN_UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall"
; Where the old name kept its folder: under the publisher titan.tf since 0.1.5
; (#579), before that under "titan", taken from the identifier.
!define TITAN_OLD_PRODUCTKEY "Software\titan.tf\${TITAN_OLD_NAME}"
!define TITAN_OLDEST_PRODUCTKEY "Software\titan\${TITAN_OLD_NAME}"

; Where Titan Launcher remembers its folder (the template's MANUPRODUCTKEY).
!define TITAN_PRODUCTKEY "Software\titan.tf\Titan Launcher"

; 1 while the app of before waits as titan-desktop.old (TITAN_MOVE_APP_ASIDE).
Var TitanAside

; Offers the folder the app is in instead of the folder the template chose: the
; new default one, or the one remembered from an earlier Titan Launcher. Tauri's
; uninstaller keeps that remembered folder, so after an uninstall and a
; reinstall of a Titan Desktop release it holds no app. An update went there,
; the old app's uninstaller took its shortcuts, and an update makes none (#734).
; Any other folder given with /D= stays.
!macro TITAN_KEEP_FOLDER
  Push $0
  ReadRegStr $0 SHCTX "${TITAN_PRODUCTKEY}" ""
  ${If} $INSTDIR == "$LOCALAPPDATA\Titan Launcher"
    StrCpy $0 $INSTDIR
  ${EndIf}
  ${If} $INSTDIR == $0
  ${AndIfNot} ${FileExists} "$INSTDIR\${TITAN_OLD_EXE}"
    ReadRegStr $0 SHCTX "${TITAN_OLD_PRODUCTKEY}" ""
    ${If} $0 == ""
    ${OrIfNot} ${FileExists} "$0\${TITAN_OLD_EXE}"
      ReadRegStr $0 SHCTX "${TITAN_OLDEST_PRODUCTKEY}" ""
    ${EndIf}
    ${If} $0 != ""
    ${AndIf} ${FileExists} "$0\${TITAN_OLD_EXE}"
      StrCpy $INSTDIR $0
    ${EndIf}
  ${EndIf}
  Pop $0
!macroend

; Art on the right of the header, the side Windows wizards keep it on, so the
; page title starts at the left edge.
!define MUI_HEADERIMAGE_RIGHT

; The uninstaller's icon. Tauri's NSIS template sets only the installer's icon
; (MUI_ICON, from bundle.windows.nsis.installerIcon), so uninstall.exe would keep
; the stock NSIS icon. Both use the app icon with clear space round it.
!ifndef MUI_UNICON
  !define MUI_UNICON "${TITAN_ART_DIR}\installer-icon.ico"
!endif

; Swaps in the sidebar and header drawn at the window's scale. Modern UI's
; .onGUIInit has already unpacked the 1x sidebar to modern-wizard.bmp (the
; welcome page reads it when it is first shown) and loaded the 1x header into
; control 1046, so the header is reloaded here. Only the UI runs .onGUIInit, so
; silent (/S) installs skip it. 96 dpi is 100%; halfway points pick the nearest
; drawn scale.
!macro TITAN_ART_FOR_SCALE UN
  Push $0
  System::Call "user32::GetDpiForWindow(p $HWNDPARENT) i .r0"
  IntCmp $0 168 titan_${UN}art200 0 titan_${UN}art200
  IntCmp $0 132 titan_${UN}art150 0 titan_${UN}art150
  IntCmp $0 108 titan_${UN}art125 0 titan_${UN}art125
  Goto titan_${UN}art_done
  titan_${UN}art200:
    !insertmacro TITAN_ART_SWAP "${UN}" "-200"
    Goto titan_${UN}art_done
  titan_${UN}art150:
    !insertmacro TITAN_ART_SWAP "${UN}" "-150"
    Goto titan_${UN}art_done
  titan_${UN}art125:
    !insertmacro TITAN_ART_SWAP "${UN}" "-125"
  titan_${UN}art_done:
  Pop $0
!macroend

; The uninstaller has no welcome or finish page, so it swaps the header only.
!macro TITAN_ART_SWAP UN SCALE
  !if "${UN}" == ""
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${TITAN_ART_DIR}\installer-sidebar${SCALE}.bmp"
  !endif
  File "/oname=$PLUGINSDIR\modern-header.bmp" "${TITAN_ART_DIR}\installer-header${SCALE}.bmp"
  SetBrandingImage /IMGID=1046 /RESIZETOFIT "$PLUGINSDIR\modern-header.bmp"
!macroend

Function TitanInstallerArtForScale
  !insertmacro TITAN_ART_FOR_SCALE ""
  ; Before the folder page, so it shows the folder the app is in.
  !insertmacro TITAN_KEEP_FOLDER
FunctionEnd
!define MUI_CUSTOMFUNCTION_GUIINIT TitanInstallerArtForScale

Function un.TitanInstallerArtForScale
  !insertmacro TITAN_ART_FOR_SCALE "un"
FunctionEnd
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.TitanInstallerArtForScale

; Windows may refuse to make the new app's file: an antivirus, Controlled folder
; access, no room for one more name. NSIS then offers Ignore, and a silent run
; takes it: the install went on without an app and deleted the old one (#3529).
; From here on, so for the template's files too, such a run stops instead and
; .onInstFailed puts the old app back.
AllowSkipFiles off

; The old MSI. Tauri's template removes an MSI of the same product name before
; it installs, and no longer finds the one called Titan Desktop. Same steps:
; Windows asks for an administrator, and without a yes nothing is installed.
; $WixUninstallKey tells the template to make the shortcuts the MSI took along.
!macro TITAN_REMOVE_OLD_MSI
  Push $0
  Push $1
  Push $2
  Push $3
  StrCpy $0 0
  ${Do}
    EnumRegKey $1 HKLM "${TITAN_UNINSTALL}" $0
    ${If} $1 == ""
      ${ExitDo}
    ${EndIf}
    IntOp $0 $0 + 1
    ReadRegStr $2 HKLM "${TITAN_UNINSTALL}\$1" "DisplayName"
    ReadRegStr $3 HKLM "${TITAN_UNINSTALL}\$1" "Publisher"
    ${If} $2 == "${TITAN_OLD_NAME}"
      ReadRegStr $2 HKLM "${TITAN_UNINSTALL}\$1" "UninstallString"
      StrCpy $2 $2 7
      StrCpy $3 $3 5
      ${If} $2 == "msiexec"
      ${AndIf} $3 == "titan"
        ClearErrors
        ExecWait '"$SYSDIR\msiexec.exe" /x$1 /passive /norestart' $2
        ${If} ${Errors}
          StrCpy $2 1
        ${EndIf}
        ; 1605: it is gone already. 3010: gone, and Windows wants a restart.
        ${If} $2 <> 0
        ${AndIf} $2 <> 1605
        ${AndIf} $2 <> 3010
          ; 1602: the player said no.
          ${If} $2 <> 1602
            MessageBox MB_ICONEXCLAMATION "$(unableToUninstall)"
          ${EndIf}
          Abort
        ${EndIf}
        StrCpy $WixUninstallKey "${TITAN_UNINSTALL}\$1"
        ${ExitDo}
      ${EndIf}
    ${EndIf}
  ${Loop}
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro NSIS_HOOK_PREINSTALL
  ${If} ${Silent}
    ; No window, so .onGUIInit above did not run.
    !insertmacro TITAN_KEEP_FOLDER
    SetOutPath $INSTDIR
  ${Else}
    !insertmacro TITAN_REMOVE_OLD_MSI
  ${EndIf}
  ; The template's File then writes over the app, and fails when Explorer has
  ; just mapped it to draw its icon: the running-app check itself makes Explorer
  ; look, a few milliseconds before. A silent update then keeps the old app and
  ; exits 0, a passive one waits on an Abort, Retry, Ignore box (#737). So the
  ; old app moves aside first, and File writes a new file.
  !insertmacro TITAN_MOVE_APP_ASIDE
!macroend

; The template writes no CompanyName into setup.exe and uninstall.exe, so their
; Details tab showed an empty Company while titan-desktop.exe said titan.tf.
; Keep it the same as bundle.publisher in tauri.conf.json.
VIAddVersionKey "CompanyName" "titan.tf"

; A shortcut of the old name becomes the new one, or goes when that is there.
; Pinned taskbar icons keep working: they open the same file. Explorer may be
; reading the shortcut just then, as it draws the one the template has just
; made, so a rename is tried again for up to 5 seconds too (#737).
!macro TITAN_RENAME_SHORTCUT DIR
  ${If} ${FileExists} "${DIR}\${TITAN_OLD_NAME}.lnk"
    ${If} ${FileExists} "${DIR}\${PRODUCTNAME}.lnk"
      !insertmacro TITAN_DELETE "${DIR}\${TITAN_OLD_NAME}.lnk"
    ${Else}
      Push $R9
      StrCpy $R9 0
      ${Do}
        ClearErrors
        Rename "${DIR}\${TITAN_OLD_NAME}.lnk" "${DIR}\${PRODUCTNAME}.lnk"
        ${If} ${Errors}
        ${AndIf} $R9 < 50
          Sleep 100
          IntOp $R9 $R9 + 1
        ${Else}
          ${ExitDo}
        ${EndIf}
      ${Loop}
      Pop $R9
    ${EndIf}
  ${EndIf}
!macroend

; Right after an install Windows reads the new app: Explorer extracts its icon
; and the Application Experience inventory (compattelrunner.exe) its version.
; Each opens titan-desktop.exe and maps it for a moment, and a file loaded as
; an image cannot be deleted, so an uninstall then would keep the app without
; a word (#737). The file is tried again for up to 5 seconds; one still held
; after that goes at the next restart.
!macro TITAN_DELETE FILE
  Push $R9
  StrCpy $R9 0
  ${DoWhile} ${FileExists} "${FILE}"
    ${If} $R9 >= 50
      Delete /REBOOTOK "${FILE}"
      ${ExitDo}
    ${EndIf}
    Sleep 100
    Delete "${FILE}"
    IntOp $R9 $R9 + 1
  ${Loop}
  Pop $R9
!macroend

; Both the install and the uninstall check for the running app next: the
; template asks the Restart Manager who has titan-desktop.exe open and closes
; them. One it may not close, such as that inventory, which runs as SYSTEM,
; makes a silent run stop at once (exit code 2) with nothing removed or
; installed, and a run with a window asks the player to close the app; Explorer
; it would close too. So first wait up to 5 seconds for whoever has the app
; open to let go: an app that is quitting for an update is gone by then, one
; still running the check closes as before. With no one left, the app is
; renamed to titan-desktop.old, which works while a reader has it mapped, so
; one who comes back between this and the check holds no file the check finds,
; and the install writes a new file. The old one is deleted after the install
; or uninstall (TITAN_DELETE).
!macro TITAN_MOVE_APP_ASIDE
  Push $0
  Push $1
  Push $2
  Push $3
  Push $R8
  Push $R9
  StrCpy $TitanAside 0
  StrCpy $R9 0
  ${Do}
    ; 1 till the Restart Manager says no process uses the app.
    StrCpy $R8 1
    !insertmacro RestartManager_StartSession $RestartManagerSession
    ${If} $RestartManagerSession != ""
      !insertmacro RestartManager_RegisterFile $RestartManagerSession "$INSTDIR\${MAINBINARYNAME}.exe"
      ${If} $0 = 0
        ; ERROR_MORE_DATA: some process uses it.
        System::Call 'RSTRTMGR::RmGetList(p $RestartManagerSession, *i .r1, *i .r2, p 0, *i .r3) i .r0'
        ${If} $0 = 0
          StrCpy $R8 0
        ${ElseIf} $0 <> ${ERROR_MORE_DATA}
          StrCpy $R9 50
        ${EndIf}
      ${EndIf}
      !insertmacro RestartManager_EndSession $RestartManagerSession
    ${Else}
      StrCpy $R9 50
    ${EndIf}
    ${If} $R8 = 0
    ${OrIf} $R9 >= 50
      ${ExitDo}
    ${EndIf}
    Sleep 100
    IntOp $R9 $R9 + 1
  ${Loop}
  ${If} $R8 = 0
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    Delete "$INSTDIR\${MAINBINARYNAME}.old"
    ClearErrors
    Rename "$INSTDIR\${MAINBINARYNAME}.exe" "$INSTDIR\${MAINBINARYNAME}.old"
    ${IfNot} ${Errors}
      StrCpy $TitanAside 1
    ${EndIf}
  ${EndIf}
  Pop $R9
  Pop $R8
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; The install stopped: the drive is full, or the player gave up. The template's
; File writes under the app's own name, so half a new app may be there, and no
; Titan Launcher would open again. The app of before gets its name back. After
; an update the launcher was closed for (/R) it opens again and the player is
; told: a silent installer shows nothing. Names spelled out, as above.
Function .onInstFailed
  StrCpy $0 0
  ${If} $TitanAside = 1
  ${AndIf} ${FileExists} "$INSTDIR\titan-desktop.old"
    ; An antivirus may be reading the new file: up to 5 seconds, as above.
    StrCpy $1 0
    ${Do}
      Delete "$INSTDIR\${TITAN_OLD_EXE}"
      ClearErrors
      Rename "$INSTDIR\titan-desktop.old" "$INSTDIR\${TITAN_OLD_EXE}"
      ${IfNot} ${Errors}
        StrCpy $0 1
        ${ExitDo}
      ${EndIf}
      ${If} $1 >= 50
        ${ExitDo}
      ${EndIf}
      Sleep 100
      IntOp $1 $1 + 1
    ${Loop}
  ${EndIf}
  ${If} ${Silent}
    ClearErrors
    ${GetOptions} $CMDLINE "/R" $1
    ${IfNot} ${Errors}
      ClearErrors
      ${GetOptions} $CMDLINE "/ARGS" $1
      Exec '"$INSTDIR\${TITAN_OLD_EXE}" $1'
      ${If} $0 = 1
        MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST|MB_SETFOREGROUND "Titan Launcher could not be updated. You still have the version from before.$\r$\n$\r$\nThe drive may be full: make some space, then update again."
      ${Else}
        MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST|MB_SETFOREGROUND "Titan Launcher could not be updated.$\r$\n$\r$\nIf it does not open, get it again from titan.tf."
      ${EndIf}
    ${EndIf}
  ${EndIf}
FunctionEnd

; A copy of the app takes Titan's packs out of TF2 at the very end
; (src/uninstall.rs), when the app itself and maybe the settings are gone.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    InitPluginsDir
    System::Call 'kernel32::CopyFile(t "$INSTDIR\${MAINBINARYNAME}.exe", t "$PLUGINSDIR\titan-clean.exe", i 0)'
    System::Call 'kernel32::CopyFile(t "$APPDATA\${BUNDLEID}\settings.json", t "$PLUGINSDIR\settings.json", i 0)'
  ${EndIf}
  !insertmacro TITAN_MOVE_APP_ASIDE
!macroend

; The template has deleted the app by now, unless something held it, and the
; old app goes that TITAN_MOVE_APP_ASIDE renamed.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
  ${OrIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.old"
    !insertmacro TITAN_DELETE "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro TITAN_DELETE "$INSTDIR\${MAINBINARYNAME}.old"
    RMDir "$INSTDIR"
  ${EndIf}
  ; The name and icon the launcher gave Windows for its notifications
  ; (src/notices/toast.rs). An update brings them back at the next start.
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\tf.titan.desktop"
  ; Asks whether the packs go too. An installer that replaces the launcher runs
  ; this uninstaller in place, and a silent one has nobody to ask: the packs
  ; stay then, unless /CLEANTF2 says otherwise.
  ${If} $UpdateMode <> 1
  ${AndIf} ${FileExists} "$PLUGINSDIR\titan-clean.exe"
    Push $0
    ClearErrors
    ${GetOptions} $CMDLINE "/CLEANTF2" $0
    ${IfNot} ${Errors}
      ExecWait '"$PLUGINSDIR\titan-clean.exe" --uninstalled "$PLUGINSDIR\settings.json" --yes'
    ${ElseIfNot} ${Silent}
    ${AndIf} $PassiveMode <> 1
    ${AndIf} $EXEDIR != $INSTDIR
      ExecWait '"$PLUGINSDIR\titan-clean.exe" --uninstalled "$PLUGINSDIR\settings.json"'
    ${EndIf}
    ClearErrors
    Pop $0
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; No new app, for whatever reason: stop while the old one can still come back.
  ${IfNot} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    Abort
  ${EndIf}
  Push $0
  Push $1
  ; The new app is whole. Windows may still hold it in memory only, and a PC
  ; that goes out now would keep an empty file, so it goes to the drive before
  ; the old app is deleted.
  StrCpy $TitanAside 0
  System::Call 'kernel32::CreateFile(t "$INSTDIR\${MAINBINARYNAME}.exe", i 0x40000000, i 7, p 0, i 3, i 0, p 0) p .r0'
  ${If} $0 <> -1
    System::Call 'kernel32::FlushFileBuffers(p r0)'
    System::Call 'kernel32::CloseHandle(p r0)'
  ${EndIf}
  ; The old app TITAN_MOVE_APP_ASIDE renamed.
  !insertmacro TITAN_DELETE "$INSTDIR\${MAINBINARYNAME}.old"
  ; The player picked another folder: the old app goes, with its shortcuts. Its
  ; uninstaller runs in place (_?=), so the last file and the folder go here.
  ReadRegStr $0 SHCTX "${TITAN_OLD_PRODUCTKEY}" ""
  ${If} $0 != ""
  ${AndIf} $0 != $INSTDIR
  ${AndIf} ${FileExists} "$0\${TITAN_OLD_EXE}"
  ${AndIf} ${FileExists} "$0\uninstall.exe"
    ExecWait '"$0\uninstall.exe" /S _?=$0' $1
    ${If} $1 = 0
      ; That uninstaller is of the old release, without the retry above.
      !insertmacro TITAN_DELETE "$0\${TITAN_OLD_EXE}"
      Delete "$0\uninstall.exe"
      RMDir "$0"
    ${EndIf}
  ${EndIf}
  !insertmacro TITAN_RENAME_SHORTCUT "$SMPROGRAMS"
  !insertmacro TITAN_RENAME_SHORTCUT "$DESKTOP"
  DeleteRegKey SHCTX "${TITAN_UNINSTALL}\${TITAN_OLD_NAME}"
  DeleteRegKey SHCTX "${TITAN_OLD_PRODUCTKEY}"
  DeleteRegKey SHCTX "${TITAN_OLDEST_PRODUCTKEY}"
  DeleteRegKey /ifempty SHCTX "Software\titan"
  Pop $1
  Pop $0
  ; Windows caches icons by file path, so after an upgrade Explorer could go on
  ; drawing the old icons. Tell the shell to refresh them.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x0000, p 0, p 0)'
!macroend
