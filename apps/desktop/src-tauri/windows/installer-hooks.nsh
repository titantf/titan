; Tauri NSIS installer hooks for Titan Desktop (bundle.windows.nsis.installerHooks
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
FunctionEnd
!define MUI_CUSTOMFUNCTION_GUIINIT TitanInstallerArtForScale

Function un.TitanInstallerArtForScale
  !insertmacro TITAN_ART_FOR_SCALE "un"
FunctionEnd
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.TitanInstallerArtForScale

; Publisher change (0.1.5, #579): bundle.publisher went from the default "titan"
; (taken from the identifier tf.titan.desktop) to "titan.tf". Tauri keeps the
; install folder under Software\<publisher>\<product>, so the first install after
; the change would not find a folder the player picked and would put the app in
; the default folder instead. Before any file is written, go back to the folder
; the old key names: the same folder the installer offered before the change.
; Spelled out: this file is included before the template defines PRODUCTNAME.
!define TITAN_OLD_PRODUCTKEY "Software\titan\Titan Desktop"
!macro NSIS_HOOK_PREINSTALL
  Push $0
  ReadRegStr $0 SHCTX "${TITAN_OLD_PRODUCTKEY}" ""
  ${If} $0 != ""
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\${PRODUCTNAME}"
  ${AndIf} ${FileExists} "$0\${MAINBINARYNAME}.exe"
    StrCpy $INSTDIR $0
    SetOutPath $INSTDIR
  ${EndIf}
  Pop $0
!macroend

; The template writes no CompanyName into setup.exe and uninstall.exe, so their
; Details tab showed an empty Company while titan-desktop.exe said titan.tf.
; Keep it the same as bundle.publisher in tauri.conf.json.
VIAddVersionKey "CompanyName" "titan.tf"

; Windows caches icons by file path, so after an upgrade Explorer could go on
; drawing the old icons. Tell the shell to refresh them. The install folder now
; lives under the new publisher's key, so the old key goes.
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x0000, p 0, p 0)'
  DeleteRegKey SHCTX "${TITAN_OLD_PRODUCTKEY}"
  DeleteRegKey /ifempty SHCTX "Software\titan"
!macroend
