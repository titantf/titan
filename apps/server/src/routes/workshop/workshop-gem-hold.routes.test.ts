// A Workshop item with a price in gems (#233) is not for sale before players
// can hear it, like one with a price in credits (#679), and a price or currency
// staff set meanwhile stays. Buckets are in memory; the rest is the real app
// and database.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import type { WorkshopPublishView } from "@hype/contracts/workshop-publish";

import {
	type Cast,
	call,
	createItem,
	db,
	ITEMS,
	savedOf,
	setUpCast,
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
const OLD = "sound/old.mp3";
const GEMS = { currency: "gems", currencyPrice: 200, price: 0 };
const HELD = { ...GEMS, currencyPrice: 0 };

const fastdl: Stored = new Map();
const launcher: Stored = new Map();
const uploads = new Map<string, Uint8Array<ArrayBuffer>>();
/** Whether the uploaded files can be downloaded yet. */
let served = true;

let cast: Cast;
let seq = 0;

const runJob = () =>
	runWorkshopPublishes({
		alert: () => Promise.resolve(),
		log: () => undefined,
		signal: new AbortController().signal,
	});

interface Sound {
	fn: string;
	id: string;
}

/** A Medic Cry with its uploaded sound, sent in at a price in credits. */
async function soundSubmission(
	result: "accepted" | "pending" = "pending"
): Promise<Sound> {
	seq += 1;
	const fn = `ws_wombat_${seq}`;
	const doc = await db.WorkshopSubmissionModel.create({
		itemDescription: "Calls for a Medic.",
		itemFunction: fn,
		itemName: `Medic Cry: Wombat ${seq}`,
		itemPrice: 12_300,
		itemRarity: "Rare",
		itemType: "Medic Cry",
		result,
		steamId: cast.member.steamId,
		title: `Wombat ${seq}`,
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
	uploads.set(uploadKey(String(upload._id)), WAV);
	await db.WorkshopDesignModel.create({
		kind: "medic-cry",
		soundName: fn,
		uploadId: upload._id,
		workshopId: doc._id,
	});
	return { fn, id: String(doc._id) };
}

/** What the Item Editor sends for it. */
const valuesOf = ({ fn }: Sound, prices: Record<string, unknown>) => ({
	function: fn,
	name: `Medic Cry: ${fn}`,
	quality: "Rare",
	reason: "from the workshop",
	type: "Medic Cry",
	...prices,
});

/** Staff give it these prices, then vote on it. */
const setValues = (
	sound: Sound,
	prices: Record<string, unknown>,
	user = cast.root
) =>
	call("PUT", `${ITEMS}/from-submission/${sound.id}`, {
		body: valuesOf(sound, prices),
		user,
	});

/** POST /items for one that was accepted and has no item yet. */
async function makeItem(prices: Record<string, unknown>, user = cast.root) {
	const sound = await soundSubmission("accepted");
	const res = await createItem(user, {
		...valuesOf(sound, prices),
		submissionId: sound.id,
	});
	return { id: sound.id, res };
}

const accept = async (id: string) => String((await settleByVote(id)).itemId);

const itemOf = (id: string) => db.StoreItemModel.findById(id).lean();

const setItem = (id: string, prices: Record<string, unknown>) =>
	db.StoreItemModel.updateOne({ _id: id }, { $set: prices });

async function steps(id: string): Promise<WorkshopPublishView["steps"]> {
	const res = await call("GET", `/api/workshop/submissions/${id}/publish`, {
		user: cast.mod,
	});
	expect(res.status).toBe(200);
	return ((await res.json()) as WorkshopPublishView).steps;
}

const states = async (id: string) =>
	Object.fromEntries((await steps(id)).map((step) => [step.id, step.state]));

/** What its page says it is for sale at. */
const shownPrice = async (id: string) =>
	(await steps(id)).find((step) => step.id === "shop")?.price;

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
		fastdl: () => memoryBucket(fastdl),
		launcher: () => memoryBucket(launcher),
		served: () => Promise.resolve(served),
	});
}, 120_000);

