/// <reference types="bun" />
// The loading screen of the MvM records: a map's missions keep that map's name.
import { expect, test } from "bun:test";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { MissionsLoadingView } from "./missions-loading-view";

const draw = (query: string) =>
	renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<SearchParamsContext.Provider value={new URLSearchParams(query)}>
				<MissionsLoadingView cards={<i>cards</i>} overview={<i>overview</i>} />
			</SearchParamsContext.Provider>
		</AppRouterContext.Provider>
	);

test("the records of every map", () => {
	expect(draw("")).toBe("<i>overview</i>");
});

test("one map's missions have its name and the way back", () => {
	const html = draw("map=mvm_coaltown");
	expect(html).toContain("Coal Town");
	expect(html).toContain("All maps");
	expect(html).toContain("<i>cards</i>");
	expect(html).not.toContain("overview");
});
