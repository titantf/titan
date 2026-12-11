// Creator tag (chat prefix "YouTuber" / "Twitch Streamer", snapshot
// `social.creator`) from titan.tf's own data. The only write path: an approved
// sponsorship (support, source "sponsorship") and the admin player page
// (source "admin") both call `setCreator` / `clearCreator`. Every change is
// written to the staff log in the same transaction, and the rev watch in
// ./section.ts (field `creator`) pushes it to the game servers.
import type {
	CreatorPlatform,
	CreatorSource,
	CreatorTag,
} from "@hype/contracts/creator";
import {
	CREATOR_HANDLE_HINT,
	normalizeCreatorHandle,
} from "@hype/contracts/creator";
import { DomainError } from "@hype/contracts/errors";
import type { mongoose } from "@hype/db";
import { GamePlayerSocialModel, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../../admin/logs";
import { logStaffAction } from "../../admin/logs";

type ClientSession = mongoose.ClientSession;

export interface CreatorHandles {
	twitch?: string;
	youtube?: string;
}

interface StoredCreator {
	setAt?: Date | null;
	setBy?: unknown;
	source?: CreatorSource | null;
	twitch?: string;
	youtube?: string;
}

const PLATFORMS = ["twitch", "youtube"] as const;

const LABEL: Record<CreatorPlatform, string> = {
	twitch: "Twitch",
	youtube: "YouTube",
};

/** A valid handle (leading "@" stripped) or a 400 the API renders. */
export function parseCreatorHandle(raw: string): string {
	const handle = normalizeCreatorHandle(raw);
	if (handle === null) {
		throw new DomainError(400, "INVALID_CREATOR_HANDLE", CREATOR_HANDLE_HINT);
	}
	return handle;
}

async function readStored(
	steamId: string,
	session?: ClientSession
): Promise<StoredCreator> {
	const doc = await GamePlayerSocialModel.findOne({ steamId }, { creator: 1 })
		.session(session ?? null)
		.lean<{ creator?: StoredCreator }>();
	return doc?.creator ?? {};
}

async function writeCreator(
	steamId: string,
	set: Record<string, unknown>,
	session: ClientSession
): Promise<void> {
	await GamePlayerSocialModel.updateOne(
		{ steamId },
		{ $set: set, $setOnInsert: { steamId } },
		{ session, upsert: true }
	);
}

const was = (before: StoredCreator, platform: CreatorPlatform) =>
	before[platform] ? ` (was @${before[platform]})` : "";

/**
 * Set one or both handles. Platforms left out keep their value. The staff
 * log row names every change with the old value.
 */
export async function setCreator(
	steamId: string,
	handles: CreatorHandles,
	by: StaffActor,
	source: CreatorSource,
	opts: { session?: ClientSession } = {}
): Promise<CreatorTag> {
	const next: Partial<Record<CreatorPlatform, string>> = {};
	for (const platform of PLATFORMS) {
		const raw = handles[platform];
		if (raw !== undefined) {
			next[platform] = parseCreatorHandle(raw);
		}
	}
	if (next.twitch === undefined && next.youtube === undefined) {
		throw new DomainError(
			400,
			"INVALID_CREATOR_HANDLE",
			"Give a Twitch or YouTube handle."
		);
	}
	return await withTransaction(
		async (session) => {
			const before = await readStored(steamId, session);
			const set: Record<string, unknown> = {
				"creator.setAt": new Date(),
				"creator.setBy": by.id,
				"creator.source": source,
			};
			const changes: string[] = [];
			for (const platform of PLATFORMS) {
				const value = next[platform];
				if (value !== undefined) {
					set[`creator.${platform}`] = value;
					changes.push(`${LABEL[platform]} @${value}${was(before, platform)}`);
				}
			}
			await writeCreator(steamId, set, session);
			await logStaffAction(
				by,
				`set the creator tag of "${steamId}": ${changes.join(", ")} (${source})`,
				{ session }
			);
			return await getCreator(steamId, session);
		},
		{ session: opts.session }
	);
}

/** Remove one platform's handle (source "admin"). */
export async function clearCreator(
	steamId: string,
	platform: CreatorPlatform,
	by: StaffActor
): Promise<CreatorTag> {
	return await withTransaction(async (session) => {
		const before = await readStored(steamId, session);
		await writeCreator(
			steamId,
			{
				[`creator.${platform}`]: "",
				"creator.setAt": new Date(),
				"creator.setBy": by.id,
				"creator.source": "admin",
			},
			session
		);
		await logStaffAction(
			by,
			`cleared the ${LABEL[platform]} creator tag of "${steamId}"${was(before, platform)}`,
			{ session }
		);
		return await getCreator(steamId, session);
	});
}

/** The player's tag with the name of whoever set it last. */
export async function getCreator(
	steamId: string,
	session?: ClientSession
): Promise<CreatorTag> {
	const stored = await readStored(steamId, session);
	const setById = stored.setBy ? String(stored.setBy) : null;
	const setBy = setById
		? await UserModel.findById(setById, { name: 1 })
				.session(session ?? null)
				.lean<{ name?: string }>()
		: null;
	return {
		setAt: stored.setAt ? stored.setAt.toISOString() : null,
		setBy: setById ? { id: setById, name: setBy?.name ?? "Unknown" } : null,
		source: stored.source ?? null,
		twitch: stored.twitch ?? "",
		youtube: stored.youtube ?? "",
	};
}
