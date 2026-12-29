// /api/support/applications (staff applications) and /api/support/candidates
// (public candidate board with player support).
import {
	APPLICATION_REQUIREMENTS,
	asksAvailability,
	type Question,
	questionsOf,
} from "@hype/contracts/staff-application-questions";
import {
	applicationCreatedSchema,
	CONCERN_MAX,
	candidateBoardSchema,
	candidateDetailSchema,
	isCandidatePosition,
	PITCH_MAX,
	type StaffPosition,
	SUPPORT_NOTE_MAX,
	staffPositionSchema,
	voteResultSchema,
} from "@hype/contracts/staff-applications";
import {
	dryRunResultSchema,
	eligibilitySchema,
	VIEW_AS,
} from "@hype/contracts/staff-eligibility";
import { Hono } from "hono";
import { type ZodType, z } from "zod";
import { HttpError } from "../../lib/errors";
import {
	type AppEnv,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { isInGame } from "../../lib/in-game/session";
import { describe } from "../../lib/route-meta";
import { successLimit } from "../../lib/success-limit";
import { MAX_TEXT } from "../../services/support/constants";
import {
	applicationOverview,
	dryRunApplication,
	getCandidate,
	listCandidates,
	raiseConcern,
	type StaffApplicationInput,
	submitStaffApplication,
	supportCandidate,
	withdrawVote,
} from "../../services/support/submissions";
import { eligibilityFor } from "../../services/support/submissions/eligibility";
import { actorOf, line, maybeActor, optionalText, text } from "./shared";

/* ---------------------------------- body ---------------------------------- */

function questionSchema(q: Question): ZodType {
	switch (q.kind) {
		case "date":
			return z.iso.date();
		case "email":
			return z.email().max(200);
		case "url":
			return z.url().max(300);
		case "line":
			return line(q.max ?? 300);
		default:
			return q.optional
				? optionalText(q.max ?? MAX_TEXT)
				: text(q.max ?? MAX_TEXT);
	}
}

const time = line(20);

/** English rating and free times (moderator and admin forms). */
const availabilitySchema = z.object({
	english: z.coerce.number().int().min(0).max(100),
	stopWeekdays: time,
	stopWeekends: time,
	weekdays: time,
	weekends: time,
});

/**
 * Body of POST /applications/:position, built from the shared question list.
 * `pitch` and `listed` are optional so the old moderator form (neither)
 * still works: it is simply not listed for player support. The English
 * rating and free times are required only where the form asks for them.
 * Positions without a candidacy (card designer) are never listed.
 */
export function applicationBody(position: StaffPosition) {
	const questions = questionsOf(position);
	const answers = Object.fromEntries(
		questions.map((q) => [q.key, questionSchema(q)])
	);
	const requirements = Object.fromEntries(
		APPLICATION_REQUIREMENTS[position].map(([k]) => [k, z.literal(true)])
	);
	const fixed = z.object({
		listed: z.boolean().default(false),
		pitch: optionalText(PITCH_MAX),
		/** Requirement checkboxes, all ticked. */
		requirements: z.object(requirements),
	});
	const availability = asksAvailability(position);
	const candidacy = isCandidatePosition(position);
	return z
		.object(answers)
		.and(fixed)
		.and(availability ? availabilitySchema : z.object({}))
		.refine((b) => !(candidacy && b.listed) || b.pitch.length > 0, {
			message: "Write a short pitch to be listed for player support",
			path: ["pitch"],
		})
		.transform(
			(b): StaffApplicationInput => ({
				answers: Object.fromEntries(
					questions.map((q) => [
						q.key,
						String((b as Record<string, unknown>)[q.key] ?? ""),
					])
				),
				availability: availability ? availabilitySchema.parse(b) : null,
				listed: candidacy && b.listed,
				pitch: candidacy ? b.pitch : "",
			})
		);
}

export const moderatorApplicationBody = applicationBody("moderator");
export const adminApplicationBody = applicationBody("admin");
export const heroApplicationBody = applicationBody("hero");
export const cardDesignerApplicationBody = applicationBody("card-designer");

const applyLimit = successLimit({
	key: "support.application",
	max: 3,
	windowMs: 24 * 60 * 60_000,
});

const positionParam = z.object({ position: staffPositionSchema });
/** `view` is honoured for staff only (the preview, #1360). */
const viewQuery = z.object({ view: z.enum(VIEW_AS).optional() });
const dryRunLimit = rateLimit({
	key: "support.application.dry-run",
	max: 30,
	windowMs: 10 * 60_000,
});

export const applicationRoutes = new Hono<AppEnv>()
	.use(requireUser)
	/** GET /applications → { positions, items, canApply, reason } */
	.get("/", async (c) => c.json(await applicationOverview(actorOf(c))))
	/** GET /applications/:position/eligibility?view → the requirement checklist (#500). */
	.get(
		"/:position/eligibility",
		describe({
			response: eligibilitySchema,
			summary: "Requirement checklist for a staff application",
		}),
		validate("param", positionParam),
		validate("query", viewQuery),
		async (c) => {
			const checklist = await eligibilityFor(
				actorOf(c),
				c.req.valid("param").position,
				c.req.valid("query").view ?? null
			);
			// The account's email needs the normal Steam sign-in (#1561).
			return c.json(
				isInGame(c)
					? { ...checklist, known: { ...checklist.known, email: null } }
					: checklist
			);
		}
	)
	/**
	 * POST /applications/:position/dry-run?view { ...answers } (staff, #1360):
	 * checks the answers like a real submit and stores nothing.
	 */
	.post(
		"/:position/dry-run",
		describe({
			response: dryRunResultSchema,
			summary: "Preview a staff application without submitting it (staff)",
		}),
		dryRunLimit,
		validate("param", positionParam),
		validate("query", viewQuery),
		async (c) => {
			const { position } = c.req.valid("param");
			const body = applicationBody(position).safeParse(
				await c.req.json().catch(() => null)
			);
			if (!body.success) {
				throw new HttpError(
					400,
					"VALIDATION_ERROR",
					"Invalid input",
					z.flattenError(body.error as unknown as z.ZodError)
				);
			}
			return c.json(
				await dryRunApplication(
					actorOf(c),
					position,
					c.req.valid("query").view ?? null
				)
			);
		}
	)
	/** POST /applications/moderator { ...answers, pitch?, listed? } */
	.post(
		"/moderator",
		describe({ status: 201 }),
		applyLimit,
		idempotent(),
		validate("json", moderatorApplicationBody),
		async (c) =>
			c.json(
				await submitStaffApplication(
					actorOf(c),
					"moderator",
					c.req.valid("json")
				),
				201
			)
	)
	/** POST /applications/admin { ...answers, pitch?, listed? } (moderators only) */
	.post(
		"/admin",
		describe({
			response: applicationCreatedSchema,
			status: 201,
			summary: "Apply for admin (current moderators only)",
		}),
		applyLimit,
		idempotent(),
		validate("json", adminApplicationBody),
		async (c) =>
			c.json(
				await submitStaffApplication(actorOf(c), "admin", c.req.valid("json")),
				201
			)
	)
	/** POST /applications/hero { ...answers, pitch?, listed? } (players who are not staff) */
	.post(
		"/hero",
		describe({
			response: applicationCreatedSchema,
			status: 201,
			summary: "Apply for Hero (players who are not staff)",
		}),
		applyLimit,
		idempotent(),
		validate("json", heroApplicationBody),
		async (c) =>
			c.json(
				await submitStaffApplication(actorOf(c), "hero", c.req.valid("json")),
				201
			)
	)
	/** POST /applications/card-designer { ...answers, requirements } (any signed-in player, #897) */
	.post(
		"/card-designer",
		describe({
			response: applicationCreatedSchema,
			status: 201,
			summary: "Apply to draw a Series 7 trading card",
		}),
		applyLimit,
		idempotent(),
		validate("json", cardDesignerApplicationBody),
		async (c) =>
			c.json(
				await submitStaffApplication(
					actorOf(c),
					"card-designer",
					c.req.valid("json")
				),
				201
			)
	);

/* ------------------------------- candidates ------------------------------- */

const idParam = z.object({ id: objectId });
const voteLimit = rateLimit({
	key: "support.candidate.vote",
	max: 20,
	windowMs: 10 * 60_000,
});

export const candidateRoutes = new Hono<AppEnv>()
	/** GET /candidates?position → open candidacies + the viewer's support state. */
	.get(
		"/",
		describe({
			response: candidateBoardSchema,
			summary: "Open staff candidates that players can support",
		}),
		validate("query", z.object({ position: staffPositionSchema.optional() })),
		async (c) =>
			c.json(await listCandidates(maybeActor(c), c.req.valid("query").position))
	)
	/** GET /candidates/:id → candidate, public supporters (+ concerns for staff). */
	.get(
		"/:id",
		describe({
			response: candidateDetailSchema,
			summary: "One staff candidate with their supporters",
		}),
		validate("param", idParam),
		async (c) =>
			c.json(await getCandidate(maybeActor(c), c.req.valid("param").id))
	)
	/** PUT /candidates/:id/support { note? } → back the candidate (or edit the note). */
	.put(
		"/:id/support",
		describe({
			response: voteResultSchema,
			summary: "Back a staff candidate",
		}),
		requireUser,
		voteLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ note: optionalText(SUPPORT_NOTE_MAX) })),
		async (c) =>
			c.json(
				await supportCandidate(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").note
				)
			)
	)
	/** PUT /candidates/:id/concern { reason } → private note to staff. */
	.put(
		"/:id/concern",
		describe({
			response: voteResultSchema,
			summary: "Tell staff privately about a concern with a candidate",
		}),
		requireUser,
		voteLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ reason: text(CONCERN_MAX) })),
		async (c) =>
			c.json(
				await raiseConcern(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	)
	/** DELETE /candidates/:id/vote → withdraw support or concern. */
	.delete(
		"/:id/vote",
		describe({
			response: voteResultSchema,
			summary: "Withdraw support or a concern",
		}),
		requireUser,
		voteLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await withdrawVote(actorOf(c), c.req.valid("param").id))
	);
