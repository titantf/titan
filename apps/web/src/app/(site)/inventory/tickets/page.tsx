import type { Metadata } from "next";

import { TicketsView } from "@/components/commerce/tickets/tickets-view";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description:
		"Tickets you earned for approved reports and accepted workshop items, and Titan+ time to redeem them for.",
	path: "/inventory/tickets",
	title: "Reward tickets",
});

/** /inventory/tickets: the signed-in player's reward tickets. */
export default function TicketsPage() {
	return <TicketsView />;
}
