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
| `more` | no | Exactly what to do, the last help for a team that is still stuck or typed `!hint` four times. At most 160 bytes. |
| `spots` | no | The exact places when the step has more than one, see below. At most 14. |
| `once` | no | `1`: a place of `spots` is done with after its `use` output (else when its entity is gone or disabled). |
| `mark` | no | The short text on the marker ("Capture this point"). At most 40 bytes. |
| `alive` | no | The robots the step is about: `giants`, `boss` (giants with TF2's boss health bar) or `tanks`. The markers are on each of them while it lives, and `mark` stands at `at` only while there is none (with `spots`, those stay marked too). While one of them lives the step does not end, whatever `done` or a later step says: that is kept until they are down for 5 s (`guide step held` in the log), and no door, stairs or way is shown. Needed with `boss`, unless the boss is no robot. |
| `before` | no | With `alive`: what happens next, said in place of `say` and `more` while none of the robots is out. At most 160 bytes. |
| `start` | no | The output that begins the step. Without it, the step begins when the one before it is done. |
| `wait` | no | Seconds of story after the start in which no help comes, with the shorter story of `../ma-talk` (that file says how much comes sooner), not the times in the map. |
| `use` | no | Outputs that mean the team works on the goal (a point being captured, a door losing health). |
| `count` | no | How many `done` outputs the step takes (three buttons: `3`). |
| `wave` | no | The wave the step is part of. Needed on a map with more than one wave: a lost wave starts again at its first step. |
| `boss` | no | `1`: damage on giant robots counts as progress. |
| `fight` | no | `1`: the goal is to kill robots until a time or a wave is over, so each robot killed counts as progress, however long it takes. |
| `level` | no | With `boss`, on a map where robots of later rooms already wait behind shut doors: how many units above or below `at` a robot is still in the room of the boss. A stuck robot in there is removed after a while, the others stay. |
| `robots` | no | `0`: no robots come in this step, so their absence is not a server fault. |

An output is `class:name#id.Output`, with the entity's hammer id, as in the challenge files. Without an id
the name decides. `wave_start`, `wave_complete` and `tank_destroyed` also work. A `done` or `start` of a later
step moves the guide on, so a team that skips a step gets no old help.

`spots` is a list split by `\|`: `#id x y z label`, with the hammer id of the entity to use, and a label for its
marker (at most 39 bytes, without it the marker says `mark`). Every place whose entity exists and is not
disabled has a marker. So the marker of a puzzle moves to the next right control by itself, and a part somebody
picked up loses its marker. `#id>other x y z label` is a place that opens when the entity `other` is gone or
disabled; while there is one, only such places are marked. Without an open place the marker stands at `at`.
`#id~ x y z label` is a thing that moves, such as a flying ship: its marker stays on it, `x y z` is where it is
seen most, and the way there leads to `at`.

A text in another language is the same key with the language code: `say.de`, `more.de`, `mark.de`.

Every marker says something to do and stands where it is done: "Destroy this giant robot", not "Giant robots come
from here" (`scripts/game/mvm-guide.test.ts` checks the first word). A step without a place to go to has no `mark`.

Rules: read every step from the map's own entities and subtitles. Leave out what you can't be sure of: a map
without a file and a step without `say`, `at` or `done` show nothing. Never write a guess.
