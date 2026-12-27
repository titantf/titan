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
import { SponsorLink } from "@/components/sponsored-quests/sponsor-link";
import { newFirst } from "@/hooks/use-news";

import { BoardView } from "./board-view";
import { ContractCards } from "./contract-cards";
import { ContractsHeader } from "./contracts-header";
import { GroupContracts } from "./group-contracts";
import { useHubClock } from "./hub-clock";
import { HubFilters } from "./hub-filters";
import { ms, sortContracts } from "./hub-model";
import { SECTION_TITLE, sectionsOf } from "./hub-sections";
import { FilterEmpty, HubEmpty, HubSkeleton, ZoneHeading } from "./hub-states";
import { HubPanel } from "./hub-summary";
import {
	type ContractsTab,
	isBoardTab,
	type ListTab,
	scopeHub,
	TAB_HREF,
} from "./hub-tabs";
import { SectionHeading } from "./section-heading";
import type {
	ContractsHub,
	HubActions,
	HubContract,
	HubView,
	HubViewResult,
} from "./types";

interface ListProps {
	actions: HubActions;
	hub: ContractsHub;
	/** What came since the player's last visit (#1559): marked, and first. */
	newIds?: ReadonlySet<string>;
	nowMs: number;
	onViewChange: (next: HubView) => void;
	tab: ListTab;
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

/** What a visitor is asked to sign in for, per tab. */
const TAKE = {
	description:
		"Take a contract from the Contract market, finish its tasks on a Titan server before the time runs out, and claim the pay here.",
	title: "Sign in to take contracts",
};
const SIGN_IN: Record<ContractsTab, { description: string; title: string }> = {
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
	elite: TAKE,
	market: TAKE,
	side: TAKE,
};

function SignIn({ tab }: { tab: ContractsTab }) {
	return <SignInRequired callbackURL={TAB_HREF[tab]} {...SIGN_IN[tab]} />;
}

/**
 * The list of Daily or Campaign, in the view the player picked (#990). While
 * it holds contracts in more than one state, each state has its own heading
 * and colour. A tab with nothing to show says what comes next; a filter that
 * matches nothing says so.
 */
function List(props: ListProps & { visible: HubContract[] }) {
	const { hub, newIds, nowMs, view, actions, onViewChange, tab, visible } =
		props;
	if (
		hub.contracts.length === 0 ||
		(visible.length === 0 && isDefaultView({ ...view, layout: "grid" }))
	) {
		return <HubEmpty tab={tab} />;
	}
	if (visible.length === 0) {
		return (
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
	}
	const sections = sectionsOf(visible, nowMs);
	return (
		<div className="space-y-6">
			{/* Nothing of their own yet: only what Titan+ would add (#370). */}
			{hub.contracts.every((c) => c.plusOnly) ? <HubEmpty tab={tab} /> : null}
			{sections.map((section) => (
				<section aria-labelledby={`section-${section.id}`} key={section.id}>
					{sections.length > 1 ? (
						<SectionHeading id={`section-${section.id}`} section={section} />
					) : (
						<h2 className="sr-only" id={`section-${section.id}`}>
							{SECTION_TITLE[section.id]}
						</h2>
					)}
					<ContractCards
						actions={actions}
						className="md:grid-cols-2"
						full={null}
						label="Contracts"
						layout={view.layout}
						list={section.list}
						newIds={newIds}
						nowMs={nowMs}
						viewer={hub.viewer}
					/>
				</section>
			))}
		</div>
	);
}

/** A visitor on Daily or Campaign: why to sign in, and what runs today. */
function Visitor({
	actions,
	hub,
	nowMs,
	tab,
	view,
}: Pick<ListProps, "actions" | "hub" | "nowMs" | "tab" | "view">) {
	return (
		<div className="space-y-8">
			<SignIn tab={tab} />
			{hub.contracts.length > 0 ? (
				<section aria-labelledby="zone-board">
					<ZoneHeading id="zone-board" title="Running today" />
					<ContractCards
						actions={actions}
						full={null}
						label="Contracts running today"
						layout={view.layout}
						list={sortContracts(hub.contracts, nowMs)}
						nowMs={nowMs}
						viewer={null}
					/>
				</section>
			) : null}
			{tab === "daily" ? (
				<GroupContracts groups={hub.groups} nowMs={nowMs} />
			) : null}
		</div>
	);
}

/** Daily or Campaign: the list, and one side panel with its clocks and counts. */
function ListView(props: Omit<ListProps, "hub"> & { hub: ContractsHub }) {
	const {
		actions,
		hub: fullHub,
		newIds,
		nowMs,
		onViewChange,
		tab,
		view,
	} = props;
	const hub = useMemo(() => scopeHub(fullHub, tab), [fullHub, tab]);
	if (!hub.viewer) {
		return (
			<Visitor
				actions={actions}
				hub={hub}
				nowMs={nowMs}
				tab={tab}
				view={view}
			/>
		);
	}
	const result = viewResult(hub, view, nowMs);
	const visible = newFirst(
		inOrder(hub, result.ids),
		(contract) => newIds?.has(contract.id) ?? false
	);
	return (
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
				<List {...props} hub={hub} visible={visible} />
				{tab === "daily" ? (
					<>
						<GroupContracts groups={hub.groups} nowMs={nowMs} signedIn />
						<SponsorLink />
					</>
				) : null}
			</div>
		</div>
	);
}

/**
 * One tab of the Contracts page on the hub's data. The board's three tabs
 * (Market, Side Hustle, Elite) share the board page (#1667); Daily and
 * Campaign are a list with one side panel on the right (on a phone, over the
 * list). It only draws what it is given; a container fetches the hub, keeps
 * the view (in the URL and per user) and wires the actions.
 */
export function ContractsHubView({
	hub,
	tab,
	view,
	onViewChange,
	actions,
	loading = false,
	newIds,
	still,
}: {
	/** The whole hub: the tab picks its own kinds out of it. */
	hub: ContractsHub;
	tab: ContractsTab;
	view: HubView;
	onViewChange: (next: HubView) => void;
	actions: HubActions;
	loading?: boolean;
	newIds?: ReadonlySet<string>;
	/** The loading page: no Handler to load for it. */
	still?: boolean;
}) {
	const nowMs = useHubClock(ms(hub.now) ?? 0);
	const shared = { actions, hub, newIds, nowMs, onViewChange, view };
	let body: ReactNode;
	if (loading) {
		body = <HubSkeleton />;
	} else if (isBoardTab(tab)) {
		body = (
			<BoardView
				{...shared}
				signIn={<SignIn tab={tab} />}
				still={still}
				tab={tab}
			/>
		);
	} else {
		body = <ListView {...shared} tab={tab} />;
	}

	return (
		<PageContainer>
			<ContractsHeader tab={tab} />
			{body}
		</PageContainer>
	);
}
