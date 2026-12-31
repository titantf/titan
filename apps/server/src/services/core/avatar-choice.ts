// The Loadout's Avatar slot (#434): which picture a player shows. The choice
// lives on the profile (`avatarChoice`); the picture it resolves to is written
// into `Profile.avatar` and `User.image`, the fields every player reference
// already reads (user cards, player refs, chat, forum, leaderboards, the
// launcher and the app), so nothing else has to know about it.
//
//   steam    the Steam picture, kept in `Profile.steamAvatar` meanwhile
//   class    a class portrait on a TF2 paint, drawn by this server
//            (./avatar-portrait.ts, GET /api/core/avatar/class/...)
//   loadout  a picture of the player's in-game look, drawn in their browser
//            with nothing behind it and sent as a picture upload
//            (services/media); ./avatar-look.ts puts the backdrop they wear
//            behind it. It shows him in the stance, taunt or animated
//            avatar the player wears (#1969); one that moves has a second
//            upload, the sheet of its moments. When the player wears another
//            one, `Me.avatarDue` asks their browser to draw it again
//
// The Steam sign-in and "Update from Steam" keep `steamAvatar` current and
// leave `avatar` alone unless the kind is "steam" (steamPictureUpdate).

import {
	AVATAR_CLASSES,
	AVATAR_PICTURE_MIN,
	AVATAR_SHEET_CELL_MIN,
	type AvatarChoice,
	type AvatarChoiceBody,
	type AvatarClass,
	type AvatarPaintId,
	avatarPaint,
	AVATAR_CHOICE_ERROR_CODES as CODES,
	classPortraitPath,
} from "@hype/contracts/avatar-choice";
import { type LookFilm, SHEET_COLUMNS } from "@hype/contracts/avatar-look";
import type { MeAvatarDue } from "@hype/contracts/core";
import { DomainError } from "@hype/contracts/errors";
import {
	cleanWardrobe,
	wornPose,
	wornPoses,
} from "@hype/contracts/wardrobe-catalog";
import { MediaUploadModel, mongoose, ProfileModel, UserModel } from "@hype/db";

import { absoluteSiteUrl } from "../../lib/site";
import type { FlairRow } from "../flair/ref";
import {
	type MediaBucket,
	mediaBucket,
	UPLOADS_PREFIX,
} from "../media/storage";
import { removeMedia } from "../media/uploads";
import { drawnLook, dropDrawn } from "./avatar-look";

/** What a profile holds about its picture (a lean read or a document). */
interface AvatarFields {
	avatar?: string | null;
	avatarChoice?: {
		act?: string | null;
		drawn?: string[] | null;
		kind?: string | null;
		motion?: LookFilm | null;
		paint?: string | null;
		team?: string | null;
		tfClass?: string | null;
		upload?: string | null;
	} | null;
	steamAvatar?: string | null;
	wardrobe?: unknown;
}

/** True when the profile shows its Steam picture (also before any choice). */
export const showsSteam = (profile: AvatarFields | null | undefined): boolean =>
	(profile?.avatarChoice?.kind ?? "steam") === "steam";

/** The Steam picture of a profile: `avatar` itself while it shows Steam's. */
export const steamPictureOf = (profile: AvatarFields): string =>
	showsSteam(profile) ? (profile.avatar ?? "") : (profile.steamAvatar ?? "");

/** The absolute address of a class portrait (shown on other sites too). */
export const classPortraitUrl = (
	tfClass: AvatarClass,
	paint: AvatarPaintId
): string => absoluteSiteUrl(classPortraitPath(tfClass, paint));

/** A stored class name, or null when it is not one of the nine. */
const classOf = (name: string | null | undefined): AvatarClass | null =>
	AVATAR_CLASSES.find((c) => c === name) ?? null;

