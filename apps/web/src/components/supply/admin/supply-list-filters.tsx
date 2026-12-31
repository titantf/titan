"use client";

import type { ReactNode } from "react";

import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterBar,
	FilterChips,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";

import {
	OFFER_SORTS,
	OFFER_STATES,
	ORDER_SORTS,
	ORDER_STATUSES,
	pick,
} from "./supply-filters";

// Filters of both lists live in the address bar, so a filtered view can be
// shared or reloaded. Module constants: useUrlFilters wants a stable object.
const OFFER_DEFAULTS = { q: "", sort: "newest", state: "all" };
const ORDER_DEFAULTS = {
	/** Only the orders of this offer (its id): the offer's buyers. */
	offer: "",
	orderSort: "newest",
	player: "",
	status: "queued",
};

/** The offers table's search, state and order, from the address bar. */
export function useOffersView() {
	const [raw, set] = useUrlFilters(OFFER_DEFAULTS, IN_PLACE);
	const view = {
		q: raw.q,
		sort: pick(OFFER_SORTS, raw.sort),
		state: pick(OFFER_STATES, raw.state),
	};
	return { set, view };
}

/** The order queue's player search, status and order, from the address bar. */
export function useSupplyOrdersView() {
	const [raw, set] = useUrlFilters(ORDER_DEFAULTS, IN_PLACE);
	const view = {
		offerId: raw.offer || undefined,
		player: raw.player,
		sort: pick(ORDER_SORTS, raw.orderSort),
		status: pick(ORDER_STATUSES, raw.status),
	};
	return { set, view };
}

/** Search, order and state chips of the offers table; `action`: New offer. */
export function OfferFilters({
	action,
	onChange,
	view,
}: {
	action: ReactNode;
	onChange: (patch: Partial<typeof OFFER_DEFAULTS>) => void;
	view: ReturnType<typeof useOffersView>["view"];
}) {
	const [text, setText] = useSearchText(view.q, (q) => onChange({ q }));
	return (
		<div className="space-y-2">
			<FilterBar>
				<SearchField
					label="Search offers"
					onChange={setText}
					placeholder="Offer title"
					value={text}
				/>
				<SortSelect
					onChange={(sort) => onChange({ sort })}
					options={OFFER_SORTS}
					value={view.sort}
				/>
				{action}
			</FilterBar>
			<FilterChips
				label="Offer state"
				onChange={(state) => onChange({ state })}
				options={OFFER_STATES}
				value={view.state}
			/>
		</div>
	);
}

/** Player search, order and status chips of the order queue. */
export function SupplyOrderFilters({
	onChange,
	view,
}: {
	onChange: (patch: Partial<typeof ORDER_DEFAULTS>) => void;
	view: ReturnType<typeof useSupplyOrdersView>["view"];
}) {
	const [text, setText] = useSearchText(view.player, (player) =>
		onChange({ player })
	);
	return (
		<div className="space-y-2">
			<FilterBar>
				<SearchField
					label="Search orders by player"
					onChange={setText}
					placeholder="Player name, SteamID or user ID"
					value={text}
				/>
				<SortSelect
					onChange={(orderSort) => onChange({ orderSort })}
					options={ORDER_SORTS}
					value={view.sort}
				/>
			</FilterBar>
			<FilterChips
				label="Order status"
				onChange={(status) => onChange({ status })}
				options={ORDER_STATUSES}
				value={view.status}
			/>
		</div>
	);
}
