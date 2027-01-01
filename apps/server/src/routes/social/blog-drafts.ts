// A community writer's own blog drafts (#232), mounted at
// /api/social/blog-drafts. Every route acts on the signed-in player's drafts
// only: someone else's draft is a 404. There is no way to publish from here;
// staff do that in ./staff-writers.ts.
//
//   GET    /               user    own drafts, and whether they are a writer
//   POST   /               writer  a new draft
//   GET    /:id            user    one own draft, with its text
//   PATCH  /:id            writer  change it (not in review, not published)
//   DELETE /:id            user    delete it (not in review, not published)
//   POST   /:id/submit     writer  send it for review
//   POST   /:id/withdraw   user    take it back from review
import {
	BLOG_DRAFTS_OPEN_MAX,
	BLOG_DRAFT_ERROR_CODES as CODES,
} from "@hype/contracts/blog-drafts";
import {
	blogDraftBodySchema,
	blogDraftDeletedSchema,
	blogDraftListSchema,
	blogDraftPatchBodySchema,
	blogDraftResponseSchema,
	blogDraftSchema,
	blogDraftSubmitBodySchema,
} from "@hype/contracts/blog-drafts-schemas";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	createDraft,
	deleteDraft,
	getOwnDraft,
	listOwnDrafts,
	submitDraft,
	updateDraft,
	withdrawDraft,
} from "../../services/social/blog-drafts";
import { alertWriterPost } from "../../services/social/blog-drafts-alert";
import { assertNotBanned } from "../chat/context";
import { actorOf } from "./context";

const tags = ["social"];
const idParam = z.object({ id: objectId });

const saveLimit = rateLimit({
	key: "social.blog-draft.save",
	max: 30,
	windowMs: 60_000,
});
const sendLimit = rateLimit({
	key: "social.blog-draft.send",
	max: 10,
	windowMs: 10 * 60_000,
});
const removeLimit = rateLimit({
	key: "social.blog-draft.remove",
	max: 30,
	windowMs: 60_000,
});

const NOT_FOUND = { code: "NOT_FOUND", status: 404 } as const;
const NOT_A_WRITER = { code: CODES.notAWriter, status: 403 } as const;
const BANNED = { code: "FORBIDDEN", status: 403 } as const;
const NO_SUCH_PATCH = { code: "PATCH_NOT_FOUND", status: 400 } as const;
const LOCKED = [
	{ code: CODES.inReview, status: 409 },
	{ code: CODES.published, status: 409 },
] as const;

export const blogDraftRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: blogDraftListSchema,
			summary: "Your blog drafts, last changed first, and if you are a writer",
			tags,
		}),
		requireUser,
		async (c) => c.json(await listOwnDrafts(currentUser(c).id))
	)
	.post(
		"/",
		describe({
			description: `Needs the writer role. At most ${BLOG_DRAFTS_OPEN_MAX} drafts that are not published. \`visible\` and \`pinned\` are refused: only staff publish.`,
			errors: [
				NO_SUCH_PATCH,
				BANNED,
				NOT_A_WRITER,
				{ code: CODES.limit, status: 409 },
			],
			response: blogDraftSchema,
			status: 201,
			summary: "Start a blog draft",
			tags,
		}),
		requireUser,
		saveLimit,
		idempotent(),
		validate("json", blogDraftBodySchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(await createDraft(actorOf(c), c.req.valid("json")), 201);
		}
	)
	.get(
		"/:id",
		describe({
			errors: [NOT_FOUND],
			response: blogDraftResponseSchema,
			summary: "One of your blog drafts, with its text",
			tags,
		}),
		requireUser,
		validate("param", idParam),
		async (c) =>
			c.json(await getOwnDraft(currentUser(c).id, c.req.valid("param").id))
	)
	.patch(
		"/:id",
		describe({
			description:
				"Refused while the post is in review and once it is published, so what staff read and what is on the blog cannot change. With the `updatedAt` of the version that was changed, it is also refused when the draft was saved again since.",
			errors: [
				NO_SUCH_PATCH,
				BANNED,
				NOT_A_WRITER,
				NOT_FOUND,
				...LOCKED,
				{ code: CODES.changed, status: 409 },
			],
			response: blogDraftSchema,
			summary: "Change your blog draft",
			tags,
		}),
		requireUser,
		saveLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", blogDraftPatchBodySchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(
				await updateDraft(
					currentUser(c).id,
					c.req.valid("param").id,
					c.req.valid("json")
				)
			);
		}
	)
	.delete(
		"/:id",
		describe({
			errors: [NOT_FOUND, ...LOCKED],
			response: blogDraftDeletedSchema,
			summary: "Delete your blog draft",
			tags,
		}),
		requireUser,
		removeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await deleteDraft(currentUser(c).id, c.req.valid("param").id);
			return c.json({ deleted: true as const });
		}
	)
	.post(
		"/:id/submit",
		describe({
			description:
				"With the `updatedAt` of the version the writer read, it is refused when the draft was saved again since.",
			errors: [
				BANNED,
				NOT_A_WRITER,
				NOT_FOUND,
				...LOCKED,
				{ code: CODES.changed, status: 409 },
			],
			response: blogDraftSchema,
			summary: "Send your blog draft to staff for review",
			tags,
		}),
		requireUser,
		sendLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", blogDraftSubmitBodySchema),
		async (c) => {
			assertNotBanned(c);
			const { id: userId } = currentUser(c);
			const draft = await submitDraft(
				userId,
				c.req.valid("param").id,
				c.req.valid("json").updatedAt
			);
			await alertWriterPost(draft.title, userId);
			return c.json(draft);
		}
	)
	.post(
		"/:id/withdraw",
		describe({
			errors: [
				NOT_FOUND,
				{ code: CODES.notInReview, status: 409 },
				{ code: CODES.published, status: 409 },
			],
			response: blogDraftSchema,
			summary: "Take your blog draft back from review",
			tags,
		}),
		requireUser,
		sendLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await withdrawDraft(currentUser(c).id, c.req.valid("param").id))
	);
