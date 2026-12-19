; Installer hooks for unspire.yml.

!include "FileFunc.nsh"

; Moves installs made under the RallyRoom name into an Unspire folder.
;
; unspire.yml keeps RallyRoom's appId, so electron-builder's initMultiUser reads the existing
; install's InstallLocation from the registry and points $INSTDIR at it. The installer section
; later runs that install's uninstaller through uninstallOldVersion, which reads the old location
; from the registry itself rather than from $INSTDIR, so the old folder is removed even after
; $INSTDIR is moved here. App data is kept: the old uninstaller runs with --updated.
;
; A one-click per-user install is placed in a folder named after the package (shieldbattery-app)
; rather than the product, so that name is moved too; it also covers fresh installs, which would
; otherwise share a folder with an upstream ShieldBattery install.
!macro customInit
  Push $0
  Push $1
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 == "RallyRoom"
  ${OrIf} $0 == "${APP_FILENAME}"
    ${GetParent} "$INSTDIR" $1
    StrCpy $INSTDIR "$1\${PRODUCT_FILENAME}"
  ${EndIf}
  Pop $1
  Pop $0
!macroend

; Registers the unspire:// URL protocol, and rallyroom:// so links made for RallyRoom-named builds
; keep opening. electron-builder's top-level `protocols` option is not consumed by its NSIS target,
; so the installer writes the registry entries itself. HKCU matches the entries the app writes at
; runtime via `setAsDefaultProtocolClient` (see app/app.ts), so the uninstall delete below cleans
; up either one.

!macro registerUnspireProtocol SCHEME DESCRIPTION
  WriteRegStr HKCU "Software\Classes\${SCHEME}" "" "URL:${DESCRIPTION}"
  WriteRegStr HKCU "Software\Classes\${SCHEME}" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\${SCHEME}\DefaultIcon" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr HKCU "Software\Classes\${SCHEME}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro customInstall
  !insertmacro registerUnspireProtocol "unspire" "Unspire"
  !insertmacro registerUnspireProtocol "rallyroom" "Unspire"
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\unspire"
  DeleteRegKey HKCU "Software\Classes\rallyroom"
!macroend
