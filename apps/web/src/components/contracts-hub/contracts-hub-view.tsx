"use client";

import { applyHubView } from "@hype/contracts/contracts-hub-filter";
import {
	DEFAULT_VIEW,
	isDefaultView,
	viewToQuery,
} from "@hype/contracts/contracts-hub-view";
import { type ReactNode, useMemo } from "react";
import { PageContainer } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { newFirst } from "@/hooks/use-news";

import { ContractCard } from "./contract-card";
import { ContractsHeader } from "./contracts-header";
import { useHubClock } from "./hub-clock";
import { HubFilters } from "./hub-filters";
import { ms, sortContracts } from "./hub-model";
import { FilterEmpty, HubEmpty, HubSkeleton, ZoneHeading } from "./hub-states";
import { HubPanel } from "./hub-summary";
import { type ContractsTab, scopeHub, TAB_HREF } from "./hub-tabs";
import { heldContract } from "./take-words";
import type {
	ContractsHub,
	HubActions,
	HubContract,
	HubView,
	HubViewResult,
} from "./types";

interface BoardProps {
	actions: HubActions;
	hub: ContractsHub;
	/** What came since the player's last visit (#1559): marked, and first. */
	newIds?: ReadonlySet<string>;
	nowMs: number;
	onViewChange: (next: HubView) => void;
	tab: ContractsTab;
	view: HubView;
}

/**
 * The filtered, sorted list and chip counts for a view. The server's answer
 * is used while it is for this view and knows every card; after a pick (and
 * on a tab, which holds only some kinds) it is worked out here with the same
 * shared code, so chips never wait.
 */
export function viewResult(
	hub: ContractsHub,
	view: HubView,
	nowMs: number
): Omit<HubViewResult, "filter"> {
	const known = new Set(hub.contracts.map((c) => c.id));
	if (
		hub.view &&
		viewToQuery(hub.view.filter) === viewToQuery(view) &&
		hub.view.total === hub.contracts.length &&
		hub.view.ids.every((id) => known.has(id))
	) {
		return hub.view;
	}
	return applyHubView(hub.contracts, view, nowMs);
}

function inOrder(hub: ContractsHub, ids: readonly string[]): HubContract[] {
	const byId = new Map(hub.contracts.map((c) => [c.id, c]));
	return ids.flatMap((id) => {
		const c = byId.get(id);
		return c ? [c] : [];
	});
}

function Cards({
	list,
	hub,
	newIds,
	nowMs,
	actions,
	className = "grid gap-4 md:grid-cols-2 xl:grid-cols-3",
}: Pick<BoardProps, "actions" | "hub" | "newIds" | "nowMs"> & {
	list: HubContract[];
	className?: string;
}) {
	const holding = heldContract(hub.contracts);
	return (
		<ul className={className}>
			{list.map((contract) => (
				<li className="flex [&>article]:w-full" key={contract.id}>
					<ContractCard
						actions={actions}
						contract={contract}
						holding={holding}
						isNew={newIds?.has(contract.id)}
						nowMs={nowMs}
						viewer={hub.viewer}
					/>
				</li>
			))}
		</ul>
	);
}

/**
 * The tab's cards, one list with no heading or tiles of its own: the side
 * panel holds the clocks and counts (#1264). A tab with nothing to show says
 * what comes next; a filter that matches nothing says so.
 */
function Board(props: BoardProps & { visible: HubContract[] }) {
	const { hub, newIds, nowMs, view, actions, onViewChange, tab, visible } =
		props;
	if (
		hub.contracts.length === 0 ||
		(visible.length === 0 && isDefaultView(view))
	) {
		return <HubEmpty hub={hub} nowMs={nowMs} tab={tab} />;
	}
	if (visible.length === 0) {
		return (
			<FilterEmpty
				hub={hub}
				onReset={() => onViewChange({ ...DEFAULT_VIEW, sort: view.sort })}
				view={view}
			/>
		);
	}
	return (
		<Cards
			actions={actions}
			className="grid gap-4 md:grid-cols-2"
			hub={hub}
			list={visible}
			newIds={newIds}
			nowMs={nowMs}
		/>
	);
}

