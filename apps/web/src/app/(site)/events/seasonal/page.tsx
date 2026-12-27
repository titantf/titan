import type { HuntAnswer } from "@hype/contracts/hunt";
import type { SeasonalEvents } from "@hype/contracts/seasonal-events";
import type { SantaState } from "@hype/contracts/secret-santa";
import type { Metadata } from "next";

import { EventsNav } from "@/components/events/events-nav";
import { SeasonRefresh } from "@/components/events/season-refresh";
import { nextSeasonalChange } from "@/components/events/seasonal-dates";
import { SeasonalEventsView } from "@/components/events/seasonal-events";
import { HuntLink } from "@/components/hunt/hunt-link";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet, apiGetPublic } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Titan's big Team Fortress 2 events of the year: Halloween, Smissmas, New Year, Lunar New Year and our birthday, with dates, rewards and where to join in.",
	path: "/events/seasonal",
	title: "Seasonal events",
});

/**
 * Titan's official events (titantf/titan#144): on now, coming up and past.
 * Staff keep the list at /admin/seasonal-events. Being its own folder, this
 * page wins over /events/[id].
 */
export default async function SeasonalEventsPage() {
	const [{ items }, santa, hunt] = await Promise.all([
		apiGetPublic<SeasonalEvents>("/api/events/seasonal"),
		apiGet<SantaState>("/api/secret-santa/state").catch(() => null),
		apiGet<HuntAnswer>("/api/hunt").catch(() => null),
	]);
	const now = Date.now();
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([
					{ name: "Events", path: "/events" },
					{ name: "Seasonal events", path: "/events/seasonal" },
				])}
			/>
			<SeasonRefresh at={nextSeasonalChange(items, now)} now={now} />
			<EventsNav />
			<PageHeader
				description="Titan's big events of the year, what they give and when they run. Dates are in UTC."
				title="Seasonal events"
			/>
			{hunt?.hunt ? <HuntLink hunt={hunt.hunt} /> : null}
			<SeasonalEventsView events={items} now={now} santa={santa?.event} />
		</PageContainer>
	);
}
