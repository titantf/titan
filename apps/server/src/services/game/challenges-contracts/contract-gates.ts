// What a player must meet to take a contract (`contracts.accept`, ./contracts.ts).
import {
	GUILD_CONTRACT_TAKES_MAX,
	GUILD_TAKES_FULL,
} from "@hype/contracts/guild-picks-rules";
import type { mongoose } from "@hype/db";

import { calculateLevel } from "../../core/level";
import { guildTakes } from "../../guilds/guild-picks";
import type { EventCtx } from "../core/registry";
import { contractsConfig, sideStartedToday } from "./config";
import type { ContractInfo } from "./contract-info";
import { acceptPlayerJob } from "./player-jobs";
import { checkRankGate } from "./ranks";

type Id = mongoose.Types.ObjectId;

/**
 * A contract the player's guild picked can be taken a few times per guild
 * week (#4303). Read inside the accept's transaction, whose write to the
 * player's slot keeps two takes at once from both passing.
 */
export async function checkGuildTakes(
	ctx: EventCtx,
	userId: Id,
	contractId: Id
): Promise<void> {
	const taken = await guildTakes(
		userId,
		[contractId],
		ctx.occurredAt,
		ctx.session
	);
	if ((taken.get(String(contractId)) ?? 0) >= GUILD_CONTRACT_TAKES_MAX) {
		ctx.reject("GUILD_LIMIT", GUILD_TAKES_FULL);
	}
}

/**
 * Class contracts need the player level and their rank's clears
 * (./ranks.ts); side contracts have a daily cap; a player job has its own
 * gates and is held for the taker (./player-jobs.ts).
 */
export async function checkAcceptGates(
	ctx: EventCtx,
	userId: Id,
	info: ContractInfo
): Promise<void> {
	await checkRankGate(ctx, userId, info);
	if (info.minLevel > 0) {
		const level = calculateLevel(Math.max(0, ctx.profile?.score ?? 0));
		if (level < info.minLevel) {
			ctx.reject(
				"LEVEL_REQUIRED",
				`You need level ${info.minLevel} for this contract.`
			);
		}
	}
	if (info.category === "side") {
		const [{ sidePerDay }, started] = await Promise.all([
			contractsConfig(ctx.session),
			sideStartedToday(userId, ctx.occurredAt, ctx.session),
		]);
		if (started >= sidePerDay) {
			ctx.reject(
				"SIDE_LIMIT",
				`You have started ${sidePerDay} side contracts today.`
			);
		}
	}
	if (info.player) {
		await acceptPlayerJob(ctx, info);
	}
}
