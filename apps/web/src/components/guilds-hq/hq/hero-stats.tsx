import { COUNTED_MEMBERS } from "@hype/contracts/guilds-rules";
import { formatLeft } from "@hype/contracts/guilds-week";
import type { ReactNode } from "react";
import { formatNumber } from "@/lib/format";
import { Moved } from "../parts";
import type { HqWeekClock, Standing, WeekMember } from "../types";
import { ordinal } from "../words";
import { WeekStrip } from "./week-strip";

function Stat({
	children,
	label,
	note,
}: {
	children: ReactNode;
	label: string;
	note: ReactNode;
}) {
	return (
		<div className="min-w-0">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="mt-1 flex items-baseline justify-center gap-1.5 font-display font-extrabold text-3xl uppercase tabular-nums leading-none md:justify-start">
				{children}
			</dd>
			<dd className="mt-1.5 text-muted-foreground text-xs">{note}</dd>
		</div>
	);
}

/**
 * The four numbers of the week under the guild's name: its place on the
 * board, the guild score, the viewer's points and the time left.
 */
export function HeroStats({
	memberCount,
	members,
	nowMs,
	standing,
	viewerId,
	week,
}: {
	memberCount: number;
	members: WeekMember[];
	nowMs: number;
	standing: Standing | null;
	viewerId: string | undefined;
	week: HqWeekClock;
}) {
	const me = viewerId
		? members.find((m) => m.player.userId === viewerId)
		: undefined;
	const ranked = members.toSorted((a, b) => b.week.points - a.week.points);
	const myPlace = me ? ranked.indexOf(me) + 1 : 0;
	const counted = Math.min(
		COUNTED_MEMBERS,
		members.filter((m) => m.week.points > 0).length
	);
	const left = new Date(week.endsAt).getTime() - nowMs;
	let myNote = "Play on a Titan server to score";
	if (me?.week.countsFrom) {
		myNote = `Counts in ${formatLeft(new Date(me.week.countsFrom).getTime() - nowMs)}`;
	} else if (me && me.week.points > 0) {
		myNote = `${ordinal(myPlace)} in the guild${
			myPlace <= COUNTED_MEMBERS ? ", counted" : ", not in the best 15"
		}`;
	}
	return (
		<dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4">
			<Stat
				label="This week"
				note={
					standing
						? `of ${standing.of} guilds`
						: "On the board after your first point"
				}
			>
				{standing ? (
					<>
						<span>#{standing.position}</span>
						<span className="font-sans text-base">
							<Moved
								position={standing.position}
								yesterday={standing.positionYesterday}
							/>
						</span>
					</>
				) : (
					<span className="text-muted-foreground">New</span>
				)}
			</Stat>
			<Stat
				label="Guild score"
				note={`Best ${counted} of ${memberCount} members`}
			>
				{formatNumber(standing?.score ?? 0)}
			</Stat>
			<Stat
				label={me ? "Your points" : "Members"}
				note={me ? myNote : "Read only"}
			>
				{formatNumber(me ? me.week.points : memberCount)}
			</Stat>
			<Stat
				label="Week ends in"
				note={<WeekStrip className="max-md:hidden" nowMs={nowMs} />}
			>
				{formatLeft(left)}
			</Stat>
			<WeekStrip
				className="col-span-2 mx-auto w-full max-w-64 md:hidden"
				nowMs={nowMs}
			/>
		</dl>
	);
}
