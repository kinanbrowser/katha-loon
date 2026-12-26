; KTHA LOON — Windows x64 installer (NSIS 3, MUI2). Built by scripts/build-win.js from dist/win-unpacked.
; Per-user install (no admin rights), Arabic + English UI, Start menu + desktop shortcuts, clean uninstaller.
; User data (%APPDATA%\AdShop: database + backups) is NOT removed on uninstall.
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !define VERSION "2.1.2"
!endif
!ifndef SRC_DIR
  !error "SRC_DIR (win-unpacked) must be defined"
!endif
!ifndef OUT_FILE
  !define OUT_FILE "KTHA-LOON-Setup-${VERSION}-x64.exe"
!endif
!define APP "KTHA LOON"
!define APP_EXE "KTHA LOON.exe"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}"

Name "${APP}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\${APP}" "InstallDir"
RequestExecutionLevel user
BrandingText "${APP} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "${APP}"
VIAddVersionKey /LANG=1033 "FileDescription" "${APP} Setup"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "CompanyName" "${APP}"
VIAddVersionKey /LANG=1033 "LegalCopyright" "${APP}"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_LANGDLL_ALLLANGUAGES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Arabic"
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_RESERVEFILE_LANGDLL

LangString SC_DESC ${LANG_ARABIC} "إدارة مطبعة الدعاية والإعلان"
LangString SC_DESC ${LANG_ENGLISH} "Advertising & printing shop manager"
LangString RUNNING ${LANG_ARABIC} "البرنامج مفتوح الآن. اضغط موافق وسيُغلق تلقائياً ثم يكمل التثبيت (بياناتك محفوظة)."
LangString RUNNING ${LANG_ENGLISH} "KTHA LOON is open. Press OK to close it automatically and continue (your data is saved)."
LangString STILLRUN ${LANG_ARABIC} "تعذر إغلاق البرنامج. أغلقه يدوياً ثم اضغط إعادة المحاولة."
LangString STILLRUN ${LANG_ENGLISH} "KTHA LOON could not be closed. Close it yourself, then press Retry."

; Is a process with this image name running? Leaves 0 in $R0 when it is (find.exe exits 0 on a match).
!macro _IsRunning UN IMG
  nsExec::Exec '"$SYSDIR\cmd.exe" /c tasklist /FI "IMAGENAME eq ${IMG}" /NH | "$SYSDIR\find.exe" /I "${IMG}"'
  Pop $R0
!macroend
; Close every running copy of the app (and the pre-2.1.2 AdShop.exe): ask once, close politely, wait, then force.
; Data is safe: every saved change is already committed to disk atomically.
!macro CloseApp UN
Function ${UN}CloseApp
  Push $R0
  Push $R1
  StrCpy $R1 0
  !insertmacro _IsRunning "${UN}" "${APP_EXE}"
  ${If} $R0 != 0
    !insertmacro _IsRunning "${UN}" "AdShop.exe"
  ${EndIf}
  ${If} $R0 == 0
    ${IfNot} ${Silent}
      MessageBox MB_OKCANCEL|MB_ICONINFORMATION "$(RUNNING)" IDOK close_again
      Abort
    ${EndIf}
    close_again:
    nsExec::Exec 'taskkill /IM "${APP_EXE}" /T'
    Pop $R0
    nsExec::Exec 'taskkill /IM "AdShop.exe" /T'
    Pop $R0
    Sleep 2500
    nsExec::Exec 'taskkill /F /IM "${APP_EXE}" /T'
    Pop $R0
    nsExec::Exec 'taskkill /F /IM "AdShop.exe" /T'
    Pop $R0
    Sleep 800
    !insertmacro _IsRunning "${UN}" "${APP_EXE}"
    ${If} $R0 == 0
      IntOp $R1 $R1 + 1
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(STILLRUN)" IDRETRY close_again
      Abort
    ${EndIf}
  ${EndIf}
  Pop $R1
  Pop $R0
FunctionEnd
!macroend
!insertmacro CloseApp ""
!insertmacro CloseApp "un."

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "64-bit Windows is required."
    Abort
  ${EndIf}
  !insertmacro MUI_LANGDLL_DISPLAY
FunctionEnd
Function un.onInit
  !insertmacro MUI_UNGETLANGUAGE
FunctionEnd

Section "KTHA LOON" SecMain
  SectionIn RO
  SetShellVarContext current
  ; close a running copy first (files in use cannot be replaced)
  Call CloseApp
  ; The app was called "AdShop" before 2.1.2: remove that old copy (files, shortcuts, uninstall entry) so it does not stay
  ; installed next to KTHA LOON. Its data in %APPDATA%\AdShop is not touched and KTHA LOON keeps using it.
  ReadRegStr $1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AdShop" "InstallLocation"
  ${If} $1 != ""
  ${AndIf} $1 != "$INSTDIR"
  ${AndIf} ${FileExists} "$1\Uninstall AdShop.exe"
    ExecWait '"$1\Uninstall AdShop.exe" /S _?=$1'
    Delete "$1\Uninstall AdShop.exe"
    RMDir /r "$1"
  ${EndIf}
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  File /r "${SRC_DIR}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall ${APP}.exe"
  CreateDirectory "$SMPROGRAMS\${APP}"
  CreateShortcut "$SMPROGRAMS\${APP}\${APP}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0 SW_SHOWNORMAL "" "$(SC_DESC)"
  CreateShortcut "$SMPROGRAMS\${APP}\Uninstall ${APP}.lnk" "$INSTDIR\Uninstall ${APP}.exe"
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0 SW_SHOWNORMAL "" "$(SC_DESC)"
  WriteRegStr HKCU "Software\${APP}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall ${APP}.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Call un.CloseApp
  Delete "$DESKTOP\${APP}.lnk"
  RMDir /r "$SMPROGRAMS\${APP}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\${APP}"
SectionEnd
