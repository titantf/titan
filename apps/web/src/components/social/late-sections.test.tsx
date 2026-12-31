import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { LateSections } from "./late-sections";

test("the server sends the place of the late sections and reads nothing (#4196)", () => {
	const client = new QueryClient();
	const html = renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<LateSections
				player={{ name: "Ada", own: false, steamId: "76561198700000001" }}
				sections={[
					{ card: null, id: "worn" },
					{ card: <p>The badges</p>, id: "badges" },
				]}
			/>
		</QueryClientProvider>
	);
	expect(html).toContain('aria-busy="true"');
	// Less than a screen on a phone, and the cards push away what is under it.
	expect(html).toContain("max-lg:min-h-svh");
	// Shown now, it would be pushed down when the card above it comes.
	expect(html).not.toContain("The badges");
	expect(client.isFetching()).toBe(0);
});
