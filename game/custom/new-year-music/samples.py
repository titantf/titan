"""The recordings the song is played with. Every set is CC0 1.0, read at the pinned commit on 2 January 2027."""
import re
from typing import NamedTuple

SETS = {
    "vsco": ("sgossner/VSCO-2-CE", "52ceb8232052f43e60090dbdccc6eff7d0252ac2"),
    "vcsl": ("sgossner/VCSL", "7f9e4b50cf48d03092cbcb8091c77bc67cd81409"),
    "swirly": ("sfzinstruments/karoryfer.swirly-drums", "c40dafe0011cb2e54c0c220ff0fa308a11fc60f5"),
    "rubner": ("sfzinstruments/dsmolken.double-bass", "c2985eb647109d2a8f30a70071e3e163339d7396"),
}
# Who plays in which of the jobs that run side by side.
GROUPS = {
    "strings": ("violins", "violas", "cellos", "basses", "harp"),
    "brass": ("trumpet", "trombone", "horn", "tuba"),
    "rhythm": ("piano", "pizz"),
    "front": ("harmon", "tenor", "kit", "orchestra", "glock"),
}


class Folder(NamedTuple):
    source: str
    path: str
    name: str  # what a file's name says: note, oct, layer (soft to loud), take, drum, mic
    low: int = 60  # the note the set calls C3
    seconds: float = 9.0  # how much of each recording is kept
    struck: bool = False  # starts at once and dies away (piano, harp, plucked bass, drums)
    keep: tuple = (0, 127)  # only notes in this range are fetched


NOTE = r"(?:^|_)(?P<note>[A-G]#?)(?P<oct>\d)_"
SUS = NOTE + r"v(?P<layer>\d)(?:_(?:rr)?(?P<take>\d))?"
ONE = lambda path, name=SUS, **more: Folder("vsco", path, name, **more)
SAX = "Aerophones/Reed Aerophones/Tenor Saxophone/"
DRUM = lambda folder, name, **more: Folder("swirly", f"Samples/{folder}", name, struck=True, **more)
HIT = r"_vl(?P<layer>\d+)_rr(?P<take>\d)(?:_(?P<mic>top|btm|beater|reso))?\.wav$"

