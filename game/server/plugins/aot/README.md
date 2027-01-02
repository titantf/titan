# Attack on Teufort

Servers with `TITAN_GAMEMODES=mvm` run [Attack on Teufort](https://github.com/AttackonTeufort/AOT) (GPL-3.0) from the
release in `pin.env`: its plugin, game data, map settings and missions as they are. titan's own settings are in
`game/custom/mvm/cfg/aot.cfg`.

Its texts get one change (titantf/titan#7011): `mark-events.sh` puts two colour codes that nobody sees in front of the
phrases in `event-phrases.txt`, in every language, and titan-chattag shows those lines without a tag. A new chat line
about a game event goes into `event-phrases.txt`; answers to a command and votes do not.

When a newer release goes on a server by hand, name it in `pin.env` in the same change (titantf/titan#2938).
Its texts go with it: run `mark-events.sh <the release's translations folder>` before they are copied.
