"use client";

import { highestRole } from "@hype/auth/role-rank";
import type { StaffActivityMember } from "@hype/contracts/staff-activity";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowDownIcon,
	ArrowUpIcon,
	ChevronRightIcon,
	ScrollTextIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { RolePill, roleLabel } from "@/components/admin/kit/status-pill";
import { Panel } from "@/components/admin/kit/surface";
import { Num } from "@/components/core/num";

import { staffLogHref } from "./player-links";
import {
	type ActivitySort,
	type SortColumn,
	sortedBy,
	type UsedTypes,
	usedTypes,
} from "./staff-activity-sort";

interface TableProps {
	/** Numbers of the period before the switch, until the new ones are in. */
	loading: boolean;
	/** In the order to show. */
	members: StaffActivityMember[];
	onSort: (by: SortColumn) => void;
	sort: ActivitySort;
}

/** What a kind counts, where its name does not say it all. */
const NOTES: Partial<Record<UsedTypes[number]["id"], string>> = {
	content: "Content is gallery decisions and removed spam.",
	mutes: "Mutes include gags.",
	other: "Other is hosted events and server issues.",
	tickets: "Tickets are closed reports and tickets.",
};

/** A count; a zero steps back so the numbers that matter stand out. */
function Count({ value }: { value: number }) {
	return value === 0 ? (
		<span className="text-muted-foreground">0</span>
	) : (
		<Num value={value} />
	);
}

/** Always one decimal, so a column of hours lines up. */
function Hours({ hours }: { hours: number | null }) {
	return (
		<span className={hours ? undefined : "text-muted-foreground"}>
			{hours === null ? "No SteamID" : hours.toFixed(1)}
		</span>
	);
}

/** Open follow-ups, and how many of them an owner has to read. */
function Followups({ review, waiting }: StaffActivityMember["followups"]) {
	return (
		<>
			<Count value={review + waiting} />
			{review > 0 ? (
				<span className="block text-warning text-xs">
					<Num value={review} /> to review
				</span>
			) : null}
		</>
	);
}

/** A column heading that sorts by its column. */
function SortHead({
	by,
	children,
	className,
	onSort,
	sort,
}: {
	by: SortColumn;
	children: ReactNode;
	className?: string;
	onSort: (by: SortColumn) => void;
	sort: ActivitySort;
}) {
	const order = sortedBy(sort, by);
	const Icon = order === "ascending" ? ArrowUpIcon : ArrowDownIcon;
	return (
		<TableHead aria-sort={order} className={className}>
			<button
				className="inline-flex h-10 pointer-coarse:h-11 items-center gap-1 rounded-md outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => onSort(by)}
				type="button"
			>
				{children}
				<Icon
					aria-hidden
					className={cn("size-3", order === "none" && "opacity-0")}
				/>
			</button>
		</TableHead>
	);
}

