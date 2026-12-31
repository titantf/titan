/// <reference types="bun" />

// The line with the ban stands in for a folded case only: on an open appeal it
// went away when the case landed, and the page moved (#5643).
import { describe, expect, test } from "bun:test";
import type { AdminBanAppealRow } from "@hype/contracts/admin-ban-appeals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { AppealCard } from "./ban-appeal-card";

const NO_BAN = "Ban not recorded";

const ROW: AdminBanAppealRow = {
	ban: null,
	createdAt: "2026-07-01T12:00:00.000Z",
	id: "65f000000000000000000001",
	lastMessageAt: "2026-07-01T12:00:00.000Z",
	number: 12,
	player: {
		avatar: null,
		id: "65f000000000000000000002",
		name: "Scout",
		role: "user",
		steamId: "76561198000000001",
	},
	status: "new",
	waiting: true,
};

const card = (status: AdminBanAppealRow["status"]) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<AppealCard root={false} row={{ ...ROW, status }} />
		</QueryClientProvider>
	);

describe("AppealCard before its case is loaded", () => {
	test("an open appeal has no line that goes away again", () => {
		expect(card("new")).not.toContain(NO_BAN);
	});

	test("a decided one says which ban it was", () => {
		const page = card("denied");
		expect(page).toContain(NO_BAN);
		expect(page).toContain("Show the case");
	});
});
