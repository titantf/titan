import type { Metadata } from "next";

import { EventsHome } from "@/components/events/events-home";
import { EventsNav } from "@/components/events/events-nav";
import type { LiveAndSoon } from "@/components/events/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = {
	description: "View live and upcoming events.",
	title: "Events",
};

export default async function EventsPage() {
	const initial = await apiGetOrNull<LiveAndSoon>("/api/events").catch(
		() => null
	);
	return (
		<PageContainer>
			<PageHeader
				description="Live and upcoming community events."
				title="Events"
			/>
			<EventsNav />
			<EventsHome initial={initial} />
		</PageContainer>
	);
}
