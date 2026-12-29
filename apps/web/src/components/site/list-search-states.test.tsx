/// <reference types="bun" />

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { SearchSummary } from "./list-search-states";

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