/** The choice as the API answers it. */
export function avatarChoiceOf(profile: AvatarFields): AvatarChoice {
	const choice = profile.avatarChoice;
	const kind =
		choice?.kind === "class" || choice?.kind === "loadout"
			? choice.kind
			: "steam";
	return {
		avatar: profile.avatar ?? "",
		kind,
		paint: kind === "class" ? (avatarPaint(choice?.paint)?.id ?? null) : null,
		steamAvatar: steamPictureOf(profile),
		tfClass: kind === "steam" ? null : classOf(choice?.tfClass),
	};
}

/**
 * Set when the player's Titan 3D avatar was drawn in another stance, taunt or
 * animated avatar than the one they wear now (`Me.avatarDue`).
 */
export function avatarDueOf(
	profile: AvatarFields | null | undefined
): MeAvatarDue | null {
	const choice = profile?.avatarChoice;
	if (choice?.kind !== "loadout") {
		return null;
	}
	const wardrobe = wornPoses(cleanWardrobe(profile?.wardrobe));
	const act = wornPose(wardrobe);
	return act === (choice.act ?? "")
		? null
		: { act, tfClass: classOf(choice.tfClass), wardrobe };
}

/**
 * The update a fresh Steam picture makes: `steamAvatar` always, `avatar` only
 * while the player shows Steam's (pass the profile's current choice).
 */
export function steamPictureUpdate(
	profile: AvatarFields | null | undefined,
	picture: string
): { avatar?: string; steamAvatar: string } {
	return showsSteam(profile)
		? { avatar: picture, steamAvatar: picture }
		: { steamAvatar: picture };
}

/** The player's own still picture upload `id` and its bucket, or a 404. */
async function ownUpload(userId: string, id: string) {
	const bucket = mediaBucket();
	const row = bucket
		? await MediaUploadModel.findOne({
				animated: false,
				key: `${UPLOADS_PREFIX}${id}.webp`,
				removedAt: { $exists: false },
				userId: new mongoose.Types.ObjectId(userId),
			})
				.select({ height: 1, width: 1 })
				.lean<{ height: number; width: number }>()
		: null;
	if (!(bucket && row)) {
		throw new DomainError(
			404,
			CODES.uploadNotFound,
			"That picture was not found. Draw it again and save."
		);
	}
	return { bucket, row };
}

/** The bucket with the player's own see-through picture, or a 404/422. */
async function bucketWith(userId: string, id: string): Promise<MediaBucket> {
	const { bucket, row } = await ownUpload(userId, id);
	if (row.width !== row.height || row.width < AVATAR_PICTURE_MIN) {
		throw new DomainError(
			422,
			CODES.uploadShape,
			`The picture must be a square of at least ${AVATAR_PICTURE_MIN} pixels.`
		);
	}
	return bucket;
}

/** Refuses a sheet that is not the player's, or not a full grid of squares. */
async function assertSheet(userId: string, film: LookFilm): Promise<void> {
	const { row } = await ownUpload(userId, film.upload);
	const cell = row.width / SHEET_COLUMNS;
	const rows = film.frames / SHEET_COLUMNS;
	if (cell < AVATAR_SHEET_CELL_MIN || row.height !== cell * rows) {
		throw new DomainError(
			422,
			CODES.sheetShape,
			"The moving picture is not a full grid of squares."
		);
	}
}

/** Takes a Titan 3D avatar's pictures out of storage; a failure is harmless. */
async function dropPictures(
	userId: string,
	{ drawn, motion, upload }: NonNullable<AvatarFields["avatarChoice"]>
) {
	await dropDrawn(drawn);
	for (const id of [upload, motion?.upload]) {
		if (!id) {
			continue;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: each one writes the same storage total
			await removeMedia({ id: userId, staff: false }, id);
		} catch {
			// Already removed (by the player or staff) or storage is down: the
			// row stays and counts as before.
		}
	}
}

/**
 * Saves the player's choice and shows its picture everywhere. Answers the
 * choice as saved. A "My loadout" picture that is replaced is removed. One
 * drawn in a stance, taunt or animated avatar the player no longer wears is
 * refused: another tab changed it meanwhile.
 */
