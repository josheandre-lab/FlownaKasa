!macro NSIS_HOOK_POSTINSTALL
  CreateShortCut "$DESKTOP\FlownaKasa.lnk" "$INSTDIR\FlownaKasa.exe"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "$DESKTOP\FlownaKasa.lnk"
!macroend
