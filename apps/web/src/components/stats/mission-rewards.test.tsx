// What the pages say about the rewards of a run (#1980).
import { describe, expect, test } from "bun:test";
import type { MissionTimeMission } from "@hype/contracts/mission-times";
import { MVM_RATING, MVM_RECORD_REWARDS } from "@hype/game-contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { MissionRewards } from "./mission-rewards";
import { Earned } from "./mission-team";

const { weekly } = MVM_RECORD_REWARDS;

const mission = (id: string, tier: MissionTimeMission["tier"]) =>
	({ id, map: "mvm_x", name: id, tier }) as MissionTimeMission;

const page = (
	one: MissionTimeMission,
	missions: MissionTimeMission[],
	starTimes = true,
	client = new QueryClient()
) =>
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<MissionRewards mission={one} missions={missions} starTimes={starTimes} />
		</QueryClientProvider>
	);

describe("the rewards of a mission", () => {
	const a = mission("a", "normal");
	const b = mission("b", "expert");
	const other = mission("c", "other");

	test("are listed with their XP and chests", () => {
		const html = page(a, [a, b, other]);
		for (const text of [
			"+500 XP",
			"+2,000 XP and an Epic Chest",
			"+100 XP each, up to 1,000 XP",
			"+20 XP or +100 XP each, up to 500 XP",
			"1st place of the week",
			"2nd to 3rd place of the week",
			"4th to 10th place of the week",
			"+1,000 XP and a Rare Chest",
			"Common Chest",
			"5 stars on both missions of this map give a Legendary Chest.",
			`Best times pay in up to ${MVM_RATING.paidPerDay} missions a day (UTC).`,
			`boards with at least ${weekly.minPlayers} players that week, for your best ${weekly.most} boards.`,
		]) {
			expect(html).toContain(text);
		}
		// Signed out: nobody's stars.
		expect(html).not.toContain("Still to get");
	});

	test("say so while the mission has no star times", () => {
		const note = "This mission has no star times yet";
		expect(page(a, [a, b])).not.toContain(note);
		const html = page(a, [a, b], false);
		expect(html).toContain(note);
		expect(html).toContain("after 10 finished runs");
	});

	test("are one short line for a mission that is too short", () => {
		const short = { ...b, tooShort: true };
		const html = page(short, [a, short]);
		expect(html).toContain("This mission is too short for rewards.");
		for (const text of [
			"Chest",
			"XP each",
			"place of the week",
			"How rewards",
		]) {
			expect(html).not.toContain(text);
		}
		// The others of its map do not need it.
		const third = mission("d", "advanced");
		expect(page(a, [a, short, third])).toContain("on both missions");
		expect(page(a, [a, short])).not.toContain("Legendary");
	});

	test("mark the chests you got, not the stars of a run that paid none", () => {
		const client = new QueryClient();
		client.setQueryData(["stats", "leaderboards", "missions", "mine"], {
			items: [{ id: "a", paid: [2], stars: { bestSeconds: 4 } }],
		});
		const count = (one: MissionTimeMission, text: string) =>
			page(one, [a, b], true, client).split(text).length - 1;
		expect(count(a, "You have it")).toBe(1);
		expect(count(a, "Still to get")).toBe(3);
		expect(count(b, "Still to get")).toBe(4);
	});

	test("leave missions nobody can play out of the map reward", () => {
		const gone = { ...b, unused: true };
		const third = mission("d", "advanced");
		expect(page(a, [a, gone, third])).toContain("on both missions");
		expect(page(a, [a, gone])).not.toContain("Legendary");
		expect(page(gone, [a, gone, third])).not.toContain("Legendary");
	});

	test("have no map reward for a mission alone or on none of our lists", () => {
		expect(page(a, [a, other])).not.toContain("Legendary");
		expect(page(other, [a, b, other])).not.toContain("Legendary");
	});
});

test("a run says what it gave, and nothing when it gave nothing", () => {
	const html = renderToStaticMarkup(
		<Earned rewards={["New PR, 12.4 s faster: +500 XP"]} />
	);
	expect(html).toContain("New PR, 12.4 s faster: +500 XP");
	expect(renderToStaticMarkup(<Earned />)).toBe("");
});