INSTRUMENTS = {
    "harmon": {"long": ONE("Brass/Trumpet/harmonM-sus")},
    "trumpet": {"long": ONE("Brass/Trumpet/susvib"), "middle": ONE("Brass/Trumpet/sus"), "short": ONE("Brass/Trumpet/stac", seconds=2)},
    "trombone": {"long": ONE("Brass/Tenor Trombone/sus"), "middle": ONE("Brass/Tenor Trombone/sus"),
                 "short": ONE("Brass/Tenor Trombone/stac", seconds=2)},
    "horn": {"long": ONE("Brass/F Horn/sus")},
    "tuba": {"long": ONE("Brass/Tuba/sus")},
    "tenor": {"long": Folder("vcsl", SAX + "Vibrato", NOTE + r"var(?P<take>\d)"),
              "middle": Folder("vcsl", SAX + "Non-Vibrato", NOTE + r"vl(?P<layer>\d)_rr(?P<take>\d)"),
              "short": Folder("vcsl", SAX + "Staccato", NOTE + r"vl(?P<layer>\d)_rr(?P<take>\d)", seconds=2)},
    "violins": {"long": ONE("Strings/Violin Section/susVib")},
    "violas": {"long": ONE("Strings/Viola Section/susvib")},
    "cellos": {"long": ONE("Strings/Cello Section/susvib")},
    "basses": {"long": ONE("Strings/Solo Contrabass/SusVib")},
    "harp": {"long": ONE("Strings/Harp", r"_(?P<note>[A-G])(?P<oct>\d)_", low=48, struck=True)},
    "glock": {"long": ONE("Percussion/Glock", r"^glock_medium_(?P<note>[CG])(?P<oct>\d)\.wav$", struck=True)},
    "piano": {"long": Folder("vcsl", "Chordophones/Zithers/Grand Piano, Steinway B/Sus", NOTE + r"vl(?P<layer>\d)_rr(?P<take>\d)", low=48,
                             seconds=6, struck=True, keep=(30, 86))},
    "pizz": {"long": Folder("rubner", "pizz", r"^pizz_(?P<note>[a-g]b?)(?P<oct>\d)_(?P<layer>[pmf])(?P<take>[a-d])\.wav$", low=48, seconds=4,
                            struck=True)},
    "kit": {
        "brush": DRUM("snare_main", r"^(?P<drum>snare_hit)" + HIT), "snare": DRUM("snare_edge", r"^(?P<drum>snare_edge)" + HIT),
        "stir": DRUM("snare_stir", r"^(?P<drum>stir)_dl3(?P<mic>_skin)?_rr(?P<take>\d)\.wav$"),
        "ride": DRUM("ride", r"^(?P<drum>ride)" + HIT), "hat_foot": DRUM("hat_foot", r"^(?P<drum>hh_foot)" + HIT),
        "kick": DRUM("marching_kick", r"^(?P<drum>marching_kick)" + HIT), "crash": DRUM("crash", r"^(?P<drum>crash)" + HIT),
        "tom_low": DRUM("tom_floor", r"^(?P<drum>tom_floor)" + HIT), "tom_high": DRUM("tom_mhi", r"^(?P<drum>tom_mhi)" + HIT),
    },
    "orchestra": {
        "timpani": ONE("Percussion/Timpani", r"^Timpani(?P<drum>\d)_Hit_v(?P<layer>\d)_rr(?P<take>\d)_Sum", struck=True),
        # Without the fifth drum's rolls: they have no clear pitch.
        "timpani_roll": ONE("Percussion/Timpani/Rolls", r"^Timpani(?P<drum>[1-4])_Roll_v(?P<layer>\d)_rr(?P<take>\d)_Sum"),
        "swell_long": Folder("vcsl", "Idiophones/Struck Idiophones/Suspended Cymbal 1", r"^(?P<drum>susCymb1_cresc_4s)\.wav$", seconds=12),
        "swell": Folder("vcsl", "Idiophones/Struck Idiophones/Suspended Cymbal 1", r"^(?P<drum>susCymb1_cresc_2s)\.wav$", seconds=10),
        "clash": Folder("vcsl", "Idiophones/Struck Idiophones/Clash Cymbals 2", r"^(?P<drum>cymbal_crash2)_(?P<layer>mp|f|fff)(?P<take>\d)\.wav$",
                        struck=True),
    },
}
# The drums' files carry no note. These are the ones in the set's own Timpani.sfz.
TIMPANI = {"1": 42, "2": 46, "3": 49, "4": 52, "5": 54}
STEPS = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11}
LOUDER = {"pp": 0, "p": 1, "mp": 2, "m": 3, "mf": 4, "f": 5, "ff": 6, "fff": 7}


def read_name(folder, filename):
    """(note or None, layer, take, drum, mic) as the file's name says, or None for a file that is not used."""
    found = re.search(folder.name, filename)
    if not found:
        return None
    has = {"note": None, "layer": None, "take": None, "drum": None, "mic": None, **found.groupdict()}
    pitch = None
    if has["note"]:
        name = has["note"][0].upper() + has["note"][1:]
        pitch = STEPS[name] + 12 * (int(has["oct"]) - 3) + folder.low
        if not folder.keep[0] <= pitch <= folder.keep[1]:
            return None
    elif filename.startswith("Timpani"):
        pitch = TIMPANI[has["drum"]]
    layer = has["layer"] or "0"
    return pitch, int(layer) if layer.isdigit() else LOUDER[layer], has["take"] or "1", has["drum"] or "", has["mic"] or ""
