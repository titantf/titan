import type { Metadata } from "next";
import Link from "next/link";

import { EventTable } from "@/components/events/event-table";
import { EventsNav } from "@/components/events/events-nav";
import { RequireSignIn } from "@/components/events/require-sign-in";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "My Events" };

export default function MyEventsPage() {
	return (
		<PageContainer>
			<PageHeader
				description="Events you host, including pending ones."
				title="My Events"
			/>
			<EventsNav />
			<RequireSignIn callbackURL="/events/my">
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