export async function chooseAvatar(
	userId: string,
	body: AvatarChoiceBody
): Promise<AvatarChoice> {
	const profile = await ProfileModel.findOne({
		userId: new mongoose.Types.ObjectId(userId),
	})
		.select({
			avatar: 1,
			avatarChoice: 1,
			flair: 1,
			plusUntil: 1,
			steamAvatar: 1,
			wardrobe: 1,
		})
		.lean<AvatarFields & FlairRow & { _id: mongoose.Types.ObjectId }>();
	if (!profile) {
		throw new DomainError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	const steamAvatar = steamPictureOf(profile);
	let avatar = steamAvatar;
	let choice: Record<string, unknown> = { kind: "steam" };
	if (body.kind === "class") {
		avatar = classPortraitUrl(body.tfClass, body.paint);
		choice = { kind: body.kind, paint: body.paint, tfClass: body.tfClass };
	} else if (body.kind === "loadout") {
		const { act, kind, motion, team, tfClass, upload } = body;
		if (
			act !== undefined &&
			act !== wornPose(cleanWardrobe(profile.wardrobe))
		) {
			throw new DomainError(
				409,
				CODES.actChanged,
				"What your figure does has changed. Draw your avatar again."
			);
		}
		const bucket = await bucketWith(userId, upload);
		if (motion) {
			await assertSheet(userId, motion);
		}
		const { drawn, key } = await drawnLook(
			bucket,
			{ motion, team, upload },
			profile
		);
		avatar = bucket.publicUrl(key);
		choice = {
			act: act ?? "",
			drawn,
			kind,
			...(motion ? { motion } : {}),
			team,
			tfClass,
			upload,
		};
	}
	await ProfileModel.updateOne(
		{ _id: profile._id },
		{
			$set: {
				avatar,
				avatarChoice: { ...choice, at: new Date() },
				steamAvatar,
			},
		}
	);
	await UserModel.updateOne(
		{ _id: new mongoose.Types.ObjectId(userId) },
		{ $set: { image: avatar || null } }
	);
	const old = profile.avatarChoice;
	if (old?.kind === "loadout" && old.upload !== choice.upload) {
		await dropPictures(userId, old);
	}
	return avatarChoiceOf({ avatar, avatarChoice: choice, steamAvatar });
}

/**
 * A picture upload was removed (by its player or by staff): a profile that
 * shows it as "My loadout", as the picture or as the sheet of one that moves,
 * goes back to its Steam picture.
 */
export async function forgetRemovedAvatar(uploadId: string): Promise<void> {
	// Each branch names the kind, so each reads its own partial index.
	const shown: Record<string, unknown> = {
		$or: [
			{ "avatarChoice.kind": "loadout", "avatarChoice.upload": uploadId },
			{
				"avatarChoice.kind": "loadout",
				"avatarChoice.motion.upload": uploadId,
			},
		],
	};
	const profiles = await ProfileModel.find(shown)
		.select({ avatar: 1, avatarChoice: 1, steamAvatar: 1, userId: 1 })
		.lean<(AvatarFields & { userId?: mongoose.Types.ObjectId })[]>();
	await Promise.all(
		profiles.map(async (profile) => {
			const avatar = steamPictureOf(profile);
			await dropPictures(String(profile.userId), profile.avatarChoice ?? {});
			await ProfileModel.updateOne(
				{ ...shown, userId: profile.userId },
				{ $set: { avatar, avatarChoice: { at: new Date(), kind: "steam" } } }
			);
			if (profile.userId) {
				await UserModel.updateOne(
					{ _id: profile.userId },
					{ $set: { image: avatar || null } }
				);
			}
		})
	);
}

/** Account deletion: the pictures of the player's Titan 3D avatar. */
export async function eraseAvatarPictures(
	userId: mongoose.Types.ObjectId
): Promise<void> {
	const profile = await ProfileModel.findOne({ userId })
		.select({ avatarChoice: 1 })
		.lean<AvatarFields>();
	if (profile?.avatarChoice?.kind === "loadout") {
		await dropPictures(String(userId), profile.avatarChoice);
	}
}
