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
import type { ComponentProps, ComponentType } from "react";

import { OpenAPIPage } from "@/components/api-page";
import { JsonLd } from "@/components/json-ld";
import { getMDXComponents } from "@/components/mdx";
import { SiteFooter } from "@/components/site-footer";
import { docsPageJsonLd } from "@/lib/json-ld";
import { pickOperations } from "@/lib/openapi-document";
import {
	appName,
	getPageImageUrl,
	getPageMarkdownUrl,
	isOwnHref,
} from "@/lib/shared";
import { type DocsSourcePage, source } from "@/lib/source";

/**
 * Links in the text: relative ones resolve to docs pages (`fallback`), links
 * to our own sites (titan.tf and its subdomains) stay in the tab, and only
 * third-party links open a new one.
 */
function keepOwnLinksInTab(fallback: ComponentType<ComponentProps<"a">>) {
	const Fallback = fallback;
	return function DocLink(props: ComponentProps<"a">) {
		return isOwnHref(props.href) ? <a {...props} /> : <Fallback {...props} />;
	};
}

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
						a: keepOwnLinksInTab(createRelativeLink(source, page)),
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
