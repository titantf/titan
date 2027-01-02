/// <reference types="bun" />
// Pet stadiums (#3613): what the page offers a player, and what it shows of a
// stadium, its battles and the guild ranking.
import { describe, expect, test } from "bun:test";
import type { StadiumDetail } from "@hype/contracts/pets/stadiums-api";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { Battles, History } from "./stadium-log";
import { StadiumView } from "./stadium-view";
import {
	BATTLE_TERMS,
	cannotFight,
	STADIUM_TERMS,
	stadiumMove,
} from "./stadium-words";
import { GuildRanking, StadiumCard } from "./stadiums-view";

const NOW = "2026-12-28T12:00:00.000Z";
const LATER = "2026-12-28T12:20:00.000Z";

const GUILD = {
	color: "#3b82f6",
	emblem: "shield",
	guildXp: 0,
	id: "6b17c15cc0fdef37b62c0001",
	name: "The Kennel",
	pattern: null,
	tag: "PETS",
};

const PET = {
	colour: "",
	effect: "",
	gender: "female",
	generation: 1,
	name: "Rex",
	rarity: "Rare",
	serial: 7,
	size: 100,
	skin: 0,
	species: 1,
	speciesName: "Seal",
	unusual: null,
} as const;

const YOU = {
	barredUntil: null,
	here: true,
	inGuild: false,
	own: false,
	todayCents: 0,
};

const HELD: StadiumDetail = {
	battles: [],
	defenders: [
		{
			food: 62.5,
			homeAt: "2026-12-29T00:00:00.000Z",
			mine: false,
			pet: PET,
			placedAt: NOW,
			player: null,
			power: 200,
		},
	],
	file: "pl_upward",
	heldSince: "2026-12-28T09:00:00.000Z",
	history: [],
	holder: { guild: GUILD, player: null },
	inRotation: true,
	lead: PET,
	map: "pl_upward",
	name: "Upward",
	now: NOW,
	pets: 1,
	playing: 3,
	protectedUntil: null,
	today: false,
	you: YOU,
};

const FREE: StadiumDetail = {
	...HELD,
	defenders: [],
	heldSince: null,
	holder: null,
	lead: null,
	pets: 0,
};

const html = (node: Parameters<typeof renderWithSwitches>[0]) =>
	renderWithSwitches(node, allSwitches(true));

describe("what a player can do", () => {
	test("take a free one, challenge a held one, join their guild", () => {
		expect(stadiumMove(FREE).kind).toBe("enter");
		expect(stadiumMove(HELD).kind).toBe("challenge");
		expect(stadiumMove({ ...HELD, you: { ...YOU, own: true } }).kind).toBe(
			"enter"
		);
	});

	test("nothing signed out, off the map, or with a pet in there", () => {
		expect(stadiumMove({ ...HELD, you: null }).kind).toBe("no");
		expect(stadiumMove({ ...HELD, you: { ...YOU, here: false } })).toEqual({
			help: "servers",
			kind: "no",
			text: "Join a Titan server that plays Upward to take part.",
		});
		expect(stadiumMove({ ...HELD, inRotation: false })).toEqual({
			kind: "no",
			text: "No Titan server plays Upward any more, so nobody can take part.",
		});
		const defenders = HELD.defenders.map((one) => ({ ...one, mine: true }));
		expect(
			stadiumMove({ ...HELD, defenders, you: { ...YOU, own: true } }).kind
		).toBe("no");
	});

	test("wait after a change of hands and after a loss", () => {
		expect(stadiumMove({ ...HELD, protectedUntil: LATER })).toMatchObject({
			kind: "wait",
			until: LATER,
		});
		expect(
			stadiumMove({ ...FREE, you: { ...YOU, barredUntil: LATER } })
		).toMatchObject({ kind: "wait", until: LATER });
	});

	test("a baby and a hungry pet stay out", () => {
		const now = new Date(NOW);
		expect(cannotFight({ food: 80, grownAt: null }, now)).toBeNull();
		expect(cannotFight({ food: 20, grownAt: null }, now)).toContain("Hungry");
		expect(
			cannotFight({ food: 80, grownAt: "2026-12-30T12:00:00.000Z" }, now)
		).toContain("A baby until");
	});
});

describe("the box to take part", () => {
	const page = (you: StadiumDetail["you"], over?: Partial<StadiumDetail>) =>
		html(<StadiumView initial={{ ...FREE, ...over, you }} />);

	test("says what a pet earns and what it needs", () => {
		expect(STADIUM_TERMS).toContain("$0.10 for its first full hour");
		expect(STADIUM_TERMS).toContain("$0.02 more");
		expect(STADIUM_TERMS).toContain("up to $0.30 an hour");
		expect(STADIUM_TERMS).toContain("30% food");
		expect(page({ ...YOU, here: false })).toContain(STADIUM_TERMS);
	});

	test("shows how strong each guard is, and no stat nobody knows", () => {
		const held = page(YOU, HELD);
		expect(held).toContain("Strength 200 of ");
		expect(held).not.toContain("Attack 0");
		expect(held).toContain("63% food, fights at 81%");
	});

	test("says that one pet stays after a won battle", () => {
		expect(BATTLE_TERMS).toContain("15% food");
		expect(BATTLE_TERMS).toContain("the strongest of your pets");
	});

	test("shows the servers only where joining one helps", () => {
		expect(page({ ...YOU, here: false })).toContain("See the servers");
		expect(page({ ...YOU, here: false }, { inRotation: false })).not.toContain(
			"See the servers"
		);
	});

	test("has a sign-in button for a player who is signed out", () => {
		const out = page(null);
		expect(out).toContain("Sign in with Steam");
		expect(out).not.toContain("See the servers");
	});
});

describe("what it shows", () => {
	test("a card names the holder and the pet, or says it is free", () => {
		const held = html(<StadiumCard row={HELD} />);
		expect(held).toContain("The Kennel");
		expect(held).toContain("Rex leads 1 pet");
		expect(held).toContain("3 players on this map now");
		expect(html(<StadiumCard row={FREE} />)).toContain("Free.");
	});

	test("the stadium of the day says so on its card", () => {
		const words = "Double credits today";
		expect(html(<StadiumCard row={FREE} />)).not.toContain(words);
		expect(html(<StadiumCard row={{ ...FREE, today: true }} />)).toContain(
			words
		);
	});

	test("two maps of one name are told apart", () => {
		const card = (map: string) =>
			html(<StadiumCard row={{ ...FREE, file: map, map, name: "2Fort" }} />);
		expect(card("ctf_2fort")).toContain("Capture the Flag");
		// No mode of ours: the name of its file.
		expect(card("gg_2fort")).toContain(">gg_2fort<");
	});

	test("the battles, the holders before and the ranking", () => {
		const battles = html(
			<Battles
				battles={[
					{
						at: NOW,
						challenger: null,
						rounds: [
							{
								challenger: "Waddles",
								defender: "Rex",
								healthLeft: 12,
								won: true,
							},
						],
						won: true,
					},
				]}
			/>
		);
		expect(battles).toContain("Won 1 to 0 and took the stadium");
		expect(battles).toContain("Waddles beat Rex");
		const past = html(
			<History
				history={[
					{
						from: "2026-12-28T09:00:00.000Z",
						guildName: "Old Guild",
						holder: { guild: null, player: null },
						to: NOW,
					},
				]}
				now={NOW}
			/>
		);
		expect(past).toContain("Old Guild");
		expect(past).toContain("3 h");
		expect(
			html(<GuildRanking guilds={[{ guild: GUILD, held: 2, hours: 40 }]} />)
		).toContain("40 hours, holds 2 now");
	});
});
