/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { mineHref } from "./mine-list";
import { useMineFilters } from "./use-mine-filters";

function Shown() {
	const [filters] = useMineFilters();
	return <p>{mineHref(filters).replaceAll("&", " ")}</p>;
}

const at = (search: string) =>
	renderToStaticMarkup(
		<SearchParamsContext.Provider value={new URLSearchParams(search)}>
			<Shown />
		</SearchParamsContext.Provider>
	);

describe("My pets", () => {
	test("opens with the search and filters of the address", () => {
		expect(at("q=rex&status=worn&shiny=1&sort=name")).toBe(
			"<p>/pets/mine?q=rex shiny=1 sort=name status=worn</p>"
		);
	});

	test("shows every pet without them", () => {
		expect(at("")).toBe("<p>/pets/mine</p>");
	});
});
