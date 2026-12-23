"use client";

import type { StaffEventRow } from "@hype/contracts/staff-events-news";
import { TableCell, TableRow } from "@hype/ui/components/table";
import { CalendarIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import {
	formatUtcDate,
	formatViewerDate,
	formatViewerDateTime,
} from "@/lib/utc";

import { Person } from "../kit/person";
import { StaffTime } from "../kit/staff-time";
import { StatusPill } from "../kit/status-pill";
import { EventActions } from "./event-actions";
import { lengthNote, STATE_PILL, seriesNote, shownDate } from "./format";

/** Banner thumbnail, or a filled block with a calendar when there is none. */
function Thumb({ banner }: { banner: string }) {
	if (!banner) {
		return (
			<span
				aria-hidden
				className="flex h-9 w-12 shrink-0 items-center justify-center rounded-md bg-tint-strong text-muted-foreground md:h-10 md:w-16"
			>
				<CalendarIcon className="size-4" />
			</span>
		);
	}
	return (
		<span
			aria-hidden
			className="h-9 w-12 shrink-0 rounded-md bg-center bg-cover bg-tint-strong md:h-10 md:w-16"
			style={{
				backgroundImage: `url("${encodeURI(banner).replaceAll('"', "%22")}")`,
			}}
		/>
	);
}

/** Second line under the state pill: what staff need to know about that state. */
function StateNote({ row }: { row: StaffEventRow }) {
	if (row.state === "pending") {
		return (
			<RelativeTime
				className="block text-muted-foreground text-xs"
				date={row.createdAt}
				prefix="Sent"
			/>
		);
	}
	if (row.state !== "removed") {
		return null;
	}
	const reason = row.remarks || "No reason given";
	// From a tablet up; a phone reads the reason under the title instead.
	return (
		<span className="hidden max-w-56 text-muted-foreground text-xs md:block">
			<span className="block truncate" title={reason}>
				{reason}
			</span>
			{row.reviewedBy ? (
				<span className="block truncate">
					By {row.reviewedBy.name}
					{row.reviewedAt ? `, ${formatViewerDate(row.reviewedAt)}` : ""}
				</span>
			) : null}
		</span>
	);
}

/** One event (or one series) in the staff list. */
export function EventRow({ row }: { row: StaffEventRow }) {
	const when = shownDate(row);
	const pill = STATE_PILL[row.state];
	const hostName = row.host?.name ?? "Titan";
	const startText = when.allDay ? formatUtcDate : formatViewerDateTime;
	return (
		<TableRow>
			<TableCell className="whitespace-normal py-2.5 pl-3">
				<div className="flex min-w-0 items-center gap-3">
					<Thumb banner={row.banner} />
					<div className="min-w-0">
						<Link
							className="line-clamp-2 break-words font-medium hover:underline"
							href={`/events/${row.id}` as Route}
						>
							{row.title}
						</Link>
						{row.series ? (
							<p className="text-muted-foreground text-xs">
								{seriesNote(row.series)}
							</p>
						) : null}
						{/* Phone: the host and the date have no column of their own. */}
						<p className="text-muted-foreground text-xs tabular-nums md:hidden">
							{hostName}, {startText(when.startAt)}
						</p>
						{row.state === "removed" ? (
							<p className="line-clamp-2 break-words text-muted-foreground text-xs md:hidden">
								Reason: {row.remarks || "none given"}
							</p>
						) : null}
					</div>
				</div>
			</TableCell>
			<TableCell className="hidden md:table-cell">
				{row.host ? (
					<Person
						avatar={row.host.avatar}
						id={row.host.id}
						name={row.host.name}
						steamId={row.host.steamId}
						sub={row.host.steamId}
					/>
				) : (
					<span className="text-muted-foreground">Titan (no host)</span>
				)}
			</TableCell>
			<TableCell className="hidden md:table-cell">
				<StaffTime date={when.startAt} relative={false} utcDay={when.allDay} />
				<span className="block text-muted-foreground text-xs tabular-nums">
					{when.next ? "Next date, " : ""}
					{lengthNote(when)}
				</span>
			</TableCell>
			<TableCell className="hidden text-right tabular-nums md:table-cell">
				<span className="block">
					<Num value={row.counts.yes} /> going
				</span>
				<span className="block text-muted-foreground text-xs">
					<Num value={row.counts.maybe} /> interested
				</span>
			</TableCell>
			<TableCell>
				<StatusPill dot={row.state === "live"} tone={pill.tone}>
					{pill.label}
				</StatusPill>
				<StateNote row={row} />
			</TableCell>
			<TableCell className="pr-3">
				<EventActions row={row} />
			</TableCell>
		</TableRow>
	);
}
