"use client";

import type { CollectorKind } from "@hype/contracts/collector-levels";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Progress } from "@hype/ui/components/progress";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import { useMemo } from "react";

import { MedalArt3D } from "@/components/inventory/medals/medal-model";
import { usePlayerLevelsRead } from "@/components/progression/player-levels";
import { useMe } from "@/hooks/use-me";
import { formatNumberFull } from "@/lib/format";

import {
	COLLECTOR_KINDS,
	type CollectorPlace,
	type CollectorTier,
	type CollectorTrack,
	collectorPlace,
	collectorTrack,
} from "./collector-window-model";

// The collector window (#1212): every item or card collector rank and the
// Completionist for one player, earned ones in colour with a tick, the rest
// greyed with what they need, and the player's progress to the next one. Laid
// out like the badge window (#773) with the same 3D badges (#450); the shared
// dialog is a half-screen drawer on a phone that scrolls inside. A chunk of
// its own, mounted at the first open (collector-window-host.tsx).

const fmt = formatNumberFull;

/** The levels read: loading, failed, or answered. */
type ReadState = "pending" | "failed" | "ready";

const WORDS: Record<
	CollectorKind,
	{
		one: string;
		set: string;
		sets: string;
		tab: string;
		thing: string;
		what: string;
	}
> = {
	cards: {
		one: "card",
		set: "series",
		sets: "series",
		tab: "Card collector",
		thing: "cards",
		what: "card collector",
	},
	items: {
		one: "item",
		set: "section",
		sets: "sections",
		tab: "Item collector",
		thing: "items",
		what: "item collector",
	},
};

const levelWord = (n: number) => (n === 1 ? "level" : "levels");

/** "Levels 5 to 9", "Level 25 and up". */
function tierRange(tier: CollectorTier): string {
	if (tier.from === null) {
		return "";
	}
	return tier.to === null
		? `Level ${fmt(tier.from)} and up`
		: `Levels ${fmt(tier.from)} to ${fmt(tier.to)}`;
}

/** No level on this track: nothing collected, or (cards) a private inventory. */
function NoStanding({
	kind,
	self,
	who,
}: {
	kind: CollectorKind;
	self: boolean;
	who: string;
}) {
	const w = WORDS[kind];
	let hint = `Every unique ${w.one} is a point and every finished ${w.set} adds a bonus.`;
	if (kind === "cards" && !self) {
		hint = "No trading cards yet, or their inventory is private.";
	}
	return (
		<div className="rounded-2xl bg-muted px-3 py-2.5 text-sm">
			<p className="font-bold">
				{who}: no {w.what} level yet.
			</p>
			<p className="text-muted-foreground text-xs">{hint}</p>
		</div>
	);
}

/** The counts behind the level: unique things and finished sets. */
function countsWords(kind: CollectorKind, place: CollectorPlace): string {
	const w = WORDS[kind];
	const parts: string[] = [];
	if (place.unique !== null) {
		parts.push(
			`${fmt(place.unique)} unique ${place.unique === 1 ? w.one : w.thing}`
		);
	}
	if (place.setsDone !== null && place.sets !== null) {
		parts.push(
			`${fmt(place.setsDone)} of ${fmt(place.sets)} ${w.sets} finished`
		);
	}
	return parts.join(", ");
}

