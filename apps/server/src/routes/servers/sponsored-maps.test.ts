// Maps a sponsor uploads (titantf/titan#672), the owner's side: who gets in,
// which files are taken, how many at once, the file check, and what the owner
// reads after each step. The answer of staff: ./admin/sponsored-maps.test.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { SPONSORED_MAPS_OPEN_MAX } from "@hype/contracts/sponsored-map-uploads";

import { fakeBsp } from "../../services/servers/map-adds/fakes.testing";
import {
	connect,
	db,
	disconnect,
	logMessages,
	PLAYER_ID,
	send,
} from "./admin/maps-commands.testing";
import {
	check,
	endSponsor,
	FILE,
	FRIEND_STEAM,
	freshMaps,
	friend,
	listed,
	MAP,
	owner,
	refusalOf,
	reviews,
	root,
	SIZE,
	sendPart,
	sponsoredServer,
	staff,
	staffAs,
	start,
	started,
	submit,
	waiting,
	withdraw,
} from "./sponsored-maps.testing";

const { setMapAddTargets } = await import(
	"../../services/servers/map-adds/targets"
);
const {
	MapAddModel,
	NewMapModel,
	NotificationModel,
	ProfileModel,
	SponsoredMapUploadModel,
	mongoose,
} = db;

const DAY_MS = 86_400_000;
const NOT_FOUND = { code: "NOT_FOUND", status: 404 };
const BAD_REQUEST = { code: "BAD_REQUEST", status: 400 };

let fake: Awaited<ReturnType<typeof freshMaps>>;

beforeAll(connect, 60_000);
beforeEach(async () => {
	fake = await freshMaps();
});
afterAll(disconnect);

const addCoAdmin = (serverId: string) =>
	send(owner, "PUT", `/sponsored/${serverId}/co-admins`, {
		steamIds: [FRIEND_STEAM],
	});

/** As if the upload was started that many days ago. */
const age = async (id: string, days: number) => {
	const createdAt = new Date(Date.now() - days * DAY_MS);
	await db.SponsoredServerModel.updateMany(
		{},
		{ $set: { startedAt: new Date(createdAt.getTime() - DAY_MS) } }
	);
	await SponsoredMapUploadModel.collection.updateOne(
		{ _id: new mongoose.Types.ObjectId(id) },
		{ $set: { createdAt } }
	);
};

describe("who gets in", () => {
	test("strangers, mods and admins get 404 on every route, and send nothing", async () => {
		const serverId = await sponsoredServer();
		const { id } = await started(serverId);
		const everyRoute = async (app: typeof owner) => [
			(await send(app, "GET", `/sponsored/${serverId}/maps`)).status,
			(await start(serverId, undefined, app)).status,
			(await sendPart(serverId, id, fakeBsp(), { app })).status,
			(await submit(serverId, id, app)).status,
			(await withdraw(serverId, id, app)).status,
		];
		const nothing = [404, 404, 404, 404, 404];
		expect(await everyRoute(friend)).toEqual(nothing);
		expect(await everyRoute(staffAs("mod"))).toEqual(nothing);
		expect(await everyRoute(staffAs("admin"))).toEqual(nothing);
		expect(fake.parts.size).toBe(0);
		expect(await SponsoredMapUploadModel.countDocuments({})).toBe(1);
	});

	test("root uploads and deletes as root, not into the upload of the owner", async () => {
		const serverId = await sponsoredServer();
		const { id } = await started(serverId);
		expect(
			await refusalOf(await sendPart(serverId, id, fakeBsp(), { app: staff }))
		).toEqual({ code: "FORBIDDEN", status: 403 });
		const theirs = await started(serverId, "koth_root_b1", staff);
		expect(theirs.uploadedBy).toBe("Staff");
		const row = await SponsoredMapUploadModel.findById(theirs.id).lean();
		expect(row?.uploader.role).toBe("root");
		expect(
			(await logMessages()).some((line) =>
				line.includes("as root: started to upload the map koth_root_b1")
			)
		).toBe(true);
		expect((await withdraw(serverId, id, staff)).status).toBe(200);
	});

	test("a co-admin uploads too, but not into the upload of the owner", async () => {
		const serverId = await sponsoredServer();
		await addCoAdmin(serverId);
		const { id } = await started(serverId);
		expect(
			await refusalOf(await sendPart(serverId, id, fakeBsp(), { app: friend }))
		).toEqual({ code: "FORBIDDEN", status: 403 });
		expect((await listed(serverId, friend)).items[0]?.upload?.mine).toBe(false);

		const theirs = await started(serverId, "koth_friend_b1", friend);
		expect(theirs).toMatchObject({
			state: "uploading",
			upload: { mine: true },
			uploadedBy: "Friend",
		});
		expect(
			(await logMessages()).some((line) =>
				line.includes("as co-admin: started to upload the map koth_friend_b1")
			)
		).toBe(true);
	});

	test("an upload belongs to one server, and to one owner's time", async () => {
		const serverId = await sponsoredServer();
		const other = await sponsoredServer("203.0.113.91:27015");
		const { id } = await started(serverId);
		expect(await refusalOf(await sendPart(other, id))).toEqual(NOT_FOUND);
		expect(await refusalOf(await withdraw(other, id))).toEqual(NOT_FOUND);

		await endSponsor(serverId);
		expect(await refusalOf(await sendPart(serverId, id))).toEqual(NOT_FOUND);
	});

	test("what the last owner left does not hold its name on the server", async () => {
		const serverId = await sponsoredServer();
		await started(serverId);
		await endSponsor(serverId);
		const next = await ProfileModel.findOne({ steamId: FRIEND_STEAM }).lean();
		await send(root, "PUT", `/admin/registry/${serverId}/sponsor`, {
			ownerId: String(next?.userId),
		});
		expect((await listed(serverId, friend)).items).toEqual([]);
		await started(serverId, MAP, friend);
		// Their own open upload holds it.
		expect(await refusalOf(await start(serverId, undefined, friend))).toEqual({
			code: "MAP_NAME_TAKEN",
			status: 409,
		});
	});
});

