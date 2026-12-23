# Machine Attacks guide (titantf/titan#1603)

What to do next on each Machine Attacks map, for a team that is stuck. One file per map,
`guide_<map>.cfg`, read by titan-mvm (`titan-mvm/guide-file.sp`) when the map starts. `setup.sh` with
`TITAN_GAMEMODES=mvm` and every plugin release put the files into
`addons/sourcemod/configs/mvm-challenges/`, next to the challenge files.

Each block of `"guide"` is one step, in the order of the map. Its name shows in the server log
(`guide hint` and `guide step done`), so keep it short and clear.

| Key | Needed | Meaning |
| --- | --- | --- |
| `say` | yes | One plain sentence: what to do. At most 160 bytes. |
| `at` | yes | Where, `x y z` in the map. The marker stands there. |
| `done` | yes | The entity output that ends the step, or a list split by `\|`: any of them. |
| `more` | no | The longer text for a team that is stuck for 3 minutes, and for `!hint`. At most 160 bytes. |
| `mark` | no | The short text on the marker ("Capture this point"). At most 40 bytes. |
| `start` | no | The output that begins the step. Without it, the step begins when the one before it is done. |
| `wait` | no | Seconds of story after the start in which no help comes. |
| `use` | no | Outputs that mean the team works on the goal (a point being captured, a door losing health). |
| `count` | no | How many `done` outputs the step takes (three buttons: `3`). |
| `wave` | no | The wave the step is part of. Needed on a map with more than one wave: a lost wave starts again at its first step. |
| `boss` | no | `1`: damage on giant robots counts as progress. |
| `robots` | no | `0`: no robots come in this step, so their absence is not a server fault. |

An output is `class:name#id.Output`, with the entity's hammer id, as in the challenge files. Without an id
the name decides. `wave_start`, `wave_complete` and `tank_destroyed` also work. A `done` or `start` of a later
step moves the guide on, so a team that skips a step gets no old help.

A text in another language is the same key with the language code: `say.de`, `more.de`, `mark.de`.

Rules: read every step from the map's own entities and subtitles. Leave out what you can't be sure of: a map
without a file and a step without `say`, `at` or `done` show nothing. Never write a guess.
