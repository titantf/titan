// What the player did for a copy (#1963), read back from its own records: for
// the item's details, and for items that were already waiting when the inbox
// began to keep it. The records written with the item still say it: its row
// on the drops feed names the activity and the server, its first history entry
// names what caused it. Only the item's own records count, and what they do
// not say stays the general line: nothing here guesses.
import {
	type ItemSource,
	type ItemSourceKind,
	readSource,
	sourceKindOf,
} from "@hype/contracts/item-source";
import {
	InventoryItemModel,
	ItemDropModel,
	ItemHistoryModel,
	mongoose,
} from "@hype/db";

import { chatServerNames, savedServerName } from "../../chat/server-names";
import { causeSource } from "../item-earned";
import type { ClientSession, Id } from "./types";
import type { FoundRow } from "./view";

/** What the first history entry points at, where that alone says how. */
const KIND_BY_REF: Readonly<Record<string, ItemSourceKind>> = {
	AdventClaim: "advent",
	ArtContest: "contest",
	CommunityChallengeWeek: "community-challenge",
	CommunityOvertimeReward: "community-overtime",
	CommunityReward: "community-rank",
	PlusChest: "titan-plus",
	SeasonGoal: "season",
	SeasonReward: "season",
	TournamentPlayer: "tournament",
	XpEntry: "level-up",
};

type Source = NonNullable<FoundRow["earned"]>;

/** Waiting rows that may have more to tell: earned items without a source. */
const untold = ({ earned, method, ref }: FoundRow): boolean =>
	!earned &&
	ref.kind === "item" &&
	(method === "reward" ||
		method === "drop" ||
		method === "contract" ||
		method === "season") &&
	mongoose.isValidObjectId(ref.id);

/** The source of each of the player's own inventory rows, by row id. */
async function sourcesOf(
	rowIds: readonly string[],
	userId: Id,
	session?: ClientSession
): Promise<Map<string, Source>> {
	const owner = new mongoose.Types.ObjectId(String(userId));
	const opts = session ? { session } : {};
	const copies = await InventoryItemModel.find(
		{ _id: { $in: rowIds }, userId: owner },
		{ serial: 1 },
		opts
	).lean<{ _id: mongoose.Types.ObjectId; serial?: number | null }[]>();
	const rowOf = new Map(
		copies.flatMap((c) => (c.serial ? [[c.serial, String(c._id)]] : []))
	);
	const serials = [...rowOf.keys()];
	if (serials.length === 0) {
		return new Map();
	}
	const first = await ItemHistoryModel.find(
		{ event: "created", seq: 0, serial: { $in: serials }, toUserId: owner },
		{ earned: 1, refType: 1, rowId: 1, serial: 1 },
		opts
	).lean<
		{
			earned?: Source | null;
			refType?: string | null;
			rowId?: mongoose.Types.ObjectId | null;
			serial: number;
		}[]
	>();
	const drops = await ItemDropModel.find(
		{
			notable: { $in: [true, false] },
			serial: { $in: serials },
			userId: owner,
		},
		{ activity: 1, serial: 1, serverName: 1 },
		opts
	).lean<
		{
			activity?: string | null;
			serial?: number | null;
			serverName?: string | null;
		}[]
	>();
	const names = await chatServerNames();
	const dropOf = new Map(drops.map((drop) => [drop.serial, drop]));
	const sources = new Map<string, Source>();
	for (const entry of first) {
		const rowId = rowOf.get(entry.serial);
		// A row the copy reached later (a trade) was not what its maker earned.
		if (!rowId || String(entry.rowId) !== rowId) {
			continue;
		}
		const drop = dropOf.get(entry.serial);
		const server = savedServerName(names, drop?.serverName);
		const kind =
			sourceKindOf(drop?.activity) ?? KIND_BY_REF[entry.refType ?? ""];
		const source =
			entry.earned ??
			(kind
				? causeSource({
						earned: { kind },
						origin: "reward",
						server: server ? { name: server } : null,
					})
				: null);
		if (source) {
			sources.set(rowId, source);
		}
	}
	return sources;
}

/** What its owner did to get this copy, or null when its records do not say. */
export async function sourceOfCopy(
	rowId: unknown,
	userId: Id
): Promise<ItemSource | null> {
	const id = String(rowId);
	return readSource((await sourcesOf([id], userId)).get(id));
}

/** The rows with the source their item's own records know, where one is missing. */
export async function withKnownSources(
	rows: readonly FoundRow[],
	userId: Id,
	session?: ClientSession
): Promise<FoundRow[]> {
	const ids = rows.filter(untold).map((row) => row.ref.id);
	if (ids.length === 0) {
		return [...rows];
	}
	const sources = await sourcesOf(ids, userId, session);
	return rows.map((row) => {
		const earned = sources.get(row.ref.id);
		return earned && untold(row) ? { ...row, earned } : row;
	});
}
