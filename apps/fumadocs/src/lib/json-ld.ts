import { appName, docsRoute, docsUrl, siteUrl } from "./shared";

export type JsonLdValue =
	| string
	| number
	| boolean
	| null
	| undefined
	| JsonLdData
	| JsonLdValue[];

export interface JsonLdData {
	[key: string]: JsonLdValue;
}

export interface JsonLdPage {
	description?: string;
	/** Root-relative share picture address. */
	image: string;
	lastModified?: Date;
	/** Root-relative page address, as `page.url`. */
	path: string;
	title: string;
}

interface Origins {
	docs: string;
	site: string;
}

/**
 * A docs page as schema.org data: titan.tf, the docs site, the page as a
 * TechArticle (dateModified from Git when known) and its breadcrumb.
 */
export function docsPageJsonLd(
	page: JsonLdPage,
	origins: Origins = { docs: docsUrl, site: siteUrl }
): JsonLdData {
	const organizationId = `${origins.site}/#organization`;
	const websiteId = `${origins.docs}/#website`;
	const pageUrl = `${origins.docs}${page.path}`;

	const article: JsonLdData = {
		"@id": `${pageUrl}#article`,
		"@type": "TechArticle",
		author: { "@id": organizationId },
		description: page.description,
		headline: page.title,
		image: [`${origins.docs}${page.image}`],
		inLanguage: "en",
		isPartOf: { "@id": websiteId },
		mainEntityOfPage: pageUrl,
		publisher: { "@id": organizationId },
		url: pageUrl,
	};
	if (page.lastModified) {
		article.dateModified = page.lastModified.toISOString();
	}

	return {
		"@context": "https://schema.org",
		"@graph": [
			{
				"@id": organizationId,
				"@type": "Organization",
				name: "titan.tf",
				url: `${origins.site}/`,
			},
			{
				"@id": websiteId,
				"@type": "WebSite",
				name: appName,
				publisher: { "@id": organizationId },
				url: `${origins.docs}/`,
			},
			article,
			{
				"@type": "BreadcrumbList",
				itemListElement: [
					{
						"@type": "ListItem",
						item: `${origins.docs}/`,
						name: "Home",
						position: 1,
					},
					{
						"@type": "ListItem",
						item: `${origins.docs}${docsRoute}`,
						name: "Docs",
						position: 2,
					},
					{ "@type": "ListItem", item: pageUrl, name: page.title, position: 3 },
				],
			},
		],
	};
}
