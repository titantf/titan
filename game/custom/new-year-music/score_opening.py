"""The opening: eight slow bars for orchestra in F. Horns have the tune, then the violins in octaves."""
from notation import line

START = 1  # the first bar; the horns' pickup is beat 0

HORN_TUNE = line(0, """C3:1 | F3:1.5 F3:.5 F3:1 A3:1 | G3:1.5 F3:.5 G3:1 A3:1 | F3:1.5 F3:.5 A3:1 C4:1 | D4:3 r:1""", 17)
VIOLINS_1 = line(START, """
    C5:2 D5:2 | D5:2 E5:2 | F5:2 Eb5:2 | D5:2 F5:1 D6:1 |
    C6:1.5 A5:.5 A5:1 F5:1 | G5:1.5 F5:.5 G5:1 A5:1 | F5:1.5 D5:.5 D5:1 C5:1 | F5:3 r:1""", 32)
VIOLINS_2 = line(START, """
    A4:2 A4:2 | Bb4:2 Bb4:2 | C5:2 A4:2 | A4:2 Ab4:1 D5:1 |
    C5:1.5 A4:.5 A4:1 F4:1 | G4:1.5 F4:.5 G4:1 A4:1 | F4:1.5 D4:.5 D4:1 C4:1 | F4:3 r:1""", 32)
VIOLAS = line(START, """
    F4:2 F4:2 | F4:2 G4:2 | A4:2 G4:2 | F4:2 D4:2 |
    F4:2 D4:2 | D4:2 E4:2 | D4:2 D4:1 E4:1 | C4:2 D4:1 r:1""", 32)
CELLOS = line(START, """
    F2:2 D3:2 | G2:2 C3:2 | F2:2 A2:2 | Bb2:2 B2:2 |
    C3:2 D3:2 | G2:2 C3:2 | Bb2:2 G2:1 C3:1 | F2:2 C3:1 r:1""", 32)
BASSES = line(START, """
    F1:2 D2:2 | G1:2 C2:2 | F1:2 A1:2 | Bb1:2 B1:2 |
    C2:2 D2:2 | G1:2 C2:2 | Bb1:2 G1:1 C2:1 | F1:2 C2:1 r:1""", 32)
# From bar 5 the horns leave the tune to the violins and answer below them.
HORN_1 = line(START + 16, "A3:2 D4:2 | D4:2 C4:2 | D4:3 Bb3:1 | A3:2 Bb3:1 r:1", 16)
HORN_2 = line(START + 16, "F3:2 A3:2 | Bb3:2 Bb3:2 | Bb3:2 Bb3:1 G3:1 | F3:2 G3:1 r:1", 16)
HARP = line(START, """
    F2:.5 C3:.5 A3:.5 C4:.5 D3:.5 A3:.5 C4:.5 F4:.5 | G2:.5 D3:.5 Bb3:.5 D4:.5 C3:.5 G3:.5 Bb3:.5 E4:.5 |
    F2:.5 C3:.5 A3:.5 F4:.5 A2:.5 Eb3:.5 G3:.5 C4:.5 | Bb2:.5 F3:.5 A3:.5 D4:.5 B2:.5 F3:.5 Ab3:.5 D4:.5 |
    C3:.5 A3:.5 C4:.5 F4:.5 D3:.5 A3:.5 C4:.5 F4:.5 | G2:.5 D3:.5 Bb3:.5 F4:.5 C3:.5 G3:.5 Bb3:.5 E4:.5 |
    Bb2:.5 F3:.5 A3:.5 D4:.5 G2:.5 Bb3:.5 C3:.5 G3:.5 | F2:.5 C3:.5 F3:.5 A3:.5 C4:.25 D4:.25 F4:.25 G4:.25 r:1""", 32)
