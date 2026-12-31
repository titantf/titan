import type { Metadata } from "next";

import { EventTable } from "@/components/events/event-table";
import { EventsNav } from "@/components/events/events-nav";
import { RequireSignIn } from "@/components/events/require-sign-in";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description:
		"The Titan events you answered: going, interested or not this time.",
	path: "/events/participated",
	title: "Participated events",
});

export default function ParticipatedEventsPage() {
	return (
		<PageContainer>
			<EventsNav />
			<PageHeader
				description="Events you responded to (going, interested or can't go)."
				title="Participated"
			/>
			<RequireSignIn
				callbackURL="/events/participated"
				description="Sign in with Steam to see the events you answered."
			>
				<EventTable
					empty={{
						description: "Register for an event from the calendar.",
						title: "No events yet",
					}}
					endpoint="/api/events/participated"
					showHost
					showRsvp
				/>
			</RequireSignIn>
		</PageContainer>
	);
}
