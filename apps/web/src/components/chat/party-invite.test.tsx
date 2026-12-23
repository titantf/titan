/// <reference types="bun" />

// Party invites (#494): the Join button on the invite's notification, and
// Join or Invite on a party of the board.
import { describe, expect, test } from "bun:test";
import type { LfgParty } from "@hype/contracts/chat";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ME_QUERY_KEY } from "@/lib/live/query-keys";

import { PartyInviteAnswer } from "./party-invite-answer";
import { PartyJoin } from "./party-join";
import { partyLedBy } from "./use-party-invite";

const LEADER = "76561198000000001";
const VIEWER = "76561198000000002";

const party = (steamId: string, title = "Payload night") =>
	({
		createdAt: "2026-12-23T10:00:00.000Z",
		description: "",
		expiresAt: "2026-12-23T16:00:00.000Z",
		id: `party-${steamId}`,
		leader: { name: "Scout", steamId },
		players: 5,
		tags: [],
		title,
		voice: false,
	}) as unknown as LfgParty;

const html = (node: ReactNode, open: LfgParty | null = null) => {
	const client = new QueryClient();
	client.setQueryData(["lfg", "led-by", LEADER], open);
	client.setQueryData(ME_QUERY_KEY, { profile: { steamId: VIEWER } });
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>{node}</QueryClientProvider>
	);
};

const answer = (type: string, open: LfgParty | null) =>
	html(
		<PartyInviteAnswer
			notice={{ actor: { avatar: null, name: "Scout", steamId: LEADER }, type }}
			onAnswered={() => undefined}
		/>,
		open
	);

describe("the invite's notification", () => {
	test("joins the leader's party while it is open", () => {
		const open = answer("lfg.invite", party(LEADER));
		expect(open).toContain(`steam://friends/add/${LEADER}`);
		expect(open).toContain("Join on Steam");
	});

	test("is plain history once the party is gone", () => {
		expect(answer("lfg.invite", null)).toBe("");
	});

	test("other notifications get no Join button", () => {
		expect(answer("guild.invite", party(LEADER))).toBe("");
	});
});

describe("a party on the board", () => {
	test("someone else's is joined, your own invites", () => {
		const other = html(<PartyJoin party={party(LEADER)} />);
		expect(other).toContain(`steam://friends/add/${LEADER}`);
		const own = html(<PartyJoin party={party(VIEWER)} />);
		expect(own).not.toContain("steam://");
		expect(own).toContain("Invite a player to Payload night");
	});

	test("a party that only mentions the SteamID is not theirs", () => {
		const mentions = party(VIEWER, `with ${LEADER}`);
		expect(partyLedBy([mentions], LEADER)).toBeNull();
		expect(partyLedBy([mentions, party(LEADER)], LEADER)?.id).toBe(
			`party-${LEADER}`
		);
	});
});
