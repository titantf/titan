"use client";

import type { GuildActivity, GuildEvent } from "@hype/contracts/guild-social";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

import { CursorList, useCursorList } from "@/components/casino/cursor-list";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { zonePlace } from "@/lib/zone";

import { type GuildLinks, GuildsNav } from "../guilds-nav";
import { logLine } from "../hq/log-line";
import { guildVars } from "../parts";
import { activityFrom, GUILD_LOG_PAGE } from "./activity-from";

/** Lines of one day, newest day first (the days of `zone`). */
function byDay(events: readonly GuildEvent[], zone: string) {
	const dayOf = new Intl.DateTimeFormat("en-US", {
		day: "numeric",
		month: "short",
		timeZone: zone,
		year: "numeric",
	});
	const days: { day: string; entries: ReturnType<typeof activityFrom> }[] = [];
	for (const entry of activityFrom(events)) {
		const day = dayOf.format(new Date(entry.at));
		const last = days.at(-1);
		if (last?.day === day) {
			last.entries.push(entry);
		} else {
			days.push({ day, entries: [entry] });
		}
	}
	return days;
}

/** /guilds/[tag]/activity: everything the guild log holds, by day. */
export function GuildLog({
	color,
	hqHref,
	initial,
	links,
	mine,
	name,
	tag,
}: {
	color: string;
	hqHref: string;
	initial: GuildActivity;
	links: GuildLinks;
	/** The viewer's own guild (its tab is lit). */
	mine: boolean;
	name: string;
	tag: string;
}) {
	const list = useCursorList<GuildEvent>({
		initial,
		limit: GUILD_LOG_PAGE,
		path: `/api/guilds/${encodeURIComponent(tag)}/activity`,
		queryKey: ["guilds", tag, "activity"],
	});
	// UTC on the server and while hydrating, then the viewer's zone.
	const zone = useShownZone();
	const clock = new Intl.DateTimeFormat("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
		timeZone: zone,
	});
	return (
		<PageContainer className="space-y-6">
			<GuildsNav current={mine ? "hq" : null} links={links} />
			<PageHeader
				actions={
					<Button
						nativeButton={false}
						render={<Link href={hqHref as Route} />}
						size="sm"
						variant="outline"
					>
						Back to the guild
					</Button>
				}
				description={`[${tag}] ${name}. All times are in ${zonePlace(zone)}.`}
				title="Guild log"
			/>
			<div style={guildVars(color)}>
				<CursorList
					emptyDescription="Joins, ranks, contracts and rare finds show up here."
					emptyTitle="Nothing has happened yet"
					errorTitle="Couldn't load the guild log"
					label="Loading the guild log"
					list={list}
					skeletonClassName="h-14"
				>
					{(events) => (
						<div className="space-y-4">
							{byDay(events, zone).map(({ day, entries }) => (
								<section className="rounded-2xl bg-card p-4 sm:p-5" key={day}>
									<h2 className="mb-3 font-semibold text-muted-foreground text-sm">
										{day}
									</h2>
									<ol className="space-y-3">
										{entries.map((entry) => {
											const { icon, text } = logLine(entry);
											return (
												<li
													className="flex items-start gap-3 text-sm"
													key={entry.id}
												>
													{icon}
													<p className="min-w-0 flex-1 pt-0.5 leading-snug [overflow-wrap:anywhere]">
														{text}
													</p>
													<p className="shrink-0 pt-0.5 text-right text-muted-foreground text-xs tabular-nums">
														{clock.format(new Date(entry.at))}
														<RelativeTime
															className="hidden sm:block"
															date={entry.at}
														/>
													</p>
												</li>
											);
										})}
									</ol>
								</section>
							))}
						</div>
					)}
				</CursorList>
			</div>
		</PageContainer>
	);
}
