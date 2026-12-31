/// <reference types="bun" />

// Regression tests of the a11y sweep for components that render without a
// browser (server markup). Interaction (focus, live announcements, zoom) is
// covered at runtime by e2e/a11y/a11y.spec.ts.

import { describe, expect, test } from "bun:test";
import type { SiteAlert } from "@hype/contracts/admin";
import type { ChatAuthor, ChatMessage } from "@hype/contracts/chat";
import { Alert } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { renderToStaticMarkup } from "react-dom/server";
import { markButtons, SiteAlertCard } from "@/components/admin/site-alert-deck";
import { MessageList, messageEntry } from "@/components/chat/message-list";
import { coinResultText } from "@/components/coinflip/versus";
import { ItemPicture } from "@/components/items/item-picture";
import { ItemTile } from "@/components/items/item-tile";
import { countWords } from "@/components/site/nav-row";
import { bellLabel } from "@/components/site/notifications-bell";
import { ContributorBadge } from "@/components/social/contributor-badge";
import {
	AreaChart,
	BarChart,
	ChartTable,
	MUTED_SERIES_CLASS,
} from "@/components/stats/charts";
import { ariaSort, DataTable, statusText } from "@/components/stats/data-table";
import { focusWasLost } from "@/hooks/use-refocus";

const NATIVE_DISABLED = /\sdisabled=""/;
const TALL_BUTTON = /<button class="[^"]*pointer-coarse:h-11/;
const LOG_ROLE = /role="log"/;
/** The whole of what is drawn is skipped by a screen reader. */
const SKIPPED = /^<span[^>]*\saria-hidden="true"/;
// An avatar link the log would read out (one hidden with aria-hidden is fine).
const AVATAR_LINK =
	/<a(?![^>]*aria-hidden="true")[^>]*href="\/u\/76561198000000001"[^>]*>\s*<span[^>]*data-slot="avatar"/;
describe("notifications bell", () => {
	test("the accessible name carries the unread count", () => {
		expect(bellLabel(0)).toBe("Notifications");
		expect(bellLabel(3)).toBe("Notifications, 3 unread");
		expect(bellLabel(250)).toBe("Notifications, 99+ unread");
	});
});

describe("menu counter", () => {
	test("the words say the number as the badge draws it", () => {
		expect(countWords(0)).toBe("");
		expect(countWords(1)).toBe("1 new item");
		expect(countWords(99)).toBe("99 new items");
		expect(countWords(115)).toBe("99+ new items");
		expect(countWords(115, true)).toBe("something to claim");
	});
});

describe("coinflip", () => {
	test("the landed coin announces who joined and which side won", () => {
		expect(coinResultText(1, "Sir Sandvich", "Pyrolysis")).toBe(
			"Sir Sandvich joined. Red wins. Pyrolysis won."
		);
	});
});

describe("Button", () => {
	test("a disabled button stays focusable (aria-disabled, no native disabled)", () => {
		const html = renderToStaticMarkup(<Button disabled>Add to cart</Button>);
		expect(html).toContain('aria-disabled="true"');
		expect(html).not.toMatch(NATIVE_DISABLED);
	});

	test("opting out keeps the native attribute", () => {
		const html = renderToStaticMarkup(
			<Button disabled focusableWhenDisabled={false}>
				x
			</Button>
		);
		expect(html).toMatch(NATIVE_DISABLED);
	});
});

