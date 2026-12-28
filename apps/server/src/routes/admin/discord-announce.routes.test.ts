// Staff announcements to Discord are never posted twice: not when Discord does
// not answer in time, and not when the staff log cannot be written (#4267).
import { describe, expect, spyOn, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { ServerLogModel } from "@hype/db";

import { errorCode } from "../../testing/test-client";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, staff, webhook } = await loadParityAdminSuite();

const announce = (title: string, key: string = randomUUID()) =>
	call("POST", "/api/admin/discord/announce", {
		body: { channel: "news", color: "#ff0000", message: "Text", title },
		key,
		user: staff.admin,
	});

describe("an announcement to Discord (#4267)", () => {
	test("a timeout says that the post may be out, and the same key never posts again", async () => {
		const key = randomUUID();
		const slow = spyOn(globalThis, "fetch").mockRejectedValue(
			new DOMException("The operation timed out.", "TimeoutError")
		);
		try {
			const first = await announce("Slow", key);
			expect(first.status).toBe(503);
			const { error } = (await first.json()) as {
				error: { code: string; message: string };
			};
			expect(error.code).toBe("DISCORD_UNCLEAR");
			expect(error.message).toContain("may already be out");
			expect(slow).toHaveBeenCalledTimes(1);
		} finally {
			slow.mockRestore();
		}

		const again = await announce("Slow", key);
		expect(again.status).toBe(503);
		expect(await errorCode(again)).toBe("DISCORD_UNCLEAR");
		expect(webhook.posted).toHaveLength(0);
		// Staff who looked and found nothing post it with a new key.
		expect((await announce("Slow")).status).toBe(200);
		expect(webhook.posted).toHaveLength(1);
	});

	test("a post Discord refused can be sent again with the same key", async () => {
		const key = randomUUID();
		webhook.status = 400;
		const refused = await announce("Refused", key);
		expect(refused.status).toBe(502);
		webhook.status = 204;
		expect((await announce("Refused", key)).status).toBe(200);
	});

	test("a staff log that fails does not fail a post that is out", async () => {
		const log = spyOn(ServerLogModel, "create").mockRejectedValue(
			new Error("log down") as never
		);
		try {
			const res = await announce("Logged later");
			expect(res.status).toBe(200);
			expect(await res.json()).toEqual({ ok: true });
			expect(log).toHaveBeenCalled();
		} finally {
			log.mockRestore();
		}
		expect(webhook.posted).toHaveLength(1);
	});
});
