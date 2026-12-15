import { remarkMdxMermaid } from "fumadocs-core/mdx-plugins";
import { createFromSource } from "fumadocs-core/search/server";
import { loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { applyMdxPreset } from "fumadocs-mdx/config";
import { defineDocs } from "fumadocs-mdx/macro";

import { DOCS_ROUTE } from "./shared";

/**
 * The player docs, compiled at build time by fumadocs-mdx (the macro is
 * expanded by the loader that `createMDX` adds in next.config.ts).
 *
 * The files are the ones of the docs app (`apps/fumadocs/content/docs`), so
 * both sites show the same pages until the docs app is retired. `dir` is
 * relative to apps/web and must stay a string literal (the macro reads it at
 * build time). The MDX options mirror apps/fumadocs/src/lib/source.ts.
 */
const docs = defineDocs({
	dir: "../fumadocs/content/docs",
	docs: {
		// github-light (red/orange) and github-dark (comments) tokens fail WCAG AA
		// contrast on the code block background; these variants pass.
		mdxOptions: applyMdxPreset({
			// Remote images are sized at build time; a slow or failed fetch
			// leaves the image unsized instead of failing the build.
			remarkImageOptions: { external: { timeout: 15_000 }, onError: "ignore" },
			// ```mermaid code blocks become the <Mermaid> component.
			remarkPlugins: [remarkMdxMermaid],
			rehypeCodeOptions: {
				defaultColor: false,
				themes: {
					dark: "github-dark-default",
					light: "github-light-high-contrast",
				},
			},
		}),
		schema: pageSchema,
	},
	meta: {
		schema: metaSchema,
	},
});

/** Pages, page tree and URLs of the docs, below `/docs`. */
export const docsSource = loader({
	baseUrl: DOCS_ROUTE,
	plugins: [lucideIconsPlugin()],
	source: docs.toFumadocsSource(),
});

/** Full-text index of every docs page (headings and paragraphs). */
export const docsSearch = createFromSource(docsSource);

export type DocsPage = NonNullable<ReturnType<typeof docsSource.getPage>>;
