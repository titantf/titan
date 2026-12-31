import { describe, expect, test } from "bun:test";
import { PROFILE_SECTIONS } from "@hype/contracts/profile-sections";

import { type ReadApi, readSide, splitSections } from "./profile-side";

const ADA = "76561198700000001";
const COUPLE = `/api/chat/couples/${ADA}`;
const BANS = `/api/social/profiles/${ADA}/bans`;

/** Notes what is asked for; the paths in `down` fail. */
function reader(answers: Record<string, unknown> = {}, down: string[] = []) {
	const asked: string[] = [];
	const read = ((path: string) => {
		asked.push(path);
		return down.includes(path)
			? Promise.reject(new Error("down"))
			: Promise.resolve(answers[path] ?? null);
	}) as ReadApi;
	return { asked, read };
}

describe("readSide", () => {
	test("asks for each section once, for bans as everybody does", async () => {
		const own = reader();
		const shared = reader();
		await readSide(ADA, own.read, shared.read);
		expect(own.asked.sort()).toEqual([
			`/api/bounty-heads/players/${ADA}`,
			COUPLE,
			`/api/titles/players/${ADA}`,
			`/api/worn-look/players/${ADA}`,
		]);
		expect(shared.asked).toEqual([BANS]);
	});

	test("a read that fails is one card less, the others stay", async () => {
		const bans = { active: false, items: [], total: 2 };
		const { read } = reader({ [BANS]: bans }, [COUPLE]);
		expect(await readSide(ADA, read)).toMatchObject({
			bans,
			couple: null,
			maniac: null,
			trophies: null,
			worn: null,
		});
	});
});

describe("splitSections", () => {
	test("by default only Featured Items does not wait", () => {
		const { later, ready } = splitSections(PROFILE_SECTIONS);
		expect(ready).toEqual(["featured-items"]);
		expect([...ready, ...later]).toEqual([...PROFILE_SECTIONS]);
	});

	test("keeps the player's own order", () => {
		expect(
			splitSections(["status", "medals", "bans", "featured-items", "worn"])
		).toEqual({
			later: ["bans", "featured-items", "worn"],
			ready: ["status", "medals"],
		});
	});

	test("nothing waits without such a section", () => {
		expect(splitSections(["status", "medals"])).toEqual({
			later: [],
			ready: ["status", "medals"],
		});
	});
});
