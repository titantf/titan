"use client";

import { Badge } from "@hype/ui/components/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { Credits } from "@/components/core/num";
import { ViewerDate } from "@/components/core/viewer-date";
import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";
import { ItemTile } from "@/components/items/item-tile";
import { PageHeader } from "@/components/site/page-header";
import { Prose } from "@/components/site/prose";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { Comments } from "@/components/social/comments";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { giveawayDetailKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { Countdown } from "./countdown";
import { JoinGiveawayButton } from "./join-giveaway-button";
import { SAMPLE_DATE, sampleUser } from "./samples";
import { PriceLabel, priceLine } from "./stake-price";
import type { GiveawayDetail, GiveawayEntry } from "./types";
import { UserChip } from "./user-chip";
import "@/arcade.css";

/** Layout only (never shown): entrants while they load. */
const SAMPLE_ENTRIES: GiveawayEntry[] = Array.from({ length: 8 }, (_, n) => ({
	createdAt: SAMPLE_DATE,
	id: `sample-entry-${n}`,
	user: sampleUser(n),
}));

function EntrantsCard({
	giveawayId,
	entryCount,
}: {
	giveawayId: string;
	entryCount: number;
}) {
	const entries = useQuery({
		queryFn: () =>
			api.get<{ items: GiveawayEntry[] }>(
				`/api/casino/giveaways/${giveawayId}/entries`
			),
		queryKey: [...giveawayDetailKey(giveawayId), "entries", entryCount],
	});
	const items = entries.data?.items;
	return (
		<Card>
			<CardHeader>
				<CardTitle>Entrants</CardTitle>
			</CardHeader>
			<CardContent>
				<QueryView
					data={items}
					empty={
						<p className="text-muted-foreground text-sm">No entries yet.</p>
					}
					error={entries.error}
					errorTitle="Couldn't load the entrants"
					isEmpty={(list) => list.length === 0}
					label="Loading the entrants"
					loading={entries.isPending}
					onRetry={() => entries.refetch()}
					sample={SAMPLE_ENTRIES}
				>
					{(list) => (
						<div className="space-y-1.5">
							{list.map((e) => (
								<div
									className="arcade-row-in flex items-center justify-between gap-3 text-sm"
									key={e.id}
								>
									<UserChip user={e.user} />
									<span className="shrink-0 whitespace-nowrap text-muted-foreground text-xs">
										<RelativeTime date={e.createdAt} />
									</span>
								</div>
							))}
						</div>
					)}
				</QueryView>
			</CardContent>
		</Card>
	);
}

function FairCard({ g }: { g: GiveawayDetail }) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>Provably fair</CardTitle>
				<CardDescription>
					Winner index = HMAC-SHA256(serverSeed, "clientSeed:number") → first 52
					bits / 2^52 × entries, over entries in join order.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-1 break-all font-mono text-xs">
				<p>
					<span className="font-sans text-muted-foreground">Hash </span>
					{g.serverSeedHash}
				</p>
				<p>
					<span className="font-sans text-muted-foreground">Client seed </span>
					{g.clientSeed}
				</p>
				<p>
					<span className="font-sans text-muted-foreground">Server seed </span>
					{g.serverSeed ?? "revealed when the giveaway ends"}
				</p>
				{g.seedValid === null ? null : (
					<p className={g.seedValid ? "text-success" : "text-destructive"}>
						{g.seedValid ? "Seed matches hash" : "Seed mismatch"}
					</p>
				)}
			</CardContent>
		</Card>
	);
}

/** Who can enter a guild-only giveaway, and from when a new member can. */
function GuildOnlyLine({ g }: { g: GiveawayDetail }) {
	if (!g.guild) {
		return null;
	}
	if (g.canEnterAt && !(g.isHost || g.entered)) {
		return (
			<p className="text-muted-foreground">
				{new Date(g.canEnterAt) < new Date(g.endsAt) ? (
					<>
						You can enter after 24 hours in the guild. That is in{" "}
						<Countdown endedLabel="a moment" to={g.canEnterAt} />.
					</>
				) : (
					"You joined the guild too late for this one. Members can enter after 24 hours in the guild."
				)}
			</p>
		);
	}
	return (
		<p className="text-muted-foreground">
			{g.guild.tag
				? `Only members of [${g.guild.tag}] ${g.guild.name} can see and enter it.`
				: "The guild of this giveaway was disbanded."}
		</p>
	);
}