describe("which files are taken", () => {
	test("only a .bsp and its .nav, by a plain name and not too big", async () => {
		const serverId = await sponsoredServer();
		const MB = 1024 * 1024;
		const bad = [
			[],
			[{ name: `${MAP}.zip`, size: SIZE }],
			[{ name: `../../cfg/${FILE}`, size: SIZE }],
			[{ name: "koth mine;quit.bsp", size: SIZE }],
			[{ name: `${MAP}.nav`, size: SIZE }],
			[
				{ name: FILE, size: SIZE },
				{ name: "koth_other.nav", size: SIZE },
			],
			[{ name: FILE, size: 0 }],
			[{ name: FILE, size: 513 * MB }],
			[
				{ name: "mvm_mine_b1.bsp", size: SIZE },
				{ name: "mvm_mine_b1_advanced.pop", size: 100 },
			],
		];
		for (const files of bad) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after the other
			const res = await start(serverId, files);
			expect({ files, status: res.status }).toEqual({ files, status: 400 });
		}
		expect(await SponsoredMapUploadModel.countDocuments({})).toBe(0);
	});

	test("a name our servers have is taken; storage that is away refuses", async () => {
		const serverId = await sponsoredServer();
		const answer = async (map: string) =>
			await refusalOf(
				await start(serverId, [{ name: `${map}.bsp`, size: SIZE }])
			);
		const TAKEN = { code: "MAP_NAME_TAKEN", status: 409 };
		expect(await answer("koth_viaduct")).toEqual(TAKEN);
		await NewMapModel.create({ map: "koth_listed_b1" });
		expect(await answer("koth_listed_b1")).toEqual(TAKEN);
		fake.fastdl.set("tf/maps/koth_there_b1.bsp.bz2", "ab");
		expect(await answer("koth_there_b1")).toEqual(TAKEN);
		await started(serverId);
		expect(await answer(MAP)).toEqual(TAKEN);

		const CLOSED = { code: "UPLOADS_CLOSED", status: 503 };
		setMapAddTargets({
			...fake.targets,
			fastdl: () => ({
				...fake.bucket,
				find: () => Promise.reject(new Error("no answer")),
			}),
		});
		expect(await answer("koth_free_b1")).toEqual(CLOSED);
		setMapAddTargets({ ...fake.targets, parts: () => null });
		expect(await answer("koth_free_b1")).toEqual(CLOSED);
		expect((await listed(serverId)).ready).toBe(false);
	});

	test("the first part must be a map of Team Fortress 2", async () => {
		const serverId = await sponsoredServer();
		const { id } = await started(serverId);
		const zip = fakeBsp();
		zip.set(new TextEncoder().encode("PK\u0003\u0004"));
		const newer = fakeBsp();
		new DataView(newer.buffer).setInt32(4, 21, true);
		for (const bytes of [zip, newer, fakeBsp(0, SIZE - 1)]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after the other
			const res = await sendPart(serverId, id, bytes);
			expect(await refusalOf(res)).toEqual(BAD_REQUEST);
		}
		expect(
			await refusalOf(await sendPart(serverId, id, fakeBsp(), { part: 1 }))
		).toEqual(BAD_REQUEST);
		expect(fake.parts.size).toBe(0);
	});

	test("a server has a few open at once, also when asked together", async () => {
		const serverId = await sponsoredServer();
		const all = await Promise.all(
			Array.from({ length: SPONSORED_MAPS_OPEN_MAX + 2 }, (_, at) =>
				start(serverId, [{ name: `koth_mine_b${at}.bsp`, size: SIZE }])
			)
		);
		expect(all.filter((res) => res.status === 200)).toHaveLength(
			SPONSORED_MAPS_OPEN_MAX
		);
		const full = all.find((res) => res.status !== 200);
		expect(full && (await refusalOf(full))).toEqual({
			code: "SPONSORED_MAPS_FULL",
			status: 409,
		});
		const [first] = (await listed(serverId)).items;
		expect((await withdraw(serverId, first?.id ?? "")).status).toBe(200);
		await started(serverId, "koth_next_b1");
	});
});

