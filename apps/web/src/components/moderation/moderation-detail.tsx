"use client";

import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { Kbd } from "@hype/ui/components/kbd";
import { cn } from "@hype/ui/lib/utils";
import {
	BanIcon,
	CheckIcon,
	ChevronDownIcon,
	ExternalLinkIcon,
	LockIcon,
	LockOpenIcon,
	MegaphoneIcon,
	PinIcon,
	PinOffIcon,
	RotateCcwIcon,
	Trash2Icon,
	UserIcon,
	VolumeXIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { formatDate } from "@/lib/format";

import { KindIcon, PersonAvatar, ReasonChip } from "./moderation-bits";
import {
	availableActions,
	KIND_LABEL,
	MUTE_DAYS,
	REASON_LABEL,
	REMOVE_REASONS,
	reasonCounts,
} from "./moderation-logic";
import type { ModAction, ModItem, ReportReason } from "./types";

export type DialogKind = "remove" | "warn" | "ban";

function AuthorRecordCard({ item }: { item: ModItem }) {
	const { author } = item;
	const r = author.record;
	const muted = r.mutedUntil && new Date(r.mutedUntil).getTime() > Date.now();
	const stats = [
		{ label: "Posts", value: <Num value={r.posts} /> },
		{
			label: "Removed",
			tone: r.removals > 0,
			value: <Num value={r.removals} />,
		},
		{
			label: "Warnings",
			tone: r.warnings > 0,
			value: <Num value={r.warnings} />,
		},
		{ label: "Bans", tone: r.bans > 0, value: <Num value={r.bans} /> },
	];
	return (
		<section aria-label="Author" className="rounded-xl border p-4">
			<div className="flex items-center gap-3">
				<PersonAvatar className="size-10" person={author} />
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2">
						<Link
							className="truncate font-semibold hover:underline"
							href={`/profiles/${author.steamId}` as Route}
						>
							{author.name}
						</Link>
						{author.role ? (
							<span className="rounded-full bg-sky-500/12 px-2 py-0.5 font-medium text-sky-700 text-xs capitalize dark:text-sky-300">
								{author.role}
							</span>
						) : null}
					</div>
					<div className="text-muted-foreground text-xs">
						<RelativeTime date={author.joinedAt} prefix="Joined" />
					</div>
				</div>
				<Button
					nativeButton={false}
					render={<Link href={`/admin/users/${author.id}` as Route} />}
					size="sm"
					variant="ghost"
				>
					<UserIcon /> In Users
				</Button>
			</div>
			<dl className="mt-4 grid grid-cols-4 gap-2 text-center">
				{stats.map((s) => (
					<div className="rounded-lg bg-muted/60 px-1 py-2" key={s.label}>
						<dt className="text-[11px] text-muted-foreground">{s.label}</dt>
						<dd
							className={cn(
								"font-semibold text-base tabular-nums",
								s.tone ? "text-amber-700 dark:text-amber-300" : ""
							)}
						>
							{s.value}
						</dd>
					</div>
				))}
			</dl>
			{r.banned || muted ? (
				<p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-rose-700 text-sm dark:text-rose-300">
					{r.banned
						? "Banned from the site."
						: `Muted until ${formatDate(r.mutedUntil as string)}.`}
				</p>
			) : null}
		</section>
	);
}

function Reports({ item }: { item: ModItem }) {
	if (item.reports.length === 0) {
		return (
			<p className="text-muted-foreground text-sm">No one has reported this.</p>
		);
	}
	return (
		<ol className="space-y-3">
			{item.reports.map((r) => (
				<li className="flex gap-3" key={r.id}>
					<PersonAvatar className="mt-0.5" person={r.reporter} />
					<div className="min-w-0 flex-1">
						<div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
							<span className="font-medium">{r.reporter.name}</span>
							<ReasonChip reason={r.reason} />
							<span className="text-muted-foreground text-xs">
								<RelativeTime date={r.createdAt} />
							</span>
							{r.ticketNumber ? (
								<Link
									className="text-muted-foreground text-xs hover:underline"
									href={`/admin/support/tickets/${r.ticketNumber}` as Route}
								>
									Ticket {r.ticketNumber}
								</Link>
							) : null}
						</div>
						{r.note ? (
							<p className="mt-1 text-muted-foreground text-sm">{r.note}</p>
						) : null}
					</div>
				</li>
			))}
		</ol>
	);
}

function RemoveMenu({
	item,
	onAct,
	onDialog,
}: {
	item: ModItem;
	onAct: (a: ModAction) => void;
	onDialog: (d: DialogKind) => void;
}) {
	const top = reasonCounts(item)[0]?.reason;
	const order: ReportReason[] = top
		? [top, ...REMOVE_REASONS.filter((r) => r !== top)]
		: REMOVE_REASONS;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={<Button className="gap-1.5" variant="destructive" />}
			>
				<Trash2Icon /> Remove
				<ChevronDownIcon className="opacity-70" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="w-56">
				<DropdownMenuGroup>
					<DropdownMenuLabel>Remove for</DropdownMenuLabel>
					{order.map((r) => (
						<DropdownMenuItem
							key={r}
							onClick={() =>
								onAct({ note: "", notify: true, reason: r, type: "remove" })
							}
						>
							{REASON_LABEL[r]}
							{r === top ? (
								<span className="ml-auto text-muted-foreground text-xs">
									Most reported
								</span>
							) : null}
						</DropdownMenuItem>
					))}
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={() => onDialog("remove")}>
					Remove with a note...
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function AuthorMenu({
	item,
	onAct,
	onDialog,
}: {
	item: ModItem;
	onAct: (a: ModAction) => void;
	onDialog: (d: DialogKind) => void;
}) {
	const can = availableActions(item);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={<Button className="gap-1.5" variant="outline" />}
			>
				<UserIcon /> Author
				<ChevronDownIcon className="opacity-70" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-52">
				<DropdownMenuItem onClick={() => onDialog("warn")}>
					<MegaphoneIcon /> Warn...
				</DropdownMenuItem>
				{can.has("mute") ? (
					<DropdownMenuSub>
						<DropdownMenuSubTrigger>
							<VolumeXIcon /> Mute from posting
						</DropdownMenuSubTrigger>
						<DropdownMenuSubContent>
							{MUTE_DAYS.map((d) => (
								<DropdownMenuItem
									key={d}
									onClick={() => onAct({ days: d, note: "", type: "mute" })}
								>
									{d} {d === 1 ? "day" : "days"}
								</DropdownMenuItem>
							))}
						</DropdownMenuSubContent>
					</DropdownMenuSub>
				) : null}
				{can.has("ban") ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							onClick={() => onDialog("ban")}
							variant="destructive"
						>
							<BanIcon /> Ban...
						</DropdownMenuItem>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function ActionBar({
	item,
	onAct,
	onDialog,
}: {
	item: ModItem;
	onAct: (a: ModAction) => void;
	onDialog: (d: DialogKind) => void;
}) {
	const can = availableActions(item);
	return (
		<div className="flex flex-wrap items-center gap-2">
			{can.has("restore") ? (
				<Button onClick={() => onAct({ type: "restore" })}>
					<RotateCcwIcon /> Restore
				</Button>
			) : null}
			{can.has("dismiss") ? (
				<Button
					className="bg-emerald-600 text-white hover:bg-emerald-600/90"
					onClick={() => onAct({ type: "dismiss" })}
				>
					<CheckIcon /> Keep
					<Kbd className="ml-1 hidden bg-white/20 text-white lg:inline-flex">
						Y
					</Kbd>
				</Button>
			) : null}
			{can.has("remove") ? (
				<RemoveMenu item={item} onAct={onAct} onDialog={onDialog} />
			) : null}
			{can.has("lock") ? (
				<Button
					onClick={() => onAct({ locked: !item.locked, type: "lock" })}
					variant="outline"
				>
					{item.locked ? <LockOpenIcon /> : <LockIcon />}
					{item.locked ? "Unlock" : "Lock"}
				</Button>
			) : null}
			{can.has("pin") ? (
				<Button
					onClick={() => onAct({ pinned: !item.pinned, type: "pin" })}
					variant="outline"
				>
					{item.pinned ? <PinOffIcon /> : <PinIcon />}
					{item.pinned ? "Unpin" : "Pin"}
				</Button>
			) : null}
			<div className="ml-auto">
				<AuthorMenu item={item} onAct={onAct} onDialog={onDialog} />
			</div>
		</div>
	);
}

export function ModerationDetail({
	item,
	onAct,
	onDialog,
	actions = true,
}: {
	item: ModItem;
	onAct: (a: ModAction) => void;
	onDialog: (d: DialogKind) => void;
	/** Show the action bar under the post (off where it is pinned elsewhere). */
	actions?: boolean;
}) {
	return (
		<article aria-label={`${KIND_LABEL[item.kind]} by ${item.author.name}`}>
			<header className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-sm">
				<KindIcon kind={item.kind} />
				<span className="font-medium text-foreground">
					{KIND_LABEL[item.kind]}
				</span>
				<span aria-hidden="true">·</span>
				<Link className="hover:underline" href={item.context.href as Route}>
					{item.context.label}
				</Link>
				<Button
					className="ml-auto"
					nativeButton={false}
					render={<Link href={item.url as Route} target="_blank" />}
					size="sm"
					variant="ghost"
				>
					<ExternalLinkIcon /> Open
				</Button>
			</header>

			{item.status === "removed" && item.removal ? (
				<div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-foreground/6 px-4 py-3 text-sm">
					<Trash2Icon className="size-4 text-muted-foreground" />
					<span>
						Removed by <b>{item.removal.by.name}</b> for{" "}
						<b>{REASON_LABEL[item.removal.reason]}</b>{" "}
						<RelativeTime date={item.removal.at} />
						{item.removal.note ? `: ${item.removal.note}` : "."}
					</span>
				</div>
			) : null}

			<div
				className={cn(
					"mt-3 rounded-xl border bg-card p-4 sm:p-5",
					item.status === "removed" ? "opacity-70" : ""
				)}
			>
				<div className="mb-3 flex items-center gap-2 text-sm">
					<PersonAvatar person={item.author} />
					<span className="font-medium">{item.author.name}</span>
					<span className="text-muted-foreground text-xs">
						<RelativeTime date={item.createdAt} />
						{item.editedAt ? ", edited" : ""}
					</span>
				</div>
				{item.title ? (
					<h2 className="mb-2 font-bold text-lg leading-snug">{item.title}</h2>
				) : null}
				<p className="whitespace-pre-wrap text-[15px] leading-relaxed">
					{item.body}
				</p>
				<div className="mt-3 flex gap-4 text-muted-foreground text-xs">
					<span>
						<Num value={item.stats.likes} /> likes
					</span>
					<span>
						<Num value={item.stats.replies} /> replies
					</span>
					{item.locked ? <span>Locked</span> : null}
					{item.pinned ? <span>Pinned</span> : null}
				</div>
			</div>

			{actions ? (
				<div className="mt-4 mb-2">
					<ActionBar item={item} onAct={onAct} onDialog={onDialog} />
				</div>
			) : null}

			<div className="mt-2 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
				<section aria-label="Reports" className="rounded-xl border p-4">
					<h3 className="mb-3 font-semibold text-sm">
						Reports
						{item.reports.length > 0 ? (
							<span className="ml-1.5 text-muted-foreground tabular-nums">
								{item.reports.length}
							</span>
						) : null}
						{item.reportsDismissed ? (
							<span className="ml-2 font-normal text-emerald-700 text-xs dark:text-emerald-300">
								Kept by staff
							</span>
						) : null}
					</h3>
					<Reports item={item} />
				</section>
				<AuthorRecordCard item={item} />
			</div>
		</article>
	);
}
