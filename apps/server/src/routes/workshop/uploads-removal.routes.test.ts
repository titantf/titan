// HTTP tests of how an Item Designer sound goes away: the sweep of uploads
// nobody attached (and of removals a crash interrupted), and staff removal
// with its reason and audit row.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	uploadKey,
	uploadStorage,
} from "../../services/workshop/upload-storage";
import { sweepUploads } from "../../services/workshop/uploads";
import { clearTestDatabase } from "../../testing/db";
import {
	call,
	db,
	listen,
	makeUser,
	submitSound,
	tone,
	upload,
} from "../../testing/workshop-designer";

const { mongoose, ServerLogModel, WorkshopUploadModel } = db;

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("sweep and staff removal", () => {
	test("uploads nobody attached within 24 hours are deleted", async () => {
		const user = await makeUser();
		const stale = await upload(user, tone(1, 910));
		const recent = await upload(user, tone(1, 930));
		const { uploadId: attached } = await submitSound(
			user,
			"battle-call",
			1,
			950
		);
		const yesterday = new Date(Date.now() - 25 * 3_600_000);
		await WorkshopUploadModel.updateMany(
			{ _id: { $in: [stale.body.id, attached] } },
			{ $set: { createdAt: yesterday } }
		);
		const result = await sweepUploads();
		expect(result.deleted).toBeGreaterThanOrEqual(1);
		expect(await WorkshopUploadModel.findById(stale.body.id).lean()).toBeNull();
		expect(await uploadStorage().get(uploadKey(stale.body.id))).toBeNull();
		// A recent upload and an attached one stay, however old.
		expect(
			await WorkshopUploadModel.findById(recent.body.id).lean()
		).toBeTruthy();
		expect(await uploadStorage().get(uploadKey(attached))).toBeTruthy();
		// Running it again finds nothing to do.
		expect((await sweepUploads()).deleted).toBe(0);
	});

	test("the sweep finishes a removal a crash interrupted", async () => {
		const user = await makeUser();
		const up = await upload(user, tone(1, 970));
		await WorkshopUploadModel.updateOne(
			{ _id: up.body.id },
			{ $set: { deletedAt: new Date(Date.now() - 5 * 60_000) } }
		);
		// Claimed for removal: no longer served, even to its uploader.
		expect((await listen(user, up.body.id)).status).toBe(404);
		expect((await sweepUploads()).finished).toBeGreaterThanOrEqual(1);
		expect(await WorkshopUploadModel.findById(up.body.id).lean()).toBeNull();
		expect(await uploadStorage().get(uploadKey(up.body.id))).toBeNull();
	});

	test("staff remove a sound with a reason: logged, the submission stays", async () => {
		const author = await makeUser();
		const mod = await makeUser("mod");
		const { submissionId, uploadId } = await submitSound(author);

		const byPlayer = await call("DELETE", `/uploads/${uploadId}`, author, {
			reason: "mine",
		});
		expect(byPlayer.status).toBe(403);
		const noReason = await call("DELETE", `/uploads/${uploadId}`, mod, {});
		expect(noReason.status).toBe(400);

		const reason = "copyrighted song";
		const removed = await call("DELETE", `/uploads/${uploadId}`, mod, {
			reason,
		});
		expect(removed.status).toBe(200);
		expect(removed.body).toEqual({ removed: true });

		// The audio is gone for everyone, the bytes are deleted.
		expect((await listen(author, uploadId)).status).toBe(404);
		expect((await listen(mod, uploadId)).status).toBe(404);
		expect(await uploadStorage().get(uploadKey(uploadId))).toBeNull();
		// The record stays for the audit, the submission stays as it was.
		const record = await WorkshopUploadModel.findById(uploadId).lean();
		expect(record).toMatchObject({ removedReason: reason, storedAt: null });
		expect(String(record?.removedById)).toBe(mod.id);
		const detail = await call<{
			design: { audio: Record<string, unknown> };
			submission: { result: string };
		}>("GET", `/submissions/${submissionId}?view=0`, author);
		expect(detail.body.submission.result).toBe("pending");
		expect(detail.body.design.audio).toMatchObject({
			canListen: false,
			removed: true,
		});
		const logs = await ServerLogModel.find({ actorId: mod.id }).lean();
		expect(logs).toHaveLength(1);
		expect(logs[0]?.message).toContain("removed the sound of workshop");
		expect(logs[0]?.message).toContain(uploadId);
		expect(logs[0]?.message).toContain(reason);

		const again = await call("DELETE", `/uploads/${uploadId}`, mod, { reason });
		expect([again.status, again.code]).toEqual([409, "SOUND_ALREADY_REMOVED"]);
		expect(await ServerLogModel.countDocuments({ actorId: mod.id })).toBe(1);
	});
});
