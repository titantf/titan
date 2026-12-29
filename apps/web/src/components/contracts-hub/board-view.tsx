"use client";

import { formatSpan } from "@hype/contracts/contract-time";
import {
	activeFilterCount,
	DEFAULT_VIEW,
} from "@hype/contracts/contracts-hub-view";
import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";
import { type ReactNode, useMemo } from "react";

import { OpenSection } from "@/components/core/open-section";
import { newFirst } from "@/hooks/use-news";

import { BoardBanner } from "./board-banner";
import { BoardTabs } from "./board-tabs";
import { CompletedContracts } from "./completed-contracts";
import { ContractCards } from "./contract-cards";
import { placesFull } from "./contract-places";
import { boardParts, claimCounts, limitWords } from "./hub-board";
import { LocalTime } from "./hub-clock";
import { HubFilters } from "./hub-filters";
import { ms } from "./hub-model";
import { FilterEmpty } from "./hub-states";
import { type BoardTab, scopeHub } from "./hub-tabs";
import type { ContractsHub, HubActions, HubContract, HubView } from "./types";
import { YourContracts } from "./your-contracts";

/** Three cards in a row; Elite contracts are bigger, two in a row. */
const COLUMNS: Record<BoardTab, string> = {
	elite: "md:grid-cols-2",
	market: "md:grid-cols-2 lg:grid-cols-3",
	side: "md:grid-cols-2 lg:grid-cols-3",
};

/** When the Market gets new contracts, with the day in the player's time. */
function Restock({ hub, nowMs }: { hub: ContractsHub; nowMs: number }) {
	const at = ms(hub.jobs.nextRestockAt) ?? nowMs;
	return (
		<div className="rounded-2xl border-2 px-4 py-5 text-center">
			<p className="text-muted-foreground text-sm">Market restocks in</p>
			<p className="mt-1 font-display font-extrabold text-3xl uppercase tabular-nums leading-none">
				{formatSpan(at - nowMs)}
			</p>
			<p className="mt-2 text-muted-foreground text-sm">
				<LocalTime date={at} nowMs={nowMs} />, your time
			</p>
		</div>
	);
}

/** A tab with nothing to take: what comes next, and when. */
function NothingLeft({
	hub,
	nowMs,
	tab,
}: {
	hub: ContractsHub;
	nowMs: number;
	tab: BoardTab;
}) {
	let title = "No contracts left. Come back again!";
	let note: ReactNode;
	if (tab === "market") {
		const at = ms(hub.jobs.nextRestockAt) ?? nowMs;
		note = `Market restocks in ${formatSpan(at - nowMs)}`;
	} else if (tab === "side") {
		title = "No side contracts right now.";
		note = "They pop up during a round on a Titan server.";
	} else {
		title = "No Elite contracts right now.";
		note = "When there is one, it shows up here with what you need to take it.";
	}
	return (
		<div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
			<p className="text-balance font-display font-extrabold text-2xl uppercase leading-tight">
				{title}
			</p>
			<p className="text-muted-foreground tabular-nums">{note}</p>
			{tab === "side" ? (
				<OpenSection href="/servers">
					<Link className={buttonVariants({ size: "sm" })} href="/servers">
						Find a server
					</Link>
				</OpenSection>
			) : null}
		</div>
	);
}

/**
 * The board page (#1667): what the player holds (#1858), the big tabs, and
 * under them the open tab: its banner with the Handler, what there is to take,
 * what is finished and, on the Market, when new ones come. A visitor is asked to sign in under the banner, and sees the same
 * contracts.
 */
export function BoardView({
	actions,
	hub: fullHub,
	newIds,
	nowMs,
	onViewChange,
	signIn,
	still = false,
	tab,
	view,
}: {
	actions: HubActions;
	/** The whole hub: the tabs count what waits for a claim on each other. */
	hub: ContractsHub;
	newIds?: ReadonlySet<string>;
	nowMs: number;
	onViewChange: (next: HubView) => void;
	/** Asks a visitor to sign in. */
	signIn: ReactNode;
	/** The loading page: no Handler to load for it. */
	still?: boolean;
	tab: BoardTab;
	view: HubView;
}) {
	const hub = useMemo(() => scopeHub(fullHub, tab), [fullHub, tab]);
	const parts = boardParts(hub, view, nowMs);
	const { completed, facets, stock } = parts;
	const available = newFirst(
		parts.available,
		(contract) => newIds?.has(contract.id) ?? false
	);
	const full = placesFull(fullHub);
	const filtered = activeFilterCount(view) > 0;
	const cards = (list: HubContract[], label: string, done = false) => (
		<ContractCards
			actions={actions}
			className={done ? COLUMNS.market : COLUMNS[tab]}
			full={full}
			label={label}
			layout={done && view.layout === "stack" ? "grid" : view.layout}
			list={list}
			newIds={newIds}
			nowMs={nowMs}
			viewer={hub.viewer}
		/>
	);
	// Why there is nothing to take, if so: the filters, or the tab is empty.
	let none: ReactNode = null;
	if (available.length === 0 && filtered && stock.length > 0) {
		none = (
			<FilterEmpty
				onReset={() =>
					onViewChange({
						...DEFAULT_VIEW,
						layout: view.layout,
						sort: view.sort,
					})
				}
				view={view}
			/>
		);
	} else if (available.length === 0) {
		none = <NothingLeft hub={hub} nowMs={nowMs} tab={tab} />;
	}
	const guestNote = hub.viewer ? null : signIn;
	return (
		<div className="space-y-6 sm:space-y-8">
			<YourContracts actions={actions} hub={fullHub} nowMs={nowMs} />
			<div className="space-y-4">
				<BoardTabs
					tab={tab}
					toClaim={hub.viewer ? claimCounts(fullHub, nowMs) : undefined}
				/>
				<BoardBanner
					hub={hub}
					limit={limitWords(stock)}
					still={still}
					tab={tab}
				/>
				{guestNote}
				{stock.length + completed.length > 0 || filtered ? (
					<HubFilters
						board
						facets={facets}
						hub={hub}
						onChange={onViewChange}
						shown={available.length + completed.length}
						view={view}
					/>
				) : null}
				{available.length > 0 ? (
					<>
						<h2 className="sr-only">Contracts to take</h2>
						{cards(available, "Contracts")}
					</>
				) : null}
				{none}
			</div>
			<CompletedContracts list={completed} nowMs={nowMs}>
				{(list, part) => cards(list, `${part} contracts`, true)}
			</CompletedContracts>
			{tab === "market" && stock.length > 0 ? (
				<Restock hub={hub} nowMs={nowMs} />
			) : null}
		</div>
	);
}
