// The pictures in the GitHub releases (#4588).
//   bun test scripts/ci/release-pictures.test.ts
import { describe, expect, test } from "bun:test";

import {
	assign,
	type Issue,
	proofOf,
	type Release,
	refsIn,
	withPictures,
} from "./release-pictures";
import lookedAt from "./release-pictures.json";

const HOST = "https://gist.githubusercontent.com/maker/1/raw";
const PROOF_AT = "2026-12-28T10:00:00Z";
const pic = (alt: string, file = "after.png") => `![${alt}](${HOST}/${file})`;
const HIDDEN = "Player names are blurred.";
const issue = (
	body: string,
	change: Partial<Issue> = {},
	names = HIDDEN
): Issue => ({
	comments: [
		{ author: "maker", body: `${names}\n${body}`, createdAt: PROOF_AT },
	],
	done: true,
	labels: ["type:bug"],
	number: 7,
	title: "Shop: the cards are cut",
	...change,
});
const release = (n: number, at: string, issues = [7]): Release => ({
	body: "",
	id: n,
	issues,
	publishedAt: `2026-12-28T${at}:00Z`,
	tag: `plugins-v3.3.0.${n}`,
});
const maker = (login: string) => login === "maker";
const altIn = (body: string, change: Partial<Issue> = {}, names = HIDDEN) =>
	proofOf(issue(body, change, names), maker)?.picture.alt;

describe("release pictures", () => {
	test("a commit names its issues", () => {
		expect(refsIn("fix: a thing (Refs #12)\n\nRefs #3, #4 and #12")).toEqual([
			12, 3, 4,
		]);
		expect(refsIn("prefs #5, see #6")).toEqual([]);
	});

	test("the desktop picture of the last proof is taken", () => {
		expect(
			altIn(`${pic("Shop cards, phone")}\n${pic("Shop cards, desktop")}`)
		).toBe("Shop cards, desktop");
	});

	test("only pictures for players, from people of the project", () => {
		expect(altIn(pic("Admin page of the shop"))).toBeUndefined();
		expect(altIn(pic("Shop cards", "shop-before.png"))).toBeUndefined();
		expect(altIn("![Shop cards](https://example.com/a.png)")).toBeUndefined();
		expect(altIn(pic(""))).toBeUndefined();
		expect(altIn(pic("Shop cards"), { done: false })).toBeUndefined();
		expect(
			altIn(pic("Shop cards"), { labels: ["type:security"] })
		).toBeUndefined();
		expect(proofOf(issue(pic("Shop cards")), () => false)).toBeNull();
	});

	test("no staff page, and no pair of two states", () => {
		const shop = pic("Shop cards, desktop");
		expect(altIn(shop)).toBe("Shop cards, desktop");
		expect(altIn(`On the staff page too.\n${shop}`)).toBeUndefined();
		expect(altIn(pic("Editor of the shop"))).toBeUndefined();
		expect(altIn(`Before on the left.\n${shop}`)).toBeUndefined();
	});

	test("the proof says that no player's name is in the picture", () => {
		const shop = pic("Shop cards");
		expect(altIn(shop, {}, "")).toBeUndefined();
		expect(altIn(shop, {}, "With a test account.")).toBeUndefined();
		expect(altIn(shop, {}, "One row is blurred.")).toBeUndefined();
		expect(altIn(shop, {}, "Names are not blurred.")).toBeUndefined();
		expect(altIn(shop, {}, "| Player | Hidden |")).toBeUndefined();
		expect(altIn(shop, {}, "Names are covered by tests.")).toBeUndefined();
		expect(altIn(shop, {}, "Names of players are blurred.")).toBe("Shop cards");
		expect(altIn(shop, {}, "There are no player names.")).toBe("Shop cards");
	});

	test("a picture that was looked at needs no line, or is never shown", () => {
		const picked = (shown: boolean, names: string) => {
			const url = Object.entries(lookedAt).find(([, ok]) => ok === shown)?.[0];
			const proof = issue(`![Shop cards](${url})`, {}, names);
			const [comment] = proof.comments;
			const author = url?.split("/")[3] ?? "";
			return proofOf(
				{ ...proof, comments: comment ? [{ ...comment, author }] : [] },
				(login) => login === author
			)?.picture.url;
		};
		expect(picked(true, "")).toBeString();
		expect(picked(false, HIDDEN)).toBeUndefined();
	});

	test("a caption has words of its own, and a picture is shown once", () => {
		expect(altIn(pic("storage zero"))).toBeUndefined();
		expect(altIn(pic("Questions"))).toBeUndefined();
		const body = pic("Shop cards");
		const found = assign(
			[release(1, "07:00", [7, 8]), release(2, "08:00", [8])],
			[issue(body), issue(body, { number: 8 })],
			maker
		);
		expect([...found.values()].flat()).toHaveLength(1);
	});

	test("a picture without words of its own has a feature's name, not a bug's", () => {
		expect(altIn(pic("Phone, dark"))).toBeUndefined();
		expect(
			altIn(pic("Phone, dark"), {
				labels: ["type:feature"],
				title: "[Site] Gift cards for a friend",
			})
		).toBe("Gift cards for a friend");
	});

	test("it goes to the newest release that was out before the proof", () => {
		const releases = [
			release(1, "07:00"),
			release(2, "09:00"),
			release(3, "09:30", []),
			release(4, "11:00"),
		];
		const found = assign(releases, [issue(pic("Shop cards"))], maker);
		expect([...found].filter(([, list]) => list.length > 0)).toEqual([
			["plugins-v3.3.0.2", [{ alt: "Shop cards", url: `${HOST}/after.png` }]],
		]);
	});

	test("the notes keep their text, and a second run changes nothing", () => {
		const notes = "## Changes\n- Shop: whole cards (b1550e9c5)";
		const picture = { alt: "Shop cards", url: `${HOST}/after.png` };
		const once = withPictures(notes, [picture]);
		expect(once).toStartWith(notes);
		expect(once).toContain(`## Pictures\n\n![Shop cards](${HOST}/after.png)`);
		expect(withPictures(once, [picture])).toBe(once);
		expect(withPictures(once, [])).toBe(notes);
	});
});
