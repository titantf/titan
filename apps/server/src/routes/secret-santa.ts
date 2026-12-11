// Secret Santa. Mounted at /api/secret-santa by ./index.ts.
//
//   GET    /state                  public  the event and, signed in, your side of it
//   GET    /band                   public  one line for the home page
//   PUT    /entry                  user    sign up or edit wish note and likes
//   DELETE /entry                  user    leave (until sign-ups close)
//   POST   /entry/confirm          user    "I'm in" (confirmation window)
//   GET    /giftable               user    your copies that can go into a gift
//   PUT    /gift                   user    wrap a gift, or replace the wrapped one
//   DELETE /gift                   user    unwrap (until gift submissions close)
//   POST   /parcel/open            user    open your parcel (from opening day)
//   GET    /threads/:id/messages   user    a chat you are in
//   POST   /threads/:id/messages   user    send a message
//   POST   /threads/:id/report     user    report the chat to staff
//   /admin/*                       staff   ./secret-santa/admin.ts
import type { SantaBand, SantaState } from "@hype/contracts/secret-santa";
import { santaNextBoundary } from "@hype/contracts/secret-santa";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import type { AppContext, AppEnv } from "../lib/http";
import {
	cacheFor,
	currentProfile,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { openParcel } from "../services/secret-santa/delivery";
import {
	confirmEntry,
	leaveEvent,
	saveEntry,
} from "../services/secret-santa/entries";
import { listGiftable } from "../services/secret-santa/gift-rules";
import { unwrapGift, wrapGift } from "../services/secret-santa/parcels";
import {
	currentEvent,
	requireEvent,
	scheduleOf,
	stageOf,
} from "../services/secret-santa/schedule";
import { buildState } from "../services/secret-santa/views";
import { santaAdminRoutes } from "./secret-santa/admin";
import { santaChatRoutes } from "./secret-santa/chat";
import {
	bandSchema,
	entryBody,
	giftableSchema,
	giftBody,
	stateSchema,
} from "./secret-santa/schemas";
import { actorOf, TAGS } from "./secret-santa/shared";

/** The page state of the caller (null viewer when signed out). */
function stateFor(c: AppContext): Promise<SantaState> {
	const signedIn = c.get("user") && c.get("profile");
	return buildState(
		signedIn
			? { actor: actorOf(c), score: currentProfile(c).score ?? 0 }
			: null,
		new Date()
	);
}

/** Read with the countdown after it: "Secret Santa: sign-ups close in 3 d". */
const BAND_TEXT: Partial<Record<string, string>> = {
	confirm: "Secret Santa: confirmation closes",
	final: "Secret Santa: parcels open",
	open: "Secret Santa: parcels can be opened",
	signup: "Secret Santa: sign-ups close",
	upcoming: "Secret Santa: sign-ups open",
	waiting: "Secret Santa: parcels open",
	wrap: "Secret Santa: gift submissions close",
};

const mutationLimit = rateLimit({
	key: "santa.mutate",
	max: 30,
	windowMs: 60_000,
});

export const secretSantaRoutes = new Hono<AppEnv>()
	.get(
		"/state",
		describe({
			response: stateSchema,
			summary: "Secret Santa: the event and your side of it",
			tags: TAGS,
		}),
		async (c) => c.json(await stateFor(c))
	)
	.get(
		"/band",
		describe({
			response: bandSchema,
			summary: "Secret Santa: one line for the home page",
			tags: TAGS,
		}),
		async (c) => {
			const now = new Date();
			const event = await currentEvent(now);
			cacheFor(c, 60);
			const stage = event ? stageOf(event, now) : null;
			const text = stage ? BAND_TEXT[stage] : undefined;
			if (!(event && stage && text)) {
				return c.json({ band: null });
			}
			const next =
				stage === "final" || stage === "waiting"
					? { at: event.opensAt.toISOString() }
					: santaNextBoundary(scheduleOf(event), now.getTime());
			const band: SantaBand = {
				at: stage === "open" ? null : (next?.at ?? null),
				stage,
				text,
			};
			return c.json({ band });
		}
	)
	.put(
		"/entry",
		describe({
			errors: [
				{ code: "SIGNUP_CLOSED", status: 409 },
				{ code: "NOT_ELIGIBLE", status: 403 },
				{ code: "UNKNOWN_LIKE", status: 400 },
			],
			response: stateSchema,
			summary: "Sign up for Secret Santa, or edit your wish note and likes",
			tags: TAGS,
		}),
		requireUser,
		mutationLimit,
		idempotent(),
		validate("json", entryBody),
		async (c) => {
			await saveEntry(
				actorOf(c),
				currentProfile(c).score ?? 0,
				c.req.valid("json"),
				new Date()
			);
			return c.json(await stateFor(c));
		}
	)
	.delete(
		"/entry",
		describe({
			errors: [{ code: "SIGNUP_CLOSED", status: 409 }],
			response: stateSchema,
			summary: "Leave Secret Santa before sign-ups close",
			tags: TAGS,
		}),
		requireUser,
		mutationLimit,
		idempotent(),
		async (c) => {
			await leaveEvent(actorOf(c), new Date());
			return c.json(await stateFor(c));
		}
	)
	.post(
		"/entry/confirm",
		describe({
			errors: [
				{ code: "CONFIRM_CLOSED", status: 409 },
				{ code: "NOT_SIGNED_UP", status: 404 },
			],
			response: stateSchema,
			summary: "Confirm you are in (24 hour window after sign-ups close)",
			tags: TAGS,
		}),
		requireUser,
		mutationLimit,
		idempotent(),
		async (c) => {
			await confirmEntry(actorOf(c), new Date());
			return c.json(await stateFor(c));
		}
	)
	.get(
		"/giftable",
		describe({
			response: giftableSchema,
			summary: "Your inventory copies that can go into a gift",
			tags: TAGS,
		}),
		requireUser,
		validate("query", pageQuerySchema),
		async (c) => {
			const now = new Date();
			const event = await requireEvent(now);
			return c.json(
				await listGiftable(
					currentUser(c).id,
					event.minItemValueCents,
					parsePage(c.req.valid("query"))
				)
			);
		}
	)
	.put(
		"/gift",
		describe({
			errors: [
				{ code: "GIFT_CLOSED", status: 409 },
				{ code: "NOT_MATCHED", status: 403 },
				{ code: "ITEM_UNAVAILABLE", status: 409 },
				{ code: "FAVOURITE", status: 409 },
				{ code: "ITEM_NOT_GIFTABLE", status: 400 },
				{ code: "ITEM_BELOW_MINIMUM", status: 400 },
			],
			response: stateSchema,
			summary: "Wrap a gift: the items leave your inventory into a parcel",
			tags: TAGS,
		}),
		requireUser,
		mutationLimit,
		idempotent(),
		validate("json", giftBody),
		async (c) => {
			await wrapGift(actorOf(c), c.req.valid("json"), new Date());
			return c.json(await stateFor(c));
		}
	)
	.delete(
		"/gift",
		describe({
			errors: [
				{ code: "GIFT_CLOSED", status: 409 },
				{ code: "NO_GIFT", status: 404 },
			],
			response: stateSchema,
			summary: "Unwrap your gift: the items return to your inventory",
			tags: TAGS,
		}),
		requireUser,
		mutationLimit,
		idempotent(),
		async (c) => {
			await unwrapGift(actorOf(c), new Date());
			return c.json(await stateFor(c));
		}
	)
	.post(
		"/parcel/open",
		describe({
			errors: [
				{ code: "NOT_OPEN_YET", status: 409 },
				{ code: "NO_PARCEL", status: 404 },
			],
			response: stateSchema,
			summary: "Open your parcel: the items move to your inventory",
			tags: TAGS,
		}),
		requireUser,
		mutationLimit,
		idempotent(),
		async (c) => {
			await openParcel(actorOf(c), new Date());
			return c.json(await stateFor(c));
		}
	)
	.route("/threads", santaChatRoutes)
	.route("/admin", santaAdminRoutes);
