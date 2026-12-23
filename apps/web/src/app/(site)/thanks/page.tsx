import type { PlayerCards } from "@hype/contracts/social";
import type { Metadata } from "next";

import { GUEST_STEAM_IDS, guestPlayers } from "@/components/thanks/guests";
import { ThanksPage } from "@/components/thanks/thanks-page";
import { apiGetPublicOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Thank you for 2026: everyone who came to the titan.tf 2026 Gathering on 20 December, together in one group photo, and what comes next on Titan 3.",
	path: "/thanks",
	title: "Thank you for 2026",
});

/**
 * /thanks (#1354): the thank-you page for the 2026 Gathering and the year.
 * The guest list is fixed (components/thanks/guests.ts). Their pictures,
 * names, levels and marks are read here in one request (#1470). The group
 * photo is a ready-made picture (#1471).
 */
export default async function ThanksRoute() {
	const cards = await apiGetPublicOrNull<PlayerCards>("/api/social/players", {
		ids: GUEST_STEAM_IDS.join(","),
	}).catch(() => null); // the list still stands with the names we have
	return <ThanksPage players={guestPlayers(cards)} />;
}
