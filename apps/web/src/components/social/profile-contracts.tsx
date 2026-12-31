"use client";

// The Contracts tab of a profile (#3638): the season, what the player works on
// now, their campaigns, today's team contracts and what they finished, in the
// contracts hub's own cards. Read only; on your own profile the name of a card
// opens the contract with all its buttons, as "Your contracts" in the hub does.
import type { ProfileContracts as Contracts } from "@hype/contracts/profile-contracts";
import type { PlayerSeasonsResponse } from "@hype/contracts/progression";
import { Dialog, DialogContent, DialogTitle } from "@hype/ui/components/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LockIcon } from "lucide-react";
import { useState } from "react";

import { CompletedContracts } from "@/components/contracts-hub/completed-contracts";
import {
	ContractCard,
	contractTitle,
} from "@/components/contracts-hub/contract-card";
import { ContractCards } from "@/components/contracts-hub/contract-cards";
import { FirstContracts } from "@/components/contracts-hub/first-contracts";
import { GroupContracts } from "@/components/contracts-hub/group-contracts";
import { useHubClock } from "@/components/contracts-hub/hub-clock";
import { ms } from "@/components/contracts-hub/hub-model";
import { ZoneHeading } from "@/components/contracts-hub/hub-states";
import type {
	ContractsHub,
	HubActions,
	HubContract,
} from "@/components/contracts-hub/types";
import { useContractsHub } from "@/components/contracts-hub/use-contracts-hub";
import { useHubActions } from "@/components/contracts-hub/use-hub-actions";
import { SeasonProfileCard } from "@/components/progression/season-profile-card";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";

import { HiddenTab } from "./hidden-tab";
import { contractParts } from "./profile-contract-parts";

const SEASON_STALE_MS = 5 * 60_000;
/** Campaigns shown before "Show all": each card lists its steps. */
const CAMPAIGNS_SHOWN = 4;
const CARD_KEYS = ["a", "b", "c", "d"];

/** A profile only shows the cards: nothing on them asks for anything. */
const nothing = () => undefined;
const LOOK_ONLY: HubActions = {
	onClaim: nothing,
	onDrop: nothing,
	onPin: nothing,
	onReport: nothing,
	onTake: () => Promise.resolve(null),
	pending: [],
};

/** An answer that says no (private, unknown player) stays a no. */
const isRefusal = (error: unknown): error is ApiError =>
	error instanceof ApiError && error.status < 500;

function ContractsSkeleton() {
	return (
		<div aria-busy="true" className="grid grid-cols-1 gap-4 md:grid-cols-2">
			<span className="sr-only">Loading the contracts</span>
			{CARD_KEYS.map((key) => (
				<Skeleton className="h-64 w-full rounded-2xl" key={key} />
			))}
		</div>
	);
}

/** The contract as it is in the hub now, with what its owner can do. */
function LiveContract({
	contract,
	hub,
	nowMs,
}: {
	contract: HubContract;
	hub: ContractsHub;
	nowMs: number;
}) {
	const actions = useHubActions(hub);
	return (
		<ContractCard
			actions={actions}
			contract={contract}
			nowMs={nowMs}
			viewer={hub.viewer}
		/>
	);
}

/** What the window of your own contract shows. */
function OwnContract({
	contract,
	nowMs,
}: {
	contract: HubContract;
	nowMs: number;
}) {
	const { data: hub } = useContractsHub();
	const live = hub?.contracts.find(({ id }) => id === contract.id);
	return hub && live ? (
		<LiveContract contract={live} hub={hub} nowMs={nowMs} />
	) : (
		<ContractCard
			actions={LOOK_ONLY}
			contract={contract}
			nowMs={nowMs}
			publicView
			viewer={null}
		/>
	);
}

