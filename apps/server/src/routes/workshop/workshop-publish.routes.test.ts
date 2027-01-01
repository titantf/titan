// An accepted sound item reaches players through the `workshop-publish` job
// (#679): FastDL, the game servers' file list, the launcher pack, then its
// price. Buckets are in memory; the rest is the real app and database.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import type {
	WorkshopPublishState,
	WorkshopPublishView,
} from "@hype/contracts/workshop-publish";

import {
	type Cast,
	call,
	db,
	ITEMS,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-items-harness";
import { settleByVote } from "../../testing/staff-vote";
import {
	ALL_DONE,
	encode,
	memoryBucket,
	type Stored,
	sha256,
	WAV,
} from "../../testing/workshop-publish-fakes";

// After the harness has set the test environment.
const { contentUrl } = await import("../../services/content/manifest");
const { publishPack } = await import("../../services/content/store");
const { gameSoundPath } = await import("../../services/workshop/publish/file");
const { runWorkshopPublishes } = await import(
	"../../services/workshop/publish/run"
);
const { setPublishTargets } = await import(
	"../../services/workshop/publish/targets"
);
const { setUploadStorage, uploadKey } = await import(
	"../../services/workshop/upload-storage"
);

const PACK_BASE = "https://cdn.example.com/content/core";
const PRICE = 12_300;
const OTHER_SHA = "c".repeat(64);

const fastdl: Stored = new Map();
const launcher: Stored = new Map();
/** Which buckets have their setting, and whether files are served. */
const set: Record<"fastdl" | "launcher" | "served", boolean> = {
	fastdl: true,
	launcher: true,
	served: true,
};
/** Called while a step asks if its file is served: the job is in the middle. */
let whileServing: (() => Promise<void>) | null = null;
const uploads = new Map<string, Uint8Array<ArrayBuffer>>();
const alerts: string[] = [];

const runJob = () =>
	runWorkshopPublishes({
		alert: (kind) => {
			alerts.push(kind);
			return Promise.resolve();
		},
		log: () => undefined,
		signal: new AbortController().signal,
	});

let cast: Cast;
let seq = 0;

interface Sound {
	fn: string;
	id: string;
	path: string;
	uploadId: string;
}

/** A pending Medic Cry with its uploaded sound, as the Item Designer sends it. */
async function soundSubmission(price = PRICE): Promise<Sound> {
	seq += 1;
	const fn = `ws_quokka_${seq}`;
	const doc = await db.WorkshopSubmissionModel.create({
		itemDescription: "Calls for a Medic.",
		itemFunction: fn,
		itemName: `Medic Cry: Quokka ${seq}`,
		itemPrice: price,
		itemRarity: "Rare",
		itemType: "Medic Cry",
		result: "pending",
		steamId: cast.member.steamId,
		title: `Quokka ${seq}`,
		type: "Item",
		userId: cast.member.id,
	});
	const upload = await db.WorkshopUploadModel.create({
		attachedAt: new Date(),
		bytes: WAV.length,
		durationMs: 1000,
		kind: "medic-cry",
		ownerId: cast.member.id,
		sampleRate: 44_100,
		sha256: sha256(WAV),
		storedAt: new Date(),
		submissionId: doc._id,
	});
	const uploadId = String(upload._id);
	uploads.set(uploadKey(uploadId), WAV);
	await db.WorkshopDesignModel.create({
		kind: "medic-cry",
		soundName: fn,
		uploadId: upload._id,
		workshopId: doc._id,
	});
	return {
		fn,
		id: String(doc._id),
		path: gameSoundPath({ function: fn, type: "Medic Cry" }) ?? "",
		uploadId,
	};
}

const post = (path: string, user: TestUser, body: unknown = {}) =>
	call("POST", `/api/workshop/submissions/${path}`, { body, user });

async function accept(id: string): Promise<string> {
	const { itemId } = await settleByVote(id);
	expect((await itemOf(String(itemId)))?.price).toBe(0);
	return String(itemId);
}

async function close(id: string): Promise<void> {
	const res = await post(`${id}/close`, cast.mod, { reason: "Not ours" });
	expect(res.status).toBe(200);
}

async function view(id: string): Promise<WorkshopPublishView> {
	const res = await call("GET", `/api/workshop/submissions/${id}/publish`, {
		user: cast.mod,
	});
	expect(res.status).toBe(200);
	return (await res.json()) as WorkshopPublishView;
}

async function states(
	id: string
): Promise<Record<string, WorkshopPublishState>> {
	const { steps } = await view(id);
	return Object.fromEntries(steps.map((step) => [step.id, step.state]));
}

const itemOf = (id: string) => db.StoreItemModel.findById(id).lean();
const listed = (path: string) =>
	db.GameContentFileModel.findOne({ path }).lean();
async function packPaths(): Promise<string[]> {
	const pack = await db.ContentPackModel.findOne({ key: "core" }).lean();
	return (pack?.files ?? []).map((file) => file.path);
}

const packFile = (path: string, digit = "a") => ({
	path,
	sha256: digit.repeat(64),
	size: 5,
	url: contentUrl(PACK_BASE, path, digit.repeat(64)),
});

const resetPack = (paths: string[] = []) =>
	publishPack({
		files: ["sound/old.mp3", ...paths].map((path) => packFile(path)),
		key: "core",
		name: "Core",
	});

beforeAll(async () => {
	cast = await setUpCast();
	await db.WorkshopPublishModel.init();
	setUploadStorage({
		delete: (key) => {
			uploads.delete(key);
			return Promise.resolve();
		},
		get: (key) => Promise.resolve(uploads.get(key) ?? null),
		put: () => Promise.resolve(),
	});
	setPublishTargets({
		compress: (bytes) => Promise.resolve(bytes),
		encode,
		fastdl: () => (set.fastdl ? memoryBucket(fastdl) : null),
		launcher: () => (set.launcher ? memoryBucket(launcher) : null),
		served: async () => {
			await whileServing?.();
			return set.served;
		},
	});
}, 120_000);

beforeEach(async () => {
	fastdl.clear();
	launcher.clear();
	alerts.length = 0;
	whileServing = null;
	Object.assign(set, { fastdl: true, launcher: true, served: true });
	await db.WorkshopPublishModel.deleteMany({});
	await resetPack();
});

afterAll(tearDown);

describe("publishing an accepted sound (#679)", () => {
	test("one run takes it from the accept to every place, then prices it", async () => {
		const { id, path } = await soundSubmission();
		const itemId = await accept(id);
		expect((await itemOf(itemId))?.price).toBe(0);
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
		expect([...fastdl.keys()]).toEqual([`tf/${path}.bz2`]);
		expect([...launcher.keys()]).toEqual([`content/core/${path}`]);
		expect(await packPaths()).toEqual(
			expect.arrayContaining(["sound/old.mp3", path])
		);
		expect(await listed(path)).toMatchObject({
			download: true,
			enabled: true,
			type: "sound",
		});
		expect((await itemOf(itemId))?.price).toBe(PRICE);
		expect(await view(id)).toMatchObject({ canRetry: false, running: false });
		expect(await runJob()).toMatchObject({ finished: 0, open: 0 });
	});

	test("the step being worked on is running, for the page's spinner (#1756)", async () => {
		const { id } = await soundSubmission();
		await accept(id);
		const seen: Record<string, WorkshopPublishState>[] = [];
		whileServing = async () => {
			seen.push(await states(id));
		};
		await runJob();
		expect(seen).toEqual([
			{
				check: "done",
				fastdl: "running",
				launcher: "pending",
				servers: "pending",
				shop: "pending",
			},
			{ ...ALL_DONE, launcher: "running", shop: "pending" },
		]);
		expect(await states(id)).toEqual(ALL_DONE);
	});

	test("a step a crash left running is done again", async () => {
		const { id } = await soundSubmission();
		await accept(id);
		await db.WorkshopPublishModel.updateOne(
			{ submissionId: id },
			{ $set: { "steps.check.state": "running" } }
		);
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
	});

	test("the price is a number beside the message, for old rows too (#1114)", async () => {
		const { id } = await soundSubmission();
		await accept(id);
		await runJob();
		const shop = async () =>
			(await view(id)).steps.find((step) => step.id === "shop");
		const forSale = {
			message: "For sale",
			price: { amount: PRICE, currency: "credits" },
		};
		expect(await shop()).toMatchObject(forSale);
		await db.WorkshopPublishModel.updateOne(
			{ submissionId: id },
			{
				$set: { "steps.shop.message": "For sale at 123.00 credits." },
				$unset: { "steps.shop.price": 1 },
			}
		);
		expect(await shop()).toMatchObject(forSale);
	});

	test("a missing setting waits, by name, and the item stays off sale", async () => {
		set.launcher = false;
		const { id } = await soundSubmission();
		const itemId = await accept(id);
		await runJob();
		const { canRetry, running, steps } = await view(id);
		expect({ canRetry, running }).toEqual({ canRetry: true, running: true });
		const step = steps.find((entry) => entry.id === "launcher");
		expect(step?.state).toBe("waiting");
		expect(step?.message).toContain("WORKSHOP_LAUNCHER_BUCKET_URL");
		expect((await itemOf(itemId))?.price).toBe(0);
		set.launcher = true;
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
		expect((await itemOf(itemId))?.price).toBe(PRICE);
	});

	test("a file that is not served yet is not listed anywhere", async () => {
		set.served = false;
		const { id, path } = await soundSubmission();
		await accept(id);
		await runJob();
		expect(await listed(path)).toBeNull();
		expect(await packPaths()).not.toContain(path);
		set.served = true;
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
	});

	test("another file of that name is left alone; Retry goes on once it is gone", async () => {
		const { id, path } = await soundSubmission();
		const key = `tf/${path}.bz2`;
		fastdl.set(key, { owner: "", sha256: OTHER_SHA });
		await accept(id);
		await runJob();
		expect(await states(id)).toMatchObject({
			fastdl: "failed",
			launcher: "done",
			servers: "pending",
			shop: "pending",
		});
		expect(fastdl.get(key)?.sha256).toBe(OTHER_SHA);
		expect(alerts).toEqual(["publish-failed"]);
		expect(await runJob()).toMatchObject({ gaveUp: 0, open: 0 });
		fastdl.delete(key);
		expect((await post(`${id}/publish/retry`, cast.mod)).status).toBe(200);
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
		expect((await post(`${id}/publish/retry`, cast.mod)).status).toBe(409);
	});

	test("a changed upload is refused before anything is published", async () => {
		const { id, uploadId } = await soundSubmission();
		uploads.set(uploadKey(uploadId), new Uint8Array([0x4d, 0x5a, 0x90]));
		await accept(id);
		await runJob();
		expect(await states(id)).toMatchObject({
			check: "failed",
			fastdl: "pending",
			launcher: "pending",
		});
		expect(fastdl.size + launcher.size).toBe(0);
	});

	test("a sound staff removed is not published, nor its item sold (#6578)", async () => {
		const { id, uploadId } = await soundSubmission();
		await db.WorkshopUploadModel.updateOne(
			{ _id: uploadId },
			{ $set: { removedAt: new Date() } }
		);
		const itemId = await accept(id);
		await runJob();
		expect((await itemOf(itemId))?.price).toBe(0);
		const { steps } = await view(id);
		expect(steps.find((step) => step.id === "check")).toMatchObject({
			message: "The uploaded sound is not there any more.",
			state: "failed",
		});
		expect(fastdl.size + launcher.size).toBe(0);
	});

	test("a function that leaves the item folder is refused", async () => {
		const { id } = await soundSubmission();
		const itemId = await accept(id);
		await db.StoreItemModel.updateOne(
			{ _id: itemId },
			{ $set: { function: "../../../cfg/x" } }
		);
		await runJob();
		expect((await states(id)).check).toBe("failed");
		expect(fastdl.size + launcher.size).toBe(0);
	});

	test("files staff added by hand while it waits count as published", async () => {
		set.fastdl = false;
		set.launcher = false;
		const { id, path } = await soundSubmission();
		const itemId = await accept(id);
		await runJob();
		expect((await states(id)).fastdl).toBe("waiting");
		await resetPack([path]);
		await runJob();
		expect(await states(id)).toEqual({
			check: "skipped",
			fastdl: "skipped",
			launcher: "skipped",
			servers: "skipped",
			shop: "done",
		});
		expect((await itemOf(itemId))?.price).toBe(PRICE);
	});

	test("a pack published again without the file gets it back", async () => {
		const { id, path } = await soundSubmission();
		await accept(id);
		await runJob();
		await resetPack();
		expect(await packPaths()).not.toContain(path);
		expect(await runJob()).toMatchObject({ finished: 1, reopened: 1 });
		expect(await packPaths()).toContain(path);
	});
});

describe("taking an item out again", () => {
	test("closing undoes every step; accepting again publishes it again", async () => {
		const { id, path } = await soundSubmission();
		const itemId = await accept(id);
		await runJob();
		await close(id);
		await runJob();
		expect(await view(id)).toMatchObject({ removing: true, running: false });
		expect(fastdl.size + launcher.size).toBe(0);
		expect(await packPaths()).toEqual(["sound/old.mp3"]);
		expect(await listed(path)).toBeNull();
		expect((await itemOf(itemId))?.retiredAt).toBeTruthy();

		expect((await post(`${id}/review`, cast.mod)).status).toBe(200);
		await settleByVote(id);
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
		expect(await packPaths()).toContain(path);
		const item = await itemOf(itemId);
		expect(item?.retiredAt ?? null).toBeNull();
		expect(item?.price).toBe(PRICE);
	});

	test("what others had put there stays", async () => {
		const { id, path } = await soundSubmission();
		await accept(id);
		await db.GameContentFileModel.create({
			download: true,
			enabled: true,
			path,
			precache: true,
			type: "sound",
		});
		const mp3 = sha256(await encode(WAV));
		fastdl.set(`tf/${path}.bz2`, { owner: "", sha256: mp3 });
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
		await close(id);
		await runJob();
		expect(await listed(path)).toBeTruthy();
		expect(fastdl.size).toBe(1);
		expect(launcher.size).toBe(0);
	});
});

describe("prices and access", () => {
	test("an admin cannot set a price through the held-back one", async () => {
		const { fn, id } = await soundSubmission();
		const res = await call("PUT", `${ITEMS}/from-submission/${id}`, {
			body: {
				function: fn,
				name: "Medic Cry: Priced",
				price: 1,
				quality: "Rare",
				reason: "from the workshop",
				type: "Medic Cry",
			},
			user: cast.admin,
		});
		expect(res.status).toBe(403);
		expect(await db.WorkshopPublishModel.countDocuments()).toBe(0);
	});

	test("the steps are for moderators", async () => {
		const { id } = await soundSubmission();
		const path = `/api/workshop/submissions/${id}/publish`;
		expect((await call("GET", path, { user: cast.member })).status).toBe(403);
		expect((await post(`${id}/publish/retry`, cast.member)).status).toBe(403);
		expect(await view(id)).toMatchObject({ exists: false, steps: [] });
	});
});
