import type { UpdatesFacets, UpdatesPage } from "@hype/contracts/updates";
import type { Metadata } from "next";

import { EventHistory } from "@/components/events/event-history";
import { EventsHome } from "@/components/events/events-home";
import { EventsNav, NewEventButton } from "@/components/events/events-nav";
import type { LiveAndSoon } from "@/components/events/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetOrNull, apiGetPublicOrNull } from "@/lib/api";

export const metadata: Metadata = {
	description: "Live, upcoming and past titan.tf events.",
	title: "Events",
};

export default async function EventsPage() {
	const [initial, history, facets] = await Promise.all([
		apiGetOrNull<LiveAndSoon>("/api/events").catch(() => null),
		apiGetPublicOrNull<UpdatesPage>("/api/updates", { type: "event" }).catch(
			() => null
		),
		apiGetPublicOrNull<UpdatesFacets>("/api/updates/facets").catch(() => null),
	]);
	const years = (facets?.typeYears ?? [])
		.filter((t) => t.type === "event")
		.map(({ count, year }) => ({ count, year }));
	return (
		<PageContainer>
			<EventsNav />
			<PageHeader
				actions={<NewEventButton />}
				description="Live, upcoming and past community events."
				title="Events"
			/>
			<div className="space-y-10">
				<EventsHome initial={initial} />
				{history && history.total > 0 ? (
					<EventHistory initial={history} years={years} />
				) : null}
			</div>
		</PageContainer>
	);
}
