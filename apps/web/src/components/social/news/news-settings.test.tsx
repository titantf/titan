import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { NewsSettingsRows } from "@/components/social/news/news-settings";
import type { NewsPrefs } from "@/components/social/news/types";

const nothing = () => undefined;
const draw = (prefs: NewsPrefs) =>
	renderToStaticMarkup(
		<NewsSettingsRows
			onHideAllChange={nothing}
			onUnmute={nothing}
			prefs={prefs}
		/>
	);

describe("NewsSettingsRows", () => {
	test("offers the switch and one Unmute for each muted bot", () => {
		const html = draw({
			hideAll: false,
			muted: [{ id: "b1", name: "TF2 blog", picture: null, slug: "tf2-blog" }],
		});
		expect(html).toContain('aria-label="Show news posts"');
		expect(html).toContain("Turn this off to hide every news post");
		expect(html).toContain('aria-label="Unmute TF2 blog"');
		expect(html).toContain('href="/bots/tf2-blog"');
		// Everything is set right here: no link to a settings page (#1525).
		expect(html).not.toContain("/settings");
	});

	test("says that news is hidden, and how to mute one bot", () => {
		const html = draw({ hideAll: true, muted: [] });
		expect(html).toContain("No news post shows in your feed");
		expect(html).toContain("None. To mute one bot");
	});
});
