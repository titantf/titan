// Staff edits of sponsored servers and invoices (/api/support/admin/startups):
// a save that starts from an older status is refused, so it does not undo what
// somebody else set in the meantime.
import { expect, test } from "bun:test";
import { StartupInvoiceModel, StartupOrderModel } from "@hype/db";

import { errorCode } from "../../testing/test-client";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const edit = (path: string, body: object) =>
	call("PATCH", `/api/support/admin/startups/${path}`, {
		body,
		user: staff.root,
	});

/** A running server and its paid invoice; both have this number. */
async function paidServer(number: number) {
	const sponsor = await makeUser("user");
	const order = await StartupOrderModel.create({
		amountCents: 1000,
		gamemode: "Trade",
		nextPaymentAt: new Date(Date.now() + 86_400_000),
		number,
		plan: "Monthly",
		region: "SEA",
		status: "active",
		userId: sponsor.id,
	});
	await StartupInvoiceModel.create({
		description: "Example",
		itemId: "example",
		number,
		orderId: order._id,
		priceCents: 1000,
		status: "paid",
		userId: sponsor.id,
	});
}

for (const [path, now] of [
	["servers/9001", "active"],
	["invoices/9002", "paid"],
] as const) {
	test(`${path}: an edit keeps a status somebody else set`, async () => {
		await paidServer(Number(path.split("/")[1]));
		const stale = await edit(path, {
			status: "cancelled",
			statusWas: "pending_payment",
		});
		expect(stale.status).toBe(409);
		expect(await errorCode(stale)).toBe("STALE");

		const saved = await edit(path, { status: "expired", statusWas: now });
		expect(saved.status).toBe(200);
		expect(await saved.json()).toMatchObject({ status: "expired" });
	});
}

test("a record that does not exist is not found", async () => {
	const body = { status: "paid", statusWas: "paid" };
	expect((await edit("invoices/99999999", body)).status).toBe(404);
});
