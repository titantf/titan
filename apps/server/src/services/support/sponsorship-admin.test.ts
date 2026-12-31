// Creator sponsorships in their own staff section (/admin/sponsorships,
// #1363): the list's filters and cursor pages, staff adding one on a
// sponsor's behalf, edits and deletes in the staff log, and their tickets out
// of the Support tickets queue.
// bun test apps/server/src/services/support  (local replica set, throwaway db)
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	spyOn,
	test,
} from "bun:test";
import {
	mongoose,
	ServerLogModel,
	SponsorshipRequestModel,
	SponsorshipThreadModel,
	TICKET_STATUS,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { inOwnSection, SECTION_CATEGORIES } from "./categories";
import {
	createSponsorship,
	deleteSponsorship,
	getSponsorship,
	listSponsorships,
	periodRange,
	type RequestDoc,
	readStatus,
	type SponsorshipListQuery,
	sponsorshipChanges,
	sponsorshipFilter,
	updateSponsorship,
} from "./submissions";
import { queueFilter } from "./ticket-query";

const EDITED_LOG = /edited sponsorship/;
const DELETED_LOG = /deleted sponsorship/;
const DB_URL = process.env.SUPPORT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

setDefaultTimeout(60_000);

const oid = () => new mongoose.Types.ObjectId();

let seq = 0;
async function sponsorUser(name: string): Promise<string> {
	seq += 1;
	const steamId = String(76_561_198_500_000_000n + BigInt(seq));
	const now = new Date();
	await UserModel.collection.insertOne({
		createdAt: now,
		email: `${steamId}@steam.invalid`,
		emailVerified: false,
		name,
		steamId,
		updatedAt: now,
	});
	return steamId;
}

const mod = {
	id: oid().toHexString(),
	name: "Staffer",
	role: "mod",
	steamId: "76561198000000998",
};

let video = 0;
const nextLink = () => {
	video += 1;
	return `https://www.youtube.com/watch?v=spn${String(video).padStart(8, "0")}`;
};

const add = async (
	steamId: string,
	extra: { rewardGems?: number; server?: string } = {}
) =>
	await createSponsorship(mod, {
		description: "Payload on Titan, 20 minutes.",
		link: nextLink(),
		steamId,
		youtubeHandle: "@TitanClips",
		...extra,
	});

const list = (query: Partial<SponsorshipListQuery> = {}) =>
	listSponsorships({ amount: "all", limit: 30, status: "all", ...query });

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

function errorOf(run: () => unknown): unknown {
	try {
		run();
	} catch (err) {
		return err;
	}
	return null;
}

beforeAll(async () => {
	process.env.NODE_ENV = "test";
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[SponsorshipRequestModel, SponsorshipThreadModel, UserModel].map((m) =>
			m.createIndexes()
		)
	);
	// The staff member's own account: their name is read from it.
	const now = new Date();
	await UserModel.collection.insertOne({
		_id: new mongoose.Types.ObjectId(mod.id),
		createdAt: now,
		email: `${mod.steamId}@steam.invalid`,
		emailVerified: false,
		name: mod.name,
		steamId: mod.steamId,
		updatedAt: now,
	});
}, 120_000);

