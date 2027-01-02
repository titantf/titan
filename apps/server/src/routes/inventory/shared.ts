// Helpers shared by the /api/inventory sub-routers.
import { loadoutLayerSchema } from "@hype/contracts/loadout-presets";
import { ProfileModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { z } from "zod";

import {
	type AppContext,
	currentProfile,
	HttpError,
	notFound,
	objectId,
	type ProfileDoc,
	rateLimit,
} from "../../lib/http";
import { LOADOUT_SLOTS, type Owner } from "../../services/inventory";
import { isModerator } from "../../services/social/viewer";
import { viewerOf } from "../social/context";

export const ownerOf = (profile: ProfileDoc): Owner => ({
	steamId: profile.steamId,
	userId: profile.userId,
});

/** The signed-in user as an inventory owner. */
export const me = (c: AppContext): Owner => ownerOf(currentProfile(c));

const LEGACY_USER_ID_RE = /^\d{1,9}$/;

/** Resolve "me", any SteamID format, a legacy numeric user id, a custom URL or a username. */
export async function findProfile(
	c: AppContext,
	query: string
): Promise<ProfileDoc | null> {
	const q = query.trim();
	if (q === "me") {
		return currentProfile(c);
	}
	if (!q || q.length > 64) {
		return null;
	}
	if (LEGACY_USER_ID_RE.test(q)) {
		const byLegacy = await ProfileModel.findOne({
			legacyId: Number(q),
		}).lean<ProfileDoc>();
		if (byLegacy) {
			return byLegacy;
		}
	}
	const steamId = tryToSteamId64(q);
	if (steamId) {
		return ProfileModel.findOne({ steamId }).lean<ProfileDoc>();
	}
	// The custom URL first, then the username: the order of the profile page
	// (resolveProfile), so both always open the same player.
	const collation = { locale: "en", strength: 2 } as const;
	const byUrl = await ProfileModel.findOne({ customUrl: q })
		.collation(collation)
		.lean<ProfileDoc>();
	if (byUrl) {
		return byUrl;
	}
	return ProfileModel.findOne({ username: q })
		.collation(collation)
		.lean<ProfileDoc>();
}

export function ownerView(profile: ProfileDoc, viewer: ProfileDoc | null) {
	return {
		avatar: profile.avatar,
		isOwner: Boolean(
			viewer && String(viewer.userId) === String(profile.userId)
		),
		maxSlots: profile.maxSlots ?? 0,
		name: profile.name,
		privateInventory: Boolean(profile.settings?.privateInventory),
		privateProfile: Boolean(profile.settings?.privateProfile),
		steamId: profile.steamId,
	};
}

const privateInventory = (name: string) =>
	new HttpError(
		403,
		"PRIVATE_INVENTORY",
		`${name}'s inventory is set to private.`
	);

const privateProfile = (name: string) =>
	new HttpError(403, "PRIVATE_PROFILE", `${name}'s profile is private.`);

/**
 * Are this player's items hidden from the viewer? A private profile hides them
 * as a private inventory does. Their owner and moderators see them.
 */
export const inventoryHidden = (
	c: AppContext,
	owner: Pick<
		ReturnType<typeof ownerView>,
		"isOwner" | "privateInventory" | "privateProfile"
	>
) =>
	(owner.privateInventory || owner.privateProfile) &&
	!owner.isOwner &&
	!isModerator(viewerOf(c));

/** 403 PRIVATE_PROFILE or PRIVATE_INVENTORY when these items are hidden. */
export function visibleOwner(c: AppContext, profile: ProfileDoc) {
	const owner = ownerView(profile, c.get("profile"));
	if (inventoryHidden(c, owner)) {
		throw owner.privateProfile
			? privateProfile(profile.name)
			: privateInventory(profile.name);
	}
	return owner;
}

/**
 * Whose lists these are: 404 for nobody, 403 PRIVATE_PROFILE or
 * PRIVATE_INVENTORY when they are hidden from the viewer. The inventory, the
 * collection book and the pet book are tabs of the profile (#3638), so a
 * private profile closes them as it closes the page.
 */
export async function visibleInventoryOwner(
	c: AppContext,
	user: string,
	missing = "This inventory does not exist."
) {
	const profile = await findProfile(c, user);
	if (!profile) {
		throw notFound(missing);
	}
	return { owner: visibleOwner(c, profile), profile };
}

export const csvIds = z
	.string()
	.max(25 * 600)
	.optional()
	.transform((v) => (v ? v.split(",").filter(Boolean) : []))
	.pipe(z.array(objectId).max(500));

export const idParam = z.object({ id: objectId });

/**
 * The highest slot id of the catalogue. Read from it, so a new slot (the name
 * tag after the name is 60) can never be refused here by an old number.
 */
const LOADOUT_SLOT_MAX = Math.max(...LOADOUT_SLOTS.map((s) => s.slot));

export const slotParams = z.object({
	/** A preset, or one class of it (#2024). */
	preset: loadoutLayerSchema,
	slot: z.coerce.number().int().min(1).max(LOADOUT_SLOT_MAX),
});

/** Item mutations (sell/delete/favourite/use/slot) — quick modes click fast. */
export const itemActionLimit = rateLimit({
	key: "inventory.item",
	max: 240,
	windowMs: 60_000,
});

export const loadoutLimit = rateLimit({
	key: "inventory.loadout",
	max: 120,
	windowMs: 60_000,
});
