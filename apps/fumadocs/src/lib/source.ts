import { remarkMdxMermaid } from "fumadocs-core/mdx-plugins";
import { remarkBlockId } from "fumadocs-core/mdx-plugins/remark-block-id";
import { llms, loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { applyMdxPreset } from "fumadocs-mdx/config";
import { defineDocs } from "fumadocs-mdx/macro";

import { hasGitHistory } from "./git-history";
import { toPlainMarkdown } from "./markdown";
import { openapi, openapiPages } from "./openapi";
import { operationsMarkdown } from "./openapi-document";
import { docsRoute, siteHref } from "./shared";

const docs = defineDocs({
	dir: "content/docs",
	docs: {
		// github-light (red/orange) and github-dark (comments) tokens fail WCAG AA
		// contrast on the code block background; these variants pass (e2e: axe).
		// The date of the page's last Git commit (page.data.lastModified), read
		// with `git log`. fumadocs-mdx fails the build when there is no git
		// binary (the Docker build stage), so it is on only inside a Git work
		// tree; a build without Git history gets no date rather than the copy
		// time. The cast keeps the page type: a page without a date has
		// lastModified undefined, which that type allows.
		lastModified: hasGitHistory() as true,
		mdxOptions: applyMdxPreset({
			// Remote images are still sized at build time, but a slow or failed
			// fetch leaves the image unsized instead of failing the build.
			remarkImageOptions: { external: { timeout: 15_000 }, onError: "ignore" },
			// ```mermaid code blocks become the <Mermaid> component; paragraphs,
			// list items and images get a stable id and data-block="feedback", so
			// a link or a feedback form can point at one block.
			remarkPlugins: [
				remarkMdxMermaid,
				[remarkBlockId, { addDataAttribute: "feedback" }],
			],
			rehypeCodeOptions: {
				defaultColor: false,
				themes: {
					dark: "github-dark-default",
					light: "github-light-high-contrast",
				},
			},
		}),
		postprocess: {
			includeProcessedMarkdown: true,
		},
		schema: pageSchema,
	},
	meta: {
		schema: metaSchema,
	},
});

// See https://fumadocs.dev/docs/headless/source-api for more info. The API
// reference pages under /docs/api come from the OpenAPI document (lib/openapi).
export const source = loader(
	{
		docs: docs.toFumadocsSource(),
		openapi: await openapiPages(),
	},
	{
		baseUrl: docsRoute,
		plugins: [lucideIconsPlugin(), openapi.loaderPlugin()],
	}
);

export type DocsSourcePage = ReturnType<typeof source.getPages>[number];

/** Markdown of a page; an API reference page is its route and, unless brief, its schema. */
export async function pageMarkdown(
	page: DocsSourcePage,
	{ brief = false } = {}
): Promise<string> {
	if (page.type === "openapi") {
		const props = page.data.getOpenAPIPageProps();
		const body = operationsMarkdown(
			page.data.getSchema().bundled,
			props.operations ?? [],
			{ brief }
		);
		return `# ${page.data.title} (${page.url})\n\n${body}`;
	}
	return `# ${page.data.title} (${page.url})

${toPlainMarkdown(await page.data.getText("processed"), siteHref)}`;
}

export const docsLlms = llms(source, {
	renderPage: (page) => pageMarkdown(page),
});

/** `llms-full.txt`: every guide in full, API reference pages as one route line each. */
export async function llmsFull(): Promise<string> {
	const pages = await Promise.all(
		source.getPages().map((page) => pageMarkdown(page, { brief: true }))
	);
	return pages.join("\n\n");
}
