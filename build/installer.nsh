; Welcome screen shown first in the installer.
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Install Hunter's Account Security System"
  !define MUI_WELCOMEPAGE_TEXT "This will install Hunter's Account Security System on this PC.$\r$\n$\r$\nYou'll get a desktop shortcut and a Start menu entry. If an older version (or the old $\"Account Vault$\") is installed, your sign-in and settings carry over.$\r$\n$\r$\nClick Next to continue."
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Full clean-up when the app is uninstalled (but not when it is just being updated).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$APPDATA\Account Vault"
    RMDir /r "$APPDATA\${PRODUCT_NAME}"
    RMDir /r "$LOCALAPPDATA\account-vault-updater"
  ${endIf}
!macroend
