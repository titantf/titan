// server-admin: `admin.log` — staff actions logged in game (legacy
// titan/event.sp `OnLogAction` → `INSERT INTO serverlogs`) and fail-open ban
// checks while the API was degraded (§7.5: every such join is reviewable).
import { ServerLogModel } from "@hype/db";
import { adminLog } from "@hype/game-contract";

import { registerEvent } from "../core/registry";

export function registerAdminLog(): void {
	registerEvent(adminLog, async (ctx, p, session) => {
		if (!ctx.steamId) {
			return ctx.reject("NO_ACTOR");
		}
		const name = p.name || ctx.profile?.name || "";
		const message =
			p.kind === "banCheckSkipped"
				? `"${name} <${ctx.steamId}><>" joined without a ban check (game API degraded)${p.message ? `: ${p.message}` : ""}`
				: p.message;
		const [doc] = await ServerLogModel.create(
			[
				{
					actorId: ctx.userId ?? undefined,
					createdAt: ctx.occurredAt,
					hostname: ctx.server.name,
					message,
					name,
					status: "optional",
					steamId: ctx.steamId,
				},
			],
			{ session }
		);
		ctx.audit({
			kind: p.kind,
			...(p.targetSteamId ? { targetSteamId: p.targetSteamId } : {}),
		});
		return { logId: doc ? String(doc._id) : null };
	});
}