describe("alerts", () => {
	test("the shared Alert has no implicit role; errors opt in", () => {
		expect(renderToStaticMarkup(<Alert>Static</Alert>)).not.toContain("role=");
		expect(renderToStaticMarkup(<Alert role="alert">Failed</Alert>)).toContain(
			'role="alert"'
		);
	});

	test("the site announcement is a named region, not an alert", () => {
		const alert: SiteAlert = {
			active: true,
			background: "",
			color: "primary",
			icon: "",
			key: "global",
			message: "Hi",
			messageHtml: "<p>Hi</p>",
			title: "Maintenance",
			version: "1",
			videoLink: "",
			videoType: "none",
		};
		const html = renderToStaticMarkup(<SiteAlertCard alert={alert} />);
		expect(html).toContain('<section aria-label="Site announcement"');
		expect(html).not.toContain('role="alert"');
	});

	test("only a link on its own line becomes the announcement's button", () => {
		const link = '<a href="/servers" rel="nofollow">See the servers</a>';
		expect(markButtons(`<p>Twice the XP.</p>\n<p>${link}</p>\n`)).toBe(
			`<p>Twice the XP.</p>\n<p data-cta>${link}</p>\n`
		);
		const inline = `<p>Twice the XP. ${link}</p>\n`;
		expect(markButtons(inline)).toBe(inline);
		const mixed = `<p>${link} and more</p>`;
		expect(markButtons(mixed)).toBe(mixed);
	});
});

describe("stats", () => {
	const data = [
		{ key: "a", label: "Mon", values: { bots: 2, players: 10 } },
		{ key: "b", label: "Tue", values: { bots: 4, players: 12 } },
	];
	const series = [
		{ key: "players", label: "Players" },
		{ key: "bots", label: "Bots", muted: true },
	];

	test("charts have a descriptive name and a data table, and no faint series", () => {
		const bar = renderToStaticMarkup(
			<BarChart data={data} series={series} title="Daily" />
		);
		expect(bar).toContain('aria-label="Daily: Players and Bots, Mon to Tue"');
		expect(bar).toContain("Show data");
		// The table comes when it is opened: closed, it was thousands of elements.
		expect(bar).not.toContain("<table");
		expect(bar).not.toContain("muted-foreground/30");
		expect(MUTED_SERIES_CLASS).toBe("bg-muted-foreground");

		const table = renderToStaticMarkup(
			<ChartTable caption="Daily" data={data} series={series} />
		);
		expect(table).toContain('<caption class="sr-only">Daily</caption>');
		expect(table).toContain(">Tue<");
		expect(table).toContain(">12<");

		const area = renderToStaticMarkup(
			<AreaChart data={data} series={series} title="Last 24 hours" />
		);
		expect(area).not.toContain('aria-label="Chart"');
		expect(area).toContain("Last 24 hours: Players and Bots");
		expect(area).toContain('stroke-dasharray="4 3"');
		expect(area).not.toContain("muted-foreground/50");
	});

	test("sortable headers expose aria-sort; the table has a caption", () => {
		const col = { id: "n", sort: () => 1 };
		expect(ariaSort({ id: "x" }, null)).toBeUndefined();
		expect(ariaSort(col, null)).toBe("none");
		expect(ariaSort(col, { desc: true, id: "n" })).toBe("descending");
		expect(ariaSort(col, { id: "n" })).toBe("ascending");
		expect(statusText(1, 0, 1)).toBe("1 row");
		expect(statusText(120, 1, 3)).toBe("120 rows, page 2 of 3");

		const html = renderToStaticMarkup(
			<DataTable
				caption="Overall leaderboard"
				columns={[
					{
						cell: (r: { n: number }) => r.n,
						header: "N",
						id: "n",
						sort: (r) => r.n,
					},
					{ cell: () => "x", header: "Other", id: "o" },
				]}
				defaultSort={{ desc: true, id: "n" }}
				name="test"
				rowKey={(r) => String(r.n)}
				rows={[{ n: 1 }, { n: 2 }]}
			/>
		);
		expect(html).toContain(
			'<caption class="sr-only">Overall leaderboard</caption>'
		);
		expect(html).toContain('aria-sort="descending"');
		expect(html).toContain('role="status"');
		// A header that sorts is 44px high for a finger.
		expect(html).toMatch(TALL_BUTTON);
	});
});

