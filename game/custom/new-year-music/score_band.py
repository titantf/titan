"""The swing band in F: two choruses' worth of tune for the muted trumpet, then a solo for tenor sax and piano.

A = the verse, B = the chorus, both on the muted trumpet; SAX = eight bars of solo on the verse; KEYS = eight bars of
piano solo on the chorus, with the brass building up to the key change.
"""
from notation import line

A, B, SAX, KEYS = 33, 65, 97, 129

MUTED_TRUMPET = line(A - 1, """C4:1 |
    F4:1.5 F4:1 F4:.5 A4:1 | G4:1.5 F4:.5 G4:1 A4:.5 F4:1.5
    F4:.5 A4:1 C5:1 D5:3.5* D5:1 |
    C5:1.5 A4:1 A4:.5' F4:1 | G4:1.5 F4:.5 G4:1 A4:.5 F4:1.5
    D4:.5 D4:1 C4:1 F4:3.5* D5:1 |
    C5:1.5* A4:1 A4:.5' F4:1 | G4:1.5 F4:.5 G4:1 D5:.5 C5:1.5
    A4:.5 A4:1 C5:1 D5:2.5* r:1 D5:1 |
    C5:1.5 A4:1 A4:.5' F4:1 | G4:1.5 F4:.5 G4:1 A4:.5 F4:1.5
    D4:.5 D4:1 C4:1 F4:3.5* r:1""", 65)

TENOR_SAX = line(SAX - 1.5, """C4:.5 D4:.5 F4:.5 |
    A4:1.5* G4:.5 F4:.5 D4:.5. r:.5 C4:.5 | Bb3:.5 D4:.5 F4:.5 A4:.5 G4:.5 E4:.5 Db4:.5 C4:.5 |
    A3:.5 C4:.5 F4:.5 G4:.5 A4:1> r:.5 C5:.5 | D5:1.5* Bb4:.5 Ab4:.5 F4:.5 D4:.5 B3:.5 |
    C4:.5 F4:.5 A4:.5 C5:.5 Bb4:.3333 A4:.3333 F#4:.3334 Eb4:.5 D4:.5 | Bb3:.5 D4:.5 G4:1> r:.5 F4:.5 G4:.5 Bb4:.5 |
    Ab4:1* G4:.5 E4:.5 Db4:.5 C4:.5 Bb3:.5 G3:.5 | A3:1 C4:.5 D4:.5 F4:1* r:1""", 33.5)

PIANO_SOLO = line(KEYS - 1, """C5:.5 D5:.5 |
    E5:.5 G5:.5 E5:.5 C5:.5 Eb5:.5 C5:.5 A4:.5 F#4:.5 | G4:.5 Bb4:.5 D5:.5 F5:.5 E5:1> r:.5 G5:.5 |
    Bb5:.5 G5:.5 Eb5:.5 D5:.5 C5:.3333 Eb5:.3333 C5:.3334 A4:1 | D5:.5 F5:.5 A5:1> Ab5:.5 F5:.5 D5:.5 B4:.5 |
    C5+F5+A5:1.5 C5+F5+A5:.5. Bb4+C5+F5:1> Bb4+C5+F5:.5. r:.5 | G5:.5 F5:.5 D5:.5 Bb4:.5 A4:.5 Bb4:.5 C5:.5 E5:.5 |
    F5:1> C5:.5 D5:.5 Eb5:.5 B4:.5 Ab4:.5 F4:.5 | F4:.5 Ab4:.5 Db5:.5 F5:.5 G4+Db5+E5:1.5> r:.5""", 33)

