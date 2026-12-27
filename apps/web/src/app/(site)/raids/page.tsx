import { Badge } from "@hype/ui/components/badge";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { SwordsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { OpenSection } from "@/components/core/open-section";
import { EventRange } from "@/components/events/event-range";
import { EventsNav } from "@/components/events/events-nav";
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
			<div className="grid gap-5 lg:grid-cols-[1fr_280px]">
				<div className="space-y-5">
					{data.current ? (
						<section className="rounded-lg bg-foreground p-6 text-background">
							<p className="flex items-center gap-2 text-background/70 text-xs uppercase tracking-wider">
								<SwordsIcon className="size-4" /> Today's raid ·{" "}
								{data.current.day}
							</p>
							<h2 className="mt-2 font-semibold text-4xl tracking-tight">
								{data.current.gamemode}
							</h2>
							<p className="mt-2 text-background/80 text-sm">
								2X gems and experience points on {data.current.gamemode}{" "}
								servers.
							</p>
							<OpenSection href="/servers">
								<Link
									className="mt-4 inline-flex h-8 items-center rounded-lg bg-background px-3 font-medium text-foreground text-sm"
									href="/servers"
								>
									Find a server
								</Link>
							</OpenSection>
						</section>
					) : (
						<Empty className="border border-dashed">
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
							<h2 className="mb-2 font-semibold text-sm">Scheduled raids</h2>
							<ul className="divide-y rounded-lg bg-tint">
								{data.scheduled.map((r) => (
									<li
										className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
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
												className="inline-flex h-7 items-center rounded-lg border px-2.5 font-medium text-xs"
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
						<h2 className="mb-2 font-semibold text-sm">Previous raids</h2>
						{data.history.length > 1 ? (
							<ul className="divide-y rounded-lg bg-tint">
								{data.history.slice(1).map((r) => (
									<li
										className="flex items-center justify-between px-3 py-2 text-sm"
										key={r.id}
									>
										<span>{r.gamemode}</span>
										<span className="font-mono text-muted-foreground text-xs">
											{r.day}
										</span>
									</li>
								))}
							</ul>
						) : (
							<p className="text-muted-foreground text-sm">No history yet.</p>
						)}
					</section>
				</div>
				<aside className="rounded-lg bg-tint p-3">
					<h2 className="mb-2 font-semibold text-sm">Raid rotation</h2>
					<div className="flex flex-wrap gap-1">
						{data.pool.map((g) => (
							<Badge
								key={g}
								variant={g === data.current?.gamemode ? "default" : "outline"}
							>
								{g}
							</Badge>
						))}
					</div>
					<p className="mt-2 text-muted-foreground text-xs">
						A random gamemode is picked daily; the same mode never runs twice in
						a row.
					</p>
				</aside>
			</div>
		</PageContainer>
	);
}
