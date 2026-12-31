/// <reference types="bun" />

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { NoMatches, SearchSummary } from "./list-search-states";

const words = (count: number) =>
	renderToStaticMarkup(
		<SearchSummary
			clearHref="/missions/runs"
			count={count}
			noun={["run", "runs"]}
			query=" decoy "
		/>
	);

test("one result matches, more results match", () => {
	expect(words(1)).toContain("1 run matches “decoy”");
	expect(words(2)).toContain("2 runs match “decoy”");
	expect(words(0)).toContain("0 runs match “decoy”");
});

test("the button names the whole list, or where else there are matches", () => {
	const empty = (clearLabel?: string) =>
		renderToStaticMarkup(
			<NoMatches
				clearHref="/commands"
				clearLabel={clearLabel}
				query="bounty"
				what="commands of this type"
			/>
		);
	expect(empty()).toContain("No commands of this type match “bounty”");
	expect(empty()).toContain("Show all commands of this type");
	expect(empty("Show 4 in all types")).toContain("Show 4 in all types");
});
