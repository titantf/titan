// The player settings every surface shares (/api/core/player-settings, issue
// #668). The list with types, limits and who may use each one is
// `@hype/contracts/player-settings`; the request and answer schemas here are
// built from it, so a new setting needs no change in this file.
import { isAdult } from "@hype/contracts/age";
import {
	PLAYER_SETTINGS,
	type PlayerSetting,
	type PlayerSettingKey,
	type PlayerSettingValues,
} from "@hype/contracts/player-settings";
import { type Context, Hono } from "hono";
import { z } from "zod";

import { ageChecksOn } from "../../lib/age-checks";
import { adultRequired, ageBracketOf } from "../../lib/age-gate";
import {
	type AppEnv,
	currentProfile,
	currentUser,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { shownRole } from "../../lib/staff-buttons";
import { heldPrefixesOf } from "../../services/core/chat-prefixes";
import { getFlags } from "../../services/core/flags";
import type { SettingsViewer } from "../../services/core/player-setting-options";
import {
	assertMayChange,
	playerSettingsView,
	savePlayerSettings,
} from "../../services/core/player-settings";
import { isPlus } from "../../services/core/settings";

const LIST: readonly (PlayerSetting & { key: PlayerSettingKey })[] =
	PLAYER_SETTINGS;

const ONE_LINE_RE = /^[^\p{Cc}\u2028\u2029]*$/u;
const COLOUR_INPUT_RE = /^(#?[0-9a-f]{6})?$/i;
const COLOUR_OUTPUT_RE = /^([0-9A-F]{6})?$/;
// A colour with `alpha` may add an opacity: RRGGBBAA (RRGGBB is opaque).
const ALPHA_INPUT_RE = /^(#?[0-9a-f]{6}([0-9a-f]{2})?)?$/i;
const ALPHA_OUTPUT_RE = /^([0-9A-F]{6}([0-9A-F]{2})?)?$/;

function colourSchema(alpha: boolean, io: "input" | "output") {
	if (io === "output") {
		return z.string().regex(alpha ? ALPHA_OUTPUT_RE : COLOUR_OUTPUT_RE);
	}
	return z
		.string()
		.regex(alpha ? ALPHA_INPUT_RE : COLOUR_INPUT_RE, "Use a hex colour")
		.transform((value) => value.replace("#", "").toUpperCase());
}

function valueSchema(setting: PlayerSetting, io: "input" | "output") {
	switch (setting.type) {
		case "boolean":
			return z.boolean();
		case "integer":
			return z
				.number()
				.int()
				.min(setting.min)
				.max(setting.max)
				.multipleOf(setting.step);
		case "choice":
			return z.literal(setting.options.map((option) => option.value));
		case "colour":
			return colourSchema(setting.alpha === true, io);
		default:
			return z
				.string()
				.trim()
				.max(setting.maxLength)
				.regex(ONE_LINE_RE, "One line of text only");
	}
}

/** What the docs say about one key, from its row in the list. */
const aboutOf = (setting: PlayerSetting) =>
	[
		`${setting.label}.`,
		setting.description,
		setting.type === "boolean" && setting.inverted ? "True is off." : undefined,
		`Used by: ${setting.usedBy.join(", ")}.`,
		setting.access === "plus" ? "Needs Titan+ to change." : undefined,
	]
		.filter(Boolean)
		.join(" ");

type ValueShape = {
	[K in PlayerSettingKey]: z.ZodType<PlayerSettingValues[K]>;
};

const shapeOf = (io: "input" | "output") =>
	Object.fromEntries(
		LIST.map((setting) => [
			setting.key,
			valueSchema(setting, io).describe(aboutOf(setting)),
		])
	) as unknown as ValueShape;

/** Unknown keys and values outside the limits are 400 VALIDATION_ERROR. */
const patchSchema = z
	.strictObject(shapeOf("input"))
	.partial()
	.refine((patch) => Object.keys(patch).length > 0, "Nothing to change");

/**
 * Chests are for players of 18 and over: who turns on that they open by
 * themselves (#2281) answers the same question as before opening one.
 */
function assertAdultFor(
	patch: { autoHatchEggs?: boolean; autoOpenChests?: boolean },
	user: unknown
) {
	const opens = patch.autoOpenChests || patch.autoHatchEggs;
	if (opens && ageChecksOn() && !isAdult(ageBracketOf(user))) {
		throw adultRequired();
	}
}

/** A key of `values`; not spelled out again, the docs would list them six times. */
const keySchema = z.string();

const answerSchema = z.object({
	lockedOptions: z
		.record(keySchema, z.array(z.union([z.number(), z.string()])))
		.describe("Options this player may not pick now, per choice setting"),
	lockedSettings: z
		.array(keySchema)
		.describe("Settings this player may not change now (they need Titan+)"),
	saved: z
		.array(keySchema)
		.describe(
			"Keys the player chose themselves; the other values are defaults"
		),
	updatedAt: z
		.record(keySchema, z.iso.datetime())
		.describe("When a key was last written, where that is known"),
	values: z.object(shapeOf("output")),
});

async function viewerOf(c: Context<AppEnv>): Promise<SettingsViewer> {
	const { role } = currentUser(c);
	const profile = currentProfile(c);
	const [flags, held] = await Promise.all([
		getFlags(),
		heldPrefixesOf(profile),
	]);
	return {
		flags,
		held,
		plus: isPlus(profile, shownRole(role)),
		role,
	};
}

export const playerSettingsRoutes = new Hono<AppEnv>()
	/** GET /api/core/player-settings → every setting, saved or default. */
	.get(
		"/",
		describe({
			description:
				"Every setting of the signed-in player that follows the account, for the game, the website and the launcher. A key the player never chose has its default value and is not in `saved`.",
			errors: [{ code: "PROFILE_NOT_FOUND", status: 404 }],
			response: answerSchema,
			summary: "Your player settings",
			tags: ["core"],
		}),
		requireUser,
		async (c) =>
			c.json(playerSettingsView(currentProfile(c), await viewerOf(c)))
	)
	/**
	 * PATCH /api/core/player-settings { <key>: value, … } → the same answer as
	 * the read. All or nothing: one bad or locked key changes no setting.
	 */
	.patch(
		"/",
		describe({
			description:
				"Change one or more settings; send only the keys that change. An unknown key or a value outside its limits is 400 VALIDATION_ERROR, a setting or option the player may not use is 403 SETTING_LOCKED with the `keys`, turning on chests or Pet Eggs that open by themselves before the 18+ answer is 403 ADULT_CONFIRMATION_REQUIRED, and a join message chat may not show is 400 INVALID_TEXT, and in every case nothing is saved. Answers the full settings after the write.",
			errors: [
				{
					code: "INVALID_TEXT",
					description:
						"The join message has no {name}, a blocked word or colour codes; `message` says which",
					status: 400,
				},
				{
					code: "ADULT_CONFIRMATION_REQUIRED",
					description:
						"Chests and Pet Eggs that open by themselves need the 18+ answer",
					status: 403,
				},
				{
					code: "SETTING_LOCKED",
					description:
						"Needs Titan+, a staff role or what the chat prefix shows; `details.keys`",
					status: 403,
				},
				{ code: "PROFILE_NOT_FOUND", status: 404 },
			],
			response: answerSchema,
			summary: "Change your player settings",
			tags: ["core"],
		}),
		requireUser,
		rateLimit({ key: "core.player-settings", max: 240, windowMs: 10 * 60_000 }),
		validate("json", patchSchema),
		async (c) => {
			const patch = c.req.valid("json");
			const viewer = await viewerOf(c);
			assertMayChange(patch, viewer);
			assertAdultFor(patch, currentUser(c));
			const profile = await savePlayerSettings(currentProfile(c)._id, patch);
			if (!profile) {
				throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
			}
			return c.json(playerSettingsView(profile, viewer));
		}
	);
