# New Year music (#7052)

Spawn, Dispenser and Upgrade Station Music: Auld Lang Syne, for a jazz band
and an orchestra. The sound files are not in git (the repo bans .mp3). They ship on
FastDL from a `content-*` GitHub release: a `content.zip` with a copy of this
file at its root, uploaded by `.github/workflows/fastdl-content.yml`.

The tune is in the public domain: Auld Lang Syne (Scottish traditional; words
Robert Burns, 1788, not used here; printed with this tune in 1799). The
arrangement is titan.tf's own, written for this item: the harmony, the voicings,
the brass answers, the walking bass, the saxophone and piano solos and the drum
part are all notes in this folder. No recording of the song and no modern
arrangement was copied, and no music service made any of it.

| File | Item | Format | Length | Bytes | sha256 |
| --- | --- | --- | --- | --- | --- |
| `sound/Titan2.1/Content/Items/78/newyear_auld_lang_syne.mp3` | Spawn Music: Auld Lang Syne (Titan New Year 2027) | | | | |
| `sound/Titan2.1/Content/Items/22/newyear_auld_lang_syne.mp3` | Dispenser Music: Auld Lang Syne (Titan New Year 2027) | | | | |
| `sound/Titan2.1/Content/Items/81/newyear_auld_lang_syne.mp3` | Upgrade Station Music: Auld Lang Syne (Titan New Year 2027) | | | | |

## The recordings it is played with

Every note is a recording of a real instrument, from four free sets. All four
are CC0 1.0 (public domain dedication): they may be used, changed and sold
without a fee or a credit. The licence files were read at the commits below on
2 January 2027. Credit is given here anyway, with thanks.

| Set | Commit | Licence | Instruments used |
| --- | --- | --- | --- |
| [Versilian Studios Chamber Orchestra 2, Community Edition](https://github.com/sgossner/VSCO-2-CE) (Versilian Studios, Sam Gossner) | `52ceb8232052f43e60090dbdccc6eff7d0252ac2` | [CC0 1.0](https://github.com/sgossner/VSCO-2-CE/blob/52ceb8232052f43e60090dbdccc6eff7d0252ac2/LICENSE) | muted trumpet, trumpets, trombones, horns, tuba, violins, violas, cellos, double basses, harp, timpani, glockenspiel |
| [Versilian Community Sample Library](https://github.com/sgossner/VCSL) (Versilian Studios and contributors) | `7f9e4b50cf48d03092cbcb8091c77bc67cd81409` | [CC0 1.0](https://github.com/sgossner/VCSL/blob/7f9e4b50cf48d03092cbcb8091c77bc67cd81409/LICENSE) | Steinway B grand piano, tenor saxophone, suspended and clash cymbals |
| [Swirly Drums](https://github.com/sfzinstruments/karoryfer.swirly-drums) (Karoryfer Samples) | `c40dafe0011cb2e54c0c220ff0fa308a11fc60f5` | [CC0 1.0](https://github.com/sfzinstruments/karoryfer.swirly-drums/blob/c40dafe0011cb2e54c0c220ff0fa308a11fc60f5/license) | the drum kit, played with brushes |
| [Double Bass](https://github.com/sfzinstruments/dsmolken.double-bass) (D. Smolken) | `c2985eb647109d2a8f30a70071e3e163339d7396` | [CC0 1.0](https://github.com/sfzinstruments/dsmolken.double-bass/blob/c2985eb647109d2a8f30a70071e3e163339d7396/LICENSE) | the plucked walking bass |

## How it was made

`.github/workflows/new-year-music.yml` builds the files from this folder; the
numbers in the table above come from its run.

- The score: `score_opening.py` (orchestra, about 80 beats a minute),
  `score_band.py` (swing at 144: the tune on muted trumpet, brass answers, half a
  chorus each for tenor saxophone and piano), `score_finale.py` (everybody, a
  minor third higher, with a broad last line), `harmony.py` (chords and piano
  voicings), `drums.py`. `score.py` says who plays what, how loud and where they
  sit; `notation.py` explains how the notes are written. `score_check.py` checks
  ranges, chords, the tune and what hands can reach, and runs without any sample.
- The players: `samples.py` lists the recordings, `fetch.py` gets them,
  `sampler.py` and `render.py` play them: a softer or harder recording by
  loudness, never the same one twice in a row where there is a choice, slurs,
  scoops and falls, and small differences in time and loudness per player. The
  differences come from fixed seeds, so a new run plays the same performance.
- The mix: `mix.py` balances the stems and puts them in a computed concert hall
  and a small room. What rings past the last bar is folded onto the start, so the
  files loop without a seam. The item functions say `newyear_auld_lang_syne,` and
  the loop length from the table.
- The checks: `render.py`, `checks.py` and `build.py` measure the pitch of every
  note of the tune, the loudness, the peaks, the length and the seam, and fail
  the run when one is wrong.

Levels are those of the Christmas music: the spawn file is about -16 LUFS with a
-3.5 dBFS peak (the upgrade station plays the same file), the dispenser file is mono, about -14 LUFS with a -1 dBFS peak.
Both have no tags.

## Changing it

`fastdl-sync` never replaces a file, so a changed song needs a new file name:
change the score or the mix, set `NAME` in `build.py` and the names in this file,
start the workflow, and ship its `content.zip` in a new `content-*` release.
