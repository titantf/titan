import type { Metadata } from "next";
import { cache } from "react";

import { ProfilePage, profileMetadata } from "@/components/social/profile-page";
import { profileHref } from "@/config/profile-pages";
import { readFirstItems } from "@/lib/og/inventory-alt";
import {
	inventoryDescription,
	ownerIsOpen,
	ownerName,
} from "@/lib/og/inventory-model";
import { pageMetadata } from "@/lib/seo";

interface Props {
	params: Promise<{ steamId: string }>;
}

/**
 * First page on the server, once for metadata, the picture text and page: the
 * grid is in the first HTML instead of waiting for hydration + a fetch. Errors
 * (private, unknown player) fall through to the tab, which says why.
 */
const readFirstPage = cache((steamId: string) =>
	readFirstItems(steamId).catch(() => undefined)
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { steamId } = await params;
	const page = await readFirstPage(steamId);
	// A private or banned player's items stay out of search and previews.
	if (!(page && (await ownerIsOpen(page.owner)))) {
		return profileMetadata(steamId, "inventory");
	}
	return pageMetadata({
		description: inventoryDescription(page),
		// The share picture is the segment's opengraph-image.tsx.
		image: null,
		// An empty inventory has nothing to find.
		noindex: page.summary.total === 0,
		path: profileHref(page.owner.steamId, "inventory"),
		title: `${ownerName(page.owner)} · Inventory`,
	});
}

/** u/{id}/inventory: a profile on its Inventory tab (#3638). */
export default async function ProfileInventoryPage({ params }: Props) {
	const { steamId } = await params;
	return (
		<ProfilePage
			first={readFirstPage(steamId).then((inventory) => ({ inventory }))}
			place="inventory"
			steamId={steamId}
		/>
	);
}
