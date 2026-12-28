import type { Metadata } from "next";

import { mvmBookHref } from "@/config/collection-views";
import { ownerIsOpen, ownerName } from "@/lib/og/inventory-model";
import { bookOwner, readMissionBook } from "@/lib/og/mission-book-model";
import { describe, pageMetadata } from "@/lib/seo";
import { count, plural } from "@/lib/seo-schema-social";

/** What the page says without naming what is in it. */
const PLAIN_LINE = "A player's MvM Book on titan.tf.";

/** Title, description and address of a player's MvM Book. */
export async function playerMissionBookMetadata(
	steamId: string
): Promise<Metadata> {
	const book = await readMissionBook(steamId);
	const owner = book ? bookOwner(book) : null;
	// A private or banned player's book stays out of search and previews.
	if (!(book && owner && (await ownerIsOpen(owner)))) {
		return pageMetadata({
			description: PLAIN_LINE,
			image: null,
			noindex: true,
			path: mvmBookHref(steamId),
			title: "MvM Book",
		});
	}
	const { missions, starChests } = book.totals;
	const name = ownerName(owner);
	return pageMetadata({
		description: describe(
			`${name}'s MvM Book on titan.tf: ${count(missions.done)} of ${plural(missions.of, "mission")} finished, ${plural(starChests.done, "star chest")} earned.`
		),
		image: null,
		// An empty book has nothing to find.
		noindex: missions.done === 0,
		path: mvmBookHref(steamId),
		title: `${name} · MvM Book`,
	});
}
