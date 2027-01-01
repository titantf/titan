// The one service behind every creation kind: lists, reads, writes, saves and
// forks. The routes pass the session user's id; this module never takes an
// owner from a request body. Inputs arrive already parsed by the kind's
// contract, so they are typed here by the fields every kind shares.

import { findBlockedWord } from "@hype/contracts/text-blocklist";
import type {
	BrowseSort,
	Issue,
	Visibility,
} from "@hype/contracts/tf2-creations/common";
import type { CreationContract } from "@hype/contracts/tf2-creations/creation";
import { Tf2CreationModel, type Tf2CreationRecord } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import type { CursorPage } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";
import type { ClientSession } from "mongoose";
import { z } from "zod";

import { assertOwner, assertReadable } from "./access";
import { dropOldDrafts, IN_MY_LIST } from "./drafts";
import { creationNotFound, Tf2CreationError } from "./errors";
import { tellFeed } from "./feed";
import type { CreationKindConfig } from "./kind";
import {
	type PresentedCreation,
	type PresentedDetail,
	presentCreation,
	presentCreations,
} from "./present";
import {
	afterCursor,
	BROWSE_ORDER,
	browseFilter,
	type ListOrder,
	type ListQuery,
	listProjection,
	MINE_ORDER,
	orderSort,
	pageOf,
} from "./queries";
import { createSaveStore } from "./saves";
import { newSlug } from "./slug";

const SLUG_ATTEMPTS = 3;
/** Drafts are no saved loadouts, but nobody makes them without end: this many
 * times what a player may save, all counted. */
const DRAFT_ROOM = 5;

/** The parsed browse query: paging, the sort and the kind's own filters. */
export interface BrowseQuery extends ListQuery {
	sort: BrowseSort;
	[filter: string]: unknown;
}

/** The parsed query of a player's own two lists: paging and the kind's filters. */
export interface OwnListQuery extends ListQuery {
	[filter: string]: unknown;
}

export interface CreateInput {
	name: string;
	payload: unknown;
	visibility: Visibility;
}

/** A draft of the loadout page (./drafts.ts). */
export interface DraftInput {
	/** The loadout it copies, when it is someone else's. */
	forkedFrom?: Tf2CreationRecord["_id"];
	name: string;
	payload: unknown;
}

export interface UpdateInput {
	name?: string;
	payload?: unknown;
	visibility?: Visibility;
}

export interface ForkInput {
	name?: string;
	visibility: Visibility;
}

export interface CreationServiceOptions {
	/** Most creations of this kind one user may save (tests lower it). */
	maxSaves?: number;
}

interface NewCreation {
	forkedFrom: Tf2CreationRecord["_id"] | null;
	name: string;
	payload: unknown;
	userId: string;
	visibility: Visibility;
}

export type CreationPage = CursorPage<PresentedCreation>;

