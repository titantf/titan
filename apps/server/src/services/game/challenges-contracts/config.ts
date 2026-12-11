// Staff tunables of contracts (`ContractsConfig`, one document): the side
// contract daily cap. Read by `contracts.accept`, the hub and the admin page;
// written only by `updateContractsConfig` (admin, audited).

import { DAY } from "@hype/contracts/contract-time";
import type { ContractsSettings } from "@hype/contracts/contracts-hub";
import type { mongoose } from "@hype/db";
import {
	CONTRACTS_CONFIG_KEY,
	ContractRunModel,
	ContractsConfigModel,
} from "@hype/db";
import { DEFAULT_SIDE_CONTRACTS_PER_DAY } from "@hype/game-contract";
import type { StaffActor } from "../../admin/logs";
import { logStaffAction } from "../../admin/logs";
import { opt } from "./contract-info";

type Session = mongoose.ClientSession;

export type { ContractsSettings } from "@hype/contracts/contracts-hub";

export async function contractsConfig(
	session?: Session
): Promise<ContractsSettings> {
	const doc = await ContractsConfigModel.findOne(
		{ key: CONTRACTS_CONFIG_KEY },
		{ sidePerDay: 1 },
		opt(session)
	).lean<{ sidePerDay?: number }>();
	return { sidePerDay: doc?.sidePerDay ?? DEFAULT_SIDE_CONTRACTS_PER_DAY };
}

export async function updateContractsConfig(
	patch: ContractsSettings,
	actor: StaffActor,
	reason: string
): Promise<ContractsSettings> {
	const before = await contractsConfig();
	await ContractsConfigModel.updateOne(
		{ key: CONTRACTS_CONFIG_KEY },
		{ $set: { sidePerDay: patch.sidePerDay } },
		{ upsert: true }
	);
	await logStaffAction(
		actor,
		`changed the side contracts per day: ${before.sidePerDay} to ${patch.sidePerDay} (${reason})`
	);
	return await contractsConfig();
}

/** Start of the UTC day of `at` (the side contract cap resets then). */
export const utcDayStart = (at: Date): Date =>
	new Date(Math.floor(at.getTime() / DAY) * DAY);

/** Side contracts the player started since the start of the UTC day. */
export async function sideStartedToday(
	userId: mongoose.Types.ObjectId,
	at: Date,
	session?: Session
): Promise<number> {
	return await ContractRunModel.countDocuments(
		{
			acceptedAt: { $gte: utcDayStart(at), $lte: at },
			category: "side",
			userId,
		},
		opt(session)
	);
}
