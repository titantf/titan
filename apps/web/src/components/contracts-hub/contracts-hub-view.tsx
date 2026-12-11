"use client";

import { buttonVariants } from "@hype/ui/components/button";
import { BookOpenIcon, ListIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";

import { ContractCard } from "./contract-card";
import { useHubClock } from "./hub-clock";
import { HubFilters } from "./hub-filters";
import { matchesFilter, ms, openCount, sortContracts } from "./hub-model";
import {
	FilterEmpty,
	HubEmpty,
	HubSkeleton,
	QuestSlots,
	RestockTile,
	ZoneHeading,
} from "./hub-states";
import { HubSummary } from "./hub-summary";
import type { ContractsHub, HubActions, HubContract, HubFilter } from "./types";

interface BoardProps {
	actions: HubActions;
	filter: HubFilter;
	hub: ContractsHub;
	nowMs: number;
	onFilterChange: (next: HubFilter) => void;
}

function Cards({
	list,
	hub,
	nowMs,
	actions,
	className,
	tail,
}: Pick<BoardProps, "actions" | "hub" | "nowMs"> & {
	list: HubContract[];
	className: string;
	/** A last tile after the cards (the next restock). */
	tail?: ReactNode;
}) {
	return (
		<ul className={className}>
			{list.map((contract) => (
				<li className="flex [&>article]:w-full" key={contract.id}>
					<ContractCard
						actions={actions}
						contract={contract}
						nowMs={nowMs}
						viewer={hub.viewer}
					/>
				</li>
			))}
			{tail}
		</ul>
	);
}

/**
 * Everything active at once: contracts (jobs, side, class) as a board on
 * the left, the quest slots as a column on the right. On a phone the two
 * stack and the kind chips narrow the page.
 */
function TwoZones({
	hub,
	nowMs,
	actions,
	visible,
}: BoardProps & {
	visible: HubContract[];
}) {
	const contracts = visible.filter((c) => c.kind !== "quest");
	const quests = visible.filter((c) => c.kind === "quest");
	const held = openCount(hub.contracts, "quest", nowMs);
	return (
		<div className="grid gap-x-6 gap-y-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
			<section aria-labelledby="zone-contracts">
				<ZoneHeading
					id="zone-contracts"
					note={`Side contracts today: ${hub.side.today} of ${hub.side.perDay}`}
					title="On the clock"
				/>
				<Cards
					actions={actions}
					className="grid gap-4 md:grid-cols-2"
					hub={hub}
					list={contracts}
					nowMs={nowMs}
					tail={
						<RestockTile
							nowMs={nowMs}
							restockMs={ms(hub.jobs.nextRestockAt) ?? nowMs}
						/>
					}
				/>
			</section>
			<section aria-labelledby="zone-quests">
				<ZoneHeading
					id="zone-quests"
					note={`No time limit. ${held} of ${hub.quests.max} slots`}
					title="Quests"
				/>
				<div className="space-y-4">
					<Cards
						actions={actions}
						className="grid gap-4 md:grid-cols-2 lg:grid-cols-1"
						hub={hub}
						list={quests}
						nowMs={nowMs}
					/>
					<QuestSlots
						free={hub.quests.max - held}
						nextDropMs={ms(hub.quests.nextDropAt)}
						nowMs={nowMs}
					/>
				</div>
			</section>
		</div>
	);
}

function Board(props: BoardProps) {
	const { hub, nowMs, filter, actions, onFilterChange } = props;
	const visible = sortContracts(
		hub.contracts.filter((c) => matchesFilter(c, filter, nowMs)),
		nowMs
	);
	if (hub.contracts.length === 0) {
		return <HubEmpty hub={hub} nowMs={nowMs} />;
	}
	if (filter.kind === "all" && filter.show === "open") {
		return <TwoZones {...props} visible={visible} />;
	}
	const questSlots =
		filter.kind === "quest" && filter.show === "open"
			? hub.quests.max - openCount(hub.contracts, "quest", nowMs)
			: 0;
	if (visible.length === 0 && questSlots === 0) {
		return (
			<FilterEmpty
				filter={filter}
				hub={hub}
				onReset={() => onFilterChange({ kind: "all", show: "open" })}
			/>
		);
	}
	return (
		<div className="space-y-4">
			<Cards
				actions={actions}
				className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
				hub={hub}
				list={visible}
				nowMs={nowMs}
			/>
			<QuestSlots
				free={questSlots}
				nextDropMs={ms(hub.quests.nextDropAt)}
				nowMs={nowMs}
			/>
		</div>
	);
}

/**
 * The contracts hub: jobs, side contracts, class contracts and quests on
 * one page. It only draws what it is given; a container fetches the hub,
 * keeps the filter (in the URL) and wires the actions.
 */
export function ContractsHubView({
	hub,
	filter,
	onFilterChange,
	actions,
	loading = false,
}: {
	hub: ContractsHub;
	filter: HubFilter;
	onFilterChange: (next: HubFilter) => void;
	actions: HubActions;
	loading?: boolean;
}) {
	const nowMs = useHubClock(ms(hub.now) ?? 0);
	let body: ReactNode;
	if (loading) {
		body = <HubSkeleton />;
	} else if (hub.viewer) {
		body = (
			<div className="flex flex-col gap-5">
				<HubSummary actions={actions} hub={hub} nowMs={nowMs} />
				{hub.contracts.length > 0 ? (
					<HubFilters
						filter={filter}
						hub={hub}
						nowMs={nowMs}
						onChange={onFilterChange}
					/>
				) : null}
				<Board
					actions={actions}
					filter={filter}
					hub={hub}
					nowMs={nowMs}
					onFilterChange={onFilterChange}
				/>
			</div>
		);
	} else {
		body = (
			<div className="space-y-8">
				<SignInRequired
					callbackURL="/contracts"
					description="Your jobs, side contracts and quests are tracked while you play. Sign in to see your progress and claim rewards here."
					title="Sign in to see your contracts"
				/>
				{hub.contracts.length > 0 ? (
					<section aria-labelledby="zone-board">
						<ZoneHeading
							id="zone-board"
							note="Anyone can take these on a Titan server"
							title="On the job board today"
						/>
						<Cards
							actions={actions}
							className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
							hub={hub}
							list={sortContracts(hub.contracts, nowMs)}
							nowMs={nowMs}
						/>
					</section>
				) : null}
			</div>
		);
	}

	return (
		<PageContainer>
			<PageHeader
				actions={
					<>
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href="/quests"
						>
							<ListIcon /> Quest pool
						</Link>
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href="/challenges/law-modules"
						>
							<BookOpenIcon /> LAW modules
						</Link>
					</>
				}
				description="Jobs, side contracts, class contracts and quests in one place. Everything you hold is tracked while you play; pin the ones you want first."
				title="Contracts"
			/>
			{body}
		</PageContainer>
	);
}