export function createCreationService<Contract extends CreationContract>(
	kind: CreationKindConfig<Contract>,
	options: CreationServiceOptions = {}
) {
	const { contract } = kind;
	const { maxPerOwner } = contract.limits;
	const projection = listProjection(contract);
	const saves = createSaveStore(contract.kind, options.maxSaves);

	const ownedBy = (userId: string) =>
		Tf2CreationModel.countDocuments({
			...IN_MY_LIST,
			kind: contract.kind,
			userId,
		});

	const quotaExceeded = () =>
		new Tf2CreationError(
			409,
			"CREATION_QUOTA_EXCEEDED",
			`You can keep at most ${maxPerOwner} of these. Delete one first.`
		);

	// Responses are typed as presented, payload unknown: the payload was
	// checked against the contract when it was written.
	async function detail(
		record: Tf2CreationRecord,
		viewerId: string | null
	): Promise<PresentedDetail> {
		const [presented, savedByMe] = await Promise.all([
			presentCreation(record),
			viewerId ? saves.isSaved(record._id, viewerId) : false,
		]);
		return { ...presented, savedByMe };
	}

	async function findBySlug(slug: string): Promise<Tf2CreationRecord> {
		const record = await Tf2CreationModel.findOne({
			kind: contract.kind,
			slug,
		}).lean();
		if (!record) {
			throw creationNotFound();
		}
		return record;
	}

	/** Names are shown to other players: one with a blocked word is refused. */
	function checkName(name: string | undefined): void {
		if (name !== undefined && findBlockedWord(name) !== null) {
			throw new Tf2CreationError(
				400,
				"NAME_NOT_ALLOWED",
				"That name cannot be used here. Pick another."
			);
		}
	}

	/**
	 * Runs the kind's own check on a payload the request schema accepted (only
	 * loadouts have one: the item catalog). The payload is read again through
	 * the payload schema so the check receives the kind's own type. A catalog
	 * that cannot be read is a 503 from the check itself: nothing is stored
	 * unchecked.
	 */
	async function checkPayload(payload: unknown): Promise<void> {
		if (!kind.check) {
			return;
		}
		const issues: Issue[] = await kind.check(
			z.parse(contract.payload, payload)
		);
		if (issues.length > 0) {
			throw new Tf2CreationError(
				400,
				"LOADOUT_ITEMS_INVALID",
				"Some of these items cannot be worn like this",
				{
					issues: issues.map((issue) => ({
						...issue,
						path: `payload.${issue.path}`,
					})),
				}
			);
		}
	}

	/** A payload as this owner may keep it (only loadouts drop anything: a Titan
	 * taunt they don't have). One the rules no longer allow, in an old document
	 * that is copied, stays as it is. */
	function fitPayload(payload: unknown, userId: string): Promise<unknown> {
		const read = z.safeParse(contract.payload, payload);
		return kind.fit && read.success
			? kind.fit(read.data, userId)
			: Promise.resolve(payload);
	}

	/** Inserts with a fresh slug, drawing again in the rare case it is taken. */
	async function insert(
		fields: NewCreation,
		attempt = 1
	): Promise<Tf2CreationRecord> {
		try {
			const created = await Tf2CreationModel.create({
				...fields,
				draft: false,
				kind: contract.kind,
				slug: newSlug(),
			});
			return created.toObject();
		} catch (error) {
			if (isDuplicateKeyError(error) && attempt < SLUG_ATTEMPTS) {
				return insert(fields, attempt + 1);
			}
			throw error;
		}
	}

	/**
	 * Inserts while the owner keeps fewer than the kind allows. The count and
	 * the insert are separate steps, so an insert that raced past the cap is
	 * taken back and the owner never keeps more.
	 */
	async function insertWithinQuota(
		fields: NewCreation
	): Promise<Tf2CreationRecord> {
		if ((await ownedBy(fields.userId)) >= maxPerOwner) {
			throw quotaExceeded();
		}
		const record = await insert(fields);
		if ((await ownedBy(fields.userId)) > maxPerOwner) {
			await Tf2CreationModel.deleteOne({ _id: record._id });
			throw quotaExceeded();
		}
		return record;
	}

	async function listPage(
		filter: Record<string, unknown>,
		order: ListOrder,
		query: ListQuery
	): Promise<CreationPage> {
		const rows = await Tf2CreationModel.find(
			{
				$and: [filter, afterCursor(order, query.cursor)],
				kind: contract.kind,
			},
			projection
		)
			.sort(orderSort(order))
			.limit(query.limit + 1)
			.lean();
		const page = pageOf(rows, query.limit, order);
		return {
			items: await presentCreations(page.items),
			nextCursor: page.nextCursor,
		};
	}

	/** The same for several, in turn: the first refused one is the answer. */
	async function checkPayloads(payloads: readonly unknown[]): Promise<void> {
		for (const payload of payloads) {
			// biome-ignore lint/performance/noAwaitInLoops: the item lists are read once and kept
			await checkPayload(payload);
		}
	}

	return {
		/**
		 * Adds drafts of the owner in the caller's transaction, all or none. The
		 * payloads have passed `checkPayloads` before it began.
		 */
		async addDrafts(
			userId: string,
			inputs: readonly DraftInput[],
			session: ClientSession
		): Promise<Tf2CreationRecord[]> {
			if (inputs.length === 0) {
				return [];
			}
			await dropOldDrafts(userId, session);
			const kept = await Tf2CreationModel.countDocuments({
				kind: contract.kind,
				userId,
			}).session(session);
			if (kept + inputs.length > maxPerOwner * DRAFT_ROOM) {
				throw quotaExceeded();
			}
			const made = await Tf2CreationModel.create(
				inputs.map(({ forkedFrom = null, name, payload }) => ({
					draft: true,
					forkedFrom,
					kind: contract.kind,
					name,
					payload,
					slug: newSlug(),
					...(forkedFrom && { untouched: true }),
					userId,
					visibility: "private" as const,
				})),
				{ ordered: true, session }
			);
			return made.map((record) => record.toObject());
		},

		/** Public creations only, with the kind's filters, newest or most saved first. */
		browse: (query: BrowseQuery): Promise<CreationPage> =>
			listPage(
				{ ...browseFilter(kind.filterPaths, query), visibility: "public" },
				BROWSE_ORDER[query.sort],
				query
			),

		checkName,

		checkPayloads,

		async create(userId: string, input: CreateInput): Promise<PresentedDetail> {
			checkName(input.name);
			await checkPayload(input.payload);
			const record = await insertWithinQuota({
				forkedFrom: null,
				name: input.name,
				payload: await fitPayload(input.payload, userId),
				userId,
				visibility: input.visibility,
			});
			await tellFeed(null, record);
			return detail(record, userId);
		},

		detail,

		/**
		 * Copies a creation the caller may read into the caller's own. The copy
		 * is the caller's; it names its source only while that source is public.
		 */
		async fork(
			source: Tf2CreationRecord,
			userId: string,
			input: ForkInput
		): Promise<PresentedDetail> {
			checkName(input.name);
			const record = await insertWithinQuota({
				forkedFrom: source._id,
				name: input.name ?? source.name,
				payload: await fitPayload(source.payload, userId),
				userId,
				visibility: input.visibility,
			});
			await tellFeed(null, record);
			return detail(record, userId);
		},

		/** The user's own creations, every visibility, last edited first. */
		listMine: (userId: string, query: OwnListQuery): Promise<CreationPage> =>
			listPage(
				{ ...browseFilter(kind.filterPaths, query), ...IN_MY_LIST, userId },
				MINE_ORDER,
				query
			),

		/** The user's saved list, last saved first. */
		async listSaved(
			userId: string,
			query: OwnListQuery
		): Promise<CreationPage> {
			const page = await saves.page(
				userId,
				query,
				browseFilter(kind.filterPaths, query)
			);
			// Save rows only exist for creations their user can read (see
			// saves.ts); the visibility condition stays as a second line of
			// defence.
			const records = await Tf2CreationModel.find(
				{
					_id: { $in: page.items.map((row) => row.creationId) },
					kind: contract.kind,
					visibility: { $ne: "private" },
				},
				projection
			).lean();
			const byId = new Map(
				records.map((record) => [record._id.toString(), record])
			);
			const ordered = page.items.flatMap((row) => {
				const record = byId.get(row.creationId.toString());
				return record ? [record] : [];
			});
			return {
				items: await presentCreations(ordered),
				nextCursor: page.nextCursor,
			};
		},

		/** A creation the caller owns, or 403 (404 when private). */
		async loadOwned(slug: string, userId: string): Promise<Tf2CreationRecord> {
			const record = await findBySlug(slug);
			assertOwner(record, userId);
			return record;
		},

		/** A creation the caller may read, or 404. */
		async loadReadable(
			slug: string,
			viewerId: string | null
		): Promise<Tf2CreationRecord> {
			const record = await findBySlug(slug);
			assertReadable(record, viewerId);
			return record;
		},

		/** Deletes the owner's creation and every save of it, together. */
		async remove(record: Tf2CreationRecord): Promise<void> {
			await withTransaction(async (session) => {
				await Tf2CreationModel.deleteOne({
					_id: record._id,
					userId: record.userId,
				}).session(session);
				await saves.dropAll(record._id, session);
				await kind.onRemove?.(record, session);
			});
			await tellFeed(record, null);
		},

		save: (record: Tf2CreationRecord, userId: string) =>
			saves.save(record._id, userId),

		unsave: (record: Tf2CreationRecord, userId: string) =>
			saves.unsave(record._id, userId),

		/**
		 * Changes the owner's creation: its name, its payload (checked like a
		 * new one) or who can see it. Going private takes it out of everyone's
		 * saved list in the same transaction, and its save count goes to zero.
		 * A draft becomes a saved one.
		 */
		async update(
			record: Tf2CreationRecord,
			input: UpdateInput,
			userId: string
		): Promise<PresentedDetail> {
			checkName(input.name);
			if (input.payload !== undefined) {
				await checkPayload(input.payload);
			}
			if (
				record.draft &&
				!record.listed &&
				(await ownedBy(userId)) >= maxPerOwner
			) {
				throw quotaExceeded();
			}
			const changes = {
				draft: false,
				...(input.name !== undefined && { name: input.name }),
				...(input.payload !== undefined && {
					payload: await fitPayload(input.payload, userId),
				}),
				...(input.visibility !== undefined && {
					visibility: input.visibility,
				}),
			};
			const mine = { _id: record._id, userId: record.userId };
			const goesPrivate =
				input.visibility === "private" && record.visibility !== "private";
			const updated = goesPrivate
				? await withTransaction(async (session) => {
						await saves.dropAll(record._id, session);
						return Tf2CreationModel.findOneAndUpdate(
							mine,
							{ $set: { ...changes, saveCount: 0 }, $unset: { listed: 1 } },
							{ returnDocument: "after", session }
						).lean();
					})
				: await Tf2CreationModel.findOneAndUpdate(
						mine,
						{ $set: changes, $unset: { listed: 1 } },
						{ returnDocument: "after" }
					).lean();
			if (!updated) {
				throw creationNotFound();
			}
			await kind.onChange?.(updated);
			await tellFeed(record, updated);
			return detail(updated, userId);
		},
	};
}

export type CreationService = ReturnType<typeof createCreationService>;
