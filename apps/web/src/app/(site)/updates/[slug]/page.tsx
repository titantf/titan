import type { UpdateEntry } from "@hype/contracts/updates";
import {
	UPDATE_SLUG_MAX,
	UPDATE_SLUG_RE,
} from "@hype/contracts/updates-limits";
import { cn } from "@hype/ui/lib/utils";
import type { Metadata, Route } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { AdSlot } from "@/components/ads/ad-slot";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import {
	EntryContent,
	EntryContentsFold,
	EntryContentsRail,
	EntryMore,
	EntryNeighbours,
	EntrySource,
	entryContents,
} from "@/components/updates/entry-content";
import { EntryHero } from "@/components/updates/entry-hero";
import { EntryReactions } from "@/components/updates/entry-reactions";
import { kindClass } from "@/components/updates/update-card";
import { apiGetPublicForPage, apiGetPublicOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import { articleNode, htmlText } from "@/lib/seo-schema";
import { firstText, isoOrUndefined } from "@/lib/seo-schema-content";

interface Props {
	params: Promise<{ slug: string }>;
}

/** `rss` is the API's feed (GET /api/updates/rss), not an update. */
const validSlug = (slug: string) =>
	slug !== "rss" && slug.length <= UPDATE_SLUG_MAX && UPDATE_SLUG_RE.test(slug);

const entryPath = (slug: string) => `/api/updates/${slug}`;

/** The summary, else the body's text. */
const descriptionOf = (entry: UpdateEntry) =>
	firstText(
		entry.summary,
		entry.body ? htmlText(entry.body.html) : null,
		entry.refHtml ? htmlText(entry.refHtml) : null
	) || `${entry.title}, a titan.tf update.`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { slug } = await params;
	const entry = validSlug(slug)
		? await apiGetPublicOrNull<UpdateEntry>(entryPath(slug))
		: null;
	if (!entry) {
		return { title: "Update not found" };
	}
	return pageMetadata({
		article: {
			modifiedTime: entry.editedAt ?? undefined,
			publishedTime: entry.date,
		},
		description: descriptionOf(entry),
		// opengraph-image.tsx next to this page shares the cover picture.
		image: null,
		// Records with a page of their own keep that page as the canonical one.
		path: entry.canonicalUrl,
		title: entry.title,
		type: "article",
	});
}

/**
 * One update. A short post reads in one centred column; a long one (three
 * or more sections) gets a contents list, beside the body on wide screens
 * and folded above it on a phone.
 */
export default async function UpdateEntryPage({ params }: Props) {
	const { slug } = await params;
	if (!validSlug(slug)) {
		notFound();
	}
	const entry = await apiGetPublicForPage<UpdateEntry>(entryPath(slug));
	// A blog post reads on its own page (308): the card links there too.
	if (!entry.href.startsWith("/updates/")) {
		permanentRedirect(entry.href as Route);
	}
	const { headings, html } = entryContents(entry);
	const long = headings.length > 0;
	return (
		<PageContainer className={long ? "max-w-5xl" : "max-w-3xl"}>
			<JsonLd
				data={[
					articleNode({
						author: entry.author ? { name: entry.author } : null,
						dateModified: isoOrUndefined(entry.editedAt),
						datePublished: isoOrUndefined(entry.date),
						description: descriptionOf(entry),
						headline: entry.title,
						image: entry.cover?.url ?? null,
						path: entry.canonicalUrl,
						type: "NewsArticle",
					}),
					breadcrumbList([
						{ name: "Updates", path: "/updates" },
						{ name: entry.title, path: entry.canonicalUrl },
					]),
				]}
			/>
			<article className={cn("space-y-6", kindClass(entry.type))}>
				<BackLink className="mb-0" href="/updates">
					Updates
				</BackLink>
				<EntryHero entry={entry} />
				<div
					className={cn(
						long && "grid gap-10 lg:grid-cols-[minmax(0,1fr)_13.5rem]"
					)}
				>
					<div className="min-w-0 max-w-3xl space-y-8">
						{long ? <EntryContentsFold headings={headings} /> : null}
						<EntryContent entry={entry} html={html} />
						<EntryMore entry={entry} />
						<EntrySource entry={entry} />
						<EntryNeighbours entry={entry} />
						{entry.postId ? (
							<EntryReactions
								closed={entry.type === "patch"}
								postId={entry.postId}
							/>
						) : null}
					</div>
					{long ? (
						<aside className="hidden lg:block">
							<EntryContentsRail headings={headings} />
						</aside>
					) : null}
				</div>
			</article>
			<AdSlot />
		</PageContainer>
	);
}