beforeEach(async () => {
	await Promise.all([
		ServerLogModel.deleteMany({}),
		SponsorshipRequestModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("list filters (pure)", () => {
	test("status, amount, period and server each add one clause", () => {
		expect(sponsorshipFilter({ amount: "all", status: "all" })).toEqual({});
		expect(sponsorshipFilter({ amount: "all", status: "pending" })).toEqual({
			status: { $in: ["pending", null] },
		});
		expect(sponsorshipFilter({ amount: "paid", status: "rejected" })).toEqual({
			$and: [{ status: "rejected" }, { rewardGems: { $ne: null } }],
		});
		expect(sponsorshipFilter({ amount: "unpaid", status: "all" })).toEqual({
			rewardGems: null,
		});
		expect(
			sponsorshipFilter({ amount: "all", period: "2026-12", status: "all" })
		).toEqual({
			createdAt: {
				$gte: new Date("2026-12-01T00:00:00Z"),
				$lt: new Date("2027-01-01T00:00:00Z"),
			},
		});
		expect(
			sponsorshipFilter({ amount: "all", server: " a.b (1) ", status: "all" })
		).toEqual({ server: { $options: "i", $regex: "a\\.b \\(1\\)" } });
	});

	test("a period is a whole UTC month; anything else is no period", () => {
		expect(periodRange("2026-02")).toEqual({
			end: new Date("2026-03-01T00:00:00Z"),
			start: new Date("2026-02-01T00:00:00Z"),
		});
		expect(periodRange("2026-13")).toBeNull();
		expect(periodRange("26-01")).toBeNull();
		expect(
			sponsorshipFilter({ amount: "all", period: "x", status: "all" })
		).toEqual({});
	});

	test("rows from before the status field read as pending", () => {
		expect(readStatus(undefined)).toBe("pending");
		expect(readStatus(null)).toBe("pending");
		expect(readStatus("approved")).toBe("approved");
		expect(readStatus("rejected")).toBe("rejected");
	});
});

describe("edits (pure)", () => {
	const doc = (status: string | null): RequestDoc => ({
		_id: oid(),
		link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
		rewardGems: null,
		server: "",
		status,
		ticketId: oid(),
		userId: oid(),
	});

	test("lists only the fields that change; a new link renames the request", () => {
		const { changed, set } = sponsorshipChanges(doc("pending"), {
			link: "https://youtu.be/abcdefghijk",
			rewardGems: 5000,
			server: "",
		});
		expect(changed).toEqual(["link", "rewardGems"]);
		expect(set).toMatchObject({
			link: "https://www.youtube.com/watch?v=abcdefghijk",
			rewardGems: 5000,
			type: "YouTube Sponsorship (https://www.youtube.com/watch?v=abcdefghijk)",
		});
	});

	test("an approved sponsorship keeps its status; a bad link is refused", () => {
		expect(
			errorOf(() => sponsorshipChanges(doc("approved"), { status: "rejected" }))
		).toMatchObject({ code: "SPONSORSHIP_APPROVED", status: 409 });
		expect(
			sponsorshipChanges(doc(null), { status: "rejected" }).changed
		).toEqual(["status"]);
		expect(
			errorOf(() =>
				sponsorshipChanges(doc("pending"), { link: "https://example.com/v" })
			)
		).toMatchObject({ code: "INVALID_LINK", status: 400 });
	});
});

describe("support queues", () => {
	test("sponsorship tickets are in no ticket queue", () => {
		expect(SECTION_CATEGORIES).toContain("Sponsorship Request");
		expect(inOwnSection("Sponsorship Request")).toBe(true);
		expect(inOwnSection("Sponsor Order")).toBe(true);
		const support = queueFilter("support") as {
			category: { $nin: unknown[] };
		};
		expect(support.category.$nin).toContain("Sponsorship Request");
		const maps = JSON.stringify(queueFilter("maps"));
		expect(maps).not.toContain("Sponsorship Request");
	});
});

describe("staff add, edit, delete", () => {
	test("adding one opens the sponsor's ticket and logs it", async () => {
		const steamId = await sponsorUser("Clip Maker");
		const added = await add(steamId, { rewardGems: 2500, server: "Titan #1" });
		expect(added).toMatchObject({
			addedBy: { id: mod.id, name: "Staffer" },
			description: "Payload on Titan, 20 minutes.",
			rewardGems: 2500,
			server: "Titan #1",
			sponsor: { name: "Clip Maker", steamId },
			status: "pending",
			sponsoredServers: [],
			youtubeHandle: "TitanClips",
		});
		expect(added.ticketStatus).not.toBe(TICKET_STATUS.closed);
		const ticket = await SponsorshipThreadModel.findOne({
			number: added.ticketNumber,
		}).lean();
		expect(ticket).toMatchObject({
			category: "Sponsorship Request",
			ref: { id: added.link, type: "sponsorship" },
		});
		const log = await ServerLogModel.findOne({ actorId: mod.id }).lean();
		expect(log?.message).toContain(
			`added sponsorship ${added.id} for "Clip Maker" <${steamId}>`
		);
	});

	test("an unknown SteamID or a video already requested is refused", async () => {
		await expect(add("76561198999999999")).rejects.toMatchObject({
			code: "NOT_FOUND",
			status: 404,
		});
		const steamId = await sponsorUser("Twice");
		const first = await add(steamId);
		await expect(
			createSponsorship(mod, {
				description: "",
				link: first.link,
				steamId,
				youtubeHandle: "TitanClips",
			})
		).rejects.toMatchObject({ code: "ALREADY_REQUESTED", status: 409 });
	});

	test("an edit changes the fields and logs which; no change logs nothing", async () => {
		const added = await add(await sponsorUser("Editor"));
		const edited = await updateSponsorship(added.id, mod, {
			rewardGems: 900,
			server: "Titan Payload",
			status: "rejected",
		});
		expect(edited).toMatchObject({
			rewardGems: 900,
			server: "Titan Payload",
			status: "rejected",
		});
		await updateSponsorship(added.id, mod, { server: "Titan Payload" });
		const logs = await ServerLogModel.find({
			message: EDITED_LOG,
		}).lean();
		expect(logs.map((l) => l.message)).toEqual([
			expect.stringContaining(
				`edited sponsorship ${added.id} (status, server, rewardGems)`
			),
		]);
	});

	test("a reject that meets an approval leaves the sponsorship approved", async () => {
		const added = await add(await sponsorUser("Raced"));
		// Somebody approves it between the read and the write of this edit.
		const race = spyOn(
			SponsorshipRequestModel,
			"exists"
		).mockImplementationOnce((() => ({
			session: async () => {
				await SponsorshipRequestModel.updateOne(
					{ _id: added.id },
					{ $set: { approvedAt: new Date(), status: "approved" } }
				);
				return null;
			},
		})) as never);
		try {
			await expect(
				updateSponsorship(added.id, mod, {
					link: nextLink(),
					status: "rejected",
				})
			).rejects.toMatchObject({ code: "SPONSORSHIP_APPROVED", status: 409 });
		} finally {
			race.mockRestore();
		}
		expect((await getSponsorship(added.id, "mod")).status).toBe("approved");
		expect(await ServerLogModel.exists({ message: EDITED_LOG })).toBeNull();
	});

	test("a delete removes it, closes its ticket and logs the reason", async () => {
		const added = await add(await sponsorUser("Gone"));
		await deleteSponsorship(added.id, mod, "Duplicate of another video");
		expect(await SponsorshipRequestModel.exists({ _id: added.id })).toBeNull();
		const ticket = await SponsorshipThreadModel.findOne({
			number: added.ticketNumber,
		}).lean();
		expect(ticket?.status).toBe(TICKET_STATUS.closed);
		const log = await ServerLogModel.findOne({
			message: DELETED_LOG,
		}).lean();
		expect(log?.message).toContain(
			`deleted sponsorship ${added.id} (${added.link}): Duplicate of another video`
		);
		await expect(getSponsorship(added.id, "mod")).rejects.toMatchObject({
			status: 404,
		});
	});
});

describe("list", () => {
	test("newest first in cursor pages, to the end", async () => {
		const steamId = await sponsorUser("Pager");
		const made: string[] = [];
		// One after another, so they are created in this order.
		await [0, 1, 2, 3, 4].reduce(async (before) => {
			await before;
			made.push((await add(steamId)).id);
		}, Promise.resolve());
		const first = await list({ limit: 2 });
		expect(ids(first.items)).toEqual(made.slice(3).reverse());
		expect(first.nextCursor).not.toBeNull();
		const second = await list({
			cursor: first.nextCursor ?? undefined,
			limit: 2,
		});
		expect(ids(second.items)).toEqual(made.slice(1, 3).reverse());
		const last = await list({
			cursor: second.nextCursor ?? undefined,
			limit: 2,
		});
		expect(ids(last.items)).toEqual(made.slice(0, 1));
		expect(last.nextCursor).toBeNull();
	});

	test("filters by sponsor, server, amount, period and status", async () => {
		const alice = await add(await sponsorUser("Alice Frags"), {
			rewardGems: 1000,
			server: "Titan Payload #2",
		});
		const bob = await add(await sponsorUser("Bob Rockets"));
		await updateSponsorship(bob.id, mod, { status: "rejected" });
		await SponsorshipRequestModel.collection.updateOne(
			{ _id: new mongoose.Types.ObjectId(bob.id) },
			{ $set: { createdAt: new Date("2025-06-15T12:00:00Z") } }
		);

		expect(ids((await list({ sponsor: "alice" })).items)).toEqual([alice.id]);
		expect(
			ids((await list({ sponsor: alice.sponsor.steamId ?? "" })).items)
		).toEqual([alice.id]);
		expect(ids((await list({ server: "payload" })).items)).toEqual([alice.id]);
		expect(ids((await list({ amount: "paid" })).items)).toEqual([alice.id]);
		expect(ids((await list({ amount: "unpaid" })).items)).toEqual([bob.id]);
		expect(ids((await list({ status: "rejected" })).items)).toEqual([bob.id]);
		expect(ids((await list({ status: "pending" })).items)).toEqual([alice.id]);
		const june = await list({ period: "2025-06" });
		expect(ids(june.items)).toEqual([bob.id]);
		expect(june.items[0]?.period).toBe("2025-06");
	});
});
