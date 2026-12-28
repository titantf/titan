/// <reference types="bun" />
// What a player reads of a pet (#1608): its facts in the item window, a food
// with its count, the odds before an egg is hatched, and each refusal.
import { describe, expect, test } from "bun:test";
import type { BulkDrop, BulkJob } from "@hype/contracts/bulk-jobs";
import { PETS_PUBLIC } from "@hype/contracts/pets";
import type {
	OwnPet,
	PetFoodStock,
	PetLookOption,
	PetOddsResponse,
	PetTitleStock,
} from "@hype/contracts/pets/api";
import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import { Dialog } from "@hype/ui/components/dialog";

import { InspectBody } from "@/components/inventory/inspect-dialog";
import type { InspectResult, InventoryRow } from "@/components/inventory/types";
import { asPresent } from "@/components/items/present";
import { ApiError } from "@/lib/api-client";
import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";
import type { Me } from "@/lib/types";

import { EggOddsNote } from "./egg-odds-note";
import { EggsResult } from "./eggs-result";
import { PetBriefs } from "./pet-brief";
import { PetFood } from "./pet-care";
import { PetFacts } from "./pet-facts";
import { PetLookList } from "./pet-look-dialog";
import { PetOdds } from "./pet-odds";
import { PetActions, PetPanel } from "./pet-panel";
import { PetTitleChoices } from "./pet-title-dialog";
import { PET_NAME_RULE, petRefusal } from "./pet-words";

const REX: PetCopyView = {
	born: "2026-12-01T00:00:00.000Z",
	colour: "74C0FC",
	effect: "unusual_calmsnowfall_parent",
	gender: "female",
	generation: 1,
	grownAt: null,
	hunger: "hungry",
	level: 4,
	litters: 0,
	mood: "playful",
	name: "Rex",
	parents: [],
	perks: [
		{ key: "xp", tenths: 27 },
		{ key: "credits", tenths: 18 },
	],
	rarity: "Rare",
	restsUntil: null,
	size: 110,
	skin: 0,
	species: 1,
	speciesName: "Seal",
	stats: { attack: 60, defence: 48, health: 52 },
	title: "",
};

const PET: InventoryRow = {
	count: 1,
	description: "",
	favourite: false,
	function: "",
	id: "6b17c15cc0fdef37b62cd289",
	image: "",
	itemId: "6b17c15cc0fdef37b62cd290",
	legacyId: null,
	limited: false,
	name: "Seal",
	pet: REX,
	price: 0,
	quality: "Rare",
	sale: 0,
	serial: 12_045,
	type: "Pet",
};
const EGG: InventoryRow = {
	...PET,
	name: "Pet Egg",
	pet: null,
	type: "Pet Egg",
};

const OWNER: InspectResult["owner"] = {
	avatar: "",
	isOwner: true,
	maxSlots: 0,
	name: "Scout",
	privateInventory: false,
	privateProfile: false,
	steamId: "76561190000000000",
};

/** A shared `Button` that is off keeps focus, so it is never natively disabled. */
const FEED_OFF = 'aria-disabled="true"';

const nothing = () => undefined;
const render = (node: React.ReactNode) =>
	renderWithSwitches(node, allSwitches(true));

/** The same, signed in with `role`. */
const renderAs = (role: string, node: React.ReactNode) =>
	renderWithSwitches(node, allSwitches(true), { user: { role } } as Me);

const TAGS = /<[^>]+>/g;

