"use client";

import type { SubscriberRow } from "@hype/contracts/staff-people";
import { SUBSCRIBER_ENDING_DAYS } from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { CircleOffIcon, EllipsisIcon, UserIcon } from "lucide-react";
import Link from "next/link";

import { Person, staffPlayerHref } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import type { Tone } from "@/components/admin/kit/status-pill";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { formatUtcDate } from "@/lib/utc";

import { dayCount } from "./people-format";
import { SOURCE_LABEL } from "./subscriber-filters";

/** Why a row has no "End Titan Plus": plain text inside the menu. */
const MENU_NOTE = "px-1.5 py-1 text-muted-foreground text-xs";

export const hasEnded = (row: SubscriberRow) =>
	!row.lifetime && row.daysLeft === 0;

function statusOf(row: SubscriberRow): { label: string; tone: Tone } {
	if (row.staffPerk) {
		return { label: "Staff perk", tone: "neutral" };
	}
	if (row.lifetime) {
		return { label: "Lifetime", tone: "accent" };
	}
	if (hasEnded(row)) {
		return { label: "Ended", tone: "neutral" };
	}
	const days = row.daysLeft ?? 0;
	return days <= SUBSCRIBER_ENDING_DAYS
		? { label: `Ends in ${dayCount(days)}`, tone: "wait" }
		: { label: "Active", tone: "good" };
}

/** Until when: "Never ends", or the UTC date with the days left under it. */
function Until({ row }: { row: SubscriberRow }) {
	if (row.lifetime) {
		return <span>Never ends</span>;
	}
	if (hasEnded(row)) {
		return <StaffTime date={row.plusUntil} dateOnly />;
	}
	return (
		<>
			<StaffTime date={row.plusUntil} dateOnly relative={false} />
			<span className="block text-muted-foreground text-xs">
				{dayCount(row.daysLeft ?? 0)} left
			</span>
		</>
	);
}

function RowMenu({
	row,
	onEnd,
}: {
	row: SubscriberRow;
	onEnd: (row: SubscriberRow) => void;
}) {
	const canEnd = !(hasEnded(row) || row.staffPerk || row.renews);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button
						aria-label={`Actions for ${row.name}`}
						size="icon-sm"
						variant="ghost"
					/>
				}
			>
				<EllipsisIcon />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-60">
				<DropdownMenuItem render={<Link href={staffPlayerHref(row.id)} />}>
					<UserIcon /> Open the player page
				</DropdownMenuItem>
				{canEnd ? (
					<DropdownMenuItem onClick={() => onEnd(row)} variant="destructive">
						<CircleOffIcon /> End Titan Plus
					</DropdownMenuItem>
				) : null}
				{row.renews ? (
					<p className={MENU_NOTE}>
						This subscription renews. Cancel it at the payment provider and
						Titan Plus ends by itself.
					</p>
				) : null}
				{row.staffPerk ? (
					<p className={MENU_NOTE}>
						Comes with the staff role. Remove the role on the Team page.
					</p>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/**
 * The subscribers table. On a phone: the player, the status and the end date
 * under it; the other columns appear from the tablet width up.
 */
export function SubscribersTable({
	items,
	onEnd,
}: {
	items: SubscriberRow[];
	/** Root only: ends a player's Titan Plus. Omit to hide the row menu. */
	onEnd?: ((row: SubscriberRow) => void) | undefined;
}) {
	return (
		<Table aria-label="Subscribers">
			<TableHeader>
				<TableRow>
					<TableHead className="pl-3">Player</TableHead>
					<TableHead>Status</TableHead>
					<TableHead className="hidden lg:table-cell">Since</TableHead>
					<TableHead className="hidden md:table-cell">Until</TableHead>
					<TableHead className="hidden lg:table-cell">How</TableHead>
					<TableHead className="hidden pr-3 lg:table-cell">Renews</TableHead>
					{onEnd ? (
						<TableHead className="w-12 pr-3">
							<span className="sr-only">Actions</span>
						</TableHead>
					) : null}
				</TableRow>
			</TableHeader>
			<TableBody>
				{items.map((row) => {
					const status = statusOf(row);
					return (
						<TableRow key={row.id}>
							<TableCell className="pl-3">
								<Person
									avatar={row.avatar}
									className="max-w-44 sm:max-w-64"
									id={row.id}
									name={row.name || "No name"}
									sub={row.steamId}
								/>
							</TableCell>
							<TableCell>
								<StatusPill tone={status.tone}>{status.label}</StatusPill>
								{row.plusUntil ? (
									<span className="mt-1 block text-muted-foreground text-xs tabular-nums md:hidden">
										{hasEnded(row) ? "Ended" : "Until"}{" "}
										{formatUtcDate(row.plusUntil)}
									</span>
								) : null}
							</TableCell>
							<TableCell className="hidden lg:table-cell">
								<StaffTime
									date={row.since}
									dateOnly
									empty="Unknown"
									relative={false}
								/>
							</TableCell>
							<TableCell className="hidden md:table-cell">
								<Until row={row} />
							</TableCell>
							<TableCell className="hidden lg:table-cell">
								{SOURCE_LABEL[row.source]}
								{row.months > 0 ? (
									<span className="block text-muted-foreground text-xs">
										{row.months} {row.months === 1 ? "month" : "months"} in
										total
									</span>
								) : null}
							</TableCell>
							<TableCell className="hidden pr-3 lg:table-cell">
								{row.renews ? (
									"Yes"
								) : (
									<span className="text-muted-foreground">No</span>
								)}
							</TableCell>
							{onEnd ? (
								<TableCell className="pr-3 text-right">
									<RowMenu onEnd={onEnd} row={row} />
								</TableCell>
							) : null}
						</TableRow>
					);
				})}
			</TableBody>
		</Table>
	);
}
