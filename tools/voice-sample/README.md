# Voice sample

The 28 spoken lines of Machine Attacks episode 1 with free preset voices, to hear
whether they are good enough (#7050, after the research in #1282). Nothing here
runs on a game server and nothing is published.

    gh workflow run voice-sample.yml --ref main
    gh run download <run id> -n voice-sample

The result has one WAV per line (`lines/`), the whole episode (`episode1.wav`) and
`table.md` with the time each line took.

- `episode1.json`: the episode file at one commit, the model at one revision, the
  voice of each class, words whose sound is spelled out, and the order of the scenes.
- **Timing.** A line starts where its subtitle starts
  (`game/custom/mvm/ma-talk/mvm_ma_ep1_3_v4.cfg`), or right after the line before it
  when that one is still spoken. Scenes follow each other with one second between
  them. In the game the "move on" lines and the boss line come one at a time, so
  their place in the whole episode is ours.
- Only Kokoro's own preset voices: we clone nobody, no TF2 voice and no real person.
  They speak American or British English, so there are no Russian, German, French,
  Scottish or Australian accents.

## Voices

Grades are the model maker's own ([VOICES.md](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/VOICES.md)).

| Class | Voice | English | Grade | Licence |
|---|---|---|---|---|
| Scout | [am_puck](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/am_puck.pt) | American | C+ | Apache-2.0 |
| Soldier | [am_fenrir](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/am_fenrir.pt) | American | C+ | Apache-2.0 |
| Pyro | [am_echo](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/am_echo.pt) | American | D | Apache-2.0 |
| Demoman | [bm_lewis](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/bm_lewis.pt) | British | D+ | Apache-2.0 |
| Heavy | [am_onyx](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/am_onyx.pt) | American | D | Apache-2.0 |
| Engineer | [am_michael](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/am_michael.pt) | American | C+ | Apache-2.0 |
| Medic | [bm_fable](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/bm_fable.pt) | British | C | Apache-2.0 |
| Sniper | [bm_daniel](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/bm_daniel.pt) | British | D | Apache-2.0 |
| Spy | [bm_george](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/voices/bm_george.pt) | British | C | Apache-2.0 |

The voices have no licence of their own. They are files of the model's repository,
whose [model card](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/README.md)
says Apache-2.0. The card says the model learned from public domain and openly
licensed sound and from sound made by closed speech services, but not which voice
came from what. Settle that before any of this ships with a game server.

## Licences of the tools

| Part | Licence |
|---|---|
| [Kokoro](https://github.com/hexgrad/kokoro/blob/main/LICENSE), the code | Apache-2.0 |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/README.md), the weights | Apache-2.0 |
| [Misaki](https://github.com/hexgrad/misaki/blob/main/LICENSE), text to sounds | Apache-2.0 |
| [en_core_web_sm](https://github.com/explosion/spacy-models/releases/tag/en_core_web_sm-3.8.0), spaCy's English model | MIT |
| [phonemizer](https://github.com/bootphon/phonemizer/blob/master/LICENSE) and [espeak-ng](https://github.com/espeak-ng/espeak-ng/blob/master/COPYING), for words the dictionary does not have | GPL-3.0, used on the build machine only and not handed on |

`requirements.txt` holds the exact versions. To renew it: `uv pip compile` for
Python 3.12 with `kokoro`, `soundfile`, `torch<2.16` (spaCy's tagger needs
`torch.jit.script`) and `transformers>=5.25` (older ones have known security problems). Kokoro 0.9.4 is from April 2025; `speak.py` stops when the weights no longer fit the packages.
