// Add maps, over HTTP (titantf/titan#1489): an upload in parts from add to
// start, a Workshop map, Retry, Remove, the names that are taken, and staff who
// are limited to some servers. The job itself: services/servers/map-adds/run.test.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	MAP_ADD_STEPS,
	type MapAdd,
	type MapAddList,
} from "@hype/contracts/staff-map-adds";

import {
	fakeBsp,
	fakeTargets,
	steamName,
} from "../../../services/servers/map-adds/fakes.testing";
import type { SteamName } from "../../../services/servers/map-adds/workshop";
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

const { setMapAddTargets } = await import(
	"../../../services/servers/map-adds/targets"
);
const { MapAddRefused } = await import(
	"../../../services/servers/map-adds/errors"
);
const { GameServerModel, MapAddModel, NewMapModel, RoleGrantModel, mongoose } =
	db;

const ADDS = "/admin/map-adds";
const MAP = "koth_newmap_b1";
const FILE = `${MAP}.bsp`;
const SIZE = 2048;
const NOWHERE = { poolIds: [], serverIds: [], templateIds: [] };
const UPLOAD = {
	...NOWHERE,
	files: [{ name: FILE, size: SIZE }],
	source: "upload",
};
const WORKSHOP = {
	...NOWHERE,
	map: MAP,
	source: "workshop",
	workshopId: "454118349",
};

const admin = buildApp("admin");
const mod = buildApp("mod");
let fake = fakeTargets();

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	fake = fakeTargets();
	setMapAddTargets(fake.targets);
});
afterAll(disconnect);

async function add(body: object = UPLOAD): Promise<MapAdd> {
	const res = await send(admin, "POST", ADDS, body);
	expect(res.status).toBe(200);
	return (await res.json()) as MapAdd;
}

const sendPart = (addId: string, bytes: Uint8Array<ArrayBuffer>, part = 0) =>
	admin.request(
		`/admin/map-uploads/part?addId=${addId}&file=${FILE}&part=${part}`,
		{
			body: bytes,
			headers: { "content-type": "application/octet-stream" },
			method: "POST",
		}
	);

async function expectRefused(res: Response, status: number, code: string) {
	expect({ code: await errorCode(res), status: res.status }).toEqual({
		code,
		status,
	});
}

describe("an upload", () => {
	test("waits for every part, then starts once", async () => {
		const { files, id, open, steps } = await add();
		expect(files).toEqual([{ kind: "bsp", name: FILE, size: SIZE }]);
		expect(open).toBe(false);
		expect(steps.map((step) => step.id)).toEqual([
			"fetch",
			"check",
			"store",
			"record",
			"pools",
			"servers",
		]);
		const start = () => send(admin, "POST", `${ADDS}/${id}/start`);
		await expectRefused(await start(), 409, "MAP_PARTS_MISSING");

		await expectRefused(
			await sendPart(id, fakeBsp(0, SIZE - 1)),
			400,
			"BAD_REQUEST"
		);
		await expectRefused(await sendPart(id, fakeBsp(), 1), 400, "BAD_REQUEST");
		for (const mark of [0, 1]) {
			// biome-ignore lint/performance/noAwaitInLoops: the same part twice
			const res = await sendPart(id, fakeBsp(mark, SIZE));
			expect(await res.json()).toEqual({ got: [0] });
		}

		expect((await (await start()).json()) as MapAdd).toMatchObject({
			open: true,
		});
		const first = await MapAddModel.findById(id).lean();
		expect((await start()).status).toBe(200);
		const second = await MapAddModel.findById(id).lean();
		expect(second?.requestedAt).toEqual(first?.requestedAt ?? null);
		await expectRefused(await sendPart(id, fakeBsp()), 409, "MAP_ADD_STARTED");

		const list = (await (await send(mod, "GET", ADDS)).json()) as MapAddList;
		expect(list).toMatchObject({ storageReady: true, uploadsReady: true });
		expect(list.items.map((item) => item.id)).toEqual([id]);
		// The parts and the start leave general entries here; the add has one of its own.
		const adds = (await logMessages()).filter((line) =>
			line.includes(" adds ")
		);
		expect(adds).toEqual([
			`"Staff <${STAFF_STEAM}><>" adds map ${MAP} (${FILE}) to 0 pools and 0 servers`,
		]);
	});

	test("tells who started it which parts are there, until it starts", async () => {
		const { id, upload } = await add();
		expect(upload).toEqual({ mine: true, parts: [{ file: FILE, got: [] }] });
		await sendPart(id, fakeBsp());
		const listed = async () => {
			const res = await send(admin, "GET", ADDS);
			return ((await res.json()) as MapAddList).items[0]?.upload;
		};
		const parts = [{ file: FILE, got: [0] }];
		expect(await listed()).toEqual({ mine: true, parts });
		await MapAddModel.updateOne(
			{ _id: id },
			{ $set: { "actor.id": String(new mongoose.Types.ObjectId()) } }
		);
		expect(await listed()).toEqual({ mine: false, parts });
		await expectRefused(await sendPart(id, fakeBsp()), 403, "FORBIDDEN");
		await send(admin, "POST", `${ADDS}/${id}/start`);
		expect(await listed()).toBeNull();
	});

	test("needs the private bucket", async () => {
		setMapAddTargets({ ...fake.targets, parts: () => null });
		const res = await send(admin, "POST", ADDS, UPLOAD);
		await expectRefused(res, 503, "UPLOADS_CLOSED");
	});

	test("says what is wrong with the files or the places", async () => {
		const bad = [
			{ ...UPLOAD, files: [{ name: "map.zip", size: 5 }] },
			{ ...UPLOAD, files: [] },
			{ ...UPLOAD, serverIds: [String(new mongoose.Types.ObjectId())] },
			{ ...UPLOAD, poolIds: [String(new mongoose.Types.ObjectId())] },
		];
		for (const body of bad) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after the other
			const res = await send(admin, "POST", ADDS, body);
			expect(res.status).toBe(400);
		}
		expect(await MapAddModel.countDocuments({})).toBe(0);
	});
});