describe("the facts of a pet", () => {
	test("are a list of labels and values", () => {
		const html = render(<PetFacts pet={REX} />);
		for (const text of [
			"Seal",
			"Rare",
			"♀ Female",
			"1 December",
			"Rex",
			"Hungry, half of its perks",
			"+2.7% XP, +1.8% credits",
			"Playful",
			"Blue",
			"110%",
			"Calm Snowfall",
		]) {
			expect(html).toContain(text);
		}
		expect(html).toContain("<dl");
		expect(html).not.toContain("Parents");
	});

	test("stand in the item window, without the button that wears any copy", () => {
		const html = render(
			<Dialog open>
				<InspectBody
					actions={{
						equipSlots: [
							{ category: "pet", group: "Pet", label: "Pet", slot: 84 },
						],
						preview: false,
						primary: null,
						sellable: false,
						sellPrice: 0,
					}}
					item={asPresent(PET)}
					onDone={nothing}
					owner={OWNER}
				/>
			</Dialog>
		);
		expect(html).toContain("Personality");
		expect(html).toContain("Playful");
		expect(html).not.toContain("Equip</button>");
	});
});

describe("feeding", () => {
	const FOODS: PetFoodStock[] = [
		{ count: 3, fill: 35, item: null, key: "fishcake", name: "Fishcake" },
		{ count: 0, fill: 20, item: null, key: "bread", name: "Bread" },
		{ count: 1, fill: 50, item: null, key: "sandvich", name: "Sandvich" },
	] as never;
	const own = (fed: number) =>
		({ ...REX, favouriteFood: "sandvich", food: fed }) as unknown as OwnPet;
	const food = (pet: OwnPet | null, foods = FOODS) =>
		render(<PetFood foods={foods} own={pet} petId={PET.id} />);

	test("shows each food you have, how many and what it fills", () => {
		const html = food(own(40));
		expect(html).toContain("You have 3, fills 35%");
		expect(html).toContain("You have 1, fills 75%, its favourite");
		expect(html).toContain('aria-label="Feed Fishcake"');
		expect(html).not.toContain("Bread");
		expect(html).toContain("40%");
		expect(html).not.toContain(FEED_OFF);
	});

	test("says when the pet is full and when there is no food", () => {
		const full = food(own(100));
		expect(full).toContain("Your pet is full.");
		expect(full).toContain(FEED_OFF);
		const none = food(own(40), []);
		expect(none).toContain("You have no pet food.");
		expect(none).toContain('href="/shop?');
	});
});

describe("the titles for a pet (#1949)", () => {
	const TITLES: PetTitleStock[] = [
		{ colour: "FFFFFF", id: "a", onPet: PET.id, text: "Loud Lunchbox" },
		{
			colour: "4BDEFF",
			id: "b",
			onPet: "another",
			text: "Tiny Terror",
			unusual: { id: 13, name: "Burning Flames" },
		},
	] as never;
	const choices = (own: OwnPet | null, titles = TITLES) =>
		render(
			<PetTitleChoices
				disabled={false}
				onPick={nothing}
				own={own}
				petId={PET.id}
				titles={titles}
			/>
		);

	test("are your items and what it earned, with the one it has on", () => {
		const html = choices({
			...REX,
			earnedTitles: ["level-10"],
			title: null,
		} as unknown as OwnPet);
		for (const text of [
			"Top Of The Class",
			"Reach level 10",
			"Loud Lunchbox",
			"color:#4BDEFF",
			"Unusual: Burning Flames. On another pet, moves here",
		]) {
			expect(html).toContain(text);
		}
		expect(html.split('aria-pressed="true"').length - 1).toBe(1);
	});

	test("lead to the shop when there are none", () => {
		expect(choices(null, [])).toContain('href="/shop?category=Pet+Title"');
	});
});

