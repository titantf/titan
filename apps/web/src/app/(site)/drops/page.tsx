import type { Metadata } from "next";

import { parseDropFilters } from "@/components/items/drops/drop-text";
import type { DropsReads } from "@/components/items/drops/drops-data";
import { dropsMetadata, loadDrops } from "@/components/items/drops/drops-data";
import { DropsView } from "@/components/items/drops/drops-view";
import { apiGetPublicForPage } from "@/lib/api";

/**
 * Both feed reads are the same for every viewer (private players are masked
 * for everybody, banned players are left out), so they go through the shared
 * data cache (PUBLIC_READS: 5 and 15 seconds). They answer whatever the item
 * history switch says; a 404 from either would be the page's 404.
 */
const READS: DropsReads = { get: apiGetPublicForPage };

interface Props {
	searchParams: Promise<{
		how?: string | string[];
		quality?: string | string[];
	}>;
}

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	return dropsMetadata(parseDropFilters(await searchParams), READS);
}

/** The drops feed: what players found, newest first, with today's summary. */
export default async function RecentDropsPage({ searchParams }: Props) {
	const filters = parseDropFilters(await searchParams);
	const { page, summary } = await loadDrops(filters, READS);
	return <DropsView page={page} served={filters} summary={summary} />;
}