# Three trumpets and three trombones, each chord written from the bottom up.
TRUMPETS = (
    line(B + 12, "r:.5 D4+F4+A4:.5. r:.5 D4+F4+Ab4:1> r:1.5", 4)
    + line(B + 28, "r:.5 F4+A4+D5:.5. r:.5 F4+Ab4+D5:1>\\ r:1.5", 4)
    + line(KEYS + 12, "r:3.5 C4+F4+A4:.5.", 4)
    + line(KEYS + 24, "r:1.5 F4+B4+Eb5:.5.> r:2 | F4+Ab4+Db5:.5. r:.5 F4+Ab4+Db5:.5. G4+Db5+E5:1.5<", 7)
)
TROMBONES = (
    line(A + 12, "r:.5 D3+A3+C4:.5. r:.5 D3+Ab3+B3:1.5> r:1", 4)
    + line(A + 28, "r:.5 C3+G3+D4:.5. C3+A3+D4:1> r:.5 C3+F#3+Eb4:.5. r:1", 4)
    + line(B, """
        C3+G3+B3:2 C3+F#3+Bb3:2 | Bb2+F3+A3:2 Bb2+E3+A3:2 | Bb2+Eb3+G3:2 Eb3+G3+A3:1.5 r:.5 |
        r:.5 D3+A3+C4:.5. r:.5 D3+Ab3+B3:1> r:1.5 | C3+F3+A3:2 C3+F#3+Bb3:2 | Bb2+F3+A3:2 Bb2+E3+A3:2 |
        D3+F3+Bb3:2 Bb2+F3+A3:1 Bb2+E3+G3:1 | r:.5 C3+G3+A3:.5. r:.5 Bb2+D3+Ab3:1>\\ r:1.5""", 32)
    + line(SAX + 16, """
        r:1.5 C3+F#3+Bb3:2.5< | r:.5 Bb2+F3+A3:.5. r:3 | r:1.5 Bb2+E3+Ab3:2.5< | r:.5 C3+G3+D4:.5. r:3""", 16)
    + line(KEYS + 12, "r:3.5 C3+G3+A3:.5.", 4)
    + line(KEYS + 24, "r:1.5 F3+B3+Eb4:.5.> r:2 | Db3+F3+Ab3:.5. r:.5 Db3+F3+Ab3:.5. Db3+G3+B3:1.5< Db3+G3+C4:1", 8)
)

# Soft strings come in under the chorus.
VIOLINS_1 = line(B, """
    G5:2 A5:2 | Bb5:2 A5:2 | G5:2 Eb5:2 | F5:2 Ab5:2 | A5:4 | Bb5:2 A5:2 | F5:2 G5:2 | A5:2 r:2""", 32)
VIOLINS_2 = line(B, """
    C5:2 C5:2 | D5:4 | Bb4:2 A4:2 | A4:2 B4:2 | C5:4 | D5:2 E5:2 | D5:3 E5:1 | D5:2 r:2""", 32)
VIOLAS = line(B, """
    E4:2 Eb4:2 | F4:2 E4:2 | Eb4:4 | F4:4 | F4:2 Eb4:2 | F4:2 E4:2 | D4:2 F4:1 E4:1 | C4:2 r:2""", 32)
CELLOS = line(B, """
    G3:2 F#3:2 | F3:2 E3:2 | Bb3:2 A3:2 | A3:2 Ab3:2 | A3:2 F#3:2 | F3:2 E3:2 | D3:2 F3:1 E3:1 | A3:2 r:2""", 32)

# The walking bass, a line of its own through every bar.
WALK = line(A, """
    F2:1 C2:1 D2:1 F#2:1 | G2:1 Bb2:.5 G2:.5. C2:1 E2:1 | F2:1 C2:1 Eb2:1 A2:1 | Bb2:1 F2:1 B1:1 D2:1 |
    C2:1 F2:1 D2:1 F#2:1 | G2:1 D2:1 C2:1 E2:.5 C2:.5. | D2:1 F2:1 G2:1 C2:1 | F2:1 C2:1 D2:1 G#2:1 |
    A2:1 E2:1 D2:1 F#2:1 | G2:1 Bb2:1 C3:.5 C3:.5. B2:1 | C3:1 G2:1 F2:1 A2:1 | Bb2:1 F2:1 B2:1 D3:1 |
    C3:1 A2:1 D2:1 F#2:.5 D2:.5. | G2:1 F2:1 E2:1 C2:1 | Bb1:1 D2:1 G2:1 C2:1 | F2:1 A2:1 Bb2:1 E2:1 |
    F2:1 E2:1 D2:1 F#2:1 | G2:1 D3:1 C3:1 E2:1 | F2:1 G2:1 A2:.5 F2:.5. A2:1 | Bb2:1 Ab2:1 B2:1 D3:1 |
    C3:1 F2:1 D2:1 F#2:1 | G2:1 A2:1 Bb2:1 D3:1 | C3:1 Bb2:1 G2:1 E2:.5 C2:.5. | F2:1 A2:1 D3:1 Ab2:1 |
    A2:1 C3:1 D3:1 F#2:1 | G2:1 Bb2:1 C3:.5 G2:.5. D3:1 | Eb3:1 C3:1 F2:1 A2:1 | Bb2:1 F2:1 B2:1 D3:1 |
    C3:1 A2:1 D2:1 F#2:1 | G2:1 F2:1 E2:1 C2:1 | F2:1 A2:1 Db3:1 Ab2:1 | Bb2:1 F2:1 Eb2:1 G2:1""", 128)