describe("handing in", () => {
	test("needs every part, happens once, then the files are checked", async () => {
		const serverId = await sponsoredServer();
		const { id } = await started(serverId);
		expect(await refusalOf(await submit(serverId, id))).toEqual({
			code: "MAP_PARTS_MISSING",
			status: 409,
		});
		for (const mark of [0, 1]) {
			// biome-ignore lint/performance/noAwaitInLoops: the same part twice
			const res = await sendPart(serverId, id, fakeBsp(mark));
			expect(await res.json()).toEqual({ got: [0] });
		}
		expect((await submit(serverId, id)).status).toBe(200);
		expect((await submit(serverId, id)).status).toBe(200);
		expect(
			(await logMessages()).filter((line) =>
				line.includes(`as owner: sent the map ${MAP} to staff`)
			)
		).toHaveLength(1);
		expect(await refusalOf(await sendPart(serverId, id))).toEqual({
			code: "SPONSORED_MAP_SENT",
			status: 409,
		});
		expect((await listed(serverId)).items[0]).toMatchObject({
			state: "checking",
			upload: null,
		});

		expect(await check()).toEqual({ refused: 0, waiting: 1 });
		expect(await check()).toEqual({ refused: 0, waiting: 0 });
		expect((await listed(serverId)).items[0]).toMatchObject({
			reason: "",
			rollout: null,
			state: "waiting",
		});
		// Nothing goes anywhere before staff decide.
		expect(await MapAddModel.countDocuments({})).toBe(0);
		expect(fake.fastdl.size).toBe(0);
	});

	test("a file that is not what it was is refused with the reason", async () => {
		const serverId = await sponsoredServer();
		const { id } = await started(serverId);
		await sendPart(serverId, id);
		await submit(serverId, id);
		const [key] = [...fake.parts.keys()];
		fake.parts.set(key ?? "", new Uint8Array(SIZE));
		expect(await check()).toEqual({ refused: 1, waiting: 0 });
		const [item] = (await listed(serverId)).items;
		expect(item).toMatchObject({ rollout: null, state: "refused" });
		expect(item?.reason).toContain("is not a map file");
		expect(fake.parts.size).toBe(0);
		// The uploader hears it once.
		expect(await check()).toEqual({ refused: 0, waiting: 0 });
		const told = await NotificationModel.find({
			type: "servers.sponsored-map",
		}).lean();
		expect(told).toHaveLength(1);
		expect(String(told[0]?.recipientId)).toBe(String(PLAYER_ID));
		expect(told[0]?.title).toBe("Your map was refused");
		expect(told[0]?.message).toBe(`${MAP}: ${item?.reason}`);
	});

	test("a storage that is away leaves the map for the next run", async () => {
		const serverId = await sponsoredServer();
		const { id } = await started(serverId);
		await sendPart(serverId, id);
		await submit(serverId, id);
		const bucket = fake.targets.parts();
		setMapAddTargets({
			...fake.targets,
			parts: () =>
				bucket && {
					...bucket,
					get: () => Promise.reject(new Error("no answer")),
				},
		});
		expect(await check()).toEqual({ refused: 0, waiting: 0 });
		setMapAddTargets(fake.targets);
		expect(await check()).toEqual({ refused: 0, waiting: 1 });
	});
});

describe("deleting and age", () => {
	test("an open upload can be deleted with its files", async () => {
		const serverId = await sponsoredServer();
		const id = await waiting(serverId);
		expect(fake.parts.size).toBe(1);
		expect((await withdraw(serverId, id)).status).toBe(200);
		expect(fake.parts.size).toBe(0);
		expect((await listed(serverId)).items).toEqual([]);
		expect(await reviews()).toEqual([]);
		expect(await refusalOf(await withdraw(serverId, id))).toEqual(NOT_FOUND);
	});

	test("after six days an upload is closed", async () => {
		const serverId = await sponsoredServer();
		const handedIn = await waiting(serverId);
		const { id } = await started(serverId, "koth_slow_b1");
		await age(handedIn, 7);
		await age(id, 7);
		expect(
			(await listed(serverId)).items.map((item) => [item.id, item.state])
		).toEqual([[handedIn, "expired"]]);
		expect(await reviews()).toEqual([]);
		// Its name and its place are free again.
		await started(serverId);
	});
});
