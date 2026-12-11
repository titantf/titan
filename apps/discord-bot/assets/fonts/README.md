# Card fonts

The image cards (`src/cards`) are drawn with the website's fonts. satori needs static TTF
or OTF files, so these are static instances of the variable fonts in
`apps/web/src/app/fonts` (Fontsource Latin builds), made with fontTools:

```py
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
for src, axes, out in [
    ("HankenGrotesk-Variable.woff2", {"wght": 500}, "HankenGrotesk-Medium.ttf"),
    ("HankenGrotesk-Variable.woff2", {"wght": 700}, "HankenGrotesk-Bold.ttf"),
    ("MonaSans-Variable.woff2", {"wght": 800, "wdth": 120}, "MonaSans-ExtraBoldWide.ttf"),
]:
    font = instantiateVariableFont(TTFont(src), axes, updateFontNames=False)
    font.flavor = None  # plain TTF, satori cannot read WOFF2
    font.save(out)
```

- `HankenGrotesk-Medium.ttf`, `HankenGrotesk-Bold.ttf`: Hanken Grotesk, © The Hanken Grotesk Project Authors (https://github.com/marcologous/hanken-grotesk)
- `MonaSans-ExtraBoldWide.ttf`: Mona Sans, © 2023 GitHub, Inc. (https://github.com/github/mona-sans)

All under the SIL Open Font License 1.1:
https://openfontlicense.org/open-font-license-official-text/

Names in other scripts fall back to Noto Sans Bold and Droid Sans Fallback from Alpine's
`font-noto` and `font-droid-nonlatin` packages; the Dockerfile copies just those two files.
Both are free fonts (OFL 1.1 and Apache 2.0).
