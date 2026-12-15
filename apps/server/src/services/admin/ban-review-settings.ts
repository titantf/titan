// Ban review settings: the share of staff a side of a vote needs, the fewest
// votes it needs, and from how many days a website ban goes to a vote. One
// row (`ban_review_settings`), edited by root at /admin/ban-reviews; the
// defaults in `@hype/contracts/ban-reviews` apply until root saves it. A
// change applies to cases opened after it, never to running votes.
import {
	BAN_REVIEW_DEFAULTS,
	type BanReviewSettings,
	type BanReviewSettingsInput,
	type BanReviewSettingsResponse,
} from "@hype/contracts/ban-reviews";
import {
	BAN_REVIEW_SETTINGS_KEY,
	BanReviewSettingsModel,
	type mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "./logs";

type ClientSession = mongoose.ClientSession;

interface SettingsRow extends Partial<BanReviewSettings> {
	updatedAt?: Date | null;
}

const pick = (row: Partial<BanReviewSettings> | null): BanReviewSettings => ({
	minimum: row?.minimum ?? BAN_REVIEW_DEFAULTS.minimum,
	percent: row?.percent ?? BAN_REVIEW_DEFAULTS.percent,
	reviewMinDays: row?.reviewMinDays ?? BAN_REVIEW_DEFAULTS.reviewMinDays,
});

async function readRow(session?: ClientSession): Promise<SettingsRow | null> {
	return await BanReviewSettingsModel.findOne({ key: BAN_REVIEW_SETTINGS_KEY })
		.session(session ?? null)
		.lean<SettingsRow>();
}

/** Current settings (defaults when root never saved them). */
export async function getBanReviewSettings(
	session?: ClientSession
): Promise<BanReviewSettings> {
	return pick(await readRow(session));
}

/** GET /api/admin/ban-reviews/settings */
export async function getBanReviewSettingsView(): Promise<BanReviewSettingsResponse> {
	const row = await readRow();
	return { ...pick(row), updatedAt: row?.updatedAt?.toISOString() ?? null };
}

/** PUT /api/admin/ban-reviews/settings (root, logged with the reason). */
export async function saveBanReviewSettings(
	actor: StaffActor,
	input: BanReviewSettingsInput
): Promise<BanReviewSettingsResponse> {
	const next = pick(input);
	await withTransaction(async (session) => {
		const before = pick(await readRow(session));
		await BanReviewSettingsModel.updateOne(
			{ key: BAN_REVIEW_SETTINGS_KEY },
			{ $set: { ...next, updatedBy: actor.id } },
			{ session, upsert: true }
		);
		const change = (Object.keys(next) as (keyof BanReviewSettings)[])
			.filter((k) => before[k] !== next[k])
			.map((k) => `${k} ${before[k]} -> ${next[k]}`)
			.join(", ");
		await logStaffAction(
			actor,
			`changed ban review settings (${change || "no change"}): ${input.reason.trim()}`,
			{ session }
		);
	});
	return await getBanReviewSettingsView();
}
