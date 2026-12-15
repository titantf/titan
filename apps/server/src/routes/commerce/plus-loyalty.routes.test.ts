// GET /api/commerce/plus: the viewer's status carries their loyalty months,
// worked out from their records; signed out there is no status at all.
import { describe, expect, test } from "bun:test";

import { DonationModel, PLUS_MONTH_MS } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	makeUser,
	type Oid,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("routes");
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { commerceRoutes } = await import("../commerce");

setupTestDb("routes");

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({ id, role: "user" } as unknown as NonNullable<
					AppEnv["Variables"]["user"]
				>)
			: null
	);
	await next();
});
app.route("/api/commerce", commerceRoutes);
app.onError(onError);

interface PlusBody {
	status: {
		active: boolean;
		loyalty: { months: number };
	} | null;
}

async function getPlus(user?: Oid): Promise<PlusBody> {
	const res = await app.request("/api/commerce/plus", {
		headers: user ? { "x-test-user": String(user) } : {},
	});
	expect(res.status).toBe(200);
	return (await res.json()) as PlusBody;
}

describe("GET /plus loyalty", () => {
	test("signed out: no status, so no loyalty", async () => {
		expect((await getPlus()).status).toBeNull();
	});

	test("a player who never had Titan+ has 0 months", async () => {
		const u = await makeUser();
		const { status } = await getPlus(u);
		expect(status?.loyalty).toEqual({ months: 0 });
	});

	test("months used so far, prepaid time left out", async () => {
		const now = Date.now();
		// 6 months bought 2 months and a day ago: 4 still to come.
		const u = await makeUser(
			{},
			{ plusUntil: new Date(now + 4 * PLUS_MONTH_MS - 86_400_000) }
		);
		await DonationModel.create({
			amountCents: 3000,
			currency: "USD",
			date: new Date(now - 2 * PLUS_MONTH_MS - 86_400_000),
			months: 6,
			type: "plus",
			userId: u,
		});
		const { status } = await getPlus(u);
		expect(status?.active).toBe(true);
		expect(status?.loyalty).toEqual({ months: 2 });
	});
});
