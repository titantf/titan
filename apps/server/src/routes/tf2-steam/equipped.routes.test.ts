// GET /api/tf2/steam/players/:steamId/equipped: what each class of a player
// wears, read from the fake Steam and named by the fixture item data. Covers
// the exact answer, Steam ids, a private backpack, titan.tf privacy, every
// Steam failure as its error code, and that the key never reaches an answer
// or a log line.
import { afterEach, beforeEach, describe, test } from "bun:test";

import type { PlayerEquipped } from "@hype/contracts/tf2-steam";

import { DEFINDEX, EFFECT } from "../../services/tf2/steam/testing/catalog";
import {
	ATTRIBUTE,
	steamItem,
	TEST_STEAM_KEY,
} from "../../services/tf2/steam/testing/fake-steam";
import {
	errorOf,
	expect,
	get,
	makeUser,
	ok,
	registerSteamSuite,
	STRANGER,
	steam,
	useSteam,
} from "./testing/kit";

registerSteamSuite();

const equippedOf = (steamId: string, user: Parameters<typeof get>[1] = {}) =>
	get(`/players/${steamId}/equipped`, user);

const STRANGE = 11;
const UNUSUAL = 5;
const TEAM_SPIRIT = { blu: 5_801_378, red: 12_073_019 } as const;

const soldierBackpack = [
	steamItem({
		attributes: { [ATTRIBUTE.killstreakTier]: 2, [ATTRIBUTE.sheen]: 1 },
		defindex: DEFINDEX.rocketLauncher,
		equipped: [["soldier", "primary"]],
		id: 101,
		quality: STRANGE,
	}),
	steamItem({
		attributes: {
			[ATTRIBUTE.effect]: EFFECT.sunbeams,
			[ATTRIBUTE.paintRed]: TEAM_SPIRIT.red,
			[ATTRIBUTE.paintBlu]: TEAM_SPIRIT.blu,
		},
		customName: "Cap'n",
		defindex: DEFINDEX.teamCaptain,
		equipped: [["soldier", "head"]],
		id: 102,
		quality: UNUSUAL,
	}),
	steamItem({ defindex: DEFINDEX.shovel, id: 103 }),
];

const emptyClasses = {
	demoman: [],
	engineer: [],
	heavy: [],
	medic: [],
	pyro: [],
	scout: [],
	sniper: [],
	soldier: [],
	spy: [],
};

