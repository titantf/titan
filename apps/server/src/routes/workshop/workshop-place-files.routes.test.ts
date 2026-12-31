// An accepted Workshop item outside the Shop: its battle pass reward leaves
// the pass with the item and is back with a new accept, and an item with an
// uploaded sound is neither sold in the Supply Store nor given by the pass
// before its files are out (#679). Buckets are in memory; the rest is the
// real app and database.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	type Cast,
	call,
	db,
	setUpCast,
	tearDown,
} from "../../testing/staff-items-harness";
import { settleByVote } from "../../testing/staff-vote";
import {
	encode,
	memoryBucket,
	type Stored,
	sha256,
	WAV,
} from "../../testing/workshop-publish-fakes";

// After the harness has set the test environment.
const { supplyPage } = await import("../../services/commerce/supply/offers");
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
const DAY = 86_400_000;

const fastdl: Stored = new Map();
const launcher: Stored = new Map();
const uploads = new Map<string, Uint8Array<ArrayBuffer>>();
/** Whether FastDL has its setting: without it an item's files wait. */
let filesCanGo = true;

let cast: Cast;
let seq = 0;

const runJob = () =>
	runWorkshopPublishes({
		alert: () => Promise.resolve(),
		log: () => undefined,
		signal: new AbortController().signal,
	});

/** A pass whose last reward is on level 3. */
async function pass(endsAt = new Date(Date.now() + DAY)): Promise<string> {
	seq += 1;
	const { _id } = await db.CampaignModel.create({
		endsAt,
		name: `Pass ${seq}`,
		slug: `pass-${seq}`,
		startsAt: new Date(Date.now() - DAY),
	});
	await db.BattlepassRewardModel.create({
		campaignId: _id,
		itemId: new db.mongoose.Types.ObjectId(),
		level: 3,
	});
	return String(_id);
}

/** A pending item that goes to `destination`. */
async function submission(
	destination: string,
	item: { itemFunction: string; itemName: string; itemType: string }
): Promise<string> {
	const doc = await db.WorkshopSubmissionModel.create({
		...item,
		itemPrice: 12_300,
		itemRarity: "Rare",
		result: "pending",
		steamId: cast.member.steamId,
		title: item.itemName,
		type: "Item",
		userId: cast.member.id,
	});
	const supply = destination === "supply";
	await db.WorkshopPlacementModel.create({
		currency: supply ? "gems" : null,
		destination,
		price: supply ? 20 : 0,
		submissionId: doc._id,
	});
	return String(doc._id);
}

/** An item without a file of its own. */
function nameTag(destination: string): Promise<string> {
	seq += 1;
	return submission(destination, {
		itemFunction: `E7B5${String(seq).padStart(2, "0")}`,
		itemName: `Name Tag: Pass ${seq}`,
		itemType: "Name Tag",
	});
}

/** An item with an uploaded sound. */
async function medicCry(destination: string): Promise<string> {
	seq += 1;
	const fn = `ws_place_${seq}`;
	const id = await submission(destination, {
		itemFunction: fn,
		itemName: `Medic Cry: Place ${seq}`,
		itemType: "Medic Cry",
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
		submissionId: id,
	});
	uploads.set(uploadKey(String(upload._id)), WAV);
	await db.WorkshopDesignModel.create({
		kind: "medic-cry",
		soundName: fn,
		uploadId: upload._id,
		workshopId: id,
	});
	return id;
}

const accept = async (id: string) => String((await settleByVote(id)).itemId);

const post = (path: string, body: unknown = {}) =>
	call("POST", `/api/workshop/submissions/${path}`, { body, user: cast.mod });

async function takeOut(id: string): Promise<void> {
	expect((await post(`${id}/close`, { reason: "Not ours" })).status).toBe(200);
	await runJob();
}

async function acceptAgain(id: string): Promise<void> {
	expect((await post(`${id}/review`)).status).toBe(200);
	await accept(id);
	await runJob();
}

const levelsOf = async (itemId: string) =>
	(await db.BattlepassRewardModel.find({ itemId }).lean()).map(
		({ level }) => level
	);

/** A player who is on `level` of the pass. */
const playerOn = (campaignId: string, level: number) =>
	db.BattlepassProgressModel.create({
		campaignId,
		level,
		userId: new db.mongoose.Types.ObjectId(),
	});

