import type { UpdatesFacets, UpdatesPage } from "@hype/contracts/updates";
import type { Metadata } from "next";

import { EventsHome } from "@/components/events/events-home";
import { EventsNav, NewEventButton } from "@/components/events/events-nav";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { EVENTS_PAGES } from "@/config/events-pages";
import { apiGetPublicOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

const { description, intro, path, title } = EVENTS_PAGES.past;

export const metadata: Metadata = pageMetadata({ description, path, title });

export default async function PastEventsPage() {
	const [history, facets] = await Promise.all([
		apiGetPublicOrNull<UpdatesPage>("/api/updates", { type: "event" }).catch(
			// Not an empty history: the section asks again and offers a retry.
			() => undefined
		),
		apiGetPublicOrNull<UpdatesFacets>("/api/updates/facets").catch(() => null),
	]);
	const years = (facets?.typeYears ?? [])
		.filter((t) => t.type === "event")
		.map(({ count, year }) => ({ count, year }));
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([
					{
						name: EVENTS_PAGES.upcoming.title,
						path: EVENTS_PAGES.upcoming.path,
					},
					{ name: title, path },
				])}
			/>
			<EventsNav />
			<PageHeader
				actions={<NewEventButton />}
				description={intro}
				title={title}
			/>
			<EventsHome history={history} view="past" years={years} />
		</PageContainer>
	);
}
