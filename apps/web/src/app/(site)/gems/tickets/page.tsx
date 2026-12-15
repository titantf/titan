import type { Metadata } from "next";

import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { TicketsView } from "@/components/commerce/tickets/tickets-view";

export const metadata: Metadata = {
	description:
		"Tickets you earned for approved reports and accepted workshop items, and Titan+ time to redeem them for.",
	title: "Reward tickets",
};

/** /gems/tickets: the signed-in player's reward tickets. */
export default function TicketsPage() {
	return (
		<RequireSignIn callbackURL="/gems/tickets" title="Reward tickets">
			<TicketsView />
		</RequireSignIn>
	);
}
