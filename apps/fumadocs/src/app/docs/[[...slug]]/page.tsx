import { findNeighbour, type Item } from "fumadocs-core/page-tree";
import { buttonVariants } from "fumadocs-ui/components/ui/button";
import {
	DocsBody,
	DocsDescription,
	DocsPage,
	DocsTitle,
	MarkdownCopyButton,
	PageFooter,
	PageLastUpdate,
	ViewOptionsPopover,
} from "fumadocs-ui/layouts/docs/page";
import { createRelativeLink } from "fumadocs-ui/mdx";
import { TextIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { OpenAPIPage } from "@/components/api-page";
import { JsonLd } from "@/components/json-ld";
import { DocLink, getMDXComponents } from "@/components/mdx";
import { SiteFooter } from "@/components/site-footer";
import { docsPageJsonLd } from "@/lib/json-ld";
import { pickOperations } from "@/lib/openapi-document";
import { pagesToPrerender } from "@/lib/prerender";
import { appName, getPageImageUrl, getPageMarkdownUrl } from "@/lib/shared";
import { type DocsSourcePage, source } from "@/lib/source";

/** What a card of the page footer shows. */
const cardOf = (item: Item | undefined) =>
	item && { description: item.description, name: item.name, url: item.url };

/**
 * Previous and next page, then the site footer, as on the site's reading
 * pages. The menu in the browser has no descriptions (lib/menu-tree), so the
 * two pages are looked up here.
 */
function pageFooter(url: string) {
	const { next, previous } = findNeighbour(source.getPageTree(), url);
	return {
		component: (
			<>
				<PageFooter
					items={{ next: cardOf(next), previous: cardOf(previous) }}
				/>
				<SiteFooter />
			</>
		),
	};
}

/** A guide's title, set like a site page title (PageHeader in apps/web). */
const GUIDE_TITLE_CLASS =
	"text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]";
/** An API page's title is a whole sentence: its own case, and smaller. */
const API_TITLE_CLASS =
	"text-balance font-bold font-display text-[1.375rem] leading-tight md:text-[1.75rem]";

/**
 * The buttons under a title: a name stays on one line (the row wraps on a
 * narrow phone), and a finger gets 44px.
 */
const ACTION_CLASS = "whitespace-nowrap pointer-coarse:min-h-11";

/** Last git change of a guide page; API reference pages are generated and have none. */
function lastModifiedOf(page: DocsSourcePage): Date | undefined {
	return page.type === "openapi" ? undefined : page.data.lastModified;
}

export default async function Page(props: PageProps<"/docs/[[...slug]]">) {
	const params = await props.params;
	const page = source.getPage(params.slug);
	if (!page) {
		notFound();
	}

	const markdownUrl = getPageMarkdownUrl(page).url;
	const lastModified = lastModifiedOf(page);
	const footer = pageFooter(page.url);
	const header = (
		<>
			<JsonLd
				data={docsPageJsonLd({
					description: page.data.description,
					image: getPageImageUrl(page).url,
					lastModified,
					path: page.url,
					title: page.data.title ?? appName,
				})}
			/>
			<DocsTitle
				className={
					page.type === "openapi" ? API_TITLE_CLASS : GUIDE_TITLE_CLASS
				}
			>
				{page.data.title}
			</DocsTitle>
			<DocsDescription className="mb-0 text-[15px]">
				{page.data.description}
			</DocsDescription>
			<div className="flex flex-wrap items-center gap-2 pb-4">
				<MarkdownCopyButton
					className={ACTION_CLASS}
					markdownUrl={markdownUrl}
				/>
				{/* Not in the menu below: that opens every item in a new tab, and this
				    page is ours. The menu keeps only the third-party links. */}
				<a
					className={buttonVariants({
						className: `${ACTION_CLASS} gap-2 [&_svg]:size-3.5 [&_svg]:text-fd-muted-foreground`,
						size: "sm",
						variant: "secondary",
					})}
					href={markdownUrl}
				>
					<TextIcon />
					View Markdown
				</a>
				<ViewOptionsPopover className={ACTION_CLASS} />
			</div>
		</>
	);

	if (page.type === "openapi") {
		const apiProps = page.data.getOpenAPIPageProps();
		// Only this page's operations go to the client, not the whole document.
		const bundled = pickOperations(
			page.data.getSchema().bundled,
			apiProps.operations ?? []
		);
		return (
			<DocsPage footer={footer} full={page.data.full} toc={page.data.toc}>
				{header}
				<DocsBody>
					<OpenAPIPage
						{...apiProps}
						payload={{ ...apiProps.payload, bundled }}
					/>
				</DocsBody>
			</DocsPage>
		);
	}

	const MDX = page.data.body;
	return (
		<DocsPage footer={footer} full={page.data.full} toc={page.data.toc}>
			{header}
			<DocsBody>
				<MDX
					components={getMDXComponents({
						// Relative file paths link to other pages; DocLink keeps titan.tf
						// links in this tab (fumadocs' own link opens a new one).
						a: createRelativeLink(source, page, DocLink),
					})}
				/>
			</DocsBody>
			{lastModified ? <PageLastUpdate date={lastModified} /> : null}
		</DocsPage>
	);
}

export function generateStaticParams() {
	return pagesToPrerender(source.getPages()).map((page) => ({
		slug: page.slugs,
	}));
}

export async function generateMetadata(
	props: PageProps<"/docs/[[...slug]]">
): Promise<Metadata> {
	const params = await props.params;
	const page = source.getPage(params.slug);
	if (!page) {
		notFound();
	}

	const image = getPageImageUrl(page).url;
	const modifiedTime = lastModifiedOf(page)?.toISOString();

	return {
		alternates: {
			canonical: page.url,
			types: { "text/markdown": getPageMarkdownUrl(page).url },
		},
		description: page.data.description,
		openGraph: {
			description: page.data.description,
			images: [{ height: 630, url: image, width: 1200 }],
			siteName: appName,
			title: page.data.title,
			type: "article",
			url: page.url,
			...(modifiedTime ? { modifiedTime } : {}),
		},
		title: page.data.title,
		twitter: {
			card: "summary_large_image",
			description: page.data.description,
			images: [image],
			title: page.data.title,
		},
	};
}