beforeEach(async () => {
	fastdl.clear();
	launcher.clear();
	served = true;
	await db.WorkshopPublishModel.deleteMany({});
	await publishPack({
		files: [
			{
				path: OLD,
				sha256: "a".repeat(64),
				size: 5,
				url: contentUrl(PACK_BASE, OLD, "a".repeat(64)),
			},
		],
		key: "core",
		name: "Core",
	});
});

afterAll(tearDown);

describe("a price in gems is held back (#233)", () => {
	test("an accepted item costs gems only once players can hear it", async () => {
		const sound = await soundSubmission();
		expect((await setValues(sound, GEMS)).status).toBe(200);
		const itemId = await accept(sound.id);
		expect(await itemOf(itemId)).toMatchObject(HELD);
		served = false;
		await runJob();
		expect(await itemOf(itemId)).toMatchObject(HELD);
		expect(await shownPrice(sound.id)).toBeNull();
		served = true;
		await runJob();
		expect(await states(sound.id)).toEqual(ALL_DONE);
		expect(await itemOf(itemId)).toMatchObject(GEMS);
		expect(await shownPrice(sound.id)).toEqual({
			amount: 200,
			currency: "gems",
		});
	});

	test("so does one made in the Item Editor", async () => {
		const { id, res } = await makeItem(GEMS);
		expect(res.status).toBe(201);
		const itemId = (await savedOf(res)).item.id;
		expect(await itemOf(itemId)).toMatchObject(HELD);
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
		expect(await itemOf(itemId)).toMatchObject(GEMS);
	});

	test("one that became a reward meanwhile gets no price in gems", async () => {
		const sound = await soundSubmission();
		expect((await setValues(sound, GEMS)).status).toBe(200);
		const itemId = await accept(sound.id);
		await db.ChallengeRewardModel.create({
			challengeId: new db.mongoose.Types.ObjectId(),
			itemId,
		});
		await runJob();
		expect((await states(sound.id)).shop).toBe("failed");
		expect(await itemOf(itemId)).toMatchObject(HELD);
	});
});

describe("a price it cannot have is refused when it is made", () => {
	test("in both currencies, or half a gem", async () => {
		const both = await makeItem({ ...GEMS, price: 100 });
		expect(both.res.status).toBe(400);
		const half = await makeItem({ ...GEMS, currencyPrice: 0.5 });
		expect(half.res.status).toBe(400);
		expect(await db.WorkshopPublishModel.countDocuments()).toBe(0);
	});

	test("an admin sets no price in gems", async () => {
		const { res } = await makeItem(GEMS, cast.admin);
		expect(res.status).toBe(403);
		const sound = await soundSubmission();
		expect((await setValues(sound, GEMS, cast.admin)).status).toBe(403);
		expect(await db.WorkshopPublishModel.countDocuments()).toBe(0);
	});
});

describe("what staff set while its price is held stays", () => {
	test("a price in gems, while credits are held", async () => {
		const { id } = await soundSubmission();
		const itemId = await accept(id);
		await setItem(itemId, GEMS);
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
		expect(await itemOf(itemId)).toMatchObject(GEMS);
		expect(await shownPrice(id)).toEqual({ amount: 200, currency: "gems" });
	});

	test("another currency without a price: it is not for sale", async () => {
		const { id } = await soundSubmission();
		const itemId = await accept(id);
		await setItem(itemId, HELD);
		await runJob();
		expect(await states(id)).toEqual(ALL_DONE);
		expect(await itemOf(itemId)).toMatchObject(HELD);
		expect(await shownPrice(id)).toBeNull();
	});

	test("a price in credits, while gems are held", async () => {
		const sound = await soundSubmission();
		expect((await setValues(sound, GEMS)).status).toBe(200);
		const itemId = await accept(sound.id);
		const credits = { currency: "credits", currencyPrice: 0, price: 500 };
		await setItem(itemId, credits);
		await runJob();
		expect(await itemOf(itemId)).toMatchObject(credits);
		expect(await shownPrice(sound.id)).toEqual({
			amount: 500,
			currency: "credits",
		});
	});
});
