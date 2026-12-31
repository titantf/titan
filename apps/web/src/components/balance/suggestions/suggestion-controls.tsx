"use client";

// Which suggestions a list shows, kept in the URL (the page is a server
// component that reads it back).
import type { BalanceListId } from "@hype/contracts/balance/lists";
import type {
	BalanceSuggestionSort,
	BalanceSuggestionView,
} from "@hype/contracts/balance/suggestions";
import { OptionSelect } from "@hype/ui/components/option-select";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import type { Route } from "next";
import { useRouter } from "next/navigation";

import { RememberedReset } from "@/components/site/remembered-list";

import { listParams, viewParams } from "./vote-links";

const VIEWS: readonly { label: string; value: BalanceSuggestionView }[] = [
	{ label: "Voting", value: "open" },
	{ label: "Passed", value: "passed" },
	{ label: "Decided", value: "decided" },
];
const SORTS: { label: string; value: BalanceSuggestionSort }[] = [
	{ label: "Newest", value: "new" },
	{ label: "Most votes for", value: "votes" },
];

export function SuggestionControls({
	defaultView,
	episode,
	list,
	pathname,
	sort,
	sorts,
	view,
	weapon,
}: {
	/** The view an address without one shows. */
	defaultView: BalanceSuggestionView;
	/** Of the subtitles below the votes: another view keeps it. */
	episode?: string;
	/** For a page that shows every list, each under its own `list`. */
	list?: BalanceListId;
	pathname: string;
	sort: BalanceSuggestionSort;
	/** Whether there is more than one to put in order. */
	sorts: boolean;
	view: BalanceSuggestionView;
	weapon?: string;
}) {
	const router = useRouter();
	const go = (next: {
		sort?: BalanceSuggestionSort;
		view?: BalanceSuggestionView;
	}) => {
		const query = new URLSearchParams({
			...(list ? listParams(list) : {}),
			...viewParams({ sort, view, ...next }, defaultView),
			...(weapon ? { weapon } : {}),
			...(episode ? { episode } : {}),
		}).toString();
		router.push((query ? `${pathname}?${query}` : pathname) as Route, {
			scroll: false,
		});
	};
	return (
		<div className="flex flex-wrap items-center gap-2">
			<ToggleGroup
				aria-label="Show"
				onValueChange={(picked) => {
					const [next] = picked as BalanceSuggestionView[];
					if (next) {
						go({ view: next });
					}
				}}
				size="sm"
				value={[view]}
			>
				{VIEWS.map(({ label, value }) => (
					<ToggleGroupItem key={value} value={value}>
						{label}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			{sorts || sort !== "new" ? (
				<OptionSelect
					aria-label="Sort"
					className="w-40"
					onValueChange={(next) => go({ sort: next })}
					options={SORTS}
					value={sort}
				/>
			) : null}
			{/* A view of one list: its Reset would open the first list. */}
			{list ? null : <RememberedReset />}
		</div>
	);
}
