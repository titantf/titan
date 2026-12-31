"use client";

// The live half of the Guild tab (#1655): guild contracts are on this tab and
// on no other, so the player takes, tracks, claims and drops them here, with
// the same buttons and clock as on the board.
import type { ContractsHub } from "@hype/contracts/contracts-hub";
import type { GuildContractWeek } from "@hype/contracts/guild-contracts";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PinIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { GuildContractsLive } from "@/components/guilds-hq/live/guild-contracts-live";
import { api } from "@/lib/api-client";
import { CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { CompletedContracts } from "./completed-contracts";
import { MainAction } from "./contract-card";
import { ContractCards } from "./contract-cards";
import { placesFull } from "./contract-places";
import { finishedGuildRuns, guildPickOf, isHeld } from "./hub-board";
import { useHubClock } from "./hub-clock";
import { displayState, ms } from "./hub-model";
import { guildContracts } from "./hub-tabs";
import { kindVars } from "./kind-meta";
import { RewardRow } from "./reward-row";
import { TimeStrip } from "./time-strip";
import type { HubActions, HubContract } from "./types";
import { HUB, useHubActions } from "./use-hub-actions";

/** Tracked shows it on the in-game side panel; the card's pin is the guild's. */
function TrackButton({
	contract,
	onPin,
}: {
	contract: HubContract;
	onPin: HubActions["onPin"];
}) {
	return (
		<Button
			aria-label={`${contract.pinned ? "Untrack" : "Track"} ${contract.name}`}
			aria-pressed={contract.pinned}
			onClick={() => onPin(contract.id, !contract.pinned)}
			title={
				contract.pinned
					? "Tracked: it is on your in-game side panel"
					: "Track: show it on your in-game side panel"
			}
			variant="ghost"
		>
			<PinIcon
				aria-hidden="true"
				className={cn(contract.pinned && "fill-current")}
			/>
			{contract.pinned ? "Tracked" : "Track"}
		</Button>
	);
}

/** What the player can do with one pick, what it pays and its clock. */
export function PickAction({
	actions,
	contractId,
	hub,
	nowMs,
}: {
	actions: HubActions;
	contractId: string;
	hub: ContractsHub;
	nowMs: number;
}) {
	const contract = guildPickOf(hub, contractId, nowMs);
	if (!contract) {
		return null;
	}
	const state = displayState(contract, nowMs);
	return (
		<div className="space-y-3" style={kindVars(contract.kind)}>
			<RewardRow rewards={contract.rewards} />
			<div className="flex items-start gap-2">
				<div className="min-w-0 flex-1">
					<MainAction
						actions={actions}
						contract={contract}
						full={placesFull(hub)}
						nowMs={nowMs}
						pending={actions.pending.includes(contract.id)}
						state={state}
						title={contract.name}
						viewer={hub.viewer}
					/>
				</div>
				{isHeld(contract, nowMs) ? (
					<TrackButton contract={contract} onPin={actions.onPin} />
				) : null}
			</div>
			<TimeStrip contract={contract} nowMs={nowMs} state={state} />
		</div>
	);
}

/** Changes when a guild contract is taken, moves on, is claimed or dropped. */
const marks = (hub: ContractsHub): string =>
	guildContracts(hub)
		.map((c) => `${c.id} ${c.status} ${c.lastProgressAt ?? ""}`)
		.join("\n");

/**
 * This week's picks with the player's buttons on each, then what is finished;
 * what the player holds is over the tabs. Without `week` (the player is in no
 * guild now) only the finished ones. The points come with the page, so it is read again
 * when a guild contract changes.
 */
export function GuildPicks({
	initial,
	members = 0,
	nowMs: startMs,
	tag = "",
	week,
}: {
	initial: ContractsHub;
	members?: number;
	nowMs: number;
	tag?: string;
	week?: GuildContractWeek;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const { data: hub } = useQuery({
		initialData: initial,
		queryFn: () => api.get<ContractsHub>(HUB),
		queryKey: CONTRACTS_HUB_KEY,
		refetchInterval: livePoll(60_000),
		refetchOnWindowFocus: true,
	});
	const actions = useHubActions(hub);
	const nowMs = useHubClock(ms(hub.now) ?? startMs);
	const live = marks(hub);
	const shown = marks(initial);
	// The page's own read wins over an older one, such as from the Market or
	// before an officer's new pick, so that pick has its button at once.
	useEffect(() => {
		queryClient.setQueryData<ContractsHub>(CONTRACTS_HUB_KEY, (old) =>
			old && Date.parse(old.now) >= Date.parse(initial.now) ? old : initial
		);
	}, [initial, queryClient]);
	useEffect(() => {
		if (live !== shown) {
			router.refresh();
		}
	}, [live, router, shown]);
	const completed = finishedGuildRuns(hub, nowMs);
	const cards = (list: HubContract[], label: string) => (
		<ContractCards
			actions={actions}
			className="md:grid-cols-2 lg:grid-cols-3"
			full={null}
			label={label}
			layout="grid"
			list={list}
			nowMs={nowMs}
			viewer={hub.viewer}
		/>
	);
	return (
		<>
			{week ? (
				<GuildContractsLive
					actionOf={(contractId) => (
						<PickAction
							actions={actions}
							contractId={contractId}
							hub={hub}
							nowMs={nowMs}
						/>
					)}
					members={members}
					nowMs={startMs}
					tag={tag}
					week={week}
				/>
			) : null}
			<CompletedContracts list={completed} nowMs={nowMs}>
				{(list, part) => cards(list, `${part} guild contracts`)}
			</CompletedContracts>
		</>
	);
}