describe("a Workshop map", () => {
	test("is looked up by its link and starts at once", async () => {
		const link =
			"https://steamcommunity.com/sharedfiles/filedetails/?id=454118349";
		const lookUp = (item: string, app = admin) =>
			send(app, "GET", `${ADDS}/workshop?item=${encodeURIComponent(item)}`);
		expect(await (await lookUp(link)).json()).toEqual({
			id: "454118349",
			map: MAP,
			pictureUrl: "",
			size: SIZE,
			title: "New map",
		});
		expect((await lookUp("https://example.com/?id=1")).status).toBe(400);
		expect((await lookUp(link, mod)).status).toBe(403);
		expect(await add(WORKSHOP)).toMatchObject({
			open: true,
			title: "New map",
			workshopId: "454118349",
		});
	});

	test("has the name of its file, or the one in its title when Steam is down", async () => {
		const mapFrom = async (workshopFileName: () => Promise<SteamName>) => {
			setMapAddTargets({ ...fake.targets, workshopFileName });
			const res = await send(admin, "GET", `${ADDS}/workshop?item=454118349`);
			return ((await res.json()) as { map: string }).map;
		};
		expect(
			await mapFrom(() => Promise.resolve(steamName("koth_newmap_b2")))
		).toBe("koth_newmap_b2");
		expect(
			await mapFrom(() => Promise.resolve(steamName("koth_newmap_winter_b2")))
		).toBe("");
		expect(
			await mapFrom(() => Promise.reject(new Error("Steam is down")))
		).toBe(MAP);
	});

	test("tells an item that is no map from a Steam that is down", async () => {
		const answerWith = (error: Error) =>
			setMapAddTargets({
				...fake.targets,
				workshopItem: () => Promise.reject(error),
			});
		answerWith(new MapAddRefused("This Workshop item is not a map."));
		await expectRefused(
			await send(admin, "POST", ADDS, WORKSHOP),
			400,
			"BAD_REQUEST"
		);
		answerWith(new Error("Steam answered 503."));
		await expectRefused(
			await send(admin, "POST", ADDS, WORKSHOP),
			502,
			"STEAM_UNAVAILABLE"
		);
	});
});

describe("names that are taken", () => {
	test("a map of the game, one in the list, one that is being added", async () => {
		const stock = { ...WORKSHOP, map: "koth_viaduct" };
		await expectRefused(
			await send(admin, "POST", ADDS, stock),
			409,
			"MAP_NAME_TAKEN"
		);
		await NewMapModel.create({ map: "koth_listed_b1" });
		const listed = { ...WORKSHOP, map: "koth_listed_b1" };
		await expectRefused(
			await send(admin, "POST", ADDS, listed),
			409,
			"MAP_NAME_TAKEN"
		);
		// On FastDL the job can compare the files, so that one may go on.
		fake.fastdl.set("tf/maps/koth_listed_b1.bsp.bz2", "ab");
		await add(listed);
		await add(WORKSHOP);
		await expectRefused(
			await send(admin, "POST", ADDS, WORKSHOP),
			409,
			"MAP_ADD_RUNNING"
		);
	});
});

