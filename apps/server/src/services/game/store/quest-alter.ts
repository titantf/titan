// Quest Alter (legacy consumable/questalter.sp, row 96): resets the player's
// quest replace cooldown. The quest state belongs to quests-law, which exports
// `alterQuest(ctx, userId)` from its domain index (ARCHITECTURE.md §13, §15.2).
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { alterQuest as alterQuestState } from "../quests-law";

/** Reset the quest replace cooldown through quests-law (inside the event transaction). */
export async function alterQuest(
	ctx: EventCtx,
	userId: ObjectId
): Promise<void> {
	await alterQuestState(ctx, userId);
	if (ctx.steamId) {
		ctx.touch(ctx.steamId, "quests");
	}
}
