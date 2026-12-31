// Creator codes, staff side (#538): the list with what each code sold and
// paid, making a code and changing its numbers (root), and switching one off
// or on (admin). Every change writes its staff log row in the same
// transaction.
import type {
	AdminCreatorCode,
	CreatorCodeCreate,
	CreatorCodeEdit,
} from "@hype/contracts/creator-codes";
import type { PageResult } from "@hype/contracts/pagination";
import {
	CreatorCodeModel,
	CreatorCodeSupportModel,
	ProfileModel,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { pageResult } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import {
	type CreatorCodeRow,
	codeKeyOf,
	codeStats,
	NO_SALES,
} from "./creator-codes";
import { CommerceError, isDuplicateKey, wrapError } from "./errors";
import type { ClientSession, ObjectId } from "./types";
import { getProfileBySteamInput } from "./users";

interface CreatorRow {
	avatar?: string | null;
	name?: string | null;
	steamId: string;
	userId: ObjectId;
}

async function toRows(codes: CreatorCodeRow[]): Promise<AdminCreatorCode[]> {
	const ids = codes.map((c) => c._id);
	const [stats, profiles, supports] = await Promise.all([
		codeStats(ids),
		ProfileModel.find(
			{ userId: { $in: codes.map((c) => c.userId) } },
			{ avatar: 1, name: 1, steamId: 1, userId: 1 }
		).lean<CreatorRow[]>(),
		CreatorCodeSupportModel.aggregate<{ _id: ObjectId; n: number }>([
			{ $match: { codeId: { $in: ids } } },
			{ $group: { _id: "$codeId", n: { $sum: 1 } } },
		]),
	]);
	const people = new Map(profiles.map((p) => [String(p.userId), p]));
	const supporters = new Map(supports.map((s) => [String(s._id), s.n]));
	return codes.map((c) => {
		const id = String(c._id);
		const creator = people.get(String(c.userId));
		return {
			...(stats.get(id) ?? NO_SALES),
			code: c.code,
			createdAt: isoOrNull(c.createdAt),
			creator: {
				avatar: creator?.avatar ?? "",
				id: String(c.userId),
				name: creator?.name ?? "",
				steamId: creator?.steamId ?? "",
			},
			disabledAt: isoOrNull(c.disabledAt),
			id,
			monthMaxCents: c.monthMaxCents,
			percent: c.percent,
			supporters: supporters.get(id) ?? 0,
		};
	});
}

async function rowOf(id: ObjectId | string): Promise<AdminCreatorCode> {
	const code = await CreatorCodeModel.findById(id).lean<CreatorCodeRow>();
	const [row] = code ? await toRows([code]) : [];
	if (!row) {
		throw notFound();
	}
	return row;
}

const notFound = () =>
	new CommerceError(404, "CREATOR_CODE_NOT_FOUND", "This code does not exist");

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Codes newest first; `q` is the start of a code, in any letter case. */
export async function listCreatorCodes(query: {
	limit: number;
	page: number;
	q: string;
}): Promise<PageResult<AdminCreatorCode>> {
	const filter = query.q
		? { codeKey: { $regex: `^${escapeRegex(codeKeyOf(query.q))}` } }
		: {};
	const [codes, total] = await Promise.all([
		CreatorCodeModel.find(filter)
			.sort({ _id: -1 })
			.skip((query.page - 1) * query.limit)
			.limit(query.limit)
			.lean<CreatorCodeRow[]>(),
		CreatorCodeModel.countDocuments(filter),
	]);
	return pageResult(await toRows(codes), total, query);
}

/** Make a code for a creator. One each, and every code is unique. */
export async function createCreatorCode(
	input: CreatorCodeCreate,
	actor: StaffActor
): Promise<AdminCreatorCode> {
	const creator = await getProfileBySteamInput(input.steamId);
	try {
		const id = await withTransaction(async (session) => {
			const [doc] = await CreatorCodeModel.create(
				[
					{
						code: input.code,
						codeKey: codeKeyOf(input.code),
						monthMaxCents: input.monthMaxCents,
						percent: input.percent,
						userId: creator.userId,
					},
				],
				{ session }
			);
			if (!doc) {
				throw new Error("creator code insert failed");
			}
			await logStaffAction(
				actor,
				`created creator code "${input.code}" for ${creator.steamId}: ${input.percent}% of each sale, at most ${dollars(input.monthMaxCents)} a month`,
				{ session }
			);
			return doc._id;
		});
		return await rowOf(id);
	} catch (error) {
		if (isDuplicateKey(error)) {
			throw wrapError(
				error,
				409,
				"CREATOR_CODE_EXISTS",
				"This code is taken, or this player already has a creator code"
			);
		}
		throw error;
	}
}

const loadCode = async (id: string, session: ClientSession) => {
	const code = await CreatorCodeModel.findOne({ _id: id }, null, {
		session,
	}).lean<CreatorCodeRow>();
	if (!code) {
		throw notFound();
	}
	return code;
};

/**
 * Change the percent, the month limit or both; what is not sent stays (#5052).
 * Earlier sales keep their percent.
 */
export async function editCreatorCode(
	id: string,
	{ reason, ...changes }: CreatorCodeEdit,
	actor: StaffActor
): Promise<AdminCreatorCode> {
	await withTransaction(async (session) => {
		const before = await loadCode(id, session);
		const { monthMaxCents, percent } = {
			monthMaxCents: before.monthMaxCents,
			percent: before.percent,
			...changes,
		};
		const changed = [
			percent === before.percent ? "" : `${before.percent}% → ${percent}%`,
			monthMaxCents === before.monthMaxCents
				? ""
				: `${dollars(before.monthMaxCents)} → ${dollars(monthMaxCents)} a month`,
		].filter(Boolean);
		if (changed.length === 0) {
			return;
		}
		await CreatorCodeModel.updateOne(
			{ _id: id },
			{ $set: { monthMaxCents, percent } },
			{ session }
		);
		await logStaffAction(
			actor,
			`edited creator code "${before.code}": ${changed.join(", ")}; reason: ${reason}`,
			{ session }
		);
	});
	return rowOf(id);
}

/** Switch a code off or on. Repeating a request changes and logs nothing. */
export async function setCreatorCodeDisabled(
	id: string,
	disabled: boolean,
	reason: string,
	actor: StaffActor
): Promise<AdminCreatorCode> {
	await withTransaction(async (session) => {
		const before = await loadCode(id, session);
		if (Boolean(before.disabledAt) === disabled) {
			return;
		}
		await CreatorCodeModel.updateOne(
			{ _id: id },
			{ $set: { disabledAt: disabled ? new Date() : null } },
			{ session }
		);
		await logStaffAction(
			actor,
			`${disabled ? "disabled" : "enabled"} creator code "${before.code}": ${reason}`,
			{ session }
		);
	});
	return rowOf(id);
}
