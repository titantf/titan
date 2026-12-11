// Fixtures of the retention suites: raw inserts (the driver, not mongoose) so
// a test sets exactly the dates, ids and missing fields it needs, as imported
// legacy rows have them.
import {
	BanModel,
	ChatMessageModel,
	mongoose,
	StaffApplicationModel,
	StaffApplicationVoteModel,
	SupportReplyModel,
	SupportTicketModel,
	TICKET_STATUS,
	UserModel,
} from "@hype/db";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";

type Id = mongoose.Types.ObjectId;
type Doc = Record<string, unknown>;

const DAY_MS = 86_400_000;

export const daysAgo = (days: number): Date =>
	new Date(Date.now() - days * DAY_MS);

/** A unique ObjectId made at `date` (how an imported row's `_id` dates its import). */
export const idAt = (date: Date): Id =>
	new mongoose.Types.ObjectId(
		Math.floor(date.getTime() / 1000)
			.toString(16)
			.padStart(8, "0") + new mongoose.Types.ObjectId().toHexString().slice(8)
	);

let serial = 0;

/** A fresh SteamID64. */
export function newSteamId(): string {
	serial += 1;
	return String(76_561_198_000_000_000n + BigInt(serial));
}

export interface Player {
	id: Id;
	name: string;
	steamId: string;
}

export async function insertUser(fields: Doc = {}): Promise<Player> {
	const steamId = newSteamId();
	const player = {
		id: new mongoose.Types.ObjectId(),
		name: `Player ${steamId.slice(-6)}`,
		steamId,
	};
	await UserModel.collection.insertOne({
		_id: player.id,
		banned: false,
		createdAt: new Date(),
		email: `${steamId}@test.invalid`,
		emailVerified: false,
		name: player.name,
		role: "user",
		steamId,
		updatedAt: new Date(),
		...fields,
	});
	return { ...player, name: String(fields.name ?? player.name) };
}

/** A `bans` row for `player` (permanent unless `fields` say otherwise). */
export async function insertBan(
	player: { id?: Id; steamId: string },
	fields: Doc = {}
): Promise<void> {
	await BanModel.collection.insertOne({
		createdAt: daysAgo(400),
		lengthSeconds: 0,
		permanent: true,
		reason: "test",
		steamId: player.steamId,
		...(player.id ? { userId: player.id } : {}),
		...fields,
	});
}

/** A row in any player-keyed collection (chat, joins, leaves, devices). */
export async function insertRow(
	model: { collection: mongoose.Collection },
	createdAt: Date,
	fields: Doc
): Promise<Id> {
	const _id = new mongoose.Types.ObjectId();
	await model.collection.insertOne({ _id, createdAt, ...fields });
	return _id;
}

export const insertChat = (
	player: { id?: Id; steamId: string },
	createdAt: Date
): Promise<Id> =>
	insertRow(ChatMessageModel, createdAt, {
		channel: "global",
		message: "hello",
		steamId: player.steamId,
		...(player.id ? { userId: player.id } : {}),
	});

let ticketNumber = 0;

/** A support ticket; closed and dated a year before the period by default. */
export async function insertTicket(
	owner: Player,
	fields: Doc = {},
	createdAt = daysAgo(1200)
): Promise<Id> {
	const _id = idAt(createdAt);
	ticketNumber += 1;
	await SupportTicketModel.collection.insertOne({
		_id,
		category: "General",
		createdAt,
		message: "message",
		number: ticketNumber,
		replyCount: 0,
		status: TICKET_STATUS.closed,
		steamId: owner.steamId,
		subject: "subject",
		updatedAt: createdAt,
		userId: owner.id,
		...fields,
	});
	return _id;
}

/** An open ticket made `days` ago (its `_id` and `updatedAt` too), no reply. */
export const insertOpenTicket = (
	owner: Player,
	days: number,
	fields: Doc = {}
): Promise<Id> =>
	insertTicket(owner, { status: TICKET_STATUS.open, ...fields }, daysAgo(days));

/** `player` acting on the support pages (support/tickets.ts `Actor`). */
export const actorOf = (player: Player, role = "user") => ({
	name: player.name,
	role,
	steamId: player.steamId,
	userId: String(player.id),
});

export async function insertReply(
	ticketId: Id,
	author: Player,
	message = "reply",
	createdAt = daysAgo(1200),
	fields: Doc = {}
): Promise<Id> {
	const _id = idAt(createdAt);
	await SupportReplyModel.collection.insertOne({
		_id,
		createdAt,
		message,
		staff: false,
		steamId: author.steamId,
		ticketId,
		updatedAt: createdAt,
		userId: author.id,
		...fields,
	});
	return _id;
}

/** A staff application on `ticketId`, made `days` ago (its `_id` too). */
export async function insertApplication(
	applicant: Player,
	ticketId: Id,
	days = 1200
): Promise<Id> {
	const createdAt = daysAgo(days);
	const _id = idAt(createdAt);
	await StaffApplicationModel.collection.insertOne({
		_id,
		createdAt,
		listed: true,
		pitch: "pick me",
		position: "moderator",
		steamId: applicant.steamId,
		ticketId,
		type: "Moderator Application",
		userId: applicant.id,
	});
	return _id;
}

/** A player's support or concern on an application. */
export async function insertVote(
	applicationId: Id,
	voter: Player,
	kind: "concern" | "support" = "support"
): Promise<Id> {
	const _id = new mongoose.Types.ObjectId();
	await StaffApplicationVoteModel.collection.insertOne({
		_id,
		applicationId,
		createdAt: daysAgo(1200),
		kind,
		note: kind === "concern" ? "private reason" : "",
		userId: voter.id,
	});
	return _id;
}

/** Whether the row `_id` is still in `model`'s collection. */
export const stillThere = async (
	model: { collection: mongoose.Collection },
	_id: Id
): Promise<boolean> =>
	(await model.collection.countDocuments({ _id }, { limit: 1 })) === 1;

/** For each of `ids`, whether it is still in `model`'s collection. */
export const remaining = (
	model: { collection: mongoose.Collection },
	ids: readonly Id[]
): Promise<boolean[]> => Promise.all(ids.map((id) => stillThere(model, id)));

/** beforeAll budget: a fresh test database builds every index first. */
export const SETUP_TIMEOUT_MS = 120_000;

/** Connect to this process's test database, emptied, with every index. */
export async function openRetentionDb(url: string): Promise<void> {
	await mongoose.connect(url);
	await resetTestDatabase();
}

export async function closeRetentionDb(): Promise<void> {
	await clearTestDatabase();
	await mongoose.disconnect();
}

/** Empty every collection between tests (indexes stay). */
export async function emptyCollections(): Promise<void> {
	const { db } = mongoose.connection;
	if (!db) {
		throw new Error("not connected");
	}
	const collections = await db.collections();
	await Promise.all(
		collections
			.filter((c) => !c.collectionName.startsWith("__"))
			.map((c) => c.deleteMany({}))
	);
}
