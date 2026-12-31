# Sounds at 44.1 kHz (#5037)

One Battle Cry and two ubercharge reactions that players downloaded as 48 kHz
MP3. The game plays MP3 at 44.1 or 22.05 kHz. The Titan Core pack and the game
servers had a 44.1 kHz copy already, but FastDL never replaces a file, so
players kept the old one. These are the same bytes as in the Core pack, under
the old name with `_44k` behind it. They add nothing new, so the rights are as
they were.

The sound files are not in git (the repo bans .mp3). They ship on FastDL from
the GitHub release `content-20261229-sounds-44k`, uploaded by
`.github/workflows/fastdl-content.yml`.

| File | sha256 |
| --- | --- |
| `sound/Titan2.1/Content/Items/6/2741_44k.mp3` | 852eaf0ae0366101b9723fb6c6d1582d0269160da1485fed3e44e76ad75b80ae |
| `sound/Titan2.1/Content/Items/9/1418_44k.mp3` | c70635e489141e2fcb059bbb595e9f160519c3c2ef2c1049b9d4b60c2061e54c |
| `sound/Titan2.1/Content/Items/9/1887_44k.mp3` | 9bd816e3454785e1b7c3740c08b4ce7e0cd618c16fa9e9f5856b53ec1f5b0534 |

## How they reach players

- Game: `g_FastDlSounds` in `titan-effects/voice.sp` lists each file, and
  `worn.sp` offers those used on the server for download.
- Site and game: the job `ensure-released-items` moves the items to the new
  file once FastDL has it
  (`apps/server/src/services/inventory/louder-sounds.ts`).
- The next old copy: `scripts/game/fastdl-check.ts` compares every file of
  `content-defaults.txt` with FastDL each day.