/** Where there is room for every column: one row per staff member. */
function Rows({
	members,
	onSort,
	sort,
	types,
}: Omit<TableProps, "loading"> & { types: UsedTypes }) {
	return (
		<Table aria-label="Staff activity">
			<TableHeader>
				<TableRow>
					<TableHead className="pl-4">Member</TableHead>
					<SortHead
						by="total"
						className="text-right"
						onSort={onSort}
						sort={sort}
					>
						Actions
					</SortHead>
					{types.map((type) => (
						<TableHead className="px-1.5 text-right" key={type.id}>
							{type.label}
						</TableHead>
					))}
					<TableHead className="text-right">Hours</TableHead>
					<TableHead className="text-right">Follow-ups</TableHead>
					<SortHead by="last" className="pl-4" onSort={onSort} sort={sort}>
						Last action
					</SortHead>
					<TableHead className="w-11 pr-3">
						<span className="sr-only">Log</span>
					</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{members.map((m) => (
					<TableRow key={m.id}>
						<TableCell className="pl-4">
							<Person
								avatar={m.image}
								className="@5xl:max-w-64 max-w-44"
								id={m.id}
								name={m.name}
								steamId={m.steamId}
								sub={roleLabel(highestRole(m.role))}
							/>
						</TableCell>
						<TableCell className="pr-6 text-right font-semibold tabular-nums">
							<Count value={m.total} />
						</TableCell>
						{types.map((type) => (
							<TableCell
								className="px-1.5 text-right tabular-nums"
								key={type.id}
							>
								<Count value={m.actions[type.id]} />
							</TableCell>
						))}
						<TableCell className="text-right tabular-nums">
							<Hours hours={m.hours} />
						</TableCell>
						<TableCell className="text-right tabular-nums">
							<Followups {...m.followups} />
						</TableCell>
						<TableCell className="pl-4">
							<StaffTime date={m.lastActionAt} dateOnly />
						</TableCell>
						<TableCell className="pr-3">
							<Button
								aria-label={`Staff log of ${m.name}`}
								className="pointer-coarse:size-11"
								nativeButton={false}
								render={<Link href={staffLogHref(m.id) as Route} />}
								size="icon-sm"
								variant="ghost"
							>
								<ChevronRightIcon />
							</Button>
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

/** One named number of a card. */
function Fact({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="min-w-0">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="text-sm tabular-nums">{children}</dd>
		</div>
	);
}

/** Phones and tablets: the same rows as cards, with only what they did. */
function Cards({
	members,
	types,
}: Pick<TableProps, "members"> & { types: UsedTypes }) {
	return (
		<ul
			aria-label="Staff activity"
			className="grid @2xl:grid-cols-2 grid-cols-1 gap-2 p-2"
		>
			{members.map((m) => {
				const done = types.filter((type) => m.actions[type.id] > 0);
				return (
					<li
						className="flex min-w-0 flex-col gap-3 rounded-lg bg-tint p-3"
						key={m.id}
					>
						<div className="flex items-start justify-between gap-2">
							<Person
								avatar={m.image}
								id={m.id}
								name={m.name}
								steamId={m.steamId}
								sub={m.steamId}
							/>
							<RolePill role={highestRole(m.role)} />
						</div>
						<dl className="grid grid-cols-2 gap-x-3 gap-y-2">
							<Fact label="Actions">
								<span className="font-semibold text-lg leading-tight">
									<Count value={m.total} />
								</span>
							</Fact>
							<Fact label="Last action">
								<StaffTime date={m.lastActionAt} dateOnly />
							</Fact>
							<Fact label="Hours on servers">
								<Hours hours={m.hours} />
							</Fact>
							<Fact label="Follow-ups">
								<Followups {...m.followups} />
							</Fact>
						</dl>
						{done.length > 0 ? (
							<dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
								{done.map((type) => (
									<div
										className="flex min-w-0 justify-between gap-2"
										key={type.id}
									>
										<dt className="text-muted-foreground">{type.label}</dt>
										<dd className="tabular-nums">
											<Num value={m.actions[type.id]} />
										</dd>
									</div>
								))}
							</dl>
						) : null}
						<Button
							aria-label={`Staff log of ${m.name}`}
							className="mt-auto h-11 w-full"
							nativeButton={false}
							render={<Link href={staffLogHref(m.id) as Route} />}
							variant="secondary"
						>
							<ScrollTextIcon />
							Staff log
						</Button>
					</li>
				);
			})}
		</ul>
	);
}

/**
 * Everyone on the team side by side (#242): actions in the period by type,
 * hours on the servers, open follow-ups and the last action. A table where
 * the page is wide enough for it, else cards, so nothing scrolls sideways.
 */
export function StaffActivityTable(props: TableProps) {
	const { loading, members } = props;
	const types = usedTypes(members);
	const actions = members.reduce((sum, m) => sum + m.total, 0);
	const review = members.reduce((sum, m) => sum + m.followups.review, 0);
	return (
		<Panel aria-busy={loading} className="@container" flush>
			<p className="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-3 pb-1 text-muted-foreground text-sm tabular-nums">
				<span>
					<Num value={members.length} />{" "}
					{members.length === 1 ? "person" : "people"}
				</span>
				<span>
					<Num value={actions} /> {actions === 1 ? "action" : "actions"}
				</span>
				{review > 0 ? (
					<span className="text-warning">
						<Num value={review} /> {review === 1 ? "follow-up" : "follow-ups"}{" "}
						to review
					</span>
				) : null}
			</p>
			<div className={cn("transition-opacity", loading && "opacity-60")}>
				<div className="@4xl:block hidden">
					<Rows {...props} types={types} />
				</div>
				<div className="@4xl:hidden">
					<Cards members={members} types={types} />
				</div>
			</div>
			<p className="px-4 pt-2 pb-3 text-muted-foreground text-xs">
				{types.map(({ id }) => (NOTES[id] ? `${NOTES[id]} ` : null))}
				Follow-ups and the last action count from any time.
			</p>
		</Panel>
	);
}
