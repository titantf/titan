"use client";

import { COUNTED_MEMBERS } from "@hype/contracts/guilds-rules";
import { dayOfWeek, formatLeft } from "@hype/contracts/guilds-week";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ClockIcon, FlameIcon } from "lucide-react";
import { Fragment, useState } from "react";
import { Num } from "@/components/core/num";
import { PlayerLevel } from "@/components/player/player-level";
import { Panel, PlayerFace } from "../parts";
import { CountedFigures } from "../rules-drawn/figures";
import type { WeekMember } from "../types";
import { RANK_NAMES } from "../words";

const SHORT = 10;

/** Seven squares, Monday to Sunday: filled on the days the member played. */
function Days({ member, today }: { member: WeekMember; today: number }) {
	const played = member.week.daysPlayed.filter(Boolean).length;
	return (
		<span
			aria-label={`Played ${played} of ${today + 1} days`}
			className="flex gap-0.5"
			role="img"
		>
			{member.week.daysPlayed.map((on, day) => (
				<span
					className={cn(
						"size-2 rounded-[2px] sm:size-2.5",
						on && "bg-(--guild)",
						!on && day <= today && "bg-tint-strong",
						day > today && "border border-border"
					)}
					// biome-ignore lint/suspicious/noArrayIndexKey: the seven days of a week, fixed order.
					key={day}
				/>
			))}
		</span>
	);
}

function Row({
	isViewer,
	member,
	place,
	today,
}: {
	isViewer: boolean;
	member: WeekMember;
	place: number;
	today: number;
}) {
	const counted = place <= COUNTED_MEMBERS;
	const rank = member.rank === "member" ? null : RANK_NAMES[member.rank];
	return (
		<li
			className={cn(
				"grid grid-cols-[1.25rem_minmax(0,1fr)_auto_auto] items-center gap-x-2 rounded-lg px-2 py-1.5 sm:grid-cols-[1.75rem_minmax(0,1fr)_auto_3.5rem_auto] sm:gap-x-3",
				isViewer && "bg-tint-strong",
				!counted && "opacity-60"
			)}
		>
			<span className="text-right font-semibold text-muted-foreground text-sm tabular-nums">
				{place}
			</span>
			<span className="flex min-w-0 items-center gap-2">
				<PlayerFace player={member.player} />
				<span className="truncate font-medium text-sm">
					{member.player.name}
					{isViewer ? (
						<span className="text-muted-foreground"> (you)</span>
					) : null}
				</span>
				<PlayerLevel marks={false} steamId={member.player.steamId} />
				{place === 1 ? (
					<span className="rounded bg-[#f2c14e] px-1 font-display font-extrabold text-[#3d2c05] text-[11px] uppercase leading-4">
						MVP
					</span>
				) : null}
				{rank ? (
					<span className="text-muted-foreground text-xs max-sm:hidden">
						{rank}
					</span>
				) : null}
			</span>
			<Days member={member} today={today} />
			<span className="inline-flex items-center justify-end gap-0.5 text-muted-foreground text-xs tabular-nums max-sm:hidden">
				<FlameIcon aria-hidden="true" className="size-3.5" />
				{member.week.streakWeeks}
				<span className="sr-only"> weeks in a row</span>
			</span>
			<span className="w-12 text-right font-semibold text-sm tabular-nums sm:w-14">
				<Num value={member.week.points} />
			</span>
		</li>
	);
}

/**
 * This week's members: who scored what, on which days, and for how many
 * weeks running. The first row is the MVP. A line after the fifteenth row
 * shows where the guild score stops counting. Members who have not played,
 * or still wait out their first 24 hours, sit below as faces.
 */
export function MembersBoard({
	className,
	members,
	nowMs,
	viewerId,
}: {
	className?: string;
	members: WeekMember[];
	nowMs: number;
	viewerId: string | undefined;
}) {
	const [all, setAll] = useState(false);
	const today = dayOfWeek(nowMs);
	const scored = members
		.filter((m) => m.week.points > 0)
		.sort((a, b) => b.week.points - a.week.points);
	const waiting = members.filter((m) => m.week.countsFrom);
	const idle = members.filter((m) => m.week.points <= 0 && !m.week.countsFrom);
	const viewerPlace = scored.findIndex((m) => m.player.userId === viewerId) + 1;
	const shown = all ? scored : scored.slice(0, Math.max(SHORT, viewerPlace));
	return (
		<Panel
			aside={
				<CountedFigures
					counted={Math.min(COUNTED_MEMBERS, scored.length)}
					total={members.length}
				/>
			}
			className={className}
			id="members"
			title="This week's members"
		>
			{scored.length === 0 ? (
				<p className="py-6 text-center text-muted-foreground text-sm">
					Nobody has scored yet this week.
				</p>
			) : (
				<ol className="space-y-0.5">
					{shown.map((member, index) => (
						<Fragment key={member.player.userId}>
							{index === COUNTED_MEMBERS ? (
								<li
									aria-label="Members below this line do not add to the guild score"
									className="flex items-center gap-2 py-1.5 font-semibold text-[11px] text-muted-foreground uppercase tracking-wide"
								>
									<span className="h-px flex-1 border-t border-dashed" />
									Best {COUNTED_MEMBERS} count
									<span className="h-px flex-1 border-t border-dashed" />
								</li>
							) : null}
							<Row
								isViewer={member.player.userId === viewerId}
								member={member}
								place={index + 1}
								today={today}
							/>
						</Fragment>
					))}
				</ol>
			)}
			{scored.length > shown.length || all ? (
				<Button
					className="mt-2 w-full text-muted-foreground"
					onClick={() => setAll(!all)}
					size="sm"
					variant="ghost"
				>
					{all ? "Show fewer" : `Show all ${scored.length} who scored`}
				</Button>
			) : null}
			{waiting.length + idle.length > 0 ? (
				<div className="mt-3 space-y-2.5 border-t pt-3">
					{waiting.map((m) => (
						<p
							className="flex items-center gap-2 text-sm"
							key={m.player.userId}
						>
							<PlayerFace player={m.player} />
							<span className="font-medium">{m.player.name}</span>
							<PlayerLevel marks={false} steamId={m.player.steamId} />
							<span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
								<ClockIcon aria-hidden="true" className="size-3.5" />
								new, counts in{" "}
								{formatLeft(new Date(m.week.countsFrom ?? 0).getTime() - nowMs)}
							</span>
						</p>
					))}
					{idle.length > 0 ? (
						<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
							<span className="text-muted-foreground text-xs">
								{idle.length} not played yet
							</span>
							<ul className="flex flex-wrap gap-1">
								{idle.map((m) => (
									<li key={m.player.userId} title={m.player.name}>
										<PlayerFace
											className="opacity-50 grayscale"
											player={m.player}
										/>
										<span className="sr-only">{m.player.name}</span>
									</li>
								))}
							</ul>
						</div>
					) : null}
				</div>
			) : null}
		</Panel>
	);
}
