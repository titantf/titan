// server-admin: mutes and gags that hold on every titan server, the event
// `admin.comms` and the `comms` section (titan-admin/comms.sp). The marks
// themselves live in ../../chat/network-gags.ts, which cross-server chat reads
// too.
import { adminComms, type CommsSection } from "@hype/game-contract";
import type { z } from "zod";

import { networkGagEnds, setNetworkGag } from "../../chat/network-gags";
import { registerEvent } from "../core/registry";
import type { GameServerCtx } from "../core/types";
import { toUnix } from "./util";

/** Official servers only, like `shadowBan`: any other server is told "none". */
export async function loadComms(
	steamId: string,
	now: Date,
	server: Pick<GameServerCtx, "trust">
): Promise<z.infer<typeof CommsSection>> {
	if (server.trust !== "official") {
		return { gagUntil: null, muteUntil: null };
	}
	const ends = await networkGagEnds(steamId, now);
	return { gagUntil: toUnix(ends.gag), muteUntil: toUnix(ends.mute) };
}

export function registerCommsEvents(): void {
	registerEvent(adminComms, async (ctx, p) => {
		const end = new Date(ctx.occurredAt.getTime() + p.minutes * 60_000);
		// Lifted, or it waited in a server's queue until it was over.
		const until = p.minutes > 0 && end > new Date() ? end : null;
		const isNewest = await setNetworkGag(
			p.targetSteamId,
			p.kind,
			until,
			ctx.occurredAt
		);
		ctx.touch(p.targetSteamId, "comms");
		ctx.audit({ targetSteamId: p.targetSteamId });
		// A newer change from another server stays, and is what counts here too.
		const ends = isNewest ? null : await networkGagEnds(p.targetSteamId);
		return { until: toUnix(ends ? ends[p.kind] : until) };
	});
}
