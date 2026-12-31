"use client";

import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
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
import {
	EllipsisIcon,
	FlaskConicalIcon,
	PauseIcon,
	PencilIcon,
	PlayIcon,
	Trash2Icon,
} from "lucide-react";

import { RelativeTime } from "@/components/site/relative-time";
import { BotAvatar } from "@/components/social/news/bot-mark";

import { CapMeter, HealthBadge } from "./feed-bits";
import { feedHealth, intervalLabel } from "./feed-health";
import type { AdminFeed } from "./types";

export interface FeedRowActions {
	/** The feed that is being deleted: its buttons wait. */
	busyId: string | null;
	onDelete: (feed: AdminFeed) => void;
	onEdit: (feed: AdminFeed) => void;
	onPause: (feed: AdminFeed, paused: boolean) => void;
	onTest: (feed: AdminFeed) => void;
}

const PROTOCOL = /^https?:\/\//;

function Identity({ feed }: { feed: AdminFeed }) {
	return (
		<div className="flex min-w-0 items-center gap-3">
			<BotAvatar bot={feed.bot} />
			<div className="min-w-0">
				<p className="truncate font-medium text-sm">{feed.bot.name}</p>
				<p className="truncate text-muted-foreground text-xs" title={feed.url}>
					{feed.url.replace(PROTOCOL, "")}
				</p>
			</div>
		</div>
	);
}

function Health({ feed, now }: { feed: AdminFeed; now: number }) {
	const health = feedHealth(feed, now);
	return (
		<div className="space-y-1">
			<HealthBadge health={health} />
			<p className="max-w-64 whitespace-normal text-muted-foreground text-xs leading-snug">
				{health.detail}
			</p>
		</div>
	);
}

function Ago({ date, none }: { date: string | null; none: string }) {
	return date ? (
		<RelativeTime className="whitespace-nowrap" date={date} withTitle />
	) : (
		<span className="text-muted-foreground">{none}</span>
	);
}

function Actions({
	feed,
	actions,
	withTest = false,
}: {
	feed: AdminFeed;
	actions: FeedRowActions;
	/** Cards have room for a Test button next to Pause. */
	withTest?: boolean;
}) {
	const busy = actions.busyId === feed.id;
	return (
		<div className="flex items-center gap-1.5">
			<Button
				busy={busy}
				onClick={() => actions.onPause(feed, !feed.paused)}
				size="sm"
				variant="outline"
			>
				{feed.paused ? <PlayIcon /> : <PauseIcon />}
				{feed.paused ? "Resume" : "Pause"}
			</Button>
			{withTest ? (
				<Button
					onClick={() => actions.onTest(feed)}
					size="sm"
					variant="outline"
				>
					<FlaskConicalIcon /> Test
				</Button>
			) : null}
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label={`More actions for ${feed.bot.name}`}
							busy={busy}
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<EllipsisIcon />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-44" phoneTitle="Actions">
					<DropdownMenuItem onClick={() => actions.onTest(feed)}>
						<FlaskConicalIcon /> Test this feed
					</DropdownMenuItem>
					<DropdownMenuItem onClick={() => actions.onEdit(feed)}>
						<PencilIcon /> Edit
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem
						onClick={() => actions.onDelete(feed)}
						variant="destructive"
					>
						<Trash2Icon /> Delete
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

/**
 * The list of feeds with their health. A table where all its columns fit;
 * else one card per feed, with the same facts under each other.
 */
export function FeedsTable({
	feeds,
	now,
	actions,
}: {
	feeds: AdminFeed[];
	now: number;
	actions: FeedRowActions;
}) {
	return (
		<div className="@container">
			<div className="hidden overflow-x-auto rounded-2xl bg-card @5xl:block">
				<Table>
					<TableHeader>
						<TableRow className="text-muted-foreground text-xs hover:bg-transparent">
							<TableHead className="pl-4">Feed</TableHead>
							<TableHead>Health</TableHead>
							<TableHead>Last fetched</TableHead>
							<TableHead>Last new item</TableHead>
							<TableHead>Posts today</TableHead>
							<TableHead>Checked</TableHead>
							<TableHead className="pr-4 text-right">Actions</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{feeds.map((feed) => (
							<TableRow key={feed.id}>
								<TableCell className="max-w-64 py-3 pl-4">
									<Identity feed={feed} />
								</TableCell>
								<TableCell className="py-3 align-top">
									<Health feed={feed} now={now} />
								</TableCell>
								<TableCell className="text-sm">
									<Ago date={feed.lastFetchedAt} none="Never" />
								</TableCell>
								<TableCell className="text-sm">
									<Ago date={feed.lastNewItemAt} none="None yet" />
								</TableCell>
								<TableCell>
									<CapMeter feed={feed} />
								</TableCell>
								<TableCell className="whitespace-nowrap text-muted-foreground text-xs">
									{intervalLabel(feed.intervalMinutes)}
								</TableCell>
								<TableCell className="pr-4">
									<div className="flex justify-end">
										<Actions actions={actions} feed={feed} />
									</div>
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
			<ul className="grid gap-3 @xl:grid-cols-2 @5xl:hidden">
				{feeds.map((feed) => (
					<li className="space-y-3 rounded-2xl bg-card p-4" key={feed.id}>
						<Identity feed={feed} />
						<Health feed={feed} now={now} />
						<dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
							<div>
								<dt className="text-muted-foreground text-xs">Last fetched</dt>
								<dd>
									<Ago date={feed.lastFetchedAt} none="Never" />
								</dd>
							</div>
							<div>
								<dt className="text-muted-foreground text-xs">Last new item</dt>
								<dd>
									<Ago date={feed.lastNewItemAt} none="None yet" />
								</dd>
							</div>
							<div>
								<dt className="text-muted-foreground text-xs">Posts today</dt>
								<dd>
									<CapMeter feed={feed} />
								</dd>
							</div>
							<div>
								<dt className="text-muted-foreground text-xs">Checked</dt>
								<dd>{intervalLabel(feed.intervalMinutes)}</dd>
							</div>
						</dl>
						<Actions actions={actions} feed={feed} withTest />
					</li>
				))}
			</ul>
		</div>
	);
}
