import { Badge } from "@hype/ui/components/badge";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Metadata } from "next";
import Link from "next/link";
import { EventRange } from "@/components/events/event-range";
import { EventsNav } from "@/components/events/events-nav";
import {
	PreviousRaids,
	RaidRotation,
	TodaysRaid,
} from "@/components/events/raid-cards";
import type { RaidsResponse } from "@/components/events/types";
import { steamConnectUrl } from "@/components/events/utils";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { JoinLink } from "@/components/servers/join-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Today's Daily Raid on Titan: one TF2 gamemode gets 2x gems and experience for the day. See the current raid, the previous raids and the gamemode rotation.",
	path: "/raids",
	title: "Daily Raid",
});

const HEADING =
	"mb-3 font-display font-extrabold text-2xl uppercase leading-none";

export default async function RaidsPage() {
	// Failures reach (site)/error.tsx (retry) instead of a misleading empty state.
	const data = await apiGet<RaidsResponse>("/api/events/raids");
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([
					{ name: "Events", path: "/events" },
					{ name: "Daily Raid", path: "/raids" },
				])}
			/>
			<EventsNav />
			<PageHeader
				description="A new raid starts every day. Play on the raid gamemode for a boost in gems and experience points."
				title="Daily Raid"
			/>
			<div className="grid gap-8 lg:grid-cols-[1fr_300px]">
				<div className="space-y-8">
					{data.current ? (
						<TodaysRaid raid={data.current} />
					) : (
						<Empty className="rounded-2xl bg-muted/50">
							<EmptyHeader>
								<EmptyTitle>No raid yet</EmptyTitle>
								<EmptyDescription>
									The next daily raid starts at 00:01 UTC.
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					)}
					{data.scheduled.length > 0 ? (
						<section>
							<h2 className={HEADING}>Scheduled raids</h2>
							<ul className="grid gap-2">
								{data.scheduled.map((r) => (
									<li
										className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card px-4 py-3 text-sm"
										key={r.id}
									>
										<div className="min-w-0">
											<Link
												className="font-medium hover:underline"
												href={`/events/${r.id}`}
											>
												{r.title}
											</Link>
											<p className="text-muted-foreground text-xs">
												{r.server} ·{" "}
												<EventRange
													event={{
														allDay: false,
														endAt: r.endsAt,
														startAt: r.startsAt,
													}}
												/>
											</p>
										</div>
										<div className="flex items-center gap-2">
											{r.live ? <Badge>Live now</Badge> : null}
											<JoinLink
												className="inline-flex h-9 items-center rounded-lg bg-muted px-3 font-medium text-sm"
												href={steamConnectUrl(r.address)}
											>
												Connect
											</JoinLink>
										</div>
									</li>
								))}
							</ul>
						</section>
					) : null}
					<section>
						<h2 className={HEADING}>Previous raids</h2>
						{data.history.length > 1 ? (
							<PreviousRaids raids={data.history.slice(1)} />
						) : (
							<p className="text-muted-foreground text-sm">No history yet.</p>
						)}
					</section>
				</div>
				<aside>
					<h2 className={HEADING}>Raid rotation</h2>
					<RaidRotation current={data.current?.gamemode} pool={data.pool} />
					<p className="mt-3 text-pretty text-muted-foreground text-sm">
						A random gamemode is picked daily; the same mode never runs twice in
						a row.
					</p>
				</aside>
			</div>
		</PageContainer>
	);
}
