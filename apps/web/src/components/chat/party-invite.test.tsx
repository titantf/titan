/// <reference types="bun" />

// Join right on a party invite's notification (titantf/titan#2202): there
// while the invite is open, gone when it is over.
import { describe, expect, test } from "bun:test";
import type { PartyInvite } from "@hype/contracts/party";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { ME_QUERY_KEY } from "@/lib/live/query-keys";

import { invitedTo, PartyInviteAnswer } from "./party-invite-answer";

const PARTY = "665000000000000000000001";
const VIEWER = "76561198000000002";

const invite: PartyInvite = {
	asked: false,
	count: 1,
	from: "Scout",
	hidden: 0,
	id: PARTY,
	joinMode: "invite",
	leader: null,
	map: "",
	people: [],
	size: 12,
	target: null,
	title: "",
	until: "2026-12-26T10:10:00.000Z",
};

const answer = (
	invites: PartyInvite[],
	type = "party.invite",
	partyId = PARTY
) => {
	const client = new QueryClient();
	client.setQueryData(["servers", "party"], { invites, party: null });
	client.setQueryData(ME_QUERY_KEY, { profile: { steamId: VIEWER } });
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<PartyInviteAnswer
				notice={{ partyId, type }}
				onAnswered={() => undefined}
			/>
		</QueryClientProvider>
	);
};

describe("the invite's notification", () => {
	test("joins the party while the invite is open", () => {
		expect(answer([invite])).toContain("Join party");
	});

	test("is plain history once the invite is over", () => {
		expect(answer([])).toBe("");
		expect(answer([invite], "party.invite", "665000000000000000000002")).toBe(
			""
		);
	});

	test("other notifications get no Join button", () => {
		expect(answer([invite], "guild.invite")).toBe("");
		// The board that was here before the parties: only a link.
		expect(answer([invite], "lfg.invite")).toBe("");
	});

	test("an invite without its party has no button", () => {
		expect(invitedTo({ type: "party.invite" })).toBeNull();
	});
});
