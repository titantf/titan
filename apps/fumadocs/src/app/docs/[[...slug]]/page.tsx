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
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { OpenAPIPage } from "@/components/api-page";
import { JsonLd } from "@/components/json-ld";
import { DocLink, getMDXComponents } from "@/components/mdx";
import { SiteFooter } from "@/components/site-footer";
import { docsPageJsonLd } from "@/lib/json-ld";
import { pickOperations } from "@/lib/openapi-document";
import { appName, getPageImageUrl, getPageMarkdownUrl } from "@/lib/shared";
import { type DocsSourcePage, source } from "@/lib/source";

/** Previous and next page, then the site footer, as on the site's reading pages. */
const pageFooter = {
	component: (
		<>
			<PageFooter />
			<SiteFooter />
		</>
	),
};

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
			{/* Set like a site page title (PageHeader in apps/web). */}
			<DocsTitle className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
				{page.data.title}
			</DocsTitle>
			<DocsDescription className="mb-0 text-[15px]">
				{page.data.description}
			</DocsDescription>
			<div className="flex flex-row items-center gap-2 pb-4">
				<MarkdownCopyButton markdownUrl={markdownUrl} />
				<ViewOptionsPopover markdownUrl={markdownUrl} />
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
			<DocsPage footer={pageFooter} full={page.data.full} toc={page.data.toc}>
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
		<DocsPage footer={pageFooter} full={page.data.full} toc={page.data.toc}>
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

export async function generateStaticParams() {
	return source.generateParams();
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
