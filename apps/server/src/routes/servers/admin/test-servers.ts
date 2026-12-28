// Test servers staff make themselves (titantf/titan#667): a TF2 server of its
// own on Alchemy to try a plugin on, with closed player ports and no way to
// real accounts. Admins only, and not staff whose grant is for some servers.
// Status, console, files and plugin upload of one are the server machines
// routes (./hosts). Nothing can be made until the Titan server has the test
// key (services/servers/hosts/targets.ts).
import {
	AUTO_STOP_MAX,
	AUTO_STOP_MIN,
	TEST_SERVER_NAME_MAX,
	TEST_SERVER_NAME_MIN,
	TEST_SERVER_POWER,
	TEST_SERVER_REGION_IDS,
	TEST_SETUP_STATES,
} from "@hype/contracts/staff-test-servers";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";

import {
	type AppEnv,
	rateLimit,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { assertEveryServerScope } from "../../../services/admin/server-scope";
import {
	createTestServer,
	deleteTestServer,
	listTestServers,
	powerTestServer,
	resetTestServer,
	setTestServerAutoStop,
	setUpTestServer,
	TEST_SERVER_ASLEEP,
	TEST_SERVER_NAME_TAKEN,
	TEST_SERVERS_FULL,
} from "../../../services/servers/test-servers";
import {
	NOT_A_TEST_SERVER,
	TEST_SERVERS_OFF,
} from "../../../services/servers/test-servers/panel";
import { changeResponse, logAs, PANEL_ERRORS } from "./hosts";
import { idParam, text } from "./shared";
import { okResponse } from "./staff-content";

const ERRORS = [...PANEL_ERRORS, TEST_SERVERS_OFF];
const ONE_ERRORS = [...ERRORS, NOT_A_TEST_SERVER];
const DONE = { ok: true as const };
/**
 * Longer than the panel's list, its create and a second look at the list
 * together: a press of the same key never starts a second create.
 */
const CREATE_LEASE_MS = 3 * 60_000;

const forAllServers = createMiddleware<AppEnv>(async (c, next) => {
	await assertEveryServerScope(staffActorOf(c));
	await next();
});

const testServer = z.object({
	autoStopMinutes: z.number().int().nullable(),
	createdAt: z.string().nullable(),
	id: z.string(),
	name: z.string(),
	region: z.string(),
	setup: z
		.object({
			message: z.string(),
			state: z.enum(TEST_SETUP_STATES),
			version: z.string(),
		})
		.nullable(),
	status: z.string(),
});

export const testServerRoutes = new Hono<AppEnv>()
	.get(
		"/test-servers",
		describe({
			errors: PANEL_ERRORS,
			response: z.object({
				items: z.array(testServer),
				problem: z.string().nullable(),
			}),
			summary: "The test servers and how far the setup of each one is",
		}),
		requireRole("admin"),
		forAllServers,
		async (c) => c.json(await listTestServers())
	)
	.post(
		"/test-servers",
		describe({
			errors: [...ERRORS, TEST_SERVERS_FULL, TEST_SERVER_NAME_TAKEN],
			response: z.object({ id: z.string(), ok: z.literal(true) }),
			status: 201,
			summary: "Make a test server; the Titan plugins follow by themselves",
		}),
		requireRole("admin"),
		forAllServers,
		rateLimit({ key: "servers.test-create", max: 5, windowMs: 10 * 60_000 }),
		idempotent({ leaseMs: CREATE_LEASE_MS }),
		validate(
			"json",
			z.object({
				name: text(TEST_SERVER_NAME_MAX).pipe(
					z.string().trim().min(TEST_SERVER_NAME_MIN, "Give it a name")
				),
				region: z.enum(TEST_SERVER_REGION_IDS),
			})
		),
		async (c) =>
			c.json(await createTestServer(c.req.valid("json"), logAs(c)), 201)
	)
	.post(
		"/test-servers/:id/setup",
		describe({
			errors: ONE_ERRORS,
			response: okResponse,
			summary: "Put SourceMod and the newest Titan plugins on it again",
		}),
		requireRole("admin"),
		forAllServers,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await setUpTestServer(c.req.valid("param").id, logAs(c));
			return c.json(DONE);
		}
	)
	.post(
		"/test-servers/:id/reset",
		describe({
			errors: [...ONE_ERRORS, TEST_SERVER_ASLEEP],
			response: okResponse,
			summary: "Wipe every file on it and set it up as new",
		}),
		requireRole("admin"),
		forAllServers,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await resetTestServer(c.req.valid("param").id, logAs(c));
			return c.json(DONE);
		}
	)
	.post(
		"/test-servers/:id/power",
		describe({
			errors: ONE_ERRORS,
			response: changeResponse,
			summary: "Put it to sleep (its files stay) or wake it",
		}),
		requireRole("admin"),
		forAllServers,
		rateLimit({ key: "servers.test-power", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ action: z.enum(TEST_SERVER_POWER) })),
		async (c) =>
			c.json(
				await powerTestServer(
					c.req.valid("param").id,
					c.req.valid("json").action,
					logAs(c)
				)
			)
	)
	.patch(
		"/test-servers/:id",
		describe({
			errors: ONE_ERRORS,
			response: okResponse,
			summary: "Minutes without players until it sleeps (null: never)",
		}),
		requireRole("admin"),
		forAllServers,
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				autoStopMinutes: z
					.number()
					.int()
					.min(AUTO_STOP_MIN)
					.max(AUTO_STOP_MAX)
					.nullable(),
			})
		),
		async (c) => {
			await setTestServerAutoStop(
				c.req.valid("param").id,
				c.req.valid("json").autoStopMinutes,
				logAs(c)
			);
			return c.json(DONE);
		}
	)
	.delete(
		"/test-servers/:id",
		describe({
			errors: ONE_ERRORS,
			response: changeResponse,
			summary: "Delete a test server with its files",
		}),
		requireRole("admin"),
		forAllServers,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await deleteTestServer(c.req.valid("param").id, logAs(c)))
	);
