// The Loadout's Avatar slot (#434), mounted at /api/core/avatar:
//
//   GET  /                          signed in  the choice and both pictures
//   PUT  /                          signed in  choose { kind, ... }
//   GET  /class/:class/:paint.png   public     a class portrait (PNG)
//
// The picture a choice resolves to lands in the profile's `avatar`, which
// every player reference already serves (services/core/avatar-choice.ts).
import {
	AVATAR_CLASSES,
	AVATAR_PAINT_IDS,
	avatarChoiceBodySchema,
	avatarChoiceSchema,
	AVATAR_CHOICE_ERROR_CODES as CODES,
} from "@hype/contracts/avatar-choice";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	currentUser,
	notFound,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	avatarChoiceOf,
	chooseAvatar,
} from "../../services/core/avatar-choice";
import { classPortraits } from "../../services/core/avatar-portrait";
import { assertNotBanned } from "../chat/context";

/** The art changes rarely: a week in browsers and image proxies. */
const PORTRAIT_MAX_AGE = 7 * 24 * 60 * 60;
const PAINT_FILE = new RegExp(`^(${AVATAR_PAINT_IDS.join("|")})\\.png$`, "u");

const portraitParams = z.object({
	class: z.enum(AVATAR_CLASSES),
	file: z.string().regex(PAINT_FILE, "a paint id, as .png"),
});

const tags = ["core"];

export const avatarRoutes = new Hono<AppEnv>()
	/** GET /api/core/avatar → { kind, tfClass, paint, avatar, steamAvatar } */
	.get(
		"/",
		describe({
			errors: [{ code: "PROFILE_NOT_FOUND", status: 404 }],
			response: avatarChoiceSchema,
			summary: "The avatar you chose in the Loadout, and your Steam picture",
			tags,
		}),
		requireUser,
		validate("query", noQuerySchema),
		(c) => c.json(avatarChoiceOf(currentProfile(c)))
	)
	/** PUT /api/core/avatar { kind, ... } → the choice as saved */
	.put(
		"/",
		describe({
			description:
				'"steam" shows your Steam picture, "class" a class portrait on a TF2 paint (drawn by the server), "loadout" the Titan 3D avatar: a picture of your in-game look on a backdrop that you uploaded first (POST /api/media/uploads, a square still). The picture becomes your avatar everywhere. A "loadout" picture that is replaced is removed.',
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "PROFILE_NOT_FOUND", status: 404 },
				{ code: CODES.uploadNotFound, status: 404 },
				{ code: CODES.uploadShape, status: 422 },
			],
			response: avatarChoiceSchema,
			summary: "Choose your avatar",
			tags,
		}),
		requireUser,
		rateLimit({ key: "core.avatar", max: 30, windowMs: 60 * 60_000 }),
		idempotent({ required: false }),
		validate("json", avatarChoiceBodySchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(await chooseAvatar(currentUser(c).id, c.req.valid("json")));
		}
	)
	/** GET /api/core/avatar/class/:class/:paint.png → PNG */
	.get(
		"/class/:class/:file",
		describe({
			contentType: "image/png",
			errors: [{ code: "NOT_FOUND", status: 404 }],
			summary: "A TF2 class portrait on a TF2 paint, as worn as an avatar",
			tags,
		}),
		// Drawn once per process and kept: a hit costs no database write.
		rateLimit({
			by: "ip",
			key: "core.avatar.class",
			max: 600,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("param", portraitParams),
		async (c) => {
			const params = c.req.valid("param");
			const paint = AVATAR_PAINT_IDS.find((id) => params.file === `${id}.png`);
			if (!paint) {
				throw notFound("No such picture.");
			}
			const png = await classPortraits.picture(params.class, paint);
			return new Response(Buffer.from(png), {
				headers: {
					"cache-control": `public, max-age=${PORTRAIT_MAX_AGE}`,
					"content-type": "image/png",
					"x-content-type-options": "nosniff",
				},
			});
		}
	);