/** What a visitor is asked to sign in for, per tab. */
const SIGN_IN: Record<ContractsTab, { description: string; title: string }> = {
	bounties: {
		description:
			"Take a contract from the Contract market, finish its tasks on a Titan server before the time runs out, and claim the pay here.",
		title: "Sign in to take contracts",
	},
	campaign: {
		description:
			"Campaign contracts count on their own while you play. Sign in to see your progress and claim rewards here.",
		title: "Sign in to follow campaigns",
	},
	daily: {
		description:
			"Daily contracts drop while you play on a Titan server and are tracked on their own. Sign in to see yours and claim rewards here.",
		title: "Sign in to get daily contracts",
	},
};

/** A visitor: why to sign in, and the board as it stands today. */
function Visitor({
	actions,
	hub,
	nowMs,
	tab,
}: Pick<BoardProps, "actions" | "hub" | "nowMs" | "tab">) {
	return (
		<div className="space-y-8">
			<SignInRequired callbackURL={TAB_HREF[tab]} {...SIGN_IN[tab]} />
			{hub.contracts.length > 0 ? (
				<section aria-labelledby="zone-board">
					<ZoneHeading
						id="zone-board"
						note="Take one here once you sign in, or on a Titan server"
						title="On the board today"
					/>
					<Cards
						actions={actions}
						hub={hub}
						list={sortContracts(hub.contracts, nowMs)}
						nowMs={nowMs}
					/>
				</section>
			) : null}
		</div>
	);
}

/**
 * One tab of the Contracts page on the hub's data: Daily contracts, the
 * Contract market, or Campaign contracts while the campaign sets are off.
 * Signed in, the tab is its list with one side panel on the right (on a
 * phone, over the list). It only draws what it is given; a container
 * fetches the hub, keeps the view (in the URL and per user) and wires the
 * actions.
 */
export function ContractsHubView({
	hub: fullHub,
	tab,
	view,
	onViewChange,
	actions,
	loading = false,
	newIds,
}: {
	/** The whole hub: the tab picks its own kinds out of it. */
	hub: ContractsHub;
	tab: ContractsTab;
	view: HubView;
	onViewChange: (next: HubView) => void;
	actions: HubActions;
	loading?: boolean;
	newIds?: ReadonlySet<string>;
}) {
	const hub = useMemo(() => scopeHub(fullHub, tab), [fullHub, tab]);
	const nowMs = useHubClock(ms(hub.now) ?? 0);
	let body: ReactNode;
	if (loading) {
		body = <HubSkeleton />;
	} else if (hub.viewer) {
		const result = viewResult(hub, view, nowMs);
		const visible = newFirst(
			inOrder(hub, result.ids),
			(contract) => newIds?.has(contract.id) ?? false
		);
		body = (
			<div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6">
				<HubPanel
					actions={actions}
					className="lg:col-start-2 lg:row-start-1"
					hub={hub}
					nowMs={nowMs}
					tab={tab}
				/>
				<div className="flex min-w-0 flex-col gap-5 lg:col-start-1 lg:row-start-1">
					{hub.contracts.length > 0 ? (
						<HubFilters
							facets={result.facets}
							hub={hub}
							onChange={onViewChange}
							shown={visible.length}
							view={view}
						/>
					) : null}
					<Board
						actions={actions}
						hub={hub}
						newIds={newIds}
						nowMs={nowMs}
						onViewChange={onViewChange}
						tab={tab}
						view={view}
						visible={visible}
					/>
				</div>
			</div>
		);
	} else {
		body = <Visitor actions={actions} hub={hub} nowMs={nowMs} tab={tab} />;
	}

	return (
		<PageContainer>
			<ContractsHeader tab={tab} />
			{body}
		</PageContainer>
	);
}
