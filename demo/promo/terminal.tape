# Claude Code, given one sentence, writes a case and its test. Run in the recording project:
#   cd /private/tmp/pond && vhs <this file>
Output "../promo-raw/terminal.mp4"
Set Shell zsh
Set Width 1920
Set Height 1080
Set FontSize 34
Set LineHeight 1.25
Set Padding 40
Set Framerate 15
Set Theme { "name": "Pond", "black": "#0f1a16", "red": "#f2777a", "green": "#5fd38d", "yellow": "#ffd479", "blue": "#8ab4f8", "magenta": "#c9a7f5", "cyan": "#7fd6d0", "white": "#e8efe9", "brightBlack": "#7d8f86", "brightRed": "#f2777a", "brightGreen": "#5fd38d", "brightYellow": "#ffd479", "brightBlue": "#8ab4f8", "brightMagenta": "#c9a7f5", "brightCyan": "#7fd6d0", "brightWhite": "#ffffff", "background": "#0f1a16", "foreground": "#e8efe9", "selection": "#2a3d34", "cursor": "#5fd38d" }
Env PS1 "$ "
Env IS_DEMO "1"
Env CLAUDE_CODE_HIDE_CWD "1"
Env CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION "false"
Env CLAUDE_CODE_DISABLE_AUTO_MEMORY "1"
Hide
Type "clear; claude --setting-sources project,local --strict-mcp-config"
Enter
Sleep 7s
Show
Sleep 500ms
Type@45ms "Test that I can send a message in a chat"
Sleep 700ms
Enter
# The film has the first part of its work alone; the rest of the time is for it to be done
Sleep 100s
Hide
Sleep 170s
Ctrl+C
Sleep 300ms
Ctrl+C
Ctrl+C
Sleep 1s