/** What the Supply Store shows players of the item's offers. */
async function onOffer(itemId: string): Promise<string[]> {
	const own = await db.SupplyOfferModel.find({ "items.itemId": itemId }).lean();
	const ids = new Set(own.map(({ _id }) => String(_id)));
	expect(ids.size).toBe(1);
	const { offers } = await supplyPage(null);
	return offers.filter(({ id }) => ids.has(id)).map(({ state }) => state);
}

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
		fastdl: () => (filesCanGo ? memoryBucket(fastdl) : null),
		launcher: () => memoryBucket(launcher),
		served: () => Promise.resolve(true),
	});
	const old = { path: "sound/old.mp3", sha256: "a".repeat(64) };
	await publishPack({
		files: [
			{ ...old, size: 5, url: contentUrl(PACK_BASE, old.path, old.sha256) },
		],
		key: "core",
		name: "Core",
	});
}, 120_000);

beforeEach(() => {
	filesCanGo = true;
});

afterAll(tearDown);

describe("the battle pass reward of a Workshop item", () => {
	test("leaves the pass with the item, and is back with a new accept", async () => {
		const id = await nameTag(`battlepass:${await pass()}`);
		const itemId = await accept(id);
		await runJob();
		expect(await levelsOf(itemId)).toEqual([4]);

		await takeOut(id);
		expect(await levelsOf(itemId)).toEqual([]);

		await acceptAgain(id);
		expect(await levelsOf(itemId)).toEqual([4]);
	});

	test("goes to the end when a player reached its level meanwhile (#5054)", async () => {
		const campaignId = await pass();
		const id = await nameTag(`battlepass:${campaignId}`);
		const itemId = await accept(id);
		await runJob();
		expect(await levelsOf(itemId)).toEqual([4]);
		await playerOn(campaignId, 2);
		await playerOn(campaignId, 4);
		await takeOut(id);
		await acceptAgain(id);
		expect(await levelsOf(itemId)).toEqual([5]);
		// The game asks who had it before.
		expect(
			await db.BattlepassRewardModel.countDocuments({ itemId, returned: true })
		).toBe(1);
	});

	test("a new item goes behind every player (#5054)", async () => {
		const campaignId = await pass();
		await playerOn(campaignId, 6);
		const itemId = await accept(await nameTag(`battlepass:${campaignId}`));
		await runJob();
		expect(await levelsOf(itemId)).toEqual([7]);
	});

	test("goes to the end when a player reached its level before the files were out (#5054)", async () => {
		filesCanGo = false;
		const campaignId = await pass();
		const itemId = await accept(await medicCry(`battlepass:${campaignId}`));
		await runJob();
		await playerOn(campaignId, 5);
		filesCanGo = true;
		await runJob();
		expect(await levelsOf(itemId)).toEqual([6]);
	});

	test("stays on a pass that is over", async () => {
		const campaignId = await pass();
		const id = await nameTag(`battlepass:${campaignId}`);
		const itemId = await accept(id);
		await runJob();
		await db.CampaignModel.updateOne(
			{ _id: campaignId },
			{ $set: { endsAt: new Date(Date.now() - 60_000) } }
		);
		await takeOut(id);
		expect(await levelsOf(itemId)).toEqual([4]);
	});

	test("waits for the item's files", async () => {
		filesCanGo = false;
		const id = await medicCry(`battlepass:${await pass()}`);
		const itemId = await accept(id);
		await runJob();
		expect(await levelsOf(itemId)).toEqual([]);
		filesCanGo = true;
		await runJob();
		expect(await levelsOf(itemId)).toEqual([4]);
	});
});

test("two items that wait for one pass get a level each", async () => {
	filesCanGo = false;
	const campaignId = await pass();
	const first = await accept(await medicCry(`battlepass:${campaignId}`));
	const second = await accept(await medicCry(`battlepass:${campaignId}`));
	filesCanGo = true;
	await runJob();
	const levels = [...(await levelsOf(first)), ...(await levelsOf(second))];
	expect(levels.sort()).toEqual([4, 5]);
});

describe("the Supply Store offer of an item with a sound", () => {
	test("opens once the files are out", async () => {
		filesCanGo = false;
		const itemId = await accept(await medicCry("supply"));
		await runJob();
		expect(await onOffer(itemId)).toEqual([]);
		filesCanGo = true;
		await runJob();
		expect(await onOffer(itemId)).toEqual(["live"]);
	});

	test("taken out while it waits, it opens with the next accept", async () => {
		filesCanGo = false;
		const id = await medicCry("supply");
		const itemId = await accept(id);
		await runJob();
		filesCanGo = true;
		await takeOut(id);
		expect(await onOffer(itemId)).toEqual([]);
		await acceptAgain(id);
		expect(await onOffer(itemId)).toEqual(["live"]);
	});

	test("without a file it is on offer at once", async () => {
		const itemId = await accept(await nameTag("supply"));
		expect(await onOffer(itemId)).toEqual(["live"]);
	});
});
