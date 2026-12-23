import { describe, expect, test } from "bun:test";
import type { EmotesResponse } from "@hype/contracts/chat";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { SAMPLE_EMOTES } from "./chat-samples";
import { EmotesPanel } from "./emotes-dialog";

const draw = (quota: EmotesResponse["quota"]) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<EmotesPanel data={{ items: SAMPLE_EMOTES, quota }} />
		</QueryClientProvider>
	);

describe("EmotesPanel", () => {
	test("adds, lists and stars emotes without the emotes page (#1525)", () => {
		const html = draw({ limit: 10, used: 8 });
		expect(html).toContain("New emote");
		expect(html).toContain("My emotes (8/10)");
		expect(html).toContain("My favourites");
		expect(html).toContain('aria-label="Favourite"');
		expect(html).toContain('aria-label="Search emotes"');
	});

	test("signed out it only lists the emotes", () => {
		const html = draw(null);
		expect(html).toContain("All emotes");
		expect(html).not.toContain("New emote");
		expect(html).not.toContain('aria-label="Favourite"');
	});
});
