"use client";

import { TableCell, TableRow } from "@hype/ui/components/table";
import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterBar,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { SimpleSelect } from "@/components/admin/simple-select";
import {
	choicesOf,
	ORDER_SORT_LABELS,
	type OrderFilter,
	type OrderSort,
} from "./order-filters";

interface Choice {
	label: string;
	value: string;
}

interface Choices {
	sorts: readonly OrderSort[];
	statuses: Choice[];
	types: Choice[];
}

const titleCase = (value: string) =>
	value.charAt(0).toUpperCase() + value.slice(1);

const QUEUE_SORTS: readonly OrderSort[] = ["queue", "oldest", "newest"];
const USER_SORTS: readonly OrderSort[] = ["newest", "oldest"];

/** The delivery queue: every type and status it can hold. */
export const QUEUE_CHOICES: Choices = {
	sorts: QUEUE_SORTS,
	statuses: choicesOf(["pending", "failed"], "All statuses", titleCase),
	types: choicesOf(["Withdraw Gems", "Buy Keys", "Buy Refined"], "All types"),
};

/** One player's orders: the types and statuses they have. */
export const userChoices = (
	orders: readonly { status: string; type: string }[]
): Choices => ({
	sorts: USER_SORTS,
	statuses: choicesOf(
		orders.map((o) => o.status),
		"All statuses",
		titleCase
	),
	types: choicesOf(
		orders.map((o) => o.type),
		"All types"
	),
});

// Defaults stay out of the address bar. Module constants, as useUrlFilters
// wants a stable object.
const QUEUE_DEFAULTS = { q: "", sort: "queue", status: "all", type: "all" };
const USER_DEFAULTS = { q: "", sort: "newest", status: "all", type: "all" };

/**
 * Order filters kept in the address bar (`?q&type&status&sort`). `memory`: for
 * useNothingHidden, as the type and status are remembered in this browser.
 */
export function useOrderFilters(perUser: boolean) {
	const [filters, setFilters, memory] = useUrlFilters(
		perUser ? USER_DEFAULTS : QUEUE_DEFAULTS
	);
	const sorts = perUser ? USER_SORTS : QUEUE_SORTS;
	const sort = sorts.find((s) => s === filters.sort) ?? sorts[0] ?? "newest";
	const filter: OrderFilter = { ...filters, sort };
	return { filter, memory, setFilters };
}

export function OrderFilterBar({
	choices,
	filter,
	onChange,
	search = false,
	shown,
	total,
}: {
	choices: Choices;
	filter: OrderFilter;
	onChange: (patch: Partial<Record<keyof OrderFilter, string>>) => void;
	/** Show the player search (the queue spans many players). */
	search?: boolean;
	shown: number;
	total: number;
}) {
	const [text, setText] = useSearchText(filter.q ?? "", (q) => onChange({ q }));
	return (
		<FilterBar>
			{search ? (
				<SearchField
					label="Search orders"
					onChange={setText}
					placeholder="Name, SteamID or link"
					value={text}
				/>
			) : null}
			<SimpleSelect
				aria-label="Order type"
				onChange={(type) => onChange({ type })}
				options={choices.types}
				value={filter.type}
			/>
			<SimpleSelect
				aria-label="Order status"
				onChange={(status) => onChange({ status })}
				options={choices.statuses}
				value={filter.status}
			/>
			<SortSelect
				onChange={(sort) => onChange({ sort })}
				options={choices.sorts.map((value) => ({
					label: ORDER_SORT_LABELS[value],
					value,
				}))}
				value={filter.sort}
			/>
			{shown === total ? null : (
				<p className="text-muted-foreground text-sm tabular-nums">
					{shown.toLocaleString("en-US")} of {total.toLocaleString("en-US")}
				</p>
			)}
		</FilterBar>
	);
}

/** One table row saying no order passes the filters. */
export function NoMatch({ colSpan }: { colSpan: number }) {
	return (
		<TableRow>
			<TableCell
				className="py-6 text-center text-muted-foreground text-sm"
				colSpan={colSpan}
			>
				No order matches these filters.
			</TableCell>
		</TableRow>
	);
}
