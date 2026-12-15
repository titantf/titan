import { searchWords } from "@hype/contracts/search-words";
import type { UpdatesFacets, UpdatesPage } from "@hype/contracts/updates";
import type { UpdateType } from "@hype/contracts/updates-limits";
import { Button } from "@hype/ui/components/button";
import { RssIcon } from "lucide-react";
import type { Metadata } from "next";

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
import { apiGetPublic } from "@/lib/api";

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
	return {
		alternates: {
			// A filter or page has an address of its own; a search is not indexed.
			canonical: hubHref({ ...params, q: "" }),
			types: { "application/rss+xml": "/updates/rss.xml" },
		},
		description: DESCRIPTION,
		robots: params.q ? { follow: true, index: false } : undefined,
		title: params.page > 1 ? `Updates (page ${params.page})` : "Updates",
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
	const editorType =
		params.type === "blog" || params.type === "patch" ? params.type : null;
	return (
		<PageContainer>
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
						{editorType ? <HubEditorActions type={editorType} /> : null}
					</>
				}
				description={
					oldest
						? `Every titan.tf update since ${oldest}: Steam group announcements, blog posts, patch notes, events and promos.`
						: DESCRIPTION
				}
				title="Updates"
			/>
			{editorType ? <HubDrafts type={editorType} /> : null}
			<HubResults
				data={data}
				facets={facets}
				params={params}
				words={searchWords(params.q)}
			/>
		</PageContainer>
	);
}
