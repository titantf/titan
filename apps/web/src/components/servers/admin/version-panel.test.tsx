/// <reference types="bun" />
// A failed refresh in the background keeps the form on the page.
import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import type { GameVersion } from "../types";
import { VersionPanel } from "./version-panel";

const KEY = ["servers", "admin", "version"];
const LOADED: GameVersion = {
	build: 0,
	buildName: "",
	commit: "",
	major: 9,
	minor: 8,
	required: false,
	revision: 7,
	updatedAt: null,
	version: "9.8.7",
};

test("a loaded version stays when a refresh fails", () => {
	const client = new QueryClient();
	client
		.getQueryCache()
		.build(client, { queryKey: KEY })
		.setState({
			data: LOADED,
			dataUpdatedAt: Date.now(),
			error: new Error("offline"),
			status: "error",
		});
	const html = renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<VersionPanel />
		</QueryClientProvider>
	);
	expect(html).toContain("9.8.7");
	expect(html).toContain("Save");
	expect(html).not.toContain("load the current version");
});
