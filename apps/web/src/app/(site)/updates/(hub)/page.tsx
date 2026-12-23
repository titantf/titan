import { searchWords } from "@hype/contracts/search-words";
import type { UpdatesFacets, UpdatesPage } from "@hype/contracts/updates";
import type { UpdateType } from "@hype/contracts/updates-limits";
import { Button } from "@hype/ui/components/button";
import { RssIcon } from "lucide-react";
import type { Metadata } from "next";

import { AdSlot } from "@/components/ads/ad-slot";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import {
	HubDrafts,
	HubEditorActions,
} from "@/components/updates/hub-editor-actions";
import {
	hubHref,
	hubQuery,
	type RawHubParams,
	readHubParams,
} from "@/components/updates/hub-params";
import { HubResults } from "@/components/updates/hub-results";
import { ReleasesNotice } from "@/components/updates/releases-notice";
import { apiGetPublic } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

interface Props {
	searchParams: Promise<RawHubParams>;
}

/** Patch notes before 2.1 were published in the Steam group discussions. */
const OLDER_PATCHES_URL =
	"https://steamcommunity.com/groups/titantf/discussions";

/** The feed of what the hub shows: blog posts and patch notes have their own. */
function feedOf(type: UpdateType | undefined) {
	if (type === "blog") {
		return { href: "/api/social/rss/blogs", label: "RSS feed of blog posts" };
	}
	if (type === "patch") {
		return {
			href: "/api/social/rss/patches",
			label: "RSS feed of patch notes",
		};
	}
	return { href: "/updates/rss.xml", label: "RSS feed of updates" };
}

const DESCRIPTION =
	"Every titan.tf update in one timeline: Steam group announcements, blog posts, patch notes, events and promos.";

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const params = readHubParams(await searchParams);
	// A filter or page has an address of its own; a search is not indexed.
	const base = pageMetadata({
		description:
			"Every Titan update in one timeline: Steam group announcements, blog posts, TF2 server patch notes, events and promos. Filter by type or year, or follow by RSS.",
		noindex: Boolean(params.q),
		path: hubHref({ ...params, q: "" }),
		title: "Updates",
	});
	return {
		...base,
		alternates: {
			...base.alternates,
			types: { "application/rss+xml": "/updates/rss.xml" },
		},
		...(params.page > 1 ? { title: `Updates (page ${params.page})` } : {}),
	};
}

export default async function UpdatesHubPage({ searchParams }: Props) {
	const params = readHubParams(await searchParams);
	const [data, facets] = await Promise.all([
		apiGetPublic<UpdatesPage>("/api/updates", hubQuery(params)),
		apiGetPublic<UpdatesFacets>("/api/updates/facets"),
	]);
	const oldest = facets.years.at(-1)?.year;
	const feed = feedOf(params.type);
	return (
		<PageContainer>
			<JsonLd data={breadcrumbList([{ name: "Updates", path: "/updates" }])} />
			<PageHeader
				actions={
					<>
						{params.type === "patch" ? (
							<Button
								nativeButton={false}
								render={
									<a
										aria-label="Patch notes before 2.1"
										href={OLDER_PATCHES_URL}
										rel="noopener noreferrer"
										target="_blank"
									/>
								}
								size="sm"
								variant="outline"
							>
								Before 2.1
							</Button>
						) : null}
						<Button
							nativeButton={false}
							render={<a aria-label={feed.label} href={feed.href} />}
							size="sm"
							variant="ghost"
						>
							<RssIcon /> RSS
						</Button>
						{params.type === "blog" ? <HubEditorActions /> : null}
					</>
				}
				description={
					oldest
						? `Every titan.tf update since ${oldest}: Steam group announcements, blog posts, patch notes, events and promos.`
						: DESCRIPTION
				}
				title="Updates"
			/>
			{params.type === "blog" ? <HubDrafts /> : null}
			{params.type === "patch" ? <ReleasesNotice className="mb-6" /> : null}
			<HubResults
				data={data}
				facets={facets}
				params={params}
				words={searchWords(params.q)}
			/>
			<AdSlot />
		</PageContainer>
	);
}
