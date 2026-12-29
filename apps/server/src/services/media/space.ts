// The space player uploads may take in the media bucket, all pictures
// together. MEDIA_UPLOADS_CAP_MB is the limit and the switch: without it
// uploads stay off, even with a bucket configured.
//
// One document holds the bytes of every stored upload. A picture's row and
// its bytes are written in one transaction that only matches while the
// picture still fits, so uploads sent at the same time cannot pass the limit.
// A removed picture, and one the bucket refused, gives its bytes back.
//
// Staff hear of it once when the pictures pass ALERT_AT of the limit: a
// notice to every admin on the site (written in the same transaction) and a
// post in the staff Discord channel where one is set up. It is armed again
// when the pictures fall below REARM_AT, or the limit is raised.

import { adminRoleQuery } from "@hype/auth";
import { DomainError } from "@hype/contracts/errors";
import { MEDIA_UPLOAD_ERROR_CODES as CODES } from "@hype/contracts/media-uploads";
import {
	MediaUploadModel,
	MediaUsageModel,
	type mongoose,
	UserModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";
import { notify } from "../core/notifications";
import { alertStaff, DISCORD_COLORS } from "../support/discord";

type ClientSession = mongoose.ClientSession;

/** A megabyte as storage is billed: a million bytes, not 1024 times 1024. */
export const CAP_MB = 1_000_000;

/** Share of the limit at which staff are told. */
export const ALERT_AT = 0.8;
/** Share of the limit below which the next crossing is told again. */
export const REARM_AT = 0.7;

const USAGE_ID = "uploads";

/** Every upload writes the one usage document, so they wait for each other. */
const TX = { maxRetries: 30 };

export interface UploadsCapEnv {
	MEDIA_UPLOADS_CAP_MB?: number | string;
}

/** The limit in bytes, or null when none (or zero) is set: uploads are off. */
export function uploadsCapFromEnv(env: UploadsCapEnv): number | null {
	const mb = Number(env.MEDIA_UPLOADS_CAP_MB ?? 0);
	return Number.isFinite(mb) && mb > 0 ? Math.floor(mb * CAP_MB) : null;
}

let cap: number | null | undefined;

/** The configured limit in bytes (read once), or null when there is none. */
export function uploadsCap(): number | null {
	if (cap === undefined) {
		cap = uploadsCapFromEnv(ENV as UploadsCapEnv);
	}
	return cap;
}

/** Tests: use this limit (null = none); `undefined` reads the env again. */
export function setUploadsCap(bytes: number | null | undefined): void {
	cap = bytes;
}

const full = () =>
	new DomainError(
		503,
		CODES.storageFull,
		"There is no room for more pictures right now. Paste a link to your picture instead."
	);

/** Bytes of the pictures that are not removed. */
async function storedBytes(): Promise<number> {
	const [row] = await MediaUploadModel.aggregate<{ bytes: number }>([
		{ $match: { removedAt: { $exists: false } } },
		{ $group: { _id: null, bytes: { $sum: "$bytes" } } },
	]);
	return row?.bytes ?? 0;
}

/**
 * Makes the usage document on first use, from the pictures already there. Two
 * requests may both count; only the first one writes, and nothing is added or
 * given back before the document exists.
 */
async function ensureUsage(): Promise<void> {
	if (await MediaUsageModel.exists({ _id: USAGE_ID })) {
		return;
	}
	const bytes = await storedBytes();
	try {
		await MediaUsageModel.updateOne(
			{ _id: USAGE_ID },
			{ $setOnInsert: { bytes } },
			{ upsert: true }
		);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
}

const megabytes = (bytes: number) =>
	`${Math.round(bytes / CAP_MB).toLocaleString("en-US")} MB`;

const alertText = (bytes: number, limit: number) =>
	`Uploaded pictures take ${megabytes(bytes)} of ${megabytes(limit)} (${Math.floor((bytes / limit) * 100)}%). At the limit, players can only paste links. Raise the limit or remove pictures.`;

const ALERT_TITLE = "Picture uploads are almost full";

/** A notice to every admin, in the upload's transaction. */
async function tellAdmins(
	message: string,
	session: ClientSession
): Promise<void> {
	const admins = await UserModel.find(
		{ role: adminRoleQuery() },
		{ _id: 1 },
		{ session }
	)
		.limit(50)
		.lean<{ _id: mongoose.Types.ObjectId }[]>();
	for (const admin of admins) {
		// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
		await notify(
			{
				message,
				recipientId: admin._id,
				title: ALERT_TITLE,
				type: "media.uploads-almost-full",
			},
			session
		);
	}
}

/**
 * Marks the crossing of ALERT_AT on the usage document, or its end. Returns
 * the text to send when this upload crossed it.
 */
async function markCrossing(
	usage: { alertedAt?: Date | null; bytes: number },
	limit: number,
	session: ClientSession
): Promise<string | null> {
	if (!usage.alertedAt && usage.bytes >= limit * ALERT_AT) {
		await MediaUsageModel.updateOne(
			{ _id: USAGE_ID },
			{ $set: { alertedAt: new Date() } },
			{ session }
		);
		const message = alertText(usage.bytes, limit);
		await tellAdmins(message, session);
		return message;
	}
	if (usage.alertedAt && usage.bytes < limit * REARM_AT) {
		await MediaUsageModel.updateOne(
			{ _id: USAGE_ID },
			{ $unset: { alertedAt: 1 } },
			{ session }
		);
	}
	return null;
}

/**
 * Takes `bytes` for a picture and writes its row with `record`, both or
 * neither. Throws MEDIA_STORAGE_FULL when the picture does not fit in `limit`.
 */
export async function reserveSpace<T>(
	bytes: number,
	limit: number,
	record: (session: ClientSession) => Promise<T>
): Promise<T> {
	await ensureUsage();
	const { crossing, result } = await withTransaction(async (session) => {
		const usage = await MediaUsageModel.findOneAndUpdate(
			{ _id: USAGE_ID, bytes: { $lte: limit - bytes } },
			{ $inc: { bytes } },
			{ returnDocument: "after", session }
		).lean<{ alertedAt?: Date | null; bytes: number }>();
		if (!usage) {
			throw full();
		}
		return {
			crossing: await markCrossing(usage, limit, session),
			result: await record(session),
		};
	}, TX);
	if (crossing) {
		logEvent("warn", {
			action: "media.uploads_almost_full",
			message: crossing,
		});
		alertStaff({
			color: DISCORD_COLORS.created,
			description: crossing,
			title: ALERT_TITLE,
		});
	}
	return result;
}

/**
 * Gives a picture's bytes back. `drop` deletes its row or marks it removed
 * and answers whether it did: of two removals at once only one counts.
 */
export async function releaseSpace(
	bytes: number,
	drop: (session: ClientSession) => Promise<boolean>
): Promise<boolean> {
	await ensureUsage();
	return await withTransaction(async (session) => {
		if (!(await drop(session))) {
			return false;
		}
		const usage = await MediaUsageModel.findOneAndUpdate(
			{ _id: USAGE_ID },
			[{ $set: { bytes: { $max: [0, { $subtract: ["$bytes", bytes] }] } } }],
			{ returnDocument: "after", session, updatePipeline: true }
		).lean<{ alertedAt?: Date | null; bytes: number }>();
		const limit = uploadsCap();
		if (usage && limit !== null) {
			await markCrossing(usage, limit, session);
		}
		return true;
	}, TX);
}
