; Lists Syntext under "Open with" for text and code files without taking over the files'
; default app, which Tauri's own fileAssociations setting would do on Windows.
; Included by the NSIS installer through bundle > windows > nsis > installerHooks.

!define SYNTEXT_PROGID "Syntext.TextFile"
!define SYNTEXT_COMMAND "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
!define SYNTEXT_APP_KEY "Software\Classes\Applications\${MAINBINARYNAME}.exe"

!macro SYNTEXT_FOR_EACH_EXTENSION MACRO
  !insertmacro ${MACRO} "bash"
  !insertmacro ${MACRO} "c"
  !insertmacro ${MACRO} "cc"
  !insertmacro ${MACRO} "cfg"
  !insertmacro ${MACRO} "cjs"
  !insertmacro ${MACRO} "conf"
  !insertmacro ${MACRO} "cpp"
  !insertmacro ${MACRO} "cs"
  !insertmacro ${MACRO} "css"
  !insertmacro ${MACRO} "csv"
  !insertmacro ${MACRO} "go"
  !insertmacro ${MACRO} "h"
  !insertmacro ${MACRO} "hpp"
  !insertmacro ${MACRO} "htm"
  !insertmacro ${MACRO} "html"
  !insertmacro ${MACRO} "ini"
  !insertmacro ${MACRO} "java"
  !insertmacro ${MACRO} "js"
  !insertmacro ${MACRO} "json"
  !insertmacro ${MACRO} "jsonc"
  !insertmacro ${MACRO} "log"
  !insertmacro ${MACRO} "lua"
  !insertmacro ${MACRO} "luau"
  !insertmacro ${MACRO} "markdown"
  !insertmacro ${MACRO} "md"
  !insertmacro ${MACRO} "mjs"
  !insertmacro ${MACRO} "py"
  !insertmacro ${MACRO} "rs"
  !insertmacro ${MACRO} "sh"
  !insertmacro ${MACRO} "sql"
  !insertmacro ${MACRO} "text"
  !insertmacro ${MACRO} "toml"
  !insertmacro ${MACRO} "ts"
  !insertmacro ${MACRO} "tsx"
  !insertmacro ${MACRO} "txt"
  !insertmacro ${MACRO} "xml"
  !insertmacro ${MACRO} "yaml"
  !insertmacro ${MACRO} "yml"
!macroend

!macro SYNTEXT_ADD_EXTENSION EXT
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${SYNTEXT_PROGID}" ""
  WriteRegStr SHCTX "${SYNTEXT_APP_KEY}\SupportedTypes" ".${EXT}" ""
!macroend

!macro SYNTEXT_REMOVE_EXTENSION EXT
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${SYNTEXT_PROGID}"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\${SYNTEXT_PROGID}" "" "Text file"
  WriteRegStr SHCTX "Software\Classes\${SYNTEXT_PROGID}\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr SHCTX "Software\Classes\${SYNTEXT_PROGID}\shell\open" "FriendlyAppName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "Software\Classes\${SYNTEXT_PROGID}\shell\open\command" "" "${SYNTEXT_COMMAND}"
  WriteRegStr SHCTX "${SYNTEXT_APP_KEY}" "FriendlyAppName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${SYNTEXT_APP_KEY}\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr SHCTX "${SYNTEXT_APP_KEY}\shell\open\command" "" "${SYNTEXT_COMMAND}"
  !insertmacro SYNTEXT_FOR_EACH_EXTENSION SYNTEXT_ADD_EXTENSION
  !insertmacro UPDATEFILEASSOC
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro SYNTEXT_FOR_EACH_EXTENSION SYNTEXT_REMOVE_EXTENSION
  DeleteRegKey SHCTX "Software\Classes\${SYNTEXT_PROGID}"
  DeleteRegKey SHCTX "${SYNTEXT_APP_KEY}"
  !insertmacro UPDATEFILEASSOC
!macroend
