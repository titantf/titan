// A trade post that is reported. A guild-only one (#6340) exists for whoever
// may open it.
import { TradePostModel, WITH_GUILD_ONLY } from "@hype/db";

import { opensPost } from "../../market/guild-posts";
import type { PostLean } from "../../market/trade-post-views";
import { type Actor, isStaffRole } from "../tickets";

/** By its ObjectId: trade posts have no old number. */
export const reportedTradePost = async (id: unknown) =>
	typeof id === "string"
		? await TradePostModel.findOne({ _id: id }, null, WITH_GUILD_ONLY).lean<
				Record<string, unknown>
			>()
		: null;

export const mayReportTradePost = (
	actor: Actor,
	doc: Record<string, unknown>
): Promise<boolean> =>
	opensPost(doc as unknown as PostLean, {
		id: actor.userId,
		isStaff: isStaffRole(actor.role),
	});