describe("retry", () => {
	test("sets what failed back to the start and is in the staff log", async () => {
		const { id } = await add(WORKSHOP);
		const retry = () => send(admin, "POST", `${ADDS}/${id}/retry`);
		await expectRefused(await retry(), 409, "NOTHING_TO_RETRY");
		await MapAddModel.updateOne(
			{ _id: id },
			{
				$set: {
					open: false,
					"steps.check.state": "failed",
					"steps.fetch.state": "done",
				},
			}
		);
		const again = (await (await retry()).json()) as MapAdd;
		expect(again).toMatchObject({ canRetry: false, open: true });
		expect(again.steps.slice(0, 2).map((step) => step.state)).toEqual([
			"done",
			"pending",
		]);
		expect((await logMessages()).at(-1)).toContain(`retries adding map ${MAP}`);
	});

	test("an add that does not exist is not found", async () => {
		const id = String(new mongoose.Types.ObjectId());
		const res = await send(admin, "POST", `${ADDS}/${id}/retry`);
		await expectRefused(res, 404, "NOT_FOUND");
	});
});

describe("the list", () => {
	test("keeps an old one that failed, and says how many there are", async () => {
		const DONE = 55;
		const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n));
		const steps = (state: string) =>
			Object.fromEntries(MAP_ADD_STEPS.map((step) => [step, { state }]));
		const row = (n: number, over: object = {}) => ({
			actor: { id: "a", name: "Ana" },
			createdAt: day(n),
			map: `koth_map${n}_b1`,
			requestedAt: day(n),
			source: "workshop",
			steps: steps("done"),
			...over,
		});
		await MapAddModel.insertMany([
			row(0, { steps: { ...steps("done"), servers: { state: "failed" } } }),
			...Array.from({ length: DONE }, (_, n) => row(n + 1)),
		]);
		const res = await send(mod, "GET", ADDS);
		const { items, total } = (await res.json()) as MapAddList;
		expect(total).toBe(DONE + 1);
		expect(items).toHaveLength(51);
		expect(items[0]?.map).toBe(`koth_map${DONE}_b1`);
		expect(items.at(-1)?.map).toBe("koth_map0_b1");
	});
});

describe("remove", () => {
	test("deletes the add and its parts, and is in the staff log", async () => {
		const { id } = await add();
		await sendPart(id, fakeBsp());
		expect(fake.parts.size).toBe(1);
		const remove = () => send(admin, "DELETE", `${ADDS}/${id}`);
		expect(await (await remove()).json()).toEqual({ ok: true });
		expect(fake.parts.size).toBe(0);
		expect(await MapAddModel.countDocuments({})).toBe(0);
		expect((await logMessages()).at(-1)).toContain(`stops adding map ${MAP}`);

		await expectRefused(await remove(), 404, "NOT_FOUND");
		await expectRefused(await sendPart(id, fakeBsp()), 404, "NOT_FOUND");
	});

	test("a map that is added stays", async () => {
		const { id } = await add(WORKSHOP);
		const done = MAP_ADD_STEPS.map((step) => [`steps.${step}.state`, "done"]);
		await MapAddModel.updateOne(
			{ _id: id },
			{ $set: { open: false, ...Object.fromEntries(done) } }
		);
		const res = await send(admin, "DELETE", `${ADDS}/${id}`);
		await expectRefused(res, 409, "MAP_ADD_DONE");
		expect(await MapAddModel.countDocuments({})).toBe(1);
	});
});

describe("staff limited to some servers", () => {
	test("add, retry and remove only where every server is theirs", async () => {
		const [mine, other] = (
			await GameServerModel.create([
				{ address: "10.9.1.1:27015", region: "SEA" },
				{ address: "10.9.1.2:27015", region: "SEA" },
			])
		).map((server) => String(server._id)) as [string, string];
		const toOther = { ...WORKSHOP, map: "koth_other_b1", serverIds: [other] };
		const { id } = await add(toOther);
		await MapAddModel.updateOne(
			{ _id: id },
			{ $set: { open: false, "steps.fetch.state": "failed" } }
		);
		await RoleGrantModel.create({
			flags: "b",
			nickname: "Staff",
			servers: [mine],
			steamId: STAFF_STEAM,
		});

		const refused = [
			await send(admin, "POST", ADDS, {
				...WORKSHOP,
				serverIds: [mine, other],
			}),
			await send(admin, "POST", `${ADDS}/${id}/retry`),
			await send(admin, "DELETE", `${ADDS}/${id}`),
		];
		for (const res of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: reads the answers
			await expectRefused(res, 403, "OUTSIDE_STAFF_SCOPE");
		}
		const own = await add({ ...WORKSHOP, serverIds: [mine] });
		expect(own.servers).toMatchObject([{ serverId: mine, state: "pending" }]);
	});
});
