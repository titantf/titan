# Map scripts of community missions

Scripts (VScript) that missions in [population-community](../population-community) start with `IncludeScript`. The
maps do not carry them, so without these files the mission loses its fog, decoration or bomb path (titantf/titan#3991).

They come from [Moonlight-MvM/Moonlight-Archives](https://github.com/Moonlight-MvM/Moonlight-Archives) at commit
[`950a254`](https://github.com/Moonlight-MvM/Moonlight-Archives/tree/950a254799d3b27174fc678eaf5ce00054e3431a/scripts/vscripts).
All credit goes to their writers and to Moonlight MvM. They are under the **GNU GPL v3** ([LICENSE.txt](LICENSE.txt)), not the
repo's AGPL-3.0 licence, and are removed on request, by opening an issue on titantf/titan.

| File | Mission | Written by |
|---|---|---|
| `area52_newspawnbot.nut` | Anomalous Materials (`mvm_area_52_rc3`) | PDA Expert |
| `molybdenum_decor.nut` | Molybdenum (`mvm_production_rc6`) | not named in the file |
| `pathofradiance.nut` | Path of Radiance (`mvm_underground_rc3`) | not named in the file |
| `pda_unorthodox_fog.nut` | Unorthodox Tech (`mvm_underground_rc3`) | not named in the file |
| `sporulation.nut` | Sporulation (`mvm_skangus_rc9`, `mvm_skangus_rc27a`) | Quantum Apple, with help from Timey |

`pathofradiance.nut` has one change, named in its first line, and `sporulation.nut` lost its empty first line. The
others are as they came.

`setup.sh` puts them in `tf/scripts/vscripts`. `scripts/game/mvm-vscripts.test.ts` fails when a mission of this repo
starts a script that is not here, not in `potato-memes` and not in the map itself.
