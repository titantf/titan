// Login sessions (legacy settings_sessions.php, _session_revoke.php,
// revoke_token.php, session.php device naming, settings.php "Clear Sessions").
// Backed by Better Auth's session collection; tokens are never sent to the client.
import { DeviceSessionModel, type mongoose, SessionModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	notFound,
	objectId,
	requireUser,
	unauthorized,
	validate,
} from "../../lib/http";
import { cleanText } from "../../lib/sanitize";
import { parseUserAgent } from "../../services/core/user-agent";

interface SessionRow {
	_id: mongoose.Types.ObjectId;
	createdAt: Date;
	expiresAt: Date;
	ipAddress?: string | null;
	updatedAt: Date;
	userAgent?: string | null;
}

/**
 * Make sure a DeviceSession exists for a Better Auth session (lazy, idempotent).
 * `country` is where this request comes from, so give it only for the session
 * that sends the request; "" for any other. A row made without one gets it
 * when its own device comes by.
 */
async function ensureDevice(
	session: SessionRow,
	userId: string,
	steamId: string | undefined,
	country: string
) {
	const info = parseUserAgent(session.userAgent);
	await DeviceSessionModel.updateOne(
		{ sessionId: session._id },
		{
			$setOnInsert: {
				browser: info.browser,
				country,
				createdAt: session.createdAt,
				ip: session.ipAddress ?? "",
				mobile: info.mobile,
				name: "",
				os: info.os,
				sessionId: session._id,
				steamId,
				userId,
			},
		},
		{ upsert: true }
	);
	if (country) {
		await DeviceSessionModel.updateOne(
			{ country: "", sessionId: session._id },
			{ $set: { country } }
		);
	}
}

const nameSchema = z.object({ name: z.string().max(64) });

export const sessionsRoutes = new Hono<AppEnv>()
	/** GET /api/core/sessions → active sessions (newest first) with device info. */
	.get("/", requireUser, async (c) => {
		const user = currentUser(c);
		const current = c.get("session");
		const sessions = await SessionModel.find({
			expiresAt: { $gt: new Date() },
			userId: user.id,
		})
			.select({
				createdAt: 1,
				expiresAt: 1,
				ipAddress: 1,
				updatedAt: 1,
				userAgent: 1,
			})
			.sort({ createdAt: -1 })
			.limit(100)
			.lean<SessionRow[]>();
		const country = c.req.header("cf-ipcountry") ?? "";
		const currentRow = sessions.find((s) => String(s._id) === current?.id);
		if (currentRow) {
			await ensureDevice(
				currentRow,
				user.id,
				user.steamId as string | undefined,
				country
			);
		}
		const devices = await DeviceSessionModel.find({
			sessionId: { $in: sessions.map((s) => s._id) },
		}).lean();
		const byId = new Map(devices.map((d) => [String(d.sessionId), d]));
		return c.json({
			items: sessions.map((s) => {
				const device = byId.get(String(s._id));
				const parsed = parseUserAgent(s.userAgent);
				return {
					browser: device?.browser ?? parsed.browser,
					country: device?.country ?? "",
					createdAt: s.createdAt,
					current: String(s._id) === current?.id,
					expiresAt: s.expiresAt,
					id: String(s._id),
					ip: s.ipAddress ?? device?.ip ?? "",
					lastActiveAt: s.updatedAt,
					mobile: device?.mobile ?? parsed.mobile,
					name: device?.name ?? "",
					os: device?.os ?? parsed.os,
				};
			}),
			// Legacy advice: ideally fewer than 5 sessions.
			recommendedMax: 5,
		});
	})
	/** PATCH /api/core/sessions/:id { name } — device nickname (ownership enforced; legacy IDOR fixed). */
	.patch(
		"/:id",
		requireUser,
		validate("param", z.object({ id: objectId })),
		validate("json", nameSchema),
		async (c) => {
			const user = currentUser(c);
			const { id } = c.req.valid("param");
			const session = await SessionModel.findOne({ _id: id, userId: user.id })
				.select({
					createdAt: 1,
					expiresAt: 1,
					ipAddress: 1,
					updatedAt: 1,
					userAgent: 1,
				})
				.lean<SessionRow>();
			if (!session) {
				throw notFound("Session not found");
			}
			await ensureDevice(
				session,
				user.id,
				user.steamId as string | undefined,
				id === c.get("session")?.id ? (c.req.header("cf-ipcountry") ?? "") : ""
			);
			const name = cleanText(c.req.valid("json").name, 64).replace(/\s+/g, " ");
			await DeviceSessionModel.updateOne(
				{ sessionId: session._id },
				{ $set: { name } }
			);
			return c.json({ name });
		}
	)
	/** DELETE /api/core/sessions/:id — revoke one of the caller's sessions. */
	.delete(
		"/:id",
		requireUser,
		validate("param", z.object({ id: objectId })),
		async (c) => {
			const user = currentUser(c);
			const { id } = c.req.valid("param");
			const result = await SessionModel.deleteOne({ _id: id, userId: user.id });
			if (result.deletedCount === 0) {
				throw notFound("Session not found");
			}
			await DeviceSessionModel.deleteOne({ sessionId: id });
			return c.json({ current: id === c.get("session")?.id, revoked: true });
		}
	)
	/** POST /api/core/sessions/revoke-others — "Clear Sessions": sign out every other device. */
	.post("/revoke-others", requireUser, async (c) => {
		const user = currentUser(c);
		const current = c.get("session");
		if (!current) {
			throw unauthorized();
		}
		const others = await SessionModel.find({
			_id: { $ne: current.id },
			userId: user.id,
		})
			.select({ _id: 1 })
			.lean();
		const ids = others.map((s) => s._id);
		const result = await SessionModel.deleteMany({
			_id: { $in: ids },
			userId: user.id,
		});
		await DeviceSessionModel.deleteMany({ sessionId: { $in: ids } });
		return c.json({ revoked: result.deletedCount });
	});
