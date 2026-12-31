// Accepting a staff member's follow up over HTTP (#407): root only, needs an
// Idempotency-Key, a retry is replayed and a second accept is a conflict.
import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import type {
	ActivityResponse,
	AdminOverview,
	ServerLogRow,
} from "@hype/contracts/admin";
import type { StaffProfileView } from "@hype/contracts/staff-profile";
import { NotificationModel, ServerLogModel } from "@hype/db";

import { errorCode, type TestRequest } from "../../testing/test-client";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, staff } = await loadParityAdminSuite();

/** A follow up the mod sent in; returns the log's id. */
async function submittedLog(createdAt = new Date()) {
	const log = await ServerLogModel.create({
		actorId: staff.mod.id,
		createdAt,
		explanation: "He was spamming.",
		message: "kicked a player",
		status: "submitted",
	});
	return String(log._id);
}

const accept = (id: string, request: TestRequest = {}) =>
	call("POST", `/api/admin/activity/${id}/review`, {
		body: { action: "accept" },
		...request,
	});

const notices = (id: string) =>
	NotificationModel.countDocuments({
		"payload.logId": id,
		recipientId: staff.mod.id,
		type: "admin.followup.accept",
	});

async function getAsRoot<T>(path: string): Promise<T> {
	const res = await call("GET", path, { user: staff.root });
	expect(res.status).toBe(200);
	return (await res.json()) as T;
}

describe("accepting a follow up", () => {
	test("only root may, and only with an Idempotency-Key", async () => {
		const id = await submittedLog();
		expect((await accept(id)).status).toBe(401);
		expect((await accept(id, { user: staff.mod })).status).toBe(403);
		expect((await accept(id, { user: staff.admin })).status).toBe(403);
		const noKey = await accept(id, { key: null, user: staff.root });
		expect(noKey.status).toBe(400);
		expect(await errorCode(noKey)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		const log = await ServerLogModel.findById(id).lean();
		expect(log?.status).toBe("submitted");
		expect(await notices(id)).toBe(0);
	});

	test("a retry is replayed, a second accept is a 409, one notice", async () => {
		const id = await submittedLog();
		const key = randomUUID();
		const first = await accept(id, { key, user: staff.root });
		expect(first.status).toBe(200);
		const { log } = (await first.json()) as { log: ServerLogRow };
		expect(log).toMatchObject({ id, status: "accepted" });

		const retry = await accept(id, { key, user: staff.root });
		expect(retry.status).toBe(200);
		expect(retry.headers.get("idempotent-replayed")).toBe("true");
		const second = await accept(id, { user: staff.root });
		expect(second.status).toBe(409);
		expect(await errorCode(second)).toBe("INVALID_STATUS");
		expect(await notices(id)).toBe(1);
	});

	test("it shows as accepted in the team, log and profile history", async () => {
		const id = await submittedLog();
		expect((await accept(id, { user: staff.root })).status).toBe(200);

		const team = await getAsRoot<Extract<ActivityResponse, { view: "team" }>>(
			"/api/admin/activity?view=team"
		);
		expect(team.queue.map((r) => r.id)).not.toContain(id);
		expect(team.past.find((r) => r.id === id)?.status).toBe("accepted");

		const logs = await getAsRoot<{ items: ServerLogRow[] }>(
			"/api/admin/logs?status=accepted"
		);
		expect(logs.items.map((r) => r.id)).toContain(id);
		expect(logs.items.every((r) => r.status === "accepted")).toBe(true);

		const profile = await getAsRoot<StaffProfileView>(
			`/api/admin/staff-profile/${staff.mod.id}`
		);
		expect(profile.followups?.rows.find((r) => r.id === id)).toMatchObject({
			state: "reviewed",
			status: "accepted",
		});
	});
});

describe("asking for a follow up", () => {
	const review = (id: string, action: "reject" | "request") =>
		call("POST", `/api/admin/activity/${id}/review`, {
			body: { action },
			key: randomUUID(),
			user: staff.root,
		});

	test("a rejected one is asked for again on the staff profile", async () => {
		const id = await submittedLog();
		expect((await review(id, "reject")).status).toBe(200);
		const profile = await getAsRoot<StaffProfileView>(
			`/api/admin/staff-profile/${staff.mod.id}`
		);
		expect(profile.followups?.rows.find((r) => r.id === id)).toMatchObject({
			state: "asked",
			status: "rejected",
		});
	});

	test("an entry without a staff member cannot be asked for", async () => {
		const log = await ServerLogModel.create({ message: "kicked a player" });
		const res = await review(String(log._id), "request");
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("NO_STAFF_MEMBER");
	});
});

describe("the count of follow ups to review", () => {
	const toReview = async () =>
		(await getAsRoot<AdminOverview>("/api/admin/overview")).pendingReview;

	test("has the ones the list shows, however old, and no map rating", async () => {
		const before = await toReview();
		await submittedLog(new Date(Date.now() - 30 * 86_400_000));
		await ServerLogModel.create({
			actorId: staff.mod.id,
			message: "x<[U:1:1]><> rated map 5",
			status: "submitted",
		});
		expect(await toReview()).toBe(before + 1);
	});
});

describe("the address of one entry (#3323)", () => {
	const listed = async (path: string, user: typeof staff.mod) => {
		const res = await call("GET", path, { user });
		expect(res.status).toBe(200);
		const data = (await res.json()) as ActivityResponse;
		const rows = data.view === "team" ? data.queue : data.actionRequired;
		return [...rows, ...data.past].map((r) => r.id);
	};

	test("the notice opens its entry, also when it is old", async () => {
		const id = await submittedLog(new Date(Date.now() - 30 * 86_400_000));
		expect((await accept(id, { user: staff.root })).status).toBe(200);
		const notice = await NotificationModel.findOne({
			"payload.logId": id,
		}).lean();
		expect(notice?.payload).toMatchObject({
			href: `/admin?activity=mine&entry=${id}`,
		});

		const path = `/api/admin/activity?view=mine&entry=${id}`;
		expect(await listed(path, staff.mod)).toContain(id);
		// Somebody else's entry stays out of their list.
		expect(await listed(path, staff.admin)).not.toContain(id);
		expect(
			await listed(`/api/admin/activity?entry=${id}`, staff.root)
		).toContain(id);
	});

	test("it opens no other view, and must be an id", async () => {
		const id = await submittedLog();
		const team = `/api/admin/activity?view=team&entry=${id}`;
		expect((await call("GET", team, { user: staff.mod })).status).toBe(403);
		expect((await call("GET", team)).status).toBe(401);
		const wrong = "/api/admin/activity?entry=nope";
		expect((await call("GET", wrong, { user: staff.mod })).status).toBe(400);
	});
});
