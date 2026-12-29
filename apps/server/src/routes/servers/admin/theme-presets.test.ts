// The map theme presets of staff (titantf/titan#1857): mods see them, admins
// make, change and delete them and put a theme on every server; every server
// that runs the themes is told, and every change is one staff log row.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
	PLAIN_THEME_LOOK,
	type ServerThemeLook,
	type ServerThemePreset,
	type ServerThemePresetList,
} from "@hype/contracts/staff-server-theme-looks";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	STAFF_STEAM,
	send,
} from "./maps-commands.testing";

const {
	GameServerModel,
	RconCommandModel,
	RoleGrantModel,
	ServerThemesModel,
	ServerThemePresetModel,
} = db;

/** Two letters are added when the name is taken. */
const WOODS_AGAIN = /^woods[a-z]{2}$/;
const NIGHT_AGAIN = /^night[a-z]{2}$/;

const admin = buildApp("admin");
const mod = buildApp("mod");
const BASE = "/admin/themes/presets";
const EVERY = "/admin/themes/every";
const WOODS: ServerThemeLook = {
	...PLAIN_THEME_LOOK,
	light: 3,
	weather: { ...PLAIN_THEME_LOOK.weather, leaves: 2, mist: 1 },
};

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

async function server(last: number, patch: object = {}, reported = true) {
	const doc = await GameServerModel.create({
		address: `203.0.113.${last}:27015`,
		region: "SEA",
		...patch,
	});
	if (reported) {
		await ServerThemesModel.create({
			map: "cp_dustbowl",
			reportedAt: new Date(),
			serverId: doc._id,
		});
	}
	return doc;
}

const commands = async () =>
	(await RconCommandModel.find().sort({ _id: 1 }).lean()).map(
		(row) => row.command
	);

const make = (title: string, look = WOODS, as = admin) =>
	send(as, "POST", BASE, { look, title });

const made = async (title: string) =>
	(await (await make(title)).json()) as ServerThemePreset;

const list = async () =>
	((await (await mod.request(BASE)).json()) as ServerThemePresetList).items;