describe("GET /players/:steamId/equipped", () => {
	test("answers each class's equipped items, signed out too", async () => {
		steam.setBackpack(STRANGER, soldierBackpack);
		const body = await ok<PlayerEquipped>(await equippedOf(STRANGER));
		expect(body).toEqual({
			classes: {
				...emptyClasses,
				soldier: [
					{
						defindex: DEFINDEX.rocketLauncher,
						icon: "backpack/weapons/w_models/w_rocketlauncher",
						killstreak: 2,
						name: "Rocket Launcher",
						position: "primary",
						quality: STRANGE,
						sheen: 1,
						slot: "primary",
					},
					{
						customName: "Cap'n",
						defindex: DEFINDEX.teamCaptain,
						icon: "backpack/player/items/all_class/team_captain",
						name: "The Team Captain",
						paint: TEAM_SPIRIT.red,
						paintBlu: TEAM_SPIRIT.blu,
						position: "head",
						quality: UNUSUAL,
						slot: "cosmetic",
						unusual: EFFECT.sunbeams,
						unusualName: "Sunbeams",
					},
				],
			},
			fetchedAt: expect.any(String),
			private: false,
			stale: false,
			steamId: STRANGER,
		});
		expect(Number.isNaN(Date.parse(body.fetchedAt))).toBe(false);
		expect(steam.calls).toEqual([
			{
				params: { steamid: STRANGER },
				path: "/IEconItems_440/GetPlayerItems/v1/",
			},
		]);
	});

	test("a second read within ten minutes is answered without asking Steam", async () => {
		steam.setBackpack(STRANGER, soldierBackpack);
		const user = await makeUser();
		await ok(await equippedOf(STRANGER));
		await ok(await equippedOf(STRANGER, { user }));
		expect(steam.calls).toHaveLength(1);
	});

	test("what is not a SteamID64 is 400 VALIDATION_ERROR, and Steam is not asked", async () => {
		for (const bad of [
			"123",
			"gaben",
			"76561197960265728",
			"7656119800000000a",
			"765611980000000011",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one id at a time
			const res = await equippedOf(bad);
			expect(`${bad}: ${res.status}`).toBe(`${bad}: 400`);
			expect((await errorOf(res)).code).toBe("VALIDATION_ERROR");
		}
		expect(steam.calls).toHaveLength(0);
	});

	test("any query key is 400 VALIDATION_ERROR (refresh is the own read's alone), and Steam is not asked", async () => {
		for (const query of ["refresh=true", "steamId=1", "page=2"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one query at a time
			const res = await get(`/players/${STRANGER}/equipped?${query}`);
			expect(`${query}: ${res.status}`).toBe(`${query}: 400`);
			expect((await errorOf(res)).code).toBe("VALIDATION_ERROR");
		}
		expect(steam.calls).toHaveLength(0);
	});

	test("a name tag that is not plain text is left out of the answer", async () => {
		steam.setBackpack(STRANGER, [
			steamItem({
				customName: "<img src=x onerror=alert(1)>",
				defindex: DEFINDEX.rocketLauncher,
				equipped: [["soldier", "primary"]],
				id: 111,
			}),
			steamItem({
				customName: "Boom\u0000stick",
				defindex: DEFINDEX.shovel,
				equipped: [["soldier", "melee"]],
				id: 112,
			}),
		]);
		const body = await ok<PlayerEquipped>(await equippedOf(STRANGER));
		expect(body.classes.soldier.map((item) => item.name)).toEqual([
			"Rocket Launcher",
			"Shovel",
		]);
		expect(body.classes.soldier.map((item) => item.customName)).toEqual([
			undefined,
			undefined,
		]);
	});

	test("a private Steam backpack is 200, private, with every class empty", async () => {
		steam.setPrivate(STRANGER);
		expect(await ok<PlayerEquipped>(await equippedOf(STRANGER))).toEqual({
			classes: emptyClasses,
			fetchedAt: expect.any(String),
			private: true,
			stale: false,
			steamId: STRANGER,
		});
	});

	test("a player who keeps their titan.tf inventory private shows nothing to others, and Steam is not asked", async () => {
		const owner = await makeUser({ settings: { privateInventory: true } });
		const viewer = await makeUser();
		steam.setBackpack(owner.steamId, soldierBackpack);
		for (const asked of [{}, { user: viewer }]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time
			const body = await ok<PlayerEquipped>(
				await equippedOf(owner.steamId, asked)
			);
			expect(body.private).toBe(true);
			expect(Object.values(body.classes).flat()).toEqual([]);
		}
		expect(steam.calls).toHaveLength(0);
		// The owner sees their own.
		const own = await ok<PlayerEquipped>(
			await equippedOf(owner.steamId, { user: owner })
		);
		expect(own.private).toBe(false);
		expect(own.classes.soldier).toHaveLength(2);
	});

	test("a private titan.tf profile hides them the same way", async () => {
		const owner = await makeUser({ settings: { privateProfile: true } });
		steam.setBackpack(owner.steamId, soldierBackpack);
		const body = await ok<PlayerEquipped>(await equippedOf(owner.steamId));
		expect(body.private).toBe(true);
		expect(steam.calls).toHaveLength(0);
	});

	test("an id no Steam account has is 404 NOT_FOUND", async () => {
		const res = await equippedOf(STRANGER);
		expect(res.status).toBe(404);
		expect((await errorOf(res)).code).toBe("NOT_FOUND");
	});

	test("an older read is answered, marked stale, while Steam is down", async () => {
		let now = Date.now();
		useSteam({ now: () => now });
		steam.setBackpack(STRANGER, soldierBackpack);
		await ok(await equippedOf(STRANGER));
		now += 11 * 60_000;
		steam.failNext({ status: 500 });
		const body = await ok<PlayerEquipped>(await equippedOf(STRANGER));
		expect(body.stale).toBe(true);
		expect(body.classes.soldier).toHaveLength(2);
	});
});

describe("Steam failures as error codes, without the key", () => {
	const written: string[] = [];
	const originals = {
		error: console.error,
		info: console.info,
		log: console.log,
		stderr: process.stderr.write.bind(process.stderr),
		stdout: process.stdout.write.bind(process.stdout),
		warn: console.warn,
	};

	beforeEach(() => {
		written.length = 0;
		const keep = (...args: unknown[]) => {
			written.push(args.map((arg) => String(arg)).join(" "));
		};
		console.error = keep;
		console.info = keep;
		console.log = keep;
		console.warn = keep;
		process.stdout.write = (chunk: string | Uint8Array) => {
			written.push(String(chunk));
			return true;
		};
		process.stderr.write = (chunk: string | Uint8Array) => {
			written.push(String(chunk));
			return true;
		};
	});

	afterEach(() => {
		console.error = originals.error;
		console.info = originals.info;
		console.log = originals.log;
		console.warn = originals.warn;
		process.stdout.write = originals.stdout;
		process.stderr.write = originals.stderr;
		expect(written.join("\n")).not.toContain(TEST_STEAM_KEY);
	});

	async function failsWith(
		status: number,
		code: string
	): Promise<{ body: string; res: Response }> {
		const res = await equippedOf(STRANGER);
		const body = await res.text();
		expect(`${res.status} ${JSON.parse(body).error.code}`).toBe(
			`${status} ${code}`
		);
		expect(body).not.toContain(TEST_STEAM_KEY);
		expect(body).not.toContain("steampowered");
		for (const [, value] of res.headers) {
			expect(value).not.toContain(TEST_STEAM_KEY);
		}
		return { body, res };
	}

	test("no answer from Steam is 502 STEAM_UNAVAILABLE with a retry time", async () => {
		steam.failNext("network");
		const { body } = await failsWith(502, "STEAM_UNAVAILABLE");
		expect(JSON.parse(body).error.details.retryAt).toBeString();
	});

	test("Steam's own 5xx is 502 STEAM_UNAVAILABLE", async () => {
		steam.failNext({ status: 503 });
		await failsWith(502, "STEAM_UNAVAILABLE");
	});

	test("Steam's 429 is 503 STEAM_RATE_LIMITED with Retry-After", async () => {
		steam.failNext({ headers: { "retry-after": "90" }, status: 429 });
		const { res } = await failsWith(503, "STEAM_RATE_LIMITED");
		expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(80);
	});

	test("the site's spent call budget is 503 STEAM_RATE_LIMITED before Steam is asked", async () => {
		useSteam({ perMinute: 1 });
		steam.setBackpack("76561198539999002", soldierBackpack);
		await ok(await equippedOf("76561198539999002"));
		const { res } = await failsWith(503, "STEAM_RATE_LIMITED");
		expect(res.headers.get("retry-after")).not.toBeNull();
		expect(steam.calls).toHaveLength(1);
	});

	test("a refused key is 503 STEAM_NOT_CONFIGURED", async () => {
		steam.failNext({ status: 401 });
		await failsWith(503, "STEAM_NOT_CONFIGURED");
	});

	test("no key on the server is 503 STEAM_NOT_CONFIGURED and nothing is sent", async () => {
		useSteam({ key: undefined });
		await failsWith(503, "STEAM_NOT_CONFIGURED");
		expect(steam.calls).toHaveLength(0);
	});
});
