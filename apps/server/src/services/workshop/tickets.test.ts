// bun test apps/server/src/services/workshop/tickets.test.ts
// Which voting ticket a vote uses up. Needs the local replica set.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	createDb,
	InventoryItemModel,
	mongoose,
	StoreItemModel,
	VOTING_TICKET_LEGACY_ITEM_ID,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { ObjectId } from "./common";
import {
	consumeVotingTickets,
	countVotingTickets,
	NoVotingTickets,
} from "./tickets";

const userId = new mongoose.Types.ObjectId();
const steamId = "76561198000000001";

let ticketItemId: ObjectId;

/** What makes a ticket more than a plain one. */
interface TicketMarks {
	favourite?: boolean;
	shiny?: boolean;
	wrap?: { at: Date; by: ObjectId };
}

/** One ticket of the player; its id. */
async function ticket(marks: TicketMarks = {}): Promise<string> {
	const row = await InventoryItemModel.create({
		itemId: ticketItemId,
		steamId,
		userId,
		...marks,
	});
	return String(row._id);
}

const spendOne = () =>
	withTransaction((session) => consumeVotingTickets(userId, 1, session));

const left = async () =>
	(await InventoryItemModel.distinct("_id", { userId })).map(String);

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
	const item = await StoreItemModel.create({
		legacyId: VOTING_TICKET_LEGACY_ITEM_ID,
		name: "Voting Ticket",
	});
	ticketItemId = item._id;
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await InventoryItemModel.deleteMany({ userId });
});

describe("the ticket a vote uses up (#5009)", () => {
	test("a favourite goes last, also when it is the oldest", async () => {
		const favourite = await ticket({ favourite: true });
		const shiny = await ticket({ shiny: true });
		const plain = await ticket();
		await spendOne();
		expect(await left()).not.toContain(plain);
		await spendOne();
		expect(await left()).not.toContain(shiny);
		expect(await left()).toEqual([favourite]);
		// The only one left is used: the player asked to vote with a ticket.
		await spendOne();
		expect(await left()).toEqual([]);
	});

	test("a ticket wrapped as a present is not counted and not used", async () => {
		const present = await ticket({ wrap: { at: new Date(), by: userId } });
		expect(await countVotingTickets(userId)).toBe(0);
		await expect(spendOne()).rejects.toBeInstanceOf(NoVotingTickets);
		await ticket();
		expect(await countVotingTickets(userId)).toBe(1);
		await spendOne();
		expect(await left()).toEqual([present]);
	});
});
