// The staff alert of a new map request (#1339). Nothing reaches Discord.
import { expect, test } from "bun:test";

import { mapRequestAlert, mapRequestMessage } from "./map-request-alert";

test("a map request's alert names the map and links to its conversation", () => {
	const request = {
		mapName: "pl_upward",
		number: 41,
		reason: "Please add it",
		type: "Map Addition" as const,
	};
	const alert = mapRequestAlert(request);
	expect(alert).toMatchObject({
		path: "/admin/servers/maps/requests/41",
		title: "New map request: pl_upward (Map Addition)",
	});
	// What the player wrote stays on the site.
	expect(JSON.stringify(alert)).not.toContain("Please add it");
});

const webhookPost = (link: string, reason: string) =>
	mapRequestMessage(
		{ link, mapName: "pl", number: 41, reason, type: "Map Addition" },
		"https://titan.tf"
	).embeds?.[0];

test("the webhook's post is never cut through an emoji", () => {
	// Discord refuses a whole message with half a character in it.
	expect(webhookPost("", `${"a".repeat(249)}😀 please`)).toMatchObject({
		description: `${"a".repeat(249)}…`,
		url: "https://titan.tf/admin/servers/maps/requests/41",
	});
});

test("a long link stays whole and does not hide the reason", () => {
	const path = `/maps/${"b".repeat(400)}/end`;
	const post = webhookPost(`https://example.com${path}`, "# [Please](add it)");
	expect(post?.description).toContain(`${path}\n\n`);
	// Escaped: no heading and no link with a false label.
	expect(post?.description).toEndWith("\\# \\[Please\\]\\(add it\\)");
});
