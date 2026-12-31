// HTTP tests of the trails, emotes and badges sent from the Item Designer
// (#1630): the item each becomes, which pictures are refused, and that the
// picture stays with its item.
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { randomBytes } from "node:crypto";

import { clearTestDatabase } from "../../testing/db";
import {
	call,
	db,
	designed,
	detailOf,
	formEdit,
	makeUser,
	submitDesign,
	type TestUser,
} from "../../testing/workshop-designer";

const { mediaBucket, setMediaBucket } = await import(
	"../../services/media/storage"
);
const { shownInWorkshop } = await import("../../services/media/workshop-use");

const { mongoose } = db;
const MEDIA = "https://media.example.test";

let author: TestUser;
let other: TestUser;
let before: ReturnType<typeof mediaBucket>;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	[author, other] = await Promise.all([makeUser(), makeUser()]);
}, 60_000);

beforeEach(() => {
	before = mediaBucket();
	setMediaBucket({
		publicUrl: (key) => `${MEDIA}/${key}`,
		storage: {
			delete: () => Promise.resolve(),
			get: () => Promise.resolve(null),
			put: () => Promise.resolve(),
		},
	});
});

afterEach(() => {
	setMediaBucket(before);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** A picture a player uploaded; returns its id. */
async function picture(fields: Record<string, unknown> = {}): Promise<string> {
	const id = randomBytes(16).toString("hex");
	await db.MediaUploadModel.create({
		animated: false,
		bytes: 1000,
		height: 256,
		key: `uploads/${id}.webp`,
		type: "image/webp",
		userId: author.id,
		width: 256,
		...fields,
	});
	return id;
}

const urlOf = (id: string) => `${MEDIA}/uploads/${id}.webp`;

const submit = (designer: Record<string, unknown>) =>
	submitDesign(author, designed(designer, { itemName: "Quokka Hop!" }));

describe("a picture as an item", () => {
	for (const [kind, itemType, functionOf] of [
		[
			"trail",
			"Trail",
			(name: string) => `materials/Titan2/Content/Items/trail/${name}.vmt`,
		],
		["emote", "Emote", (name: string) => name],
		["badge", "Badge", () => ""],
	] as const) {
		test(`${kind}: its picture is the item's own, its function its file`, async () => {
			const id = await picture();
			const created = await submit({ kind, picture: id });
			expect(created.status).toBe(201);
			const { submission } = await detailOf(created.body.id);
			expect(submission).toMatchObject({
				itemFunction: functionOf(`ws_quokka_hop_${id.slice(-6)}`),
				itemType,
			});
			const kept = await db.WorkshopSubmissionModel.findById(
				created.body.id
			).lean();
			expect(kept?.itemImage).toBe(urlOf(id));
		});
	}

	test("the page of the item gets the picture's address", async () => {
		const id = await picture();
		const created = await submit({ kind: "emote", picture: id });
		const detail = await call<{ design: { picture: string } }>(
			"GET",
			`/submissions/${created.body.id}?view=0`,
			null
		);
		expect(detail.body.design.picture).toBe(urlOf(id));
	});

	test("the picture must be the sender's own, still and not removed", async () => {
		const refused = [
			{},
			{ picture: randomBytes(16).toString("hex") },
			{ picture: await picture({ userId: other.id }) },
			{ picture: await picture({ animated: true }) },
			{ picture: await picture({ removedAt: new Date() }) },
		];
		for (const designer of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			const res = await submit({ kind: "trail", ...designer });
			expect([res.status, res.code]).toEqual([422, "DESIGN_PICTURE_REQUIRED"]);
		}
	});

	test("a picture that is no square, too small or too large is refused", async () => {
		for (const [width, height] of [
			[256, 255],
			[64, 64],
			[1024, 1024],
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			const id = await picture({ height, width });
			const res = await submit({ kind: "badge", picture: id });
			expect([res.status, res.code]).toEqual([422, "DESIGN_PICTURE_SIZE"]);
		}
	});

	test("an address is no picture id", async () => {
		const res = await submit({
			kind: "emote",
			picture: "https://img.example/emote.png",
		});
		expect([res.status, res.code]).toEqual([400, "VALIDATION_ERROR"]);
	});

	test("an edit in the normal form keeps the picture and the file", async () => {
		const id = await picture();
		const created = await submit({ kind: "trail", picture: id });
		const was = await detailOf(created.body.id);
		const edited = await call(
			"PATCH",
			`/submissions/${created.body.id}`,
			author,
			formEdit({ itemImage: "https://img.example/other.png" })
		);
		expect(edited.status).toBe(200);
		const now = await detailOf(created.body.id);
		expect(now.submission.itemFunction).toBe(was.submission.itemFunction);
		const kept = await db.WorkshopSubmissionModel.findById(
			created.body.id
		).lean();
		expect(kept?.itemImage).toBe(urlOf(id));
	});
});

describe("the picture stays with its item", () => {
	test("while staff can still accept it, not after it is closed", async () => {
		const id = await picture();
		expect(await shownInWorkshop(id)).toBe(false);
		const created = await submit({ kind: "badge", picture: id });
		expect(await shownInWorkshop(id)).toBe(true);
		await db.WorkshopSubmissionModel.updateOne(
			{ _id: created.body.id },
			{ $set: { result: "closed" } }
		);
		expect(await shownInWorkshop(id)).toBe(false);
	});

	test("as long as a store item shows it", async () => {
		const id = await picture();
		await db.StoreItemModel.create({
			image: urlOf(id),
			name: "Badge: Quokka",
			type: "Badge",
		});
		expect(await shownInWorkshop(id)).toBe(true);
	});

	test("a GIF too, and one the normal form sent in", async () => {
		const gif = await picture({ animated: true });
		const url = `${MEDIA}/uploads/${gif}.gif`;
		const created = await submit({ kind: "badge", picture: await picture() });
		await db.WorkshopSubmissionModel.updateOne(
			{ _id: created.body.id },
			{ $set: { itemImage: url, itemType: "Emote" } }
		);
		expect(await shownInWorkshop(gif)).toBe(true);
		await db.WorkshopSubmissionModel.updateOne(
			{ _id: created.body.id },
			{ $set: { result: "closed" } }
		);
		expect(await shownInWorkshop(gif)).toBe(false);
		await db.StoreItemModel.create({
			image: url,
			name: "Emote: Quokka",
			type: "Emote",
		});
		expect(await shownInWorkshop(gif)).toBe(true);
	});
});
