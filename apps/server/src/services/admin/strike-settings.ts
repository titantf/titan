// Strike settings (#221): how many active strikes make a permanent ban, and
// whether that ban is made by itself. One row (`strike_settings`), edited by
// root at /admin/ban-reviews; the defaults in `@hype/contracts/strikes` apply
// until root saves it. A change applies to strikes given after it: it never
// bans or unbans anyone by itself.
import {
	STRIKE_DEFAULTS,
	type StrikeSettings,
	type StrikeSettingsInput,
	type StrikeSettingsResponse,
} from "@hype/contracts/strikes";
import {
	type mongoose,
	STRIKE_SETTINGS_KEY,
	StrikeSettingsModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "./logs";

type ClientSession = mongoose.ClientSession;

interface SettingsRow extends Partial<StrikeSettings> {
	updatedAt?: Date | null;
}

const pick = (row: Partial<StrikeSettings> | null): StrikeSettings => ({
	autoBan: row?.autoBan ?? STRIKE_DEFAULTS.autoBan,
	limit: row?.limit ?? STRIKE_DEFAULTS.limit,
});

async function readRow(session?: ClientSession): Promise<SettingsRow | null> {
	return await StrikeSettingsModel.findOne({ key: STRIKE_SETTINGS_KEY })
		.session(session ?? null)
		.lean<SettingsRow>();
}

/** Current settings (defaults when root never saved them). */
export async function getStrikeSettings(
	session?: ClientSession
): Promise<StrikeSettings> {
	return pick(await readRow(session));
}

/** GET /api/admin/strikes/settings */
export async function getStrikeSettingsView(): Promise<StrikeSettingsResponse> {
	const row = await readRow();
	return { ...pick(row), updatedAt: row?.updatedAt?.toISOString() ?? null };
}

/** PUT /api/admin/strikes/settings (root, logged with the reason). */
export async function saveStrikeSettings(
	actor: StaffActor,
	input: StrikeSettingsInput
): Promise<StrikeSettingsResponse> {
	const next = pick(input);
	await withTransaction(async (session) => {
		const before = pick(await readRow(session));
		await StrikeSettingsModel.updateOne(
			{ key: STRIKE_SETTINGS_KEY },
			{ $set: { ...next, updatedBy: actor.id } },
			{ session, upsert: true }
		);
		const change = (Object.keys(next) as (keyof StrikeSettings)[])
			.filter((k) => before[k] !== next[k])
			.map((k) => `${k} ${before[k]} -> ${next[k]}`)
			.join(", ");
		await logStaffAction(
			actor,
			`changed strike settings (${change || "no change"}): ${input.reason.trim()}`,
			{ session }
		);
	});
	return await getStrikeSettingsView();
}
