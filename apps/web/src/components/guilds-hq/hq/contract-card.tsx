"use client";

import { medalFor, nextMedal } from "@hype/contracts/guilds-rules";
import { formatLeft } from "@hype/contracts/guilds-week";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	FlagIcon,
	HeartPulseIcon,
	type LucideIcon,
	PinIcon,
	RepeatIcon,
	RocketIcon,
	SwordsIcon,
	TrainTrackIcon,
	UsersIcon,
} from "lucide-react";
import { Num } from "@/components/core/num";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerFace } from "../parts";
import type { ContractMetric, GuildContract } from "../types";
import { amount, contractSentence, MEDAL_NAMES } from "../words";
import { MedalBar } from "./medal-bar";
import { RewardChips } from "./reward-chips";
import { ShareBar } from "./share-bar";

export const METRIC_ICONS: Record<ContractMetric, LucideIcon> = {
	damage: SwordsIcon,
	dodgeball: RocketIcon,
	healing: HeartPulseIcon,
	"hours-together": UsersIcon,
	payload: TrainTrackIcon,
	"rounds-played": RepeatIcon,
	"rounds-won": FlagIcon,
};

function Contributors({
	contract,
	members,
}: {
	contract: GuildContract;
	members: number;
}) {
	if (contract.top.length === 0) {
		return (
			<p className="text-muted-foreground text-xs">
				Nobody has added yet
				{contract.pickedBy ? ` · ${contract.pickedBy.name}'s pick` : ""}
			</p>
		);
	}
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
			<ol
				aria-label="Top contributors"
				className="flex min-w-0 flex-wrap gap-x-3 gap-y-1"
			>
				{contract.top.map(({ amount: added, player }) => (
					<li className="flex items-center gap-1.5" key={player.userId}>
						<PlayerFace className="size-5" player={player} />
						<span className="font-medium">{player.name}</span>
						<PlayerLevel marks={false} steamId={player.steamId} />
						<span className="text-muted-foreground tabular-nums">
							{amount(added)}
						</span>
					</li>
				))}
			</ol>
			<span className="text-muted-foreground tabular-nums">
				{contract.contributors} of {members} added
				{contract.pickedBy ? ` · ${contract.pickedBy.name}'s pick` : ""}
			</span>
		</div>
	);
}

/** Officers get the pin button; members see the "Focus" mark on the pinned one. */
function PinMark({
	canPin,
	contract,
	onPin,
}: {
	canPin: boolean;
	contract: GuildContract;
	/** Absent: nothing can pin, the button is not drawn. */
	onPin?: (contractId: string, pinned: boolean) => void;
}) {
	if (canPin && onPin) {
		return (
			<Button
				aria-label={`${contract.pinned ? "Unpin" : "Pin"} ${contract.title}`}
				aria-pressed={contract.pinned}
				className={cn(
					contract.pinned
						? "bg-tint-strong text-foreground"
						: "text-muted-foreground"
				)}
				onClick={() => onPin(contract.id, !contract.pinned)}
				size="icon-sm"
				title={
					contract.pinned
						? "Pinned: shown first to every member"
						: "Pin: show it first to every member"
				}
				variant="ghost"
			>
				<PinIcon className={cn(contract.pinned && "fill-current")} />
			</Button>
		);
	}
	return contract.pinned ? (
		<span className="inline-flex h-6 items-center gap-1 rounded-md bg-tint-strong px-1.5 font-semibold text-xs">
			<PinIcon aria-hidden="true" className="size-3 fill-current" />
			Focus
		</span>
	) : null;
}

/**
 * One guild contract: the shared bar with its three medals, who carried
 * it, the viewer's own share, and what the next medal pays. `wide` lays the
 * season campaign out across the page.
 */
export function ContractCard({
	canPin,
	contract,
	members,
	nowMs,
	onPin,
	wide = false,
}: {
	canPin: boolean;
	contract: GuildContract;
	/** Members of the guild, for "11 of 23 added". */
	members: number;
	nowMs: number;
	/** Absent: pinning is not wired, members and officers see the mark only. */
	onPin?: (contractId: string, pinned: boolean) => void;
	wide?: boolean;
}) {
	const Icon = METRIC_ICONS[contract.metric];
	const reached = medalFor(contract.progress, contract.goal);
	const next = nextMedal(contract.progress, contract.goal);
	const season = contract.slot === "season";
	const left = new Date(contract.endsAt).getTime() - nowMs;
	const pays = next?.medal ?? "gold";
	return (
		<article
			aria-label={contract.title}
			className={cn(
				"relative flex flex-col gap-3.5 rounded-2xl bg-card p-4",
				wide &&
					"lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-x-8",
				reached === "gold" && "ring-2 ring-[#f2c14e]/70"
			)}
		>
			<div className="flex flex-col gap-3.5">
				<div className="flex items-start gap-3">
					<span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-tint-strong">
						<Icon aria-hidden="true" className="size-5" />
					</span>
					<div className="min-w-0 flex-1">
						<h3 className="font-display font-extrabold text-xl uppercase leading-none">
							{contract.title}
						</h3>
						<p className="mt-1 text-muted-foreground text-sm">
							{contractSentence(contract)}
						</p>
					</div>
					<PinMark
						canPin={canPin && !season}
						contract={contract}
						onPin={onPin}
					/>
				</div>
				{season ? (
					<p className="text-muted-foreground text-xs">
						Runs all season · {formatLeft(left)} left
					</p>
				) : null}
				{wide ? (
					<RewardChips
						className="max-lg:hidden"
						label={`${MEDAL_NAMES[pays]} pays`}
						reward={contract.rewards[pays]}
					/>
				) : null}
			</div>

			<div className="flex min-w-0 flex-col gap-3.5">
				<div>
					<MedalBar
						goal={contract.goal}
						progress={contract.progress}
						unit={contract.unit}
					/>
					<div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
						<p className="text-sm">
							<span className="font-display font-extrabold text-2xl tabular-nums leading-none">
								<Num value={contract.progress} />
							</span>{" "}
							<span className="text-muted-foreground">
								/ <Num value={contract.goal} /> {contract.unit}
							</span>
						</p>
						<p className="font-medium text-sm">
							{next
								? `${MEDAL_NAMES[next.medal]} in ${amount(next.missing)}`
								: "All three medals earned"}
						</p>
					</div>
				</div>
				{contract.mine ? (
					<ShareBar
						cap={contract.cap}
						counted={contract.mine.counted}
						minimum={contract.minimum}
						unit={contract.unit}
					/>
				) : null}
				<Contributors contract={contract} members={members} />
				<div
					className={cn(
						"mt-auto flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t pt-3",
						wide && "lg:hidden"
					)}
				>
					<span className="text-muted-foreground text-xs">
						{next ? `${MEDAL_NAMES[next.medal]} pays` : "Gold paid"}
					</span>
					<RewardChips
						label={`${MEDAL_NAMES[pays]} pays`}
						reward={contract.rewards[pays]}
					/>
				</div>
			</div>
		</article>
	);
}
