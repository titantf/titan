"use client";

// The subtitles of one episode as they are now, below the votes (#1706):
// search them or start a vote from one. The page has the lines of one episode,
// all of them are too many for it.
import type { BalanceListId } from "@hype/contracts/balance/lists";
import { filterByWords } from "@hype/contracts/search-words";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useRouter } from "next/navigation";
import { useDeferredValue, useState } from "react";

import { FilterField } from "@/components/items/picker/facet-select";
import { ListBar, ListLine, NoMatch } from "@/components/items/picker/list-bar";
import { RevealEnd, useReveal } from "@/components/site/reveal-end";
import type { OverviewWeapon } from "@/lib/balance/overview";
import { countLabel } from "@/lib/format";

import { OverviewCard } from "./overview-card";
import { episodeHref, type VotesShown } from "./suggestions/vote-links";

const PAGE = 48;

const textOf = ({ name, stats }: OverviewWeapon) =>
	[name, ...stats.map(({ text }) => text)].join(" ");

export function LineOverview({
	episode,
	episodes,
	lines,
	list,
	votes,
}: {
	episode: string;
	episodes: readonly string[];
	/** Of this episode. */
	lines: readonly OverviewWeapon[];
	list: BalanceListId;
	/** The votes above, which another episode keeps. */
	votes: VotesShown;
}) {
	const router = useRouter();
	const [search, setSearch] = useState("");
	const query = useDeferredValue(search);
	const shown = filterByWords(lines, query, textOf);
	const reveal = useReveal(shown.length, PAGE, query);
	const all = countLabel(lines.length, "subtitle");
	return (
		<section aria-labelledby="subtitles" className="mt-10 space-y-4">
			<h2 className="scroll-mt-20 font-semibold text-xl" id="subtitles">
				The subtitles of episode {episode} now
			</h2>
			<div className="space-y-2">
				<ListBar
					extra={(inDrawer) => (
						<FilterField label="Episode" show={inDrawer}>
							<OptionSelect
								aria-label="Episode"
								className={inDrawer ? undefined : "w-40"}
								onValueChange={(next) =>
									router.push(episodeHref(list, next, votes), { scroll: false })
								}
								options={episodes.map((value) => ({
									label: `Episode ${value}`,
									value,
								}))}
								value={episode}
							/>
						</FilterField>
					)}
					filters={[]}
					noun="subtitles"
					onClear={() => setSearch("")}
					search={{
						label: "Search subtitles of this episode",
						onChange: setSearch,
						placeholder: "A few words of the text",
						value: search,
					}}
					shown={shown.length}
				/>
				<ListLine
					status={
						shown.length === lines.length ? all : `${shown.length} of ${all}`
					}
				/>
			</div>
			{shown.length === 0 ? (
				<NoMatch
					onClear={() => setSearch("")}
					title="No subtitle of this episode has these words"
				/>
			) : (
				<ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{shown.slice(0, reveal.shown).map((line) => (
						<OverviewCard key={line.id} list={list} weapon={line} />
					))}
				</ul>
			)}
			<RevealEnd noun="subtitles" reveal={reveal} />
		</section>
	);
}
