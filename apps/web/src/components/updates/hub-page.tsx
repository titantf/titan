import { searchWords } from "@hype/contracts/search-words";
import type { UpdatesFacets, UpdatesPage } from "@hype/contracts/updates";
import { Button } from "@hype/ui/components/button";
import { RssIcon } from "lucide-react";
import type { Metadata } from "next";

import { AdSlot } from "@/components/ads/ad-slot";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { SectionVisit } from "@/components/site/section-visit";
import { UPDATES_PAGES } from "@/config/updates-pages";
import { apiGetPublic } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import { HubDrafts, HubEditorActions } from "./hub-editor-actions";
import {
	hubHref,
	hubNoindex,
	hubQuery,
	hubTitle,
	mayBeEmpty,
	type RawHubParams,
	readHubParams,
} from "./hub-params";
import { HubResults } from "./hub-results";

export interface HubPageProps {
	searchParams: Promise<RawHubParams>;
}

/** The feed of what the page lists. */
const feedOf = (blog: boolean) =>
	blog
		? { href: "/api/social/rss/blogs", label: "RSS feed of blog posts" }
		: { href: "/updates/rss.xml", label: "RSS feed of updates" };

/** The metadata of the Updates list, or of the blog. */
export async function hubMetadata(
	{ searchParams }: HubPageProps,
	blog = false
): Promise<Metadata> {
	const params = readHubParams(await searchParams, blog);
	const { seo, title } = UPDATES_PAGES[blog ? "blog" : "updates"];
	// The page reads the same list, so this one costs no second request.
	const list =
		mayBeEmpty(params) && !hubNoindex(params)
			? await apiGetPublic<UpdatesPage>("/api/updates", hubQuery(params))
			: null;
	// A year or page has an address of its own.
	const base = pageMetadata({
		description: seo,
		noindex: hubNoindex(params, list?.items.length),
		path: hubHref({ ...params, q: "" }),
		title: hubTitle(title, params),
	});
	return {
		...base,
		alternates: {
			...base.alternates,
			types: { "application/rss+xml": feedOf(blog).href },
		},
	};
}

/** One list, newest first: every update (/updates), or the blog (/blog). */
export async function UpdatesHub({
	blog = false,
	searchParams,
}: HubPageProps & { blog?: boolean }) {
	const params = readHubParams(await searchParams, blog);
	const [data, facets] = await Promise.all([
		apiGetPublic<UpdatesPage>("/api/updates", hubQuery(params)),
		apiGetPublic<UpdatesFacets>("/api/updates/facets"),
	]);
	const feed = feedOf(blog);
	const { description, title } = UPDATES_PAGES[blog ? "blog" : "updates"];
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([
					{ name: title, path: blog ? "/blog" : "/updates" },
				])}
			/>
			<PageHeader
				actions={
					<>
						<Button
							nativeButton={false}
							render={<a aria-label={feed.label} href={feed.href} />}
							size="sm"
							variant="ghost"
						>
							<RssIcon /> RSS
						</Button>
						{blog ? <HubEditorActions /> : null}
					</>
				}
				description={description}
				title={title}
			/>
			{blog ? <HubDrafts /> : null}
			<RememberedList
				choices="sort year"
				linkedBy="q type"
				name={blog ? "blog" : "updates"}
			>
				<SectionVisit section={params.type ? null : "updates"}>
					<HubResults
						data={data}
						facets={facets}
						params={params}
						words={searchWords(params.q)}
					/>
				</SectionVisit>
			</RememberedList>
			<AdSlot />
		</PageContainer>
	);
}
