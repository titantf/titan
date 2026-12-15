import type { UpdateEntry } from "@hype/contracts/updates";
import {
	UPDATE_SLUG_MAX,
	UPDATE_SLUG_RE,
} from "@hype/contracts/updates-limits";
import { cn } from "@hype/ui/lib/utils";
import type { Metadata, Route } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import {
	EntryContent,
	EntryContentsFold,
	EntryContentsRail,
	EntryNeighbours,
	EntrySource,
	entryContents,
} from "@/components/updates/entry-content";
import { EntryHero } from "@/components/updates/entry-hero";
import { kindClass } from "@/components/updates/update-card";
import { apiGetPublicForPage, apiGetPublicOrNull } from "@/lib/api";

interface Props {
	params: Promise<{ slug: string }>;
}

const validSlug = (slug: string) =>
	slug.length <= UPDATE_SLUG_MAX && UPDATE_SLUG_RE.test(slug);

const entryPath = (slug: string) => `/api/updates/${slug}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { slug } = await params;
	const entry = validSlug(slug)
		? await apiGetPublicOrNull<UpdateEntry>(entryPath(slug))
		: null;
	if (!entry) {
		return { title: "Update not found" };
	}
	return {
		// Records with a page of their own keep that page as the canonical one.
		alternates: { canonical: entry.canonicalUrl },
		description: entry.summary,
		openGraph: {
			description: entry.summary,
			images: entry.cover
				? [{ alt: entry.cover.alt, url: entry.cover.url }]
				: undefined,
			modifiedTime: entry.editedAt ?? undefined,
			publishedTime: entry.date,
			title: entry.title,
			type: "article",
			url: entry.canonicalUrl,
		},
		title: entry.title,
		twitter: { card: entry.cover ? "summary_large_image" : "summary" },
	};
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
	// A blog post or patch note reads on its own page (308): the card links
	// there too. Events, promos and Steam posts read here.
	if (!entry.href.startsWith("/updates/")) {
		permanentRedirect(entry.href as Route);
	}
	const { headings, html } = entryContents(entry);
	const long = headings.length > 0;
	return (
		<PageContainer className={long ? "max-w-5xl" : "max-w-3xl"}>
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
						<EntrySource entry={entry} />
						<EntryNeighbours entry={entry} />
					</div>
					{long ? (
						<aside className="hidden lg:block">
							<EntryContentsRail headings={headings} />
						</aside>
					) : null}
				</div>
			</article>
		</PageContainer>
	);
}
