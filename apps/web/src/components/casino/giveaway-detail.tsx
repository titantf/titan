"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditsIcon } from "@/components/core/currency-icon";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { Credits } from "@/components/core/num";
import { PageHeader } from "@/components/site/page-header";
import { Prose } from "@/components/site/prose";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { GIVEAWAYS_KEY, giveawayDetailKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { Countdown } from "./countdown";
import { formatDateTime } from "./format";
import { ItemTile } from "./item-tile";
import { SAMPLE_DATE, sampleUser } from "./samples";
import type { GiveawayDetail, GiveawayEntry } from "./types";
import { UserChip } from "./user-chip";

/** Layout only (never shown): entrants while they load. */
const SAMPLE_ENTRIES: GiveawayEntry[] = Array.from({ length: 8 }, (_, n) => ({
	createdAt: SAMPLE_DATE,
	id: `sample-entry-${n}`,
	user: sampleUser(n),
}));

function joinLabelFor(
	g: GiveawayDetail,
	signedIn: boolean,
	full: boolean
): string {
	if (!signedIn) {
		return "Sign in to join";
	}
	if (g.isHost) {
		return "Your giveaway";
	}
	if (g.entered) {
		return "Entered";
	}
	return full ? "Full" : "Join";
}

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
									className="arcade-row-in flex items-center justify-between text-sm"
									key={e.id}
								>
									<UserChip user={e.user} />
									<span className="text-muted-foreground text-xs">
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
					<Badge variant={activeNow ? "default" : "secondary"}>
						{activeNow ? "Active" : "Ended"}
					</Badge>
				}
				className="pb-0"
				description={
					<span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
						Giveaway #{g.number} by <UserChip size="sm" user={g.host} />
						<span aria-hidden>·</span> started{" "}
						<RelativeTime date={g.startedAt} />
					</span>
				}
				title={g.title}
			/>
			<GiveawayBody g={g} />
		</>
	);
}

/** The message, the items and the entry side of one giveaway. */
function GiveawayBody({ g }: { g: GiveawayDetail }) {
	const me = useMe();
	const queryClient = useQueryClient();
	const join = useMutation({
		mutationFn: () =>
			api.post<{ drawn: boolean; won: boolean; entryCount: number }>(
				`/api/casino/giveaways/${g.id}/join`
			),
		onError: (error) => toast.error(error.message),
		onSuccess: (res) => {
			if (res.won) {
				toast.success("You won this giveaway!");
			} else {
				toast.success("You have entered this giveaway.");
			}
			queryClient.invalidateQueries({ queryKey: GIVEAWAYS_KEY });
		},
	});
	const activeNow = g.status === "active";
	const full = g.maxEntries > 0 && g.entryCount >= g.maxEntries;
	const joinLabel = joinLabelFor(g, Boolean(me.data), full);
	return (
		<div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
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
								(<CreditsIcon className="mr-1 size-4" />
								<Credits cents={g.pot} />)
							</span>
						</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1.5">
							{g.items.map((item) => (
								<ItemTile
									className="w-full"
									item={item}
									key={item.id}
									size="md"
								/>
							))}
						</div>
					</CardContent>
				</Card>
			</div>
			<div className="space-y-4">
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
								<Button
									className="w-full"
									disabled={
										!me.data || g.isHost || g.entered || full || join.isPending
									}
									onClick={() => join.mutate()}
								>
									{joinLabel}
								</Button>
							</>
						) : (
							<div className="space-y-1">
								<p className="text-muted-foreground">
									Ended {g.endedAt ? formatDateTime(g.endedAt) : ""}
								</p>
								{g.returnedToHost ? (
									<p>
										Nobody entered. The items went back to the host's inventory.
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
				<FairCard g={g} />
				<EntrantsCard entryCount={g.entryCount} giveawayId={g.id} />
			</div>
		</div>
	);
}