/** The player's rank, what it is and how far the next one is. */
function Standing({
	kind,
	standing,
	track,
	who,
}: {
	kind: CollectorKind;
	standing: NonNullable<PlayerLevelsResponse["items"]>;
	track: CollectorTrack;
	who: string;
}) {
	const place = collectorPlace(standing);
	const current = place.complete
		? track.completionist
		: track.ranks[place.rank];
	const rankName = track.ranks[place.rank]?.name ?? "";
	const next =
		place.nextRank === null ? null : (track.ranks[place.nextRank] ?? null);
	const counts = countsWords(kind, place);
	const { progress } = place;
	return (
		<div className="flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5">
			{current ? (
				<MedalArt3D
					art={
						// The holder's badge carries their own level, not the rank's first.
						current.medal.art.kind === "collector"
							? { ...current.medal.art, value: place.level }
							: current.medal.art
					}
					interactive
					size={64}
				/>
			) : null}
			<div className="min-w-0 flex-1 space-y-1 text-sm">
				<p className="font-bold">
					{who}: {rankName}
					{place.complete ? ", Completionist" : ""}, {WORDS[kind].what} level{" "}
					{fmt(place.level)}
				</p>
				<p className="text-muted-foreground text-xs">
					{next
						? `${fmt(place.levelsToRank)} ${levelWord(place.levelsToRank)} to ${next.name}.`
						: `${rankName} is the top rank. Levels keep going from here.`}
					{counts ? ` ${counts}.` : ""}
				</p>
				{progress ? (
					<div className="space-y-1">
						<Progress
							aria-label={`Points to ${WORDS[kind].what} level ${fmt(progress.target)}`}
							value={
								progress.need > 0
									? Math.min(100, (progress.into / progress.need) * 100)
									: 0
							}
						/>
						<p className="text-[11px] text-muted-foreground tabular-nums">
							{fmt(progress.into)} of {fmt(progress.need)} points to level{" "}
							{fmt(progress.target)}
							{next ? ` (${next.name})` : ""}
						</p>
					</div>
				) : null}
			</div>
		</div>
	);
}

/** Earned: a tick in the corner. */
function EarnedTick() {
	return (
		<span
			className="absolute top-1.5 right-1.5 grid size-4 place-items-center rounded-full bg-success text-background"
			title="Earned"
		>
			<CheckIcon aria-hidden className="size-3" strokeWidth={3} />
			<span className="sr-only">Earned</span>
		</span>
	);
}

/** One rank: its badge, name and levels; the holder's or the next one marked. */
function RankTile({
	here,
	next,
	tier,
	toGo,
	who,
}: {
	here: boolean;
	next: boolean;
	tier: CollectorTier;
	/** Levels to this rank, when it is the next one. */
	toGo: number;
	who: string;
}) {
	const { earned } = tier.medal;
	let mark: string | null = null;
	if (here) {
		mark = who === "You" ? "You are here" : `${who} is here`;
	} else if (next) {
		mark = `${fmt(toGo)} ${levelWord(toGo)} to go`;
	} else if (!earned && tier.from !== null) {
		mark = `Needs level ${fmt(tier.from)}`;
	}
	return (
		<li
			aria-current={here ? "true" : undefined}
			className={cn(
				"relative flex min-w-0 flex-col items-center rounded-2xl px-2 pt-3 pb-2.5 text-center",
				here ? "bg-muted ring-2 ring-ring" : "bg-muted/40",
				next && "ring-1 ring-border"
			)}
			data-earned={earned ? "" : undefined}
			data-medal={tier.medal.id}
			title={earned ? (tier.medal.detail ?? undefined) : tier.medal.how}
		>
			{earned ? <EarnedTick /> : null}
			<MedalArt3D
				art={tier.medal.art}
				calm
				className={cn(!earned && "opacity-35 grayscale")}
				size={48}
			/>
			<p
				className={cn(
					"mt-1.5 max-w-full truncate font-bold text-xs",
					!earned && "text-muted-foreground"
				)}
			>
				{tier.name}
			</p>
			<p className="text-[11px] text-muted-foreground tabular-nums leading-tight">
				{tierRange(tier)}
			</p>
			{mark ? (
				<p
					className={cn(
						"mt-1.5 max-w-full font-semibold text-[11px] tabular-nums",
						here
							? "streak-chip wrap-anywhere line-clamp-2 rounded-xl px-2 font-bold leading-tight"
							: "truncate text-foreground"
					)}
				>
					{mark}
				</p>
			) : null}
		</li>
	);
}

