// Legacy: quests.php (+ load_quest_reports.php modal). The quests a player
// holds, and the jobs, are on the contracts hub (/contracts); this page is the
// quest pool: every quest that can drop, the disabled ones and the reported.
import { filterByWords, searchWords } from "@hype/contracts/search-words";
import { CircleHelpIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { UnknownProgressList } from "@/components/progression/quest-list";
import { ReportedQuests } from "@/components/progression/reported-quests";
import { Section, SectionEmpty } from "@/components/progression/section";
import type {
	QuestSummary,
	QuestsResponse,
} from "@/components/progression/types";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { searchQueryOf } from "@/lib/search-query";

export const metadata: Metadata = {
	description: "Every quest that can drop while you play on Titan.",
	title: "Quest pool",
};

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

export default async function QuestsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const [quests, params] = await Promise.all([
		apiGet<QuestsResponse>("/api/progression/quests"),
		searchParams,
	]);
	const query = searchQueryOf(params);
	const words = searchWords(query);
	const { count, shown } = searchQuests(quests, query);
	const noneFound =
		words.length > 0 ? "No matching quests." : "No quests found.";

	return (
		<PageContainer>
			<PageHeader
				actions={
					<Link
						className="text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
						href="/contracts"
					>
						Your contracts and quests →
					</Link>
				}
				description="Quests drop while you play, one every 3 hours, up to 5 at a time. Track, pin and report the ones you hold on the contracts page."
				title="Quest pool"
			/>
			<div className="max-w-xl space-y-2">
				<ListSearch
					label="Search quests"
					placeholder="Search quests by description, e.g. medic or capture"
				/>
				<SearchSummary
					clearHref="/quests"
					count={count}
					noun={["quest", "quests"]}
					query={words.length > 0 ? query : ""}
				/>
			</div>
			{words.length > 0 && count === 0 ? (
				<NoMatches clearHref="/quests" query={query} what="quests" />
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
		</PageContainer>
	);
}
