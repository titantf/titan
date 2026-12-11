// Turns stored creations into the API's response shape (the contract's
// `summary` and `detail`): string ids, ISO dates, the owner as a public
// profile card (name, avatar, SteamID64; never an email or a session), and
// the fork source only while that source is public.

import type {
	CreationKind,
	Visibility,
} from "@hype/contracts/tf2-creations/common";
import type { Tf2CreationRecord } from "@hype/db";
import { Tf2CreationModel } from "@hype/db";
import type { UserCard } from "../../core/user-cards";
import { loadUserCards } from "../../core/user-cards";

/** Stored fields every response needs, besides the payload. */
export const META_FIELDS = [
	"createdAt",
	"forkedFrom",
	"kind",
	"name",
	"saveCount",
	"slug",
	"updatedAt",
	"userId",
	"visibility",
] as const;

export interface PresentedOwner {
	/** Profile avatar URL, "" when there is none. */
	avatar: string;
	id: string;
	/** Null when the account no longer exists. */
	name: string | null;
	steamId: string | null;
}

export interface PresentedCreation {
	createdAt: string;
	forkedFrom: { name: string; slug: string } | null;
	id: string;
	kind: CreationKind;
	name: string;
	owner: PresentedOwner;
	payload: unknown;
	saveCount: number;
	slug: string;
	updatedAt: string;
	visibility: Visibility;
}

/** A full document as one reader sees it. */
export interface PresentedDetail extends PresentedCreation {
	savedByMe: boolean;
}

type ForkSources = ReadonlyMap<string, { name: string; slug: string }>;

async function publicSources(
	records: readonly Tf2CreationRecord[]
): Promise<ForkSources> {
	const ids = records.flatMap((record) =>
		record.forkedFrom ? [record.forkedFrom] : []
	);
	if (ids.length === 0) {
		return new Map();
	}
	const sources = await Tf2CreationModel.find(
		{ _id: { $in: ids }, visibility: "public" },
		{ name: 1, slug: 1 }
	).lean();
	return new Map(
		sources.map((source) => [
			source._id.toString(),
			{ name: source.name, slug: source.slug },
		])
	);
}

function presentOwner(id: string, card: UserCard | undefined): PresentedOwner {
	return {
		avatar: card?.avatar ?? "",
		id,
		name: card?.name ?? null,
		steamId: card?.steamId || null,
	};
}

function present(
	record: Tf2CreationRecord,
	owners: ReadonlyMap<string, UserCard>,
	sources: ForkSources
): PresentedCreation {
	const ownerId = record.userId.toString();
	return {
		createdAt: record.createdAt.toISOString(),
		forkedFrom:
			(record.forkedFrom && sources.get(record.forkedFrom.toString())) ?? null,
		id: record._id.toString(),
		kind: record.kind,
		name: record.name,
		owner: presentOwner(ownerId, owners.get(ownerId)),
		payload: record.payload,
		saveCount: record.saveCount,
		slug: record.slug,
		updatedAt: record.updatedAt.toISOString(),
		visibility: record.visibility,
	};
}

/** The owners and the public fork sources of `records`, one query each. */
function lookups(records: readonly Tf2CreationRecord[]) {
	return Promise.all([
		loadUserCards(records.map((record) => record.userId)),
		publicSources(records),
	]);
}

/** Presents many records with one owner lookup and one fork source query. */
export async function presentCreations(
	records: readonly Tf2CreationRecord[]
): Promise<PresentedCreation[]> {
	const [owners, sources] = await lookups(records);
	return records.map((record) => present(record, owners, sources));
}

export async function presentCreation(
	record: Tf2CreationRecord
): Promise<PresentedCreation> {
	const [owners, sources] = await lookups([record]);
	return present(record, owners, sources);
}
