"""The finish in A flat: the chorus for the whole orchestra in swing time, then its last line once more, broad."""
from notation import line

SWING, TAG = 161, 193

TRUMPETS = line(SWING - 1, """G4+Db5+F5:1> |
    G4+Bb4+Eb5:1.5> Eb4+G4+C5:.5 Eb4+A4+C5:1' Db4+Eb4+Ab4:1 | Db4+F4+Bb4:1.5> Db4+F4+Ab4:.5 Db4+G4+Bb4:1 G4+Db5+F5:.5>
    Gb4+Bb4+Eb5:1.5 Eb4+Gb4+C5:.5 Gb4+Bb4+C5:1' Gb4+C5+Eb5:1 Ab4+C5+F5:2.5> r:1 Ab4+B4+F5:1> |
    Ab4+C5+Eb5:1.5> Eb4+Ab4+C5:.5 Eb4+A4+C5:1' Db4+Eb4+Ab4:1 | Db4+F4+Bb4:1.5> Db4+F4+Ab4:.5 Db4+G4+Bb4:1 Db4+G4+C5:.5
    C4+F4+Ab4:1.5> Ab3+C4+F4:.5 Ab3+Db4+F4:1' G3+Db4+Eb4:1 B3+D#4+G#4:2.5> r:1 Ab4+Db5+F5:1>""", 33) + line(TAG, """
    Ab4+C5+Eb5:1.5> Eb4+Ab4+C5:.5 F4+Ab4+C5:1' C4+Eb4+Ab4:1 | Db4+F4+Bb4:1.5> Db4+F4+Ab4:.5 F4+Ab4+Bb4:1 Db4+G4+C5:1 |
    C4+F4+Ab4:1.5> Ab3+Db4+F4:.5 Ab3+Db4+F4:1' G3+Db4+Eb4:1 | C4+Eb4+Ab4:4>""", 16)
TROMBONES = line(SWING, """
    Eb3+Bb3+D4:1> r:.5 Eb3+A3+Db4:2 r:.5 | Db3+Ab3+C4:1> r:.5 Db3+G3+C4:2 r:.5 |
    Db3+Gb3+Bb3:1> r:.5 C3+Gb3+Bb3:2 r:.5 | r:.5 F3+Ab3+C4:.5.> r:.5 F3+Ab3+B3:2.5< |
    Eb3+Ab3+C4:1> r:.5 Eb3+A3+Db4:2 r:.5 | Db3+Ab3+C4:1> r:.5 Db3+G3+C4:2 r:.5 |
    F3+Ab3+C4:1.5> r:.5 Db3+F3+Ab3:1 Db3+G3+Bb3:1 | E3+G#3+B3:2> Db3+Ab3+Bb3:2< |
    Eb3+Ab3+C4:2> Eb3+Ab3+C4:2 | Db3+Ab3+C4:2 Db3+Ab3+Bb3:1 Db3+G3+Bb3:1 |
    F3+Ab3+C4:2 Db3+F3+Ab3:1 Db3+G3+Bb3:1 | Eb3+Ab3+C4:4>""", 48)
TUBA = line(SWING + 24, "Db2:2 Bb1:1 Eb2:1 | E2:2 Eb2:2 | Eb2:2 F2:2 | Bb1:2 Eb2:2 | Db2:2 Eb2:2 | Ab1:4>", 24)
HORN_1 = line(SWING, """
    Bb3:2 A3:2 | Ab3:2 G3:2 | Bb3:2 C4:2 | r:.5 Ab3:.5 C4:1 D4:2> | C4:2 A3:2 | Ab3:2 G3:2 |
    F3:2 Ab3:1 G3:1 | G#3:2 Ab3:2 | C4:1 Eb4:1 C4:2 | Db4:2 Eb4:1 Db4:1 | C4:2 Ab3:1 G3:1 | F3:4""", 48)
HORN_2 = line(SWING, """
    G3:2 Eb3:2 | F3:2 Db3:2 | Gb3:4 | r:.5 F3:.5 Ab3:1 B3:2> | Ab3:2 Eb3:2 | Db3:4 |
    Db3:2 Db3:2 | E3:2 Db3:2 | Ab3:2 Ab3:2 | F3:2 Ab3:1 G3:1 | F3:3 Db3:1 | C3:4""", 48)
