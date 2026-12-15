// Legacy: quests.php (+ load_quest_reports.php modal). The quest pool of the
// contracts page (`/contracts?view=pool`): every quest that can drop, the
// disabled ones and the reported. The quests a player holds are the other
// view of the same page.
import { filterByWords, searchWords } from "@hype/contracts/search-words";
import { CircleHelpIcon } from "lucide-react";

import { UnknownProgressList } from "@/components/progression/quest-list";
import { ReportedQuests } from "@/components/progression/reported-quests";
import { Section, SectionEmpty } from "@/components/progression/section";
import type {
	QuestSummary,
	QuestsResponse,
} from "@/components/progression/types";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";

/** The pool's own address (the search keeps `view=pool`). */
export const QUEST_POOL_HREF = "/contracts?view=pool";

function Hint({ children }: { children: string }) {
	return (
		<span className="inline-flex items-center gap-1">
			<CircleHelpIcon className="size-3 shrink-0" />
			{children}
		</span>
	);
}

/** The quest lists with only the quests whose description holds every word. */
function searchQuests(quests: QuestsResponse, query: string) {
	const match = <T extends QuestSummary>(rows: T[]) =>
		filterByWords(rows, query, (q) => q.description);
	const shown = {
		disabled: match(quests.disabled),
		gallery: match(quests.gallery),
		reported: match(quests.reported),
	};
	// A quest can be in more than one list (disabled and reported).
	const count = new Set(
		[...shown.disabled, ...shown.gallery, ...shown.reported].map((q) => q.id)
	).size;
	return { count, shown };
}

export function QuestPool({
	quests,
	query,
}: {
	quests: QuestsResponse;
	query: string;
}) {
	const words = searchWords(query);
	const { count, shown } = searchQuests(quests, query);
	const noneFound = words.length > 0 ? "No matching quests." : "No quests yet.";

	return (
		<div className="space-y-4">
			<div className="max-w-xl space-y-2">
				<ListSearch
					hidden={{ view: "pool" }}
					label="Search quests"
					placeholder="Search quests by description, e.g. medic or capture"
				/>
				<SearchSummary
					clearHref={QUEST_POOL_HREF}
					count={count}
					noun={["quest", "quests"]}
					query={words.length > 0 ? query : ""}
				/>
			</div>
			{words.length > 0 && count === 0 ? (
				<NoMatches clearHref={QUEST_POOL_HREF} query={query} what="quests" />
			) : (
				<div className="grid gap-4 lg:grid-cols-2">
					<div className="space-y-4">
						<Section
							description={
								<Hint>These quests have been disabled from the game.</Hint>
							}
							title="Disabled quests"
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
									Reported by players, in game or on the contracts page, on a
									quest they hold.
								</Hint>
							}
							title="Reported quests"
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
							<Hint>All the quests you might receive on your next drop.</Hint>
						}
						title="Quests gallery"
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
