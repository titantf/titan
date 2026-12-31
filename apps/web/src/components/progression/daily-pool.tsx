// Legacy: quests.php (+ load_quest_reports.php modal). The daily contract
// pool, for staff only (#1268, /admin/progression/daily-pool): every daily
// contract that can drop, the disabled ones and the reported. An admin
// adds, edits, copies, turns on or off and removes them here (#1699). Players
// see only the daily contracts they hold, on the Daily contracts tab.
import {
	byValue,
	type Compare,
	type ListOption,
	pickOption,
	sortRows,
} from "@hype/contracts/list-options";
import { filterByWords, searchWords } from "@hype/contracts/search-words";
import { CircleHelpIcon } from "lucide-react";

import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";

import { AddDailyContract } from "./daily-actions";
import { UnknownProgressList } from "./quest-list";
import { ReportedQuests } from "./reported-quests";
import { Section, SectionEmpty } from "./section";
import type { QuestSummary, QuestsResponse } from "./types";

/** The admin page of the pool. */
export const DAILY_POOL_HREF = "/admin/progression/daily-pool";

function Hint({ children }: { children: string }) {
	return (
		<span className="inline-flex items-center gap-1">
			<CircleHelpIcon className="size-3 shrink-0" />
			{children}
		</span>
	);
}

type PoolSort = "name" | "high" | "low" | "hard" | "ending";

const SORTS: readonly ListOption<PoolSort>[] = [
	{ label: "Name A to Z", value: "name" },
	{ label: "Highest target", value: "high" },
	{ label: "Lowest target", value: "low" },
	{ label: "Hard ones first", value: "hard" },
	{ label: "Ending soonest", value: "ending" },
];

const ORDER: Readonly<Record<PoolSort, Compare<QuestSummary>>> = {
	ending: byValue((q) => (q.endsAt ? Date.parse(q.endsAt) : null), true),
	hard: byValue((q) => Number(q.hard)),
	high: byValue((q) => q.points),
	low: byValue((q) => q.points, true),
	// As the server sends them; the reported ones have an order of their own.
	name: () => 0,
};

/**
 * The pool's lists in the asked order, with only the contracts whose
 * description holds every word.
 */
function searchQuests(quests: QuestsResponse, query: string, sort: PoolSort) {
	const match = <T extends QuestSummary>(rows: T[]) =>
		sortRows(
			filterByWords(rows, query, (q) => q.description),
			sort,
			ORDER
		);
	const shown = {
		disabled: match(quests.disabled),
		gallery: match(quests.gallery),
		reported: match(quests.reported),
	};
	// A contract can be in more than one list (disabled and reported).
	const count = new Set(
		[...shown.disabled, ...shown.gallery, ...shown.reported].map((q) => q.id)
	).size;
	return { count, shown };
}

export function DailyPool({
	quests,
	query,
	sort: askedSort,
}: {
	quests: QuestsResponse;
	query: string;
	/** `?sort=`; anything unknown is the order by name. */
	sort: string;
}) {
	const sort = pickOption(askedSort, SORTS, "name");
	const words = searchWords(query);
	const { count, shown } = searchQuests(quests, query, sort);
	const noneFound =
		words.length > 0 ? "No matching contracts." : "No contracts yet.";

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-56 flex-1 space-y-2">
					<ListToolbar
						search={
							<ListSearch
								label="Search contracts"
								placeholder="Description, e.g. medic"
							/>
						}
					>
						<ListSort defaultValue="name" options={SORTS} value={sort} />
					</ListToolbar>
					<SearchSummary
						clearHref={DAILY_POOL_HREF}
						count={count}
						noun={["contract", "contracts"]}
						query={words.length > 0 ? query : ""}
					/>
				</div>
				<AddDailyContract />
			</div>
			{words.length > 0 && count === 0 ? (
				<NoMatches clearHref={DAILY_POOL_HREF} query={query} what="contracts" />
			) : (
				<div className="grid gap-4 lg:grid-cols-2">
					<div className="space-y-4">
						<Section
							description={
								<Hint>These contracts have been disabled from the game.</Hint>
							}
							title="Disabled contracts"
						>
							{shown.disabled.length === 0 ? (
								<SectionEmpty>{noneFound}</SectionEmpty>
							) : (
								<UnknownProgressList quests={shown.disabled} words={words} />
							)}
						</Section>
						<Section
							description={
								<Hint>
									Reported by players, in game or on the Contracts page, on a
									daily contract they hold.
								</Hint>
							}
							title="Reported contracts"
						>
							{words.length > 0 && shown.reported.length === 0 ? (
								<SectionEmpty>{noneFound}</SectionEmpty>
							) : (
								<ReportedQuests quests={shown.reported} words={words} />
							)}
						</Section>
					</div>
					<Section
						description={
							<Hint>
								Every daily contract that is on. One with dates only drops
								between them.
							</Hint>
						}
						title="Daily pool"
					>
						{shown.gallery.length === 0 ? (
							<SectionEmpty>{noneFound}</SectionEmpty>
						) : (
							<UnknownProgressList quests={shown.gallery} words={words} />
						)}
					</Section>
				</div>
			)}
		</div>
	);
}
