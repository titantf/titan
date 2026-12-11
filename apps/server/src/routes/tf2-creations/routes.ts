// HTTP routes of one TF2 creation kind, mounted at
// /api/tf2/creations/<contract.path> by ./index.ts.
//
//   GET    /                 anyone  public creations: ?sort=new|saves, the kind's filters
//   GET    /mine             user    my own, every visibility, last edited first
//   GET    /saved            user    other people's I saved, last saved first
//   POST   /                 user    save a new one (the owner is the session user)
//   GET    /:slug            anyone  one creation; a private one only for its owner
//   PATCH  /:slug            owner   rename, change the document, change who sees it
//   DELETE /:slug            owner   delete it, and every save of it
//   PUT    /:slug/save       user    add someone else's to my saved list
//   DELETE /:slug/save       user    take it off my saved list
//   POST   /:slug/fork       user    copy one I can read into my own
//
// Every body and query goes through the kind's contract; a route that reads
// no query refuses any key (400). The owner of a new creation is the
// signed-in user and never a request field; a private creation answers 404 to
// everyone but its owner, like a slug that does not exist.

import {
	saveStateSchema,
	slugSchema,
} from "@hype/contracts/tf2-creations/common";
import type { CreationContract } from "@hype/contracts/tf2-creations/creation";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	currentUser,
	errorBody,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { listQuerySchema } from "../../services/tf2/creations/queries";
import type { CreationService } from "../../services/tf2/creations/service";
import { assertNotBanned } from "../chat/context";
import { creationRateLimits } from "./limits";

/** Bodies of requests that carry no document, such as a copy's new name. */
const SMALL_BODY_BYTES = 1024;

const slugParam = z.object({ slug: slugSchema });

const limitBody = (maxSize: number) =>
	bodyLimit({
		maxSize,
		onError: (c) =>
			c.json(errorBody("PAYLOAD_TOO_LARGE", "Request body too large"), 413),
	});

const NOT_FOUND = { code: "NOT_FOUND", status: 404 } as const;
const FORBIDDEN = { code: "FORBIDDEN", status: 403 } as const;
const QUOTA = { code: "CREATION_QUOTA_EXCEEDED", status: 409 } as const;
const BAD_NAME = { code: "NAME_NOT_ALLOWED", status: 400 } as const;
const BAD_ITEMS = [
	{ code: "LOADOUT_ITEMS_INVALID", status: 400 },
	{ code: "TF2_CATALOG_UNAVAILABLE", status: 503 },
] as const;

