// Account settings (legacy settings.php + accounts portal settings_general /
// settings_customization / settings_game / settings_privacy,
// session.php naming lives in ./sessions.ts, regenerate_key.php trade secret here).
import { type mongoose, ProfileModel } from "@hype/db";
import { toSteam2, toSteam3 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../../env.server";
import {
	type AppEnv,
	badRequest,
	currentProfile,
	currentUser,
	forbidden,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { isInGame, needsSteamSignIn } from "../../lib/in-game/session";
import { describe } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import { shownRole } from "../../lib/staff-buttons";
import { confirmQuiet } from "../../lib/staff-gate";
import { auth } from "../../services";
import {
	steamPictureOf,
	steamPictureUpdate,
} from "../../services/core/avatar-choice";
import {
	type BirthdayInput,
	birthdayChange,
	birthdayInputSchema,
	birthdaySettings,
	type StoredBirthday,
} from "../../services/core/birthday";
import {
	assertMayChange,
	isFilledIn,
	savePlayerSettings,
	stampsForPaths,
} from "../../services/core/player-settings";
import {
	customizationSettingsSchema,
	gameSettingsSchema,
	generalSettingsSchema,
	generateSecretKey,
	isPlus,
	plusSettingsSchema,
	privacySettingsSchema,
	updateProfileUnique,
} from "../../services/core/settings";
import { levelTag } from "../../services/core/shown-level";
import { cleanPersonaName, fetchSteamSummary } from "../../services/core/steam";
import { normalizeAddress } from "../../services/email/outbox";
import {
	switchedOff,
	withdrawMoments,
} from "../../services/social/moment-posts";

/** The body sends another value than the saved one (forms send every field). */
const changes = (sent: string | undefined, saved?: string | null) =>
	sent !== undefined && sent !== (saved ?? "");

/** `{ a: 1 }` under prefix "settings" → `{ "settings.a": 1 }` (partial nested update). */
const prefixed = (prefix: string, values: Record<string, unknown>) =>
	Object.fromEntries(
		Object.entries(values)
			.filter(([, v]) => v !== undefined)
			.map(([k, v]) => [`${prefix}.${k}`, v])
	);

async function loadSettings(userId: string) {
	const profile = await ProfileModel.findOne({ userId })
		.select("+secretKey")
		.lean();
	if (!profile) {
		throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	return profile;
}

const birthdayOk = z.object({ ok: z.literal(true) });
/** One budget for saving and removing, so toggling cannot spam writes. */
const birthdayLimit = rateLimit({
	key: "core.birthday",
	max: 20,
	windowMs: 60 * 60_000,
});

/** Apply a birthday save/remove under the change rules (409 while locked). */
async function saveBirthday(
	profileId: mongoose.Types.ObjectId,
	next: BirthdayInput | null
) {
	const row = await ProfileModel.findById(profileId)
		.select("birthday")
		.lean<{ birthday?: StoredBirthday }>();
	const change = birthdayChange(row?.birthday, next);
	if (!change.ok) {
		throw new HttpError(
			409,
			"BIRTHDAY_LOCKED",
			"Your birthday can only change once a year",
			{ lockedUntil: change.lockedUntil.toISOString() }
		);
	}
	if (Object.keys(change.update).length > 0) {
		await ProfileModel.updateOne({ _id: profileId }, change.update);
	}
}

/**
 * Lean read of the site settings: a profile saved before "Full width" (9 Dec
 * 2026) has no such field and may still hold the dropped `boxed`, which is
 * left out so boxed players get the default width.
 */
function customizationOf<T extends { fullWidth?: boolean }>(
	settings: T | null | undefined
) {
	const { boxed: _dropped, ...rest } = (settings ?? {}) as T & {
		boxed?: unknown;
	};
	return { ...rest, fullWidth: settings?.fullWidth ?? false };
}

/**
 * The game settings as stored. MvM auto-upgrade has no database default: it is
 * on until the player turns it off (#1327), so a missing value reads as on.
 */
function gameOf(profile: Awaited<ReturnType<typeof loadSettings>>) {
	const stored = profile.gameSettings;
	return {
		...stored,
		mvmAutoUpgrade:
			isFilledIn(profile, "mvmAutoUpgrade") || stored?.mvmAutoUpgrade !== false,
		// Only a choice is stored for these, so a missing value reads as the
		// default: the side panel on Auto (#1419), the choices of #1494 and #416, the
		// upgrade order (#1327) and the pet (#419).
		buildingHats: stored?.buildingHats ?? true,
		footprints: stored?.footprints ?? 0,
		killstreakAmount: stored?.killstreakAmount ?? 0,
		killstreakEffect: stored?.killstreakEffect ?? 0,
		killstreakSheen: stored?.killstreakSheen ?? 0,
		mvmUpgradeOrder: stored?.mvmUpgradeOrder ?? "",
		petDye: stored?.petDye ?? 0,
		petName: stored?.petName ?? "",
		petSkin: stored?.petSkin ?? 0,
		petType: stored?.petType ?? 0,
		saySounds: stored?.saySounds ?? true,
		saySoundsChat: stored?.saySoundsChat ?? true,
		sidePanel: stored?.sidePanel ?? 1,
		skinWeapons: stored?.skinWeapons ?? true,
		sprayRulesSeen: stored?.sprayRulesSeen ?? false,
	};
}

export const settingsRoutes = new Hono<AppEnv>()
	/** GET /api/core/settings → everything the settings pages render. */
	.get("/", requireUser, async (c) => {
		const user = currentUser(c);
		const p = await loadSettings(user.id);
		if (!p.secretKey) {
			p.secretKey = generateSecretKey();
			await ProfileModel.updateOne(
				{ _id: p._id, secretKey: { $exists: false } },
				{ $set: { secretKey: p.secretKey } }
			);
		}
		const publicId = typeof p.legacyId === "number" ? p.legacyId : null;
		return c.json({
			birthday: birthdaySettings(p.birthday as StoredBirthday | undefined),
			customization: customizationOf(p.settings),
			game: gameOf(p),
			general: {
				bio: p.bio,
				contactEmail: p.contactEmail,
				statusText: p.statusText,
				timezone: p.settings?.timezone ?? "",
				timezoneAuto: p.settings?.timezoneFixed !== true,
				username: p.username ?? "",
			},
			identity: {
				avatar: p.avatar,
				joinedAt: p.joinedAt,
				legacyId: publicId,
				...levelTag(p),
				name: p.name,
				steam2: toSteam2(p.steamId),
				steam3: toSteam3(p.steamId),
				steamId: p.steamId,
			},
			plus: {
				active: isPlus(p, shownRole(user.role)),
				background: p.background,
				customTitle: p.customTitle,
				customTitleColor: p.customTitleColor,
				customUrl: p.customUrl ?? "",
				nameColor: p.nameColor,
				plusUntil: p.plusUntil ?? null,
				targetHudColor: p.gameSettings?.targetHudColor ?? "",
				trailColor: p.trailColor,
				trailType: p.trailType,
			},
			privacy: {
				privateInventory: p.settings?.privateInventory ?? false,
				privateProfile: p.settings?.privateProfile ?? false,
				// Titan trade URL: /trading/new?partner=<steamId>&secret=<secretKey>
				// Secret: not for a session signed in from the game (#1561).
				tradeSecret: isInGame(c) ? "" : p.secretKey,
				tradeUrl: p.tradeUrl,
			},
			role: user.role ?? "user",
		});
	})
	/**
	 * PATCH /api/core/settings/general { username?, contactEmail?, statusText?,
	 * bio?, timezone?, timezoneFixed?, detectedTimezone? }. The site sends
	 * `detectedTimezone` by itself; it never replaces a zone picked by hand.
	 */
	.patch(
		"/general",
		requireUser,
		validate("json", generalSettingsSchema),
		async (c) => {
			const profile = currentProfile(c);
			const body = c.req.valid("json");
			needsSteamSignIn(c, changes(body.contactEmail, profile.contactEmail));
			const $set: Record<string, unknown> = {};
			const $unset: Record<string, ""> = {};
			if (body.username !== undefined) {
				if (body.username) {
					$set.username = body.username;
				} else {
					$unset.username = "";
				}
			}
			if (body.contactEmail !== undefined) {
				const old = normalizeAddress(profile.contactEmail ?? "");
				if (normalizeAddress(body.contactEmail) !== old) {
					// Staff: a first second step is confirmed by this address.
					confirmQuiet(c);
				}
				$set.contactEmail = body.contactEmail;
			}
			if (body.statusText !== undefined) {
				$set.statusText = cleanText(body.statusText, 140).replace(/\n/g, " ");
			}
			if (body.bio !== undefined) {
				$set.bio = cleanText(body.bio, 5000);
			}
			if (body.timezone !== undefined) {
				$set["settings.timezone"] = body.timezone;
			}
			if (body.timezoneFixed !== undefined) {
				$set["settings.timezoneFixed"] = body.timezoneFixed;
			}
			if (body.detectedTimezone && body.timezoneFixed === false) {
				// Back to Auto: the browser's zone replaces the picked one.
				$set["settings.timezone"] = body.detectedTimezone;
			} else if (body.detectedTimezone) {
				await ProfileModel.updateOne(
					{ _id: profile._id, "settings.timezoneFixed": { $ne: true } },
					{ $set: { "settings.timezone": body.detectedTimezone } }
				);
			}
			await updateProfileUnique(
				profile._id,
				{ $set, $unset },
				{ code: "USERNAME_TAKEN", message: "This username is already taken" }
			);
			return c.json({ ok: true });
		}
	)
	/** PUT /api/core/settings/birthday { month, day }: opt in (rules in services/core/birthday.ts). */
	.put(
		"/birthday",
		describe({
			description:
				"Save the player's birthday (day and month, no year). Free to edit for 24 hours after a new value is saved, then locked for a year; 409 BIRTHDAY_LOCKED with `lockedUntil` while locked. Saving the stored value again changes nothing.",
			errors: [{ code: "BIRTHDAY_LOCKED", status: 409 }],
			response: birthdayOk,
			summary: "Set your birthday",
			tags: ["core"],
		}),
		requireUser,
		birthdayLimit,
		idempotent({ required: false }),
		validate("json", birthdayInputSchema),
		async (c) => {
			await saveBirthday(currentProfile(c)._id, c.req.valid("json"));
			return c.json({ ok: true as const });
		}
	)
	/** DELETE /api/core/settings/birthday: opt out (the change lock stays). */
	.delete(
		"/birthday",
		describe({
			description:
				"Remove the saved birthday. The yearly change lock stays, so removing and re-adding cannot skip it. Removing when none is saved changes nothing.",
			response: birthdayOk,
			summary: "Remove your birthday",
			tags: ["core"],
		}),
		requireUser,
		birthdayLimit,
		idempotent({ required: false }),
		async (c) => {
			await saveBirthday(currentProfile(c)._id, null);
			return c.json({ ok: true as const });
		}
	)
	/** PATCH /api/core/settings/customization — look & feel (whitelisted values only). */
	.patch(
		"/customization",
		requireUser,
		validate("json", customizationSettingsSchema),
		async (c) => {
			const profile = currentProfile(c);
			const $set = prefixed("settings", c.req.valid("json"));
			await ProfileModel.updateOne(
				{ _id: profile._id },
				{ $set: { ...$set, ...stampsForPaths(Object.keys($set)) } }
			);
			return c.json({ ok: true });
		}
	)
	/**
	 * PATCH /api/core/settings/game — in-game plugin preferences (same as
	 * !settings), by their stored names. The one write path and its rules are
	 * services/core/player-settings.ts; new code uses /api/core/player-settings.
	 */
	.patch(
		"/game",
		requireUser,
		validate("json", gameSettingsSchema),
		async (c) => {
			const user = currentUser(c);
			const profile = currentProfile(c);
			const { levelTiers, ...rest } = c.req.valid("json");
			const patch =
				levelTiers === undefined ? rest : { ...rest, chatPrefix: levelTiers };
			assertMayChange(patch, {
				plus: isPlus(profile, shownRole(user.role)),
				role: user.role,
			});
			await savePlayerSettings(profile._id, patch);
			return c.json({ ok: true });
		}
	)
	/** PATCH /api/core/settings/privacy { privateProfile?, privateInventory?, tradeUrl? } */
	.patch(
		"/privacy",
		requireUser,
		validate("json", privacySettingsSchema),
		async (c) => {
			const profile = currentProfile(c);
			const body = c.req.valid("json");
			needsSteamSignIn(c, changes(body.tradeUrl, profile.tradeUrl));
			const $set: Record<string, unknown> = {};
			if (body.privateProfile !== undefined) {
				$set["settings.privateProfile"] = body.privateProfile;
			}
			if (body.privateInventory !== undefined) {
				$set["settings.privateInventory"] = body.privateInventory;
			}
			if (body.tradeUrl !== undefined) {
				$set.tradeUrl = body.tradeUrl;
			}
			await ProfileModel.updateOne(
				{ _id: profile._id },
				{ $set: { ...$set, ...stampsForPaths(Object.keys($set)) } }
			);
			await withdrawMoments(profile.userId, switchedOff(body));
			return c.json({ ok: true });
		}
	)
	/**
	 * POST /api/core/settings/trade-secret — regenerate the Titan trade URL
	 * secret (legacy regenerate_key.php / _trade_regenerate_secret.php).
	 * Irreversible: the previous trade URL stops working.
	 */
	.post(
		"/trade-secret",
		requireUser,
		rateLimit({ key: "core.trade-secret", max: 5, windowMs: 60 * 60_000 }),
		// A retried regenerate returns the same secret instead of rotating twice.
		idempotent({ required: false }),
		async (c) => {
			const profile = currentProfile(c);
			const secretKey = generateSecretKey();
			await ProfileModel.updateOne(
				{ _id: profile._id },
				{ $set: { secretKey } }
			);
			return c.json({ tradeSecret: secretKey });
		}
	)
	/** PATCH /api/core/settings/plus — Titan+ cosmetics (legacy settings.php "Titan Plus" tab). */
	.patch(
		"/plus",
		requireUser,
		validate("json", plusSettingsSchema),
		async (c) => {
			const user = currentUser(c);
			const profile = currentProfile(c);
			if (!isPlus(profile, shownRole(user.role))) {
				throw forbidden("Titan+ is required");
			}
			const body = c.req.valid("json");
			const $set: Record<string, unknown> = {};
			const $unset: Record<string, ""> = {};
			for (const key of [
				"background",
				"customTitle",
				"customTitleColor",
				"nameColor",
				"trailColor",
				"trailType",
			] as const) {
				if (body[key] !== undefined) {
					$set[key] = body[key];
				}
			}
			if (body.targetHudColor !== undefined) {
				$set["gameSettings.targetHudColor"] = body.targetHudColor;
				$set["gameSettingsUpdatedAt.targetHudColor"] = new Date();
			}
			// Per-key write time for the game API's last-write-wins (§9.3).
			const plusNow = new Date();
			for (const key of [
				"customTitle",
				"customTitleColor",
				"trailColor",
				"trailType",
			] as const) {
				if (body[key] !== undefined) {
					$set[`plusUpdatedAt.${key}`] = plusNow;
				}
			}
			if (body.customUrl !== undefined) {
				if (body.customUrl) {
					$set.customUrl = body.customUrl;
				} else {
					$unset.customUrl = "";
				}
			}
			await updateProfileUnique(
				profile._id,
				{ $set, $unset },
				{
					code: "CUSTOM_URL_TAKEN",
					message: "This profile URL is already taken",
				}
			);
			return c.json({ ok: true });
		}
	)
	/** POST /api/core/settings/steam-refresh — re-fetch persona name + avatar from Steam. */
	.post(
		"/steam-refresh",
		requireUser,
		rateLimit({ key: "core.steam-refresh", max: 5, windowMs: 10 * 60_000 }),
		async (c) => {
			const profile = currentProfile(c);
			if (!ENV.STEAM_API_KEY) {
				throw new HttpError(
					503,
					"STEAM_UNAVAILABLE",
					"Steam API is not configured"
				);
			}
			const summary = await fetchSteamSummary(
				ENV.STEAM_API_KEY,
				profile.steamId
			);
			if (!summary?.personaname) {
				throw badRequest("Could not fetch your Steam profile");
			}
			const name = cleanPersonaName(summary.personaname);
			// A picture chosen in the Loadout (#434) stays; Steam's waits.
			const pictures = steamPictureUpdate(
				profile,
				summary.avatarfull ?? steamPictureOf(profile)
			);
			const avatar = pictures.avatar ?? profile.avatar;
			await ProfileModel.updateOne(
				{ _id: profile._id },
				{ $set: { ...pictures, name } }
			);
			await auth.api.updateUser({
				body: { image: avatar, name },
				headers: c.req.raw.headers,
			});
			return c.json({ avatar, name });
		}
	);