VIOLINS_1 = line(SWING - 1, """F6:1 |
    Eb6:1.5 C6:.5 C6:1 Ab5:1 | Bb5:1.5 Ab5:.5 Bb5:1 F6:1 | Eb6:1.5 C6:.5 C6:1 Eb6:1 | F6:3 F6:1 |
    Eb6:1.5 C6:.5 C6:1 Ab5:1 | Bb5:1.5 Ab5:.5 Bb5:1 C6:1 | Ab5:1.5 F5:.5 F5:1 Eb5:1 | G#5:3 F6:1 |
    Eb6:1.5 C6:.5 C6:1 Ab5:1 | Bb5:1.5 Ab5:.5 Bb5:1 C6:1 | Ab5:1.5 F5:.5 F5:1 Eb5:1 | Ab5:4""", 49)
VIOLINS_2 = line(SWING, """
    Eb5:1.5 C5:.5 C5:1 Ab4:1 | Bb4:1.5 Ab4:.5 Bb4:1 F5:1 | Eb5:1.5 C5:.5 C5:1 Eb5:1 | F5:3 F5:1 |
    Eb5:1.5 C5:.5 C5:1 Ab4:1 | Bb4:1.5 Ab4:.5 Bb4:1 C5:1 | Ab4:1.5 F4:.5 F4:1 Eb4:1 | G#4:3 F5:1 |
    Eb5:1.5 C5:.5 C5:1 Ab4:1 | Bb4:1.5 Ab4:.5 Bb4:1 C5:1 | Ab4:1.5 F4:.5 F4:1 Eb4:1 | Eb5:4""", 48)
VIOLAS = line(SWING, """
    G4:2 Eb4:2 | F4:2 G4:2 | Gb4:4 | Ab4:4 | Ab4:2 Eb4:2 | F4:2 G4:2 | F4:2 Db4:2 | D#4:2 Db4:2 |
    Ab4:2 F4:2 | F4:2 Ab4:1 G4:1 | F4:2 Db4:2 | C4:4""", 48)
CELLOS = line(SWING, """
    C3:2 F2:2 | Bb2:2 Eb3:2 | Eb3:2 Ab2:2 | Db3:2 D3:2 | Eb3:2 F2:2 | Bb2:2 Eb3:2 | Db3:2 Bb2:1 Eb3:1 | E3:2 Eb3:2 |
    Eb2:2 F2:2 | Bb2:2 Eb2:2 | Db3:2 Eb2:2 | Ab2:4""", 48)
BASSES = line(TAG, "Eb2:2 F2:2 | Bb1:2 Eb2:2 | Db2:2 Eb2:2 | Ab1:4", 16)
HARP = line(TAG, """
    Eb3:.5 Ab3:.5 C4:.5 Eb4:.5 F3:.5 Ab3:.5 C4:.5 Eb4:.5 | Bb2:.5 F3:.5 Ab3:.5 Db4:.5 Eb3:.5 Ab3:.5 G3:.5 Db4:.5 |
    Db3:.5 F3:.5 Ab3:.5 C4:.5 Eb3:.25 Ab3:.25 Db4:.25 F4:.25 G4:.25 Bb4:.25 Db5:.25 G5:.25 |
    Ab2+Eb3+Ab3+C4+Eb4+Ab4+C5:4""", 16)
GLOCK = line(TAG + 12, "Ab5:.3333 C6:.3333 Eb6:.3334 Ab6:3", 4)

WALK = line(SWING, """
    C3:1 G2:1 F2:1 A2:1 | Bb2:1 Db3:1 Eb3:1 D3:1 | Eb3:1 Bb2:1 Ab2:1 C3:1 | Db3:1 Ab2:1 D3:1 F3:1 |
    Eb3:1 C3:1 F2:1 A2:1 | Bb2:1 Ab2:1 G2:1 Eb2:1 | Db2:1 F2:1 Bb2:1 Eb2:1 | E2:1 B2:1 Eb2:2 |
    Eb2:2 F2:2 | Bb1:2 Eb2:2 | Db2:2 Eb2:2 | Ab1:4""", 48)
PIANO = line(TAG, """
    Ab2+Eb3+C4+Eb4+Ab4:2 F2+C3+Ab3+C4+Eb4:2 | Bb2+F3+Ab3+Db4+F4:2 Eb2+Db3+Ab3+Bb3+F4:1 Eb2+Db3+G3+C4+Eb4:1 |
    Db2+Ab2+F3+C4+Eb4:2 Eb2+Db3+F3+Ab3+Db4:1 Eb2+Db3+G3+Bb3+Eb4:1 | Ab1+Eb2+C3+Ab3+C4+Eb4+Ab4:4""", 16)