describe("item tiles", () => {
	const item = { image: "", name: "Card", quality: "Unique" };
	test("a tile with no action and no tooltip is not a button", () => {
		const html = renderToStaticMarkup(<ItemTile item={item} tooltip={false} />);
		expect(html).not.toContain("<button");
		expect(html).toContain('role="img"');
		expect(html).toContain('aria-label="Unique Card"');
	});

	test("a tile with an action stays a button", () => {
		const html = renderToStaticMarkup(
			<ItemTile item={item} onClick={() => undefined} tooltip={false} />
		);
		expect(html).toContain("<button");
	});

	test("a tile says nothing that the words beside it say", () => {
		const all = renderToStaticMarkup(
			<ItemTile beside="name and quality" item={item} tooltip={false} />
		);
		expect(all).toMatch(SKIPPED);
		expect(all).not.toContain("aria-label=");
		expect(
			renderToStaticMarkup(
				<ItemTile beside="name" item={item} tooltip={false} />
			)
		).toContain('aria-label="Unique"');
	});

	test("what only the tile tells is still said", () => {
		const unusual = { id: 13, name: "Burning Flames" };
		const html = renderToStaticMarkup(
			<ItemTile
				beside="name and quality"
				item={{ ...item, unusual }}
				tooltip={false}
			/>
		);
		expect(html).toContain('aria-label="Unusual Effect: Burning Flames"');
		expect(html).not.toMatch(SKIPPED);
	});

	test("a tile that is a button keeps its whole name", () => {
		const html = renderToStaticMarkup(
			<ItemTile
				beside="name and quality"
				item={item}
				onClick={() => undefined}
				tooltip={false}
			/>
		);
		expect(html).toContain("Unique Card");
	});

	test("a picture with its name beside it is skipped, any other has alt text", () => {
		const skipped = renderToStaticMarkup(
			<ItemPicture item={item} nameBeside preview={false} />
		);
		expect(skipped).toMatch(SKIPPED);
		const read = renderToStaticMarkup(
			<ItemPicture item={item} preview={false} />
		);
		expect(read).not.toMatch(SKIPPED);
		expect(read).toContain("Card");
	});
});

describe("the Contributor mark", () => {
	const contributor = {
		repos: [{ commits: 12, repo: "titantf/titan" }],
	};

	test("is named by its role, not by every repository", () => {
		const html = renderToStaticMarkup(
			<ContributorBadge contributor={contributor} />
		);
		expect(html).toContain('aria-label="Contributor"');
		expect(html).not.toContain("titantf/titan");
	});

	test("does not say the word beside it twice", () => {
		const html = renderToStaticMarkup(
			<ContributorBadge contributor={contributor} label />
		);
		expect(html).toContain('<span aria-hidden="true">Contributor</span>');
	});
});

describe("chat", () => {
	const author: ChatAuthor = {
		avatar: "",
		badge: null,
		level: 3,
		levelBucket: 1,
		name: "Pyrolysis",
		nameColor: "",
		steamId: "76561198000000001",
		userId: "u1",
	};
	const msg: ChatMessage = {
		author,
		channel: "global",
		createdAt: new Date(0).toISOString(),
		id: "m1",
		map: "",
		message: "hello there",
		mine: false,
		serverName: "",
		web: true,
	};

	test("only the message list is the live log; each message names its author", () => {
		const html = renderToStaticMarkup(
			<MessageList
				canModerate={false}
				emotes={{}}
				entries={[messageEntry(msg)]}
				onDelete={() => undefined}
				showServer={false}
			/>
		);
		expect(html).toMatch(LOG_ROLE);
		expect(html).toContain('aria-live="polite"');
		expect(html).toContain('<span class="sr-only">Pyrolysis:');
		// The avatar (initials) and the relative time are hidden from the log.
		expect(html).not.toMatch(AVATAR_LINK);
	});
});

describe("focus recovery", () => {
	const body = { isConnected: true } as unknown as Element;
	const removed = { isConnected: false } as unknown as Element;
	const elsewhere = { isConnected: true } as unknown as Element;

	test("moves focus only when its element was removed and focus fell to <body>", () => {
		expect(focusWasLost(body, body, removed)).toBe(true);
		expect(focusWasLost(null, body, removed)).toBe(true);
		// Never focused anything (page load): leave it.
		expect(focusWasLost(body, body, null)).toBe(false);
		// The user moved on.
		expect(focusWasLost(elsewhere, body, removed)).toBe(false);
		// Clicked the page background: the last control still exists.
		expect(focusWasLost(body, body, elsewhere)).toBe(false);
	});
});