describe("the look of a pet", () => {
	const options = (member: boolean): PetLookOption[] => [
		{
			id: 46,
			name: "Scout",
			owned: true,
			picture: "art/pets/items/scout.webp",
			plus: false,
		},
		{
			id: 55,
			name: "Yeti",
			owned: member,
			picture: "art/pets/items/yeti.webp",
			plus: true,
		},
	];
	const list = (member: boolean, look: number | null) =>
		render(
			<PetLookList
				busy={false}
				look={look}
				onPick={nothing}
				options={options(member)}
			/>
		);
	/** The opening tag of the button with this name. */
	const button = (html: string, name: string) =>
		html
			.split("<button")
			.find((part) => part.split("</button>")[0]?.includes(name))
			?.split(">")[0] ?? "";

	test("only a skin the player owns can be picked", () => {
		const html = list(false, 46);
		expect(button(html, "Scout")).toContain('aria-pressed="true"');
		expect(button(html, "Scout")).not.toContain("disabled=");
		expect(button(html, "Its own look")).toContain('aria-pressed="false"');
		expect(button(html, "Yeti")).toContain('disabled=""');
		expect(html).toContain('href="/plus"');
	});

	test("Titan+ has every skin", () => {
		const html = list(true, null);
		expect(html).not.toContain('disabled=""');
		expect(html).not.toContain('href="/plus"');
		expect(button(html, "Its own look")).toContain('aria-pressed="true"');
	});

	test("a pick that waits for Titan+ says so", () => {
		expect(list(false, 55)).toContain("You picked Yeti.");
		expect(list(true, 55)).not.toContain("You picked");
	});
});

test("the odds name every rarity and what else is rolled", () => {
	const odds: PetOddsResponse = {
		colourPct: 50,
		perks: ["xp", "credits"],
		rarities: [
			{ chancePct: 50, effectPct: 2, rarity: "Common", secondPerkPct: 0 },
			{ chancePct: 0.6, effectPct: 70, rarity: "Mythic", secondPerkPct: 100 },
		],
		skinPct: 35,
		species: [
			{ chancePct: 50, id: 1, name: "Seal" },
			{ chancePct: 50, id: 5, name: "Baby Seal" },
		],
		unusual: { chancePct: 1, effects: 240 },
	} as never;
	const html = render(<PetOdds odds={odds} />);
	for (const text of [
		"Common",
		"Mythic",
		"0.6%",
		"2 species",
		"XP, credits",
		"Unusual",
		"one of 240 TF2 effects",
	]) {
		expect(html).toContain(text);
	}
});

describe("before a pet or an egg is bought", () => {
	test("an egg has its odds where it is sold, and nothing else has them", () => {
		expect(render(<EggOddsNote fn="" type="Pet Egg" />)).toContain(
			"What can hatch"
		);
		for (const type of ["Pet", "Pet Food", "Miscellaneous", null]) {
			expect(render(<EggOddsNote fn="" type={type} />)).toBe("");
		}
	});

	test("an offer names its pets with their genes and hunger", () => {
		const html = render(
			<PetBriefs
				entries={[
					{ inventoryItemId: "a", item: PET },
					{ inventoryItemId: "b", item: EGG },
					{ inventoryItemId: "c", item: null },
				]}
			/>
		);
		expect(html.split("<li").length - 1).toBe(1);
		for (const text of ["Seal", "Rex", "Level 4", "Playful", "+2.7% XP"]) {
			expect(html).toContain(text);
		}
		expect(
			render(<PetBriefs entries={[{ inventoryItemId: "b", item: EGG }]} />)
		).toBe("");
	});
});

describe("the owner's card", () => {
	const props = { onDone: nothing, owned: true };

	test("offers the egg with its odds first", () => {
		expect(render(<PetActions {...props} item={EGG} />)).toContain(
			"See odds and hatch"
		);
	});

	test("of a food and of a pet title read your pets first (#2060)", () => {
		const food = { ...EGG, function: "PetFood_bread", type: "Pet Food" };
		const title = { ...EGG, function: "E7B53B", type: "Pet Title" };
		for (const item of [food, title]) {
			expect(render(<PetActions {...props} item={item} />)).toContain(
				'data-slot="skeleton"'
			);
		}
	});

	test("waits for the release, and is never someone else's", () => {
		const own = render(<PetPanel {...props} item={EGG} />);
		expect(own.includes("See odds and hatch")).toBe(PETS_PUBLIC);
		const theirs = render(<PetPanel {...props} item={EGG} owned={false} />);
		expect(theirs).not.toContain("See odds and hatch");
		expect(theirs.includes("What can hatch")).toBe(PETS_PUBLIC);
		expect(render(<PetPanel {...props} item={PET} owned={false} />)).toBe("");
	});

	test("staff have it before the release, a signed-in player does not", () => {
		const own = <PetPanel {...props} item={EGG} />;
		expect(renderAs("mod", own)).toContain("See odds and hatch");
		expect(renderAs("user", own).includes("See odds and hatch")).toBe(
			PETS_PUBLIC
		);
		const theirs = <PetPanel {...props} item={EGG} owned={false} />;
		expect(renderAs("mod", theirs)).toContain("What can hatch");
	});
});

