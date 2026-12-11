# titan.tf Docs (`apps/fumadocs`)

Help, rules, commands, FAQ, economy guides and legal pages for titan.tf, built with
[Fumadocs](https://fumadocs.dev) on Next.js. Monochrome theme (Geist Sans/Mono, light and
dark) mirroring `packages/ui/src/styles/globals.css`.

```bash
bun run dev          # http://localhost:4000
bun run build
bun run check-types
```

## Environment

| Variable | Default | Used for |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3001` | Nav links and `<SiteLink>` links back to the main web app |
| `NEXT_PUBLIC_DOCS_URL` | `http://localhost:4000` | `metadataBase` (OG images). The web app links here. |

## Content

MDX lives in `content/docs/`; each folder has a `meta.json` controlling sidebar order.
Besides the default Fumadocs MDX components (`Card(s)`, `Callout`), pages can use
`Tabs`/`Tab`, `Steps`/`Step`, `Accordions`/`Accordion` and `SiteLink` (a link to a path on
the main site, e.g. `<SiteLink href="/commands">`) without importing them.

Pictures and diagrams are pre-rendered SVG, one light and one dark file per figure in
`public/figures/` (`<name>.light.svg`, `<name>.dark.svg`), listed with size and alt text in
`src/lib/figures.ts` and shown with `<Figure name="<name>" />`. There is no Mermaid or
Excalidraw renderer in the app: render a diagram to standalone SVG first.

Docs live at `/docs/*`; search is served by `app/api/search/route.ts`.
