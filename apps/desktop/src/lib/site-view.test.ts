import { describe, expect, test } from "bun:test";

import { siteArea, siteTitle, whenAnswered } from "./site-view";

const page = { height: 500, width: 600, x: 240, y: 60 };

describe("siteArea", () => {
	test("nothing over the page: all of it", () => {
		expect(siteArea(page, [], [])).toEqual(page);
	});

	test("a menu over the page hides it, one beside it doesn't", () => {
		const menu = { height: 300, width: 320, x: 10, y: 200 };
		expect(siteArea(page, [menu], [])).toBeNull();
		expect(siteArea(page, [{ ...menu, width: 230 }], [])).toEqual(page);
	});

	test("the page ends above the highest card in the corner", () => {
		const note = { height: 60, width: 340, x: 480, y: 480 };
		const higher = { ...note, y: 400 };
		expect(siteArea(page, [], [note, higher])).toEqual({
			...page,
			height: 400 - 8 - 60,
		});
	});

	test("too little room left: hidden", () => {
		const note = { height: 400, width: 340, x: 480, y: 100 };
		expect(siteArea(page, [], [note])).toBeNull();
	});
});

describe("siteTitle", () => {
	test("leaves the site's name out", () => {
		expect(siteTitle("bonk's Profile · Titan", false)).toBe("bonk's Profile");
		expect(siteTitle("Servers · titan.tf", false)).toBe("Servers");
		expect(siteTitle("Titan", false)).toBe("titan.tf");
		expect(siteTitle("titan.tf", false)).toBe("titan.tf");
		expect(siteTitle("", false)).toBe("titan.tf");
		expect(
			siteTitle(
				"titan.tf · Team Fortress 2 servers, trading and community",
				false
			)
		).toBe("titan.tf");
	});

	test("the feed is not a second Home", () => {
		expect(siteTitle("Home · Titan", true)).toBe("Feed");
		expect(siteTitle("bonk's Post · Titan", true)).toBe("bonk's Post");
	});
});

describe("whenAnswered", () => {
	const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

	test("a page without an answer opens once titan.tf answers", async () => {
		const answers = [
			() => Promise.resolve(false),
			() => Promise.reject(new Error("no window")),
			() => Promise.resolve(true),
		];
		let asked = 0;
		let opened = 0;
		await new Promise<void>((done) => {
			whenAnswered(
				() => {
					asked += 1;
					return answers[asked - 1]?.() ?? Promise.resolve(true);
				},
				() => {
					opened += 1;
					done();
				},
				1
			);
		});
		await wait(20);
		expect([asked, opened]).toEqual([3, 1]);
	});

	test("a page the player left is not opened", async () => {
		let answer: (yes: boolean) => void = () => undefined;
		let opened = 0;
		const stop = whenAnswered(
			() =>
				new Promise((done) => {
					answer = done;
				}),
			() => {
				opened += 1;
			},
			1
		);
		await wait(20);
		stop();
		answer(true);
		await wait(20);
		expect(opened).toBe(0);
	});
});
