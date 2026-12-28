# Fonts

The `Variable` files are the Latin variable builds published by Fontsource,
under the SIL Open Font License 1.1.

- `HankenGrotesk-Variable.woff2`: Hanken Grotesk, © The Hanken Grotesk Project Authors (https://github.com/marcologous/hanken-grotesk)
- `MonaSans-Variable.woff2`: Mona Sans (weight and width axes), © 2023 GitHub, Inc. (https://github.com/github/mona-sans)
- `BigShoulders-Variable.woff2`: Big Shoulders, © The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders)

License text: https://openfontlicense.org/open-font-license-official-text/

## Core and Rest

The site sends Hanken Grotesk and Mona Sans in two files each, cut from the
`Variable` file without changing a letter, an axis or a feature. `Core` has the
letters, digits and marks of English text; every page uses it. `Rest` has all
the others; its `unicode-range` in `../fonts.ts` says which, so a browser
fetches it only for a page that shows one. Only the core of Hanken Grotesk is
preloaded: the larger one of Mona Sans held back the first paint on a phone.

Made with fontTools (`pip install fonttools brotli`), here for Mona Sans:

```sh
pyftsubset MonaSans-Variable.woff2 --output-file=MonaSans-Core.woff2 \
  --unicodes="U+20-7E,U+A0,U+B7,U+D7,U+2013-2014,U+2018-2019,U+201C-201D,U+2022,U+2026,U+20AC" \
  --layout-features='*' --name-IDs='*' --flavor=woff2
```

`Rest` is the same with the `unicode-range` of `../fonts.ts`. A letter in
neither list shows in the system's own font: change them together.