export function creationRoutes(
	contract: CreationContract,
	service: () => CreationService
) {
	const tags = ["tf2-creations"];
	const limits = creationRateLimits(contract.kind);
	// Writes: per account, shared across instances.
	const createLimit = rateLimit(limits.create);
	const writeLimit = rateLimit(limits.write);
	const saveLimit = rateLimit(limits.save);
	// Reads: per visitor (per account when signed in).
	const readLimit = rateLimit(limits.read);
	const documentBody = limitBody(contract.limits.maxRequestBytes);
	const smallBody = limitBody(SMALL_BODY_BYTES);
	const browseQuery = listQuerySchema
		.extend(contract.browseFilters.shape)
		.strict();

	return new Hono<AppEnv>()
		.get(
			"/",
			describe({
				response: contract.page,
				summary: `Public ${contract.path}, newest or most saved first`,
				tags,
			}),
			readLimit,
			validate("query", browseQuery),
			async (c) => c.json(await service().browse(c.req.valid("query")))
		)
		.get(
			"/mine",
			describe({
				response: contract.page,
				summary: `My own ${contract.path}, last edited first`,
				tags,
			}),
			requireUser,
			readLimit,
			validate("query", listQuerySchema),
			async (c) =>
				c.json(
					await service().listMine(currentUser(c).id, c.req.valid("query"))
				)
		)
		.get(
			"/saved",
			describe({
				response: contract.page,
				summary: `Other people's ${contract.path} I saved, last saved first`,
				tags,
			}),
			requireUser,
			readLimit,
			validate("query", listQuerySchema),
			async (c) =>
				c.json(
					await service().listSaved(currentUser(c).id, c.req.valid("query"))
				)
		)
		.post(
			"/",
			describe({
				errors: [QUOTA, BAD_NAME, ...BAD_ITEMS],
				response: contract.detail,
				status: 201,
				summary: `Save a new one of my ${contract.path}`,
				tags,
			}),
			requireUser,
			createLimit,
			documentBody,
			idempotent(),
			validate("json", contract.createInput),
			async (c) => {
				assertNotBanned(c);
				return c.json(
					await service().create(currentUser(c).id, c.req.valid("json")),
					201
				);
			}
		)
		.get(
			"/:slug",
			describe({
				errors: [NOT_FOUND],
				response: contract.detail,
				summary:
					"One creation by its share slug (a private one only for its owner)",
				tags,
			}),
			readLimit,
			validate("param", slugParam),
			validate("query", noQuerySchema),
			async (c) => {
				const viewerId = c.get("user")?.id ?? null;
				const record = await service().loadReadable(
					c.req.valid("param").slug,
					viewerId
				);
				return c.json(await service().detail(record, viewerId));
			}
		)
		.patch(
			"/:slug",
			describe({
				errors: [NOT_FOUND, FORBIDDEN, BAD_NAME, ...BAD_ITEMS],
				response: contract.detail,
				summary: "Rename my creation, change it, or change who can see it",
				tags,
			}),
			requireUser,
			writeLimit,
			documentBody,
			idempotent({ required: false }),
			validate("param", slugParam),
			validate("query", noQuerySchema),
			validate("json", contract.updateInput),
			async (c) => {
				assertNotBanned(c);
				const userId = currentUser(c).id;
				const record = await service().loadOwned(
					c.req.valid("param").slug,
					userId
				);
				return c.json(
					await service().update(record, c.req.valid("json"), userId)
				);
			}
		)
		.delete(
			"/:slug",
			describe({
				errors: [NOT_FOUND, FORBIDDEN],
				status: 204,
				summary: "Delete my creation and every save of it",
				tags,
			}),
			requireUser,
			writeLimit,
			idempotent({ required: false }),
			validate("param", slugParam),
			validate("query", noQuerySchema),
			async (c) => {
				const record = await service().loadOwned(
					c.req.valid("param").slug,
					currentUser(c).id
				);
				await service().remove(record);
				return c.body(null, 204);
			}
		)
		.put(
			"/:slug/save",
			describe({
				errors: [
					NOT_FOUND,
					{ code: "OWN_CREATION", status: 403 },
					{ code: "SAVED_LIST_FULL", status: 409 },
				],
				response: saveStateSchema,
				summary: "Add someone else's creation to my saved list",
				tags,
			}),
			requireUser,
			saveLimit,
			idempotent({ required: false }),
			validate("param", slugParam),
			validate("query", noQuerySchema),
			async (c) => {
				assertNotBanned(c);
				const userId = currentUser(c).id;
				const record = await service().loadReadable(
					c.req.valid("param").slug,
					userId
				);
				return c.json(await service().save(record, userId));
			}
		)
		.delete(
			"/:slug/save",
			describe({
				errors: [NOT_FOUND],
				response: saveStateSchema,
				summary: "Take a creation off my saved list",
				tags,
			}),
			requireUser,
			saveLimit,
			idempotent({ required: false }),
			validate("param", slugParam),
			validate("query", noQuerySchema),
			async (c) => {
				const userId = currentUser(c).id;
				const record = await service().loadReadable(
					c.req.valid("param").slug,
					userId
				);
				return c.json(await service().unsave(record, userId));
			}
		)
		.post(
			"/:slug/fork",
			describe({
				errors: [NOT_FOUND, QUOTA, BAD_NAME],
				response: contract.detail,
				status: 201,
				summary: "Copy a creation I can read into my own",
				tags,
			}),
			requireUser,
			createLimit,
			smallBody,
			idempotent(),
			validate("param", slugParam),
			validate("query", noQuerySchema),
			validate("json", contract.forkInput),
			async (c) => {
				assertNotBanned(c);
				const userId = currentUser(c).id;
				const source = await service().loadReadable(
					c.req.valid("param").slug,
					userId
				);
				return c.json(
					await service().fork(source, userId, c.req.valid("json")),
					201
				);
			}
		);
}