/** The Completionist: every set finished, worn at the player's rank. */
function CompletionistRow({
	kind,
	place,
	tier,
}: {
	kind: CollectorKind;
	place: CollectorPlace | null;
	tier: CollectorTier;
}) {
	const { earned } = tier.medal;
	const w = WORDS[kind];
	let status = tier.medal.how;
	if (earned) {
		status = tier.medal.detail ?? `Every ${w.set} finished.`;
	} else if (place?.sets && place.setsDone !== null) {
		const left = place.sets - place.setsDone;
		status = `${tier.medal.how} ${fmt(left)} more ${left === 1 ? w.set : w.sets} to finish.`;
	}
	return (
		<div
			className={cn(
				"relative flex items-center gap-3 rounded-2xl px-3 py-2.5",
				earned ? "bg-muted" : "bg-muted/40"
			)}
			data-earned={earned ? "" : undefined}
			data-medal={tier.medal.id}
		>
			{earned ? <EarnedTick /> : null}
			<MedalArt3D
				art={tier.medal.art}
				calm
				className={cn("shrink-0", !earned && "opacity-35 grayscale")}
				size={48}
			/>
			<div className="min-w-0 text-sm">
				<p className={cn("font-bold", !earned && "text-muted-foreground")}>
					{tier.name}
				</p>
				<p className="text-muted-foreground text-xs">{status}</p>
			</div>
		</div>
	);
}

/** The window's body for one track. */
function TrackBody({
	kind,
	levels,
	state,
	self,
	who,
}: {
	kind: CollectorKind;
	levels: PlayerLevelsResponse | null;
	state: ReadState;
	self: boolean;
	who: string;
}) {
	const track = useMemo(() => collectorTrack(kind, levels), [kind, levels]);
	const standing = levels?.[kind] ?? null;
	const place = standing ? collectorPlace(standing) : null;
	let top = <NoStanding kind={kind} self={self} who={who} />;
	if (state === "pending") {
		top = <Skeleton className="h-20 rounded-2xl" />;
	} else if (state === "failed") {
		top = (
			<p className="rounded-2xl bg-muted px-3 py-2.5 text-muted-foreground text-sm">
				Could not load {self ? "your" : `${who}'s`} collector level. The ranks
				below show what each one needs.
			</p>
		);
	} else if (standing) {
		top = <Standing kind={kind} standing={standing} track={track} who={who} />;
	}
	return (
		<div className="space-y-4" data-collector-track={kind}>
			{top}
			<section>
				<h3 className="mb-2 font-semibold text-muted-foreground text-xs">
					Ranks
				</h3>
				<ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
					{track.ranks.map((tier) => (
						<RankTile
							here={place?.rank === tier.rank}
							key={tier.medal.id}
							next={place?.nextRank === tier.rank}
							tier={tier}
							toGo={place?.levelsToRank ?? 0}
							who={who}
						/>
					))}
				</ul>
			</section>
			{track.completionist ? (
				<section>
					<h3 className="mb-2 font-semibold text-muted-foreground text-xs">
						Completionist
					</h3>
					<CompletionistRow
						kind={kind}
						place={place}
						tier={track.completionist}
					/>
				</section>
			) : null}
		</div>
	);
}

const readState = (pending: boolean, failed: boolean): ReadState => {
	if (failed) {
		return "failed";
	}
	return pending ? "pending" : "ready";
};

export function CollectorWindow({
	kind,
	name,
	onKind,
	onOpenChange,
	open,
	steamId,
}: {
	kind: CollectorKind;
	name: string;
	onKind: (kind: CollectorKind) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	steamId: string;
}) {
	const read = usePlayerLevelsRead(steamId);
	const self = useMe().data?.user.steamId === steamId;
	const levels = read.data ?? null;
	const note = useMemo(() => collectorTrack(kind, null).note, [kind]);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Collector badges</DialogTitle>
					<DialogDescription>{note}</DialogDescription>
					<Tabs
						onValueChange={(value) => onKind(value as CollectorKind)}
						value={kind}
					>
						<TabsList className="w-full sm:w-fit">
							{COLLECTOR_KINDS.map((k) => (
								<TabsTrigger key={k} value={k}>
									{WORDS[k].tab}
								</TabsTrigger>
							))}
						</TabsList>
					</Tabs>
				</DialogHeader>
				<TrackBody
					key={kind}
					kind={kind}
					levels={levels}
					self={self}
					state={readState(read.isPending, read.isError)}
					who={self ? "You" : name}
				/>
			</DialogContent>
		</Dialog>
	);
}
