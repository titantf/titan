# Chat tag

A chat line starts with `titan.tf | ` only when it answers the player who reads it: the answer to their command or
menu, a refusal or an error (#7027). A line to everybody, a game event, a reward, a hint and every line that shows a
player's name loadout have no tag.

- Our own plugins: `Titan_PrintToChat` or `TITAN_TAG` for an answer, `Titan_PrintPlain(All)` or `TITAN_PLAIN` for
  everything else (`include/titan/common/chat.inc`, `tag.inc`). `scripts/game/chat-tag-answers.test.ts` reads every call
  and fails on a tag in a line to everybody or with a styled name.
- Stock and third-party plugins have `[SM]` or their own tag in their code. `titan-chattag` (`plugins/titan-chattag.sp`)
  takes it off on the way to the players. It puts ours in only when the line goes to one player in the same tick as their
  command, chat line or menu choice, and shows no name. It also puts the name loadouts in (#1729; our lines with plain
  names: `TITAN_TAG_NAMES`). Logs and console keep `[SM]` for scripts.

A game event that comes with a command needs a mark (#7011): `TITAN_EVENT_MARK` after the plugin's own tag, in Roll
the Dice ([`plugins/rtd/events.patch`](plugins/rtd/README.md)) and Attack on Teufort ([`plugins/aot/`](plugins/aot/README.md)).
