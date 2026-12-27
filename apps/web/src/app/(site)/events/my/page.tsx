import type { Metadata } from "next";
import Link from "next/link";

import { EventTable } from "@/components/events/event-table";
import { EventsNav, NewEventButton } from "@/components/events/events-nav";
import { RequireSignIn } from "@/components/events/require-sign-in";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { ...NOINDEX, title: "My events" };

export default function MyEventsPage() {
	return (
		<PageContainer>
			<EventsNav />
			<PageHeader
				actions={<NewEventButton />}
				description="Events you host or co-host, including pending ones."
				title="My events"
			/>
			<RequireSignIn
				callbackURL="/events/my"
				description="Sign in with Steam to see your events."
			>
				<EventTable
					editable
					empty={{
						description: (
							<>
								Why not{" "}
								<Link className="underline" href="/events/new">
									create one
								</Link>
								?
							</>
						),
						title: "You have no events",
					}}
					endpoint="/api/events/mine"
				/>
			</RequireSignIn>
		</PageContainer>
	);
}
