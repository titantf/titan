# Louder sounds (#2811)

Louder copies of the Battle Cry and Medic Call files that measured more than
7 dB under the median of all 186 of them (-7.0 LUFS). Players could not hear
these in a fight. The copies hold the same clips as the item files they come
from and add nothing new, so the rights are as they were.

The sound files are not in git (the repo bans .mp3). They ship on FastDL from
the GitHub release `content-20261227-louder-sounds`, uploaded by
`.github/workflows/fastdl-content.yml`. FastDL never replaces a file, so each
copy has the old name with `_loud` behind it.

## Edits

Made stereo, raised towards -7.5 LUFS integrated (EBU R128) with a limiter at
about -1 dBFS, and written as 128 kbps 44.1 kHz MP3 without tags. The limiter
takes off 7 dB at most: more would make a short, sharp sound harsh, so five
files stay a little under the others. Clips under 3 s are looped for the
measurement, as for the meme sounds.

| File | LUFS before | LUFS now | Peak dBFS | sha256 |
| --- | --- | --- | --- | --- |
| `sound/Titan2.1/Content/Items/6/83_loud.mp3` | -19.5 | -8.9 | -1.7 | 3aca24c65282b05224c08d75a22934f9305e1575ba54fc2c5928fb406cac2cce |
| `sound/Titan2.1/Content/Items/6/744_loud.mp3` | -15.4 | -11.1 | -1.7 | b782b4a58c38d4b670173f1b657f041e7350d7d6b297b959668242cde18c23ea |
| `sound/Titan2.1/Content/Items/6/745_loud.mp3` | -17.5 | -8.2 | -0.2 | 9f517e6a4b3f0a4ce2d26c1227ea51f7d2616b35214af749e2cd87f66422f757 |
| `sound/Titan2.1/Content/Items/6/747_loud.mp3` | -21.2 | -7.9 | -1.1 | 9af9940a15ac94796a79a37fd4e66e500fad9626840a3c2e9a44fdff48fa0fd8 |
| `sound/Titan2.1/Content/Items/6/821_loud.mp3` | -14.6 | -11.8 | -1.3 | 5db0bdf5210d3534fc2692a3983f07821ec2ce7aab419ddd30e0f97026086798 |
| `sound/Titan2.1/Content/Items/6/822_loud.mp3` | -20.2 | -8.8 | -1.3 | 1ca8c670c7ff6cfd25f438b05ded47fc7f29c35080f760b8316176199dd2e907 |
| `sound/Titan2.1/Content/Items/7/1406_loud.mp3` | -16.8 | -7.9 | -1.5 | 06497521a604830bd8b2f62222c0be8c112ccb37934010b9a51402d76551419c |
| `sound/Titan2.1/Content/Items/6/1795_loud.mp3` | -14.6 | -10.7 | -1.4 | 7506246bddff080e4e456869063637c404612116181e8e88900331225af42ae3 |
| `sound/Titan2.1/Content/Items/6/1894_loud.mp3` | -14.8 | -9.4 | -1.3 | 04ebfce3309dad51d33f22eb8d975e7aa3a540532280fcc93fda0661c387b50d |
| `sound/Titan2.1/Content/Items/6/1906_loud.mp3` | -14.6 | -7.7 | -1.7 | 03c8e790049c85290685b4dd18e4c422a6024dbeefd273b77447b6a3745dc208 |
| `sound/Titan2.1/Content/Items/6/1907_loud.mp3` | -19.6 | -7.8 | -1.4 | 0f41535938fed392d29abbd94ba2dc5522e542b94629ad8e26bfbf7df9c27d8d |
| `sound/Titan2.1/Content/Items/6/2084_loud.mp3` | -15.8 | -10.1 | -0.9 | 58f22ef605abeaea648c56801219a0e3eb41aca61a45170464221f1467d307cd |

## How they reach players

- Game: `g_FastDlSounds` in `titan-effects/voice.sp` lists each file, and
  `worn.sp` offers those used on the server for download.
- Site and game: the job `ensure-released-items` moves the items to the new
  file once FastDL has it
  (`apps/server/src/services/inventory/louder-sounds.ts`).