describe("presets", () => {
	test("an admin makes one, mods see it, the servers with themes are told once", async () => {
		await server(1);
		await server(2, {}, false);
		await server(3, { enabled: false });
		const res = await make("Quiet woods");
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			look: WOODS,
			name: "quietwoods",
			title: "Quiet woods",
		});
		await made("Another one");
		expect((await list()).map((preset) => preset.title)).toEqual([
			"Another one",
			"Quiet woods",
		]);
		expect(await commands()).toEqual(["sm_theme presets"]);
		expect((await logMessages())[0]).toContain(
			'made the map theme preset "Quiet woods"'
		);
	});

	test("mods and admins of only some servers cannot", async () => {
		const { _id } = await server(1);
		expect((await make("Quiet woods", WOODS, mod)).status).toBe(403);
		await RoleGrantModel.create({
			flags: "i",
			servers: [String(_id)],
			steamId: STAFF_STEAM,
		});
		const res = await make("Quiet woods");
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("OUTSIDE_STAFF_SCOPE");
		expect((await send(admin, "POST", EVERY, { theme: "night" })).status).toBe(
			403
		);
		expect(await list()).toEqual([]);
		expect(await commands()).toEqual([]);
	});

	test("refuses a title that is taken, an unknown sky and a broken look", async () => {
		await made("Quiet woods");
		for (const title of ["quiet WOODS", "Night", "Random"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			const res = await make(title);
			expect(res.status).toBe(409);
			expect(await errorCode(res)).toBe("THEME_PRESET_TITLE_TAKEN");
		}
		const sky = await make("Other", { ...WOODS, sky: "sky_nowhere" });
		expect(sky.status).toBe(400);
		expect(await errorCode(sky)).toBe("THEME_LOOK_UNKNOWN");
		expect((await make("Other", { ...WOODS, light: 12 })).status).toBe(400);
		expect((await make("a;quit")).status).toBe(400);
		expect(await list()).toHaveLength(1);
	});

	test("titles that give the same name get a name each, never one of ours", async () => {
		expect((await made("Woods 1")).name).toBe("woods");
		const second = (await made("Woods 2")).name;
		expect(second).not.toBe("woods");
		expect(second).toMatch(WOODS_AGAIN);
		expect((await made("Night!")).name).toMatch(NIGHT_AGAIN);
		expect((await made("1234")).name).toBe("preset");
		expect((await made("Été très long à voir")).name).toBe("etetreslongavoi");
	});

	test("another title or look keeps the name and gives another number", async () => {
		const { name } = await made("Quiet woods");
		await made("Other");
		const rev = async () =>
			(await ServerThemePresetModel.findOne({ name }).lean())?.rev as number;
		const first = await rev();
		const path = `${BASE}/${name}`;
		const res = await send(admin, "PATCH", path, { title: "Dark woods" });
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ name, title: "Dark woods" });
		await send(admin, "PATCH", path, { look: { ...WOODS, light: 1 } });
		expect(await rev()).toBe(first + 2);
		expect((await list())[0]?.look.light).toBe(1);
		const logs = await logMessages();
		expect(logs.at(-2)).toContain(
			'renamed the map theme preset "Quiet woods" to "Dark woods"'
		);
		expect(logs.at(-1)).toContain(
			'changed the look of the map theme preset "Dark woods"'
		);
		const taken = await send(admin, "PATCH", path, { title: "other" });
		expect(taken.status).toBe(409);
		expect((await send(admin, "PATCH", path, {})).status).toBe(400);
		expect(
			(await send(admin, "PATCH", `${BASE}/nobody`, { title: "Abc" })).status
		).toBe(404);
	});

	test("a form opened before somebody else's save does not undo it", async () => {
		const { name, updatedAt: seen } = await made("Quiet woods");
		const path = `${BASE}/${name}`;
		// The two saves are never in the same millisecond.
		await sleep(5);
		const first = await send(admin, "PATCH", path, { seen, title: "Woods" });
		expect(first.status).toBe(200);
		const late = await send(admin, "PATCH", path, { seen, title: "Late" });
		expect(late.status).toBe(409);
		expect(await errorCode(late)).toBe("THEME_PRESET_CHANGED");
		expect((await list())[0]?.title).toBe("Woods");
		const gone = await send(admin, "PATCH", `${BASE}/nobody`, {
			seen,
			title: "Abc",
		});
		expect(gone.status).toBe(404);
	});

	test("a deleted one is gone, the second time is a 404", async () => {
		const { name } = await made("Quiet woods");
		expect((await send(admin, "DELETE", `${BASE}/${name}`)).status).toBe(200);
		expect(await list()).toEqual([]);
		expect((await send(admin, "DELETE", `${BASE}/${name}`)).status).toBe(404);
		expect((await logMessages()).at(-1)).toContain(
			'deleted the map theme preset "Quiet woods"'
		);
	});
});

describe("every server", () => {
	test("each server with themes gets the command; the page knows what was asked", async () => {
		const first = await server(1);
		await server(2);
		await server(3, { enabled: false });
		const { name } = await made("Quiet woods");
		await RconCommandModel.deleteMany({});
		const res = await send(admin, "POST", EVERY, { theme: name });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ servers: 2 });
		expect(await commands()).toEqual([
			"sm_theme quietwoods every",
			"sm_theme quietwoods every",
		]);
		const doc = await ServerThemesModel.findOne({ serverId: first._id }).lean();
		expect(doc?.asked).toMatchObject({
			map: "cp_dustbowl",
			theme: name,
			where: "every",
		});
		expect((await logMessages()).at(-1)).toContain(
			'chose the theme "Quiet woods" for every map of every server (2)'
		);
		await send(admin, "POST", EVERY, { theme: "none" });
		expect((await commands()).at(-1)).toBe("sm_theme off every");
	});

	test("refuses a theme nobody has", async () => {
		await server(1);
		const res = await send(admin, "POST", EVERY, { theme: "eclipse" });
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("THEME_UNKNOWN");
		expect(await commands()).toEqual([]);
	});

	test("one server takes a preset too, by its title in the log", async () => {
		const { _id } = await server(1);
		const { name } = await made("Quiet woods");
		const res = await send(admin, "POST", `/admin/themes/${_id}`, {
			map: "cp_dustbowl",
			theme: name,
			where: "now",
		});
		expect(res.status).toBe(200);
		expect((await logMessages()).at(-1)).toContain(
			'chose the theme "Quiet woods" for cp_dustbowl'
		);
	});
});
