"use client";

// The festive marker on a contract card and the player's progress line over
// the hub (#482). Both show only while a contract's season runs (./festive.ts);
// the progress is the entry of GET /api/flair/mine the Loadout's hat tile
// reads, so the hub never counts on its own.
import { plainText } from "@hype/contracts/colour-codes";
import type { FlairMine } from "@hype/contracts/flair";
import type { FlairItem } from "@hype/contracts/flair-catalog";
import { Badge } from "@hype/ui/components/badge";
import { useQuery } from "@tanstack/react-query";
import { SnowflakeIcon } from "lucide-react";
import Link from "next/link";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { FLAIR_QUERY_KEY } from "@/components/flair/use-my-flair";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

import {
	festiveProgress,
	festiveReward,
	hubFestiveReward,
	SEASON_REWARD_HREF,
} from "./festive";
import type { HubContract } from "./types";

/** "Festive" on a card whose contract counts toward the running season's reward. */
export function FestiveMark({
	contract,
	nowMs,
}: {
	contract: Pick<HubContract, "season">;
	nowMs: number;
}) {
	const reward = festiveReward(contract, nowMs);
	if (!reward) {
		return null;
	}
	return (
		<Badge data-festive="" variant="outline">
			<SnowflakeIcon aria-hidden="true" data-icon="inline-start" />
			Festive
			<span className="sr-only">
				{`, counts toward ${plainText(reward.name)}`}
			</span>
		</Badge>
	);
}

/**
 * One line of progress for a given GET /api/flair/mine answer, beside a
 * picture of the reward. `steamId` is the viewer's, so "Show other players'
 * flair" never hides the picture.
 */
export function FestiveProgressView({
	mine,
	reward,
	steamId,
}: {
	mine: Pick<FlairMine, "owned" | "seasonProgress"> | undefined;
	reward: FlairItem;
	steamId?: string;
}) {
	const count = festiveProgress(reward, mine);
	if (!count) {
		return null;
	}
	return (
		<div
			className="flex items-center gap-3 text-sm"
			data-festive-progress={count.earned ? "earned" : "open"}
		>
			<span
				aria-hidden="true"
				className="grid h-12 w-10 shrink-0 place-items-end justify-center pb-1"
			>
				<PlayerAvatar flair={{ [reward.kind]: reward.id }} steamId={steamId}>
					<span className="block size-8 rounded-full bg-muted" />
				</PlayerAvatar>
			</span>
			<Link
				className="min-w-0 font-medium underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
				href={SEASON_REWARD_HREF}
			>
				{count.text}
			</Link>
		</div>
	);
}

/**
 * The signed-in player's progress toward the season reward while a festive
 * contract is on the hub. Nothing outside the season or with no festive
 * contract; the Flair read waits until there is one.
 */
export function FestiveProgress({
	contracts,
	nowMs,
}: {
	contracts: readonly Pick<HubContract, "season">[];
	nowMs: number;
}) {
	const reward = hubFestiveReward(contracts, nowMs);
	const { data: me } = useMe();
	const { data } = useQuery({
		enabled: reward !== null,
		queryFn: () => api.get<FlairMine>("/api/flair/mine"),
		queryKey: FLAIR_QUERY_KEY,
	});
	if (!reward) {
		return null;
	}
	return (
		<FestiveProgressView
			mine={data}
			reward={reward}
			steamId={me?.profile?.steamId}
		/>
	);
}
