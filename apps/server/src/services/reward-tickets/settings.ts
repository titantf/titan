// Reward ticket settings: tickets per approved report and accepted workshop
// item, and the Titan+ price. One row (`reward_ticket_settings`), edited by
// admins at /admin/commerce/tickets; the defaults in
// `@hype/contracts/reward-tickets` apply until staff save it.
import {
	REWARD_TICKET_DEFAULTS,
	type RewardTicketSettings,
	type RewardTicketSettingsInput,
	type RewardTicketSettingsResponse,
} from "@hype/contracts/reward-tickets";
import {
	type mongoose,
	REWARD_TICKET_SETTINGS_KEY,
	RewardTicketSettingsModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";

type ClientSession = mongoose.ClientSession;

interface SettingsRow extends Partial<RewardTicketSettings> {
	updatedAt?: Date | null;
}

const pick = (row: SettingsRow | null): RewardTicketSettings => ({
	perReport: row?.perReport ?? REWARD_TICKET_DEFAULTS.perReport,
	perWorkshop: row?.perWorkshop ?? REWARD_TICKET_DEFAULTS.perWorkshop,
	redeemCost: row?.redeemCost ?? REWARD_TICKET_DEFAULTS.redeemCost,
	redeemDays: row?.redeemDays ?? REWARD_TICKET_DEFAULTS.redeemDays,
});

async function readRow(session?: ClientSession): Promise<SettingsRow | null> {
	return await RewardTicketSettingsModel.findOne({
		key: REWARD_TICKET_SETTINGS_KEY,
	})
		.session(session ?? null)
		.lean<SettingsRow>();
}

/** Current settings (defaults when staff never saved them). */
export async function getTicketSettings(
	session?: ClientSession
): Promise<RewardTicketSettings> {
	return pick(await readRow(session));
}

/** GET /api/admin/tickets/settings */
export async function getTicketSettingsView(): Promise<RewardTicketSettingsResponse> {
	const row = await readRow();
	return { ...pick(row), updatedAt: row?.updatedAt?.toISOString() ?? null };
}

/**
 * PUT /api/admin/tickets/settings (admin+, logged with the reason). What is
 * not sent stays as it is stored now (#5052).
 */
export async function saveTicketSettings(
	actor: StaffActor,
	{ reason, ...changes }: RewardTicketSettingsInput
): Promise<RewardTicketSettingsResponse> {
	await withTransaction(async (session) => {
		const before = pick(await readRow(session));
		const next = { ...before, ...changes };
		await RewardTicketSettingsModel.updateOne(
			{ key: REWARD_TICKET_SETTINGS_KEY },
			{ $set: { ...next, updatedBy: actor.id } },
			{ session, upsert: true }
		);
		const change = (Object.keys(next) as (keyof RewardTicketSettings)[])
			.filter((k) => before[k] !== next[k])
			.map((k) => `${k} ${before[k]} -> ${next[k]}`)
			.join(", ");
		await logStaffAction(
			actor,
			`changed reward ticket settings (${change || "no change"}): ${reason.trim()}`,
			{ session }
		);
	});
	return await getTicketSettingsView();
}