function ContractsView({
	data,
	name,
	own,
	seasons,
	steamId,
}: {
	data: Contracts;
	name: string;
	own: boolean;
	seasons: PlayerSeasonsResponse | null;
	steamId: string;
}) {
	const queryClient = useQueryClient();
	const nowMs = useHubClock(ms(data.now) ?? 0);
	const [shown, setShown] = useState<HubContract | null>(null);
	const [open, setOpen] = useState(false);
	const { active, campaigns, finished } = contractParts(data.contracts, nowMs);
	const cards = (label: string, list: readonly HubContract[]) => (
		<ContractCards
			actions={LOOK_ONLY}
			className="md:grid-cols-2"
			full={null}
			label={label}
			layout="grid"
			list={list}
			nowMs={nowMs}
			onOpen={
				own
					? (contract) => {
							setShown(contract);
							setOpen(true);
						}
					: undefined
			}
			publicView
			viewer={null}
		/>
	);
	const change = (next: boolean) => {
		setOpen(next);
		if (!next) {
			// It may have been claimed or dropped in there.
			queryClient.invalidateQueries({
				queryKey: ["social", "profile-contracts", steamId],
			});
		}
	};
	return (
		<div className="space-y-8">
			{data.hidden ? (
				<p className="flex items-center gap-2 text-muted-foreground text-sm">
					<LockIcon aria-hidden="true" className="size-4 shrink-0" />
					{own
						? "Only you and moderators see this tab. You can change that in Settings > Privacy."
						: `${name}'s contracts are private. You see them as a moderator.`}
				</p>
			) : null}
			{seasons ? <SeasonProfileCard data={seasons} /> : null}
			{active.length > 0 ? (
				<section aria-labelledby="zone-active">
					<ZoneHeading id="zone-active" title="Active" />
					{cards("Active contracts", active)}
				</section>
			) : null}
			{campaigns.length > 0 ? (
				<section aria-labelledby="zone-campaigns">
					<ZoneHeading id="zone-campaigns" title="Campaigns" />
					<FirstContracts first={CAMPAIGNS_SHOWN} list={campaigns}>
						{(list) => cards("Campaigns", list)}
					</FirstContracts>
				</section>
			) : null}
			<GroupContracts groups={data.groups} nowMs={nowMs} publicView />
			<CompletedContracts list={finished} nowMs={nowMs}>
				{(list, part) => cards(`${part} contracts`, list)}
			</CompletedContracts>
			{data.contracts.length + data.groups.length === 0 ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No contracts yet</EmptyTitle>
						<EmptyDescription>
							{own
								? "Your first daily contract drops once you play on a Titan server."
								: `What ${name} works on and finishes shows up here.`}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : null}
			<Dialog onOpenChange={change} open={open}>
				{/* The close button stands above the card, not on it. */}
				<DialogContent className="pt-12 sm:max-w-md">
					<DialogTitle className="sr-only">
						{shown ? contractTitle(shown) : "Contract"}
					</DialogTitle>
					{shown ? <OwnContract contract={shown} nowMs={nowMs} /> : null}
				</DialogContent>
			</Dialog>
		</div>
	);
}

export function ProfileContracts({
	name,
	steamId,
}: {
	name: string;
	steamId: string;
}) {
	const me = useMe();
	const contracts = useQuery({
		queryFn: () =>
			api.get<Contracts>(`/api/social/profiles/${steamId}/contracts`),
		queryKey: ["social", "profile-contracts", steamId],
		retry: (count, failure) => !isRefusal(failure) && count < 2,
	});
	// The same read as the medals of this profile: asked for once.
	const seasons = useQuery({
		enabled: contracts.isSuccess,
		queryFn: () =>
			api.get<PlayerSeasonsResponse>(
				`/api/progression/seasons/players/${steamId}`
			),
		queryKey: ["progression", "seasons", "players", steamId],
		retry: false,
		staleTime: SEASON_STALE_MS,
	});
	const { data, error } = contracts;
	if (isRefusal(error)) {
		return <HiddenTab message={error.message} />;
	}
	if (error && !data) {
		return (
			<QueryError
				error={error}
				onRetry={() => contracts.refetch()}
				title="Couldn't load these contracts"
			/>
		);
	}
	if (!data) {
		return <ContractsSkeleton />;
	}
	return (
		<ContractsView
			data={data}
			name={name}
			own={me.data?.profile?.steamId === steamId}
			seasons={seasons.data ?? null}
			steamId={steamId}
		/>
	);
}