export function GiveawayDetailView({ initial }: { initial: GiveawayDetail }) {
	const query = useQuery({
		initialData: initial,
		queryFn: () =>
			api.get<GiveawayDetail>(`/api/casino/giveaways/${initial.id}`),
		queryKey: giveawayDetailKey(initial.id),
		refetchInterval: livePoll<GiveawayDetail>((d) =>
			d?.status === "active" ? 3000 : false
		),
		retry: false,
	});
	const g = query.data;
	const activeNow = g.status === "active";
	return (
		<>
			<PageHeader
				badge={
					<span className="inline-flex flex-wrap items-center gap-2">
						<Badge variant={activeNow ? "default" : "secondary"}>
							{activeNow ? "Active" : "Ended"}
						</Badge>
						{g.guild ? <GuildOnlyMark /> : null}
					</span>
				}
				className="pb-0"
				description={
					<span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
						Giveaway #{g.number} by <UserChip size="sm" user={g.host} />
						{/* On a phone the line breaks here: no dot in front of the next. */}
						<span aria-hidden className="max-sm:hidden">
							·
						</span>
						<span className="whitespace-nowrap">
							started <RelativeTime date={g.startedAt} />
						</span>
					</span>
				}
				title={g.title}
			/>
			<GiveawayBody g={g} />
		</>
	);
}

/**
 * The message, the items and the entry side of one giveaway. On a narrow
 * screen joining comes before the comments, and the entrants after them.
 */
function GiveawayBody({ g }: { g: GiveawayDetail }) {
	const activeNow = g.status === "active";
	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
			<div className="space-y-4">
				{g.messageHtml ? (
					<Card>
						<CardContent>
							<Prose html={g.messageHtml} />
						</CardContent>
					</Card>
				) : null}
				<Card>
					<CardHeader>
						<CardTitle>
							Items{" "}
							<span className="inline-flex items-center font-mono text-muted-foreground">
								(<Credits cents={g.pot} />)
							</span>
						</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1.5">
							{g.items.map((item) => (
								<ItemTile
									badge={<PriceLabel cents={item.price} />}
									className="w-full"
									extra={priceLine(item)}
									item={item}
									key={item.id}
									size="md"
								/>
							))}
						</div>
					</CardContent>
				</Card>
			</div>
			<div className="max-lg:contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:space-y-4">
				<Card>
					<CardHeader>
						<CardTitle className="font-mono text-2xl tabular-nums">
							<RollingNumber value={g.entryCount} />
							{g.maxEntries > 0 ? ` / ${formatNumber(g.maxEntries)}` : ""}
						</CardTitle>
						<CardDescription>Entries</CardDescription>
					</CardHeader>
					<CardContent className="space-y-3 text-sm">
						{activeNow ? (
							<>
								<p>
									Ends in <Countdown to={g.endsAt} />
								</p>
								<JoinGiveawayButton className="w-full" giveaway={g} />
								<GuildOnlyLine g={g} />
							</>
						) : (
							<div className="space-y-1">
								<p className="text-muted-foreground">
									Ended <ViewerDate at={g.endedAt} format="time" />
								</p>
								{g.returnedToHost ? (
									<p>
										There was no winner. The items went back to{" "}
										{g.fromPool
											? "the prize pool of the guild"
											: "the host's inventory"}
										.
									</p>
								) : (
									<p className="arcade-pop-in flex items-center gap-2">
										Winner <UserChip user={g.winner} />
									</p>
								)}
							</div>
						)}
					</CardContent>
				</Card>
				<div className="space-y-4 max-lg:order-2">
					<FairCard g={g} />
					<EntrantsCard entryCount={g.entryCount} giveawayId={g.id} />
				</div>
			</div>
			{g.postId ? (
				// The feed post's thread, as under any post (#467). It has its own
				// side padding, that of the cards above.
				<Card className="self-start max-lg:order-1">
					<Comments layout="page" postId={g.postId} />
				</Card>
			) : null}
		</div>
	);
}