// Rendered without a browser there is no motion, as with reduced motion, low
// performance mode or the skip choice: the pet is there at once (#1997).
describe("what hatched, without the animation", () => {
	const SEAL: BulkDrop = {
		bonus: false,
		copyId: PET.id,
		count: 1,
		item: PET,
		key: `copy:${PET.id}`,
		level: null,
		pet: REX,
		unusual: null,
	};
	const result = (over: Partial<BulkJob>) =>
		render(
			<Dialog open>
				<EggsResult
					job={{
						auto: false,
						best: SEAL,
						createdAt: "2026-12-25T00:00:00.000Z",
						done: 1,
						failed: [],
						finishedAt: "2026-12-25T00:00:01.000Z",
						id: "6b17c15cc0fdef37b62cd291",
						kind: "eggs",
						label: null,
						play: null,
						reel: true,
						retrying: false,
						seen: false,
						status: "done",
						stopping: false,
						total: 1,
						...over,
					}}
					lines={<p>What did not hatch</p>}
					onClose={nothing}
					onInspect={nothing}
				>
					<p>Every pet</p>
				</EggsResult>
			</Dialog>
		);
	const words = (html: string) => html.replaceAll(TAGS, "");

	test("one egg: its pet with its facts, colour and size", () => {
		const html = result({});
		expect(words(html)).toContain("You hatched a Rare Seal");
		expect(html).toContain("It is in your inventory.");
		expect(html).toContain("Playful");
		expect(html).toContain("width:88%");
		expect(html).toContain("feComponentTransfer");
		expect(html).toContain("Open pet");
		expect(html).toContain("Put on");
		expect(html).toContain(`/inventory?item=${PET.itemId}`);
		expect(html).not.toContain("Every pet</p>");
		expect(html).not.toContain('class="hatch"');
	});

	test("a batch: the rarest, then all of them, then what did not hatch", () => {
		const html = result({ done: 11, total: 12 });
		expect(words(html)).toContain("Hatched 11 of 12 eggs");
		for (const text of ["Rarest of them all", "Every pet", "What did not"]) {
			expect(html).toContain(text);
		}
		expect(html).not.toContain("Open pet");
		expect(html).not.toContain("Put on");
	});
});

describe("a refusal", () => {
	const refused = (code: string, message = "") =>
		new ApiError(409, code, message);

	test("has its own words", () => {
		expect(petRefusal("feed", refused("PET_FULL"))).toBe(
			"Your pet is full. No food was used."
		);
		expect(petRefusal("name", refused("INVALID_NAME"))).toBe(PET_NAME_RULE);
		expect(petRefusal("look", refused("PLUS_REQUIRED"))).toBe(
			"This look comes with Titan+."
		);
		expect(petRefusal("hatch", refused("ITEM_GONE"))).toBe(
			"This egg was already hatched."
		);
	});

	test("with an unknown code keeps the server's message", () => {
		expect(petRefusal("feed", refused("OTHER", "Slow down."))).toBe(
			"Slow down."
		);
		expect(petRefusal("feed", "x")).toBe(
			"Something went wrong. Please try again."
		);
	});
});
