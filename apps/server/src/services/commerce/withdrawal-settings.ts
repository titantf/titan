// Withdrawal settings: what a player needs before they may withdraw metal,
// and how much per day. One row (`withdrawal_settings`), edited by admins at
// /admin/commerce/withdrawals; the defaults in
// `@hype/contracts/withdrawal-limits` apply until staff save it.
import { WITHDRAWAL_DEFAULTS } from "@hype/contracts/withdrawal-limits";
import type {
	WithdrawalSettings,
	WithdrawalSettingsInput,
	WithdrawalSettingsResponse,
} from "@hype/contracts/withdrawal-requirements";
import { WITHDRAWAL_SETTINGS_KEY, WithdrawalSettingsModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import type { ClientSession } from "./types";

/** A row saved before a setting existed has no value for it. */
type SettingsRow = {
	[K in keyof WithdrawalSettings]?: number | null | undefined;
} & { updatedAt?: Date | null };

const pick = (row: SettingsRow | null): WithdrawalSettings => ({
	dailyMax: row?.dailyMax ?? WITHDRAWAL_DEFAULTS.dailyMax,
	dailyPerLevel: row?.dailyPerLevel ?? WITHDRAWAL_DEFAULTS.dailyPerLevel,
	dailyPerReputation:
		row?.dailyPerReputation ?? WITHDRAWAL_DEFAULTS.dailyPerReputation,
	dailyRefined: row?.dailyRefined ?? WITHDRAWAL_DEFAULTS.dailyRefined,
	minAccountDays: row?.minAccountDays ?? WITHDRAWAL_DEFAULTS.minAccountDays,
	minLevel: row?.minLevel ?? WITHDRAWAL_DEFAULTS.minLevel,
	minPlayHours: row?.minPlayHours ?? WITHDRAWAL_DEFAULTS.minPlayHours,
	minReputation: row?.minReputation ?? WITHDRAWAL_DEFAULTS.minReputation,
});

async function readRow(session?: ClientSession): Promise<SettingsRow | null> {
	return await WithdrawalSettingsModel.findOne({
		key: WITHDRAWAL_SETTINGS_KEY,
	})
		.session(session ?? null)
		.lean<SettingsRow>();
}

/** Current settings (defaults when staff never saved them). */
export async function getWithdrawalSettings(
	session?: ClientSession
): Promise<WithdrawalSettings> {
	return pick(await readRow(session));
}

/** GET /api/admin/withdrawals/settings */
export async function getWithdrawalSettingsView(): Promise<WithdrawalSettingsResponse> {
	const row = await readRow();
	return { ...pick(row), updatedAt: row?.updatedAt?.toISOString() ?? null };
}

/**
 * PUT /api/admin/withdrawals/settings (admin+, logged with the reason). What
 * is not sent stays as it is stored now (#5052).
 */
export async function saveWithdrawalSettings(
	actor: StaffActor,
	{ reason, ...changes }: WithdrawalSettingsInput
): Promise<WithdrawalSettingsResponse> {
	await withTransaction(async (session) => {
		const before = pick(await readRow(session));
		const next = { ...before, ...changes };
		await WithdrawalSettingsModel.updateOne(
			{ key: WITHDRAWAL_SETTINGS_KEY },
			{ $set: { ...next, updatedBy: actor.id } },
			{ session, upsert: true }
		);
		const change = (Object.keys(next) as (keyof WithdrawalSettings)[])
			.filter((k) => before[k] !== next[k])
			.map((k) => `${k} ${before[k]} -> ${next[k]}`)
			.join(", ");
		await logStaffAction(
			actor,
			`changed withdrawal requirements (${change || "no change"}): ${reason.trim()}`,
			{ session }
		);
	});
	return await getWithdrawalSettingsView();
}
