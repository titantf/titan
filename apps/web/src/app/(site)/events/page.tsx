import type { StormsAnswer } from "@hype/contracts/overcharge-storm";
import type { SeasonalEvents } from "@hype/contracts/seasonal-events";
import type { SantaState } from "@hype/contracts/secret-santa";
import type { TugState } from "@hype/contracts/tug-of-war";
import type { Metadata } from "next";

import { EventsHome } from "@/components/events/events-home";
import { EventsNav, NewEventButton } from "@/components/events/events-nav";
import { SeasonRefresh } from "@/components/events/season-refresh";
import { nextSeasonalChange } from "@/components/events/seasonal-dates";
import {
	SeasonComingUp,
	SeasonOnNow,
} from "@/components/events/seasonal-events";
import type { LiveAndSoon } from "@/components/events/types";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { EventsStorm } from "@/components/storms/storms-lazy";
import { TugOnNow } from "@/components/tug-of-war/tug-on-now";
import { EVENTS_PAGES } from "@/config/events-pages";
import { apiGet, apiGetOrNull, apiGetPublic } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

const { description, intro, path, title } = EVENTS_PAGES.upcoming;

export const metadata: Metadata = pageMetadata({ description, path, title });

export default async function EventsPage() {
	const [initial, season, santa, storms, tug] = await Promise.all([
		apiGetOrNull<LiveAndSoon>("/api/events").catch(() => null),
		apiGetPublic<SeasonalEvents>("/api/events/seasonal").catch(() => null),
		apiGet<SantaState>("/api/secret-santa/state").catch(() => null),
		// Its next Storm holds for hours; the card reads the exact time itself.
		apiGetPublic<StormsAnswer>(
			"/api/events/storms",
			{},
			{ revalidate: 5 }
		).catch(() => null),
		apiGet<TugState>("/api/tug-of-war").catch(() => null),
	]);
	const now = Date.now();
	const seasons = season?.items ?? [];
	return (
		<PageContainer>
			<JsonLd data={breadcrumbList([{ name: title, path }])} />
			<SeasonRefresh at={nextSeasonalChange(seasons, now)} now={now} />
			<EventsNav />
			<PageHeader
				actions={<NewEventButton />}
				description={intro}
				title={title}
			/>
			<div className="space-y-10">
				<TugOnNow state={tug} />
				<SeasonOnNow events={seasons} now={now} santa={santa?.event} />
				<SeasonComingUp events={seasons} now={now} />
				<EventsStorm
					initial={storms ? { ...storms, now: new Date().toISOString() } : null}
				/>
				<EventsHome initial={initial} view="upcoming" />
			</div>
		</PageContainer>
	);
}
