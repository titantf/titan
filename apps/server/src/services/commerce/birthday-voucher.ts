// The staff setting of the yearly birthday gift from titan.tf (#222): a shop
// voucher. The default of `@hype/contracts/birthday-voucher-limits` applies
// until root saves it. Who gets it and when: ../birthday-gifts/titan-gift.ts.
import type {
	BirthdayVoucherInput,
	BirthdayVoucherSettings,
} from "@hype/contracts/birthday-voucher";
import {
	BIRTHDAY_VOUCHER_DEFAULT,
	type BirthdayVoucherRule,
} from "@hype/contracts/birthday-voucher-limits";
import {
	BIRTHDAY_VOUCHER_SETTINGS_KEY,
	BirthdayVoucherSettingsModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import type { ClientSession } from "./types";

type SettingsRow = BirthdayVoucherRule & { updatedAt?: Date | null };

const readRow = (session: ClientSession | null) =>
	BirthdayVoucherSettingsModel.findOne({ key: BIRTHDAY_VOUCHER_SETTINGS_KEY })
		.session(session)
		.lean<SettingsRow>();

const ruleOf = (row: SettingsRow | null): BirthdayVoucherRule => {
	const { enabled, kind, validDays, value } = row ?? BIRTHDAY_VOUCHER_DEFAULT;
	return { enabled, kind, validDays, value };
};

/** "10% off" or "$1.00 off". */
export const birthdayVoucherOff = ({
	kind,
	value,
}: Pick<BirthdayVoucherRule, "kind" | "value">): string =>
	kind === "percent" ? `${value}% off` : `$${(value / 100).toFixed(2)} off`;

/** What differs, for the staff log: "$1.00 off -> 20% off". */
function changeText(
	before: BirthdayVoucherRule,
	next: BirthdayVoucherRule
): string {
	const off = birthdayVoucherOff(before) !== birthdayVoucherOff(next);
	const days = before.validDays !== next.validDays;
	const inWords = (rule: BirthdayVoucherRule) =>
		[
			off ? birthdayVoucherOff(rule) : "",
			days ? `for ${rule.validDays} days` : "",
		]
			.filter(Boolean)
			.join(" ");
	const switched = `switched ${next.enabled ? "on" : "off"}`;
	return (
		[
			before.enabled === next.enabled ? "" : switched,
			off || days ? `${inWords(before)} -> ${inWords(next)}` : "",
		]
			.filter(Boolean)
			.join(", ") || "no change"
	);
}

/** GET /api/commerce/admin/vouchers/birthday */
export async function getBirthdayVoucher(): Promise<BirthdayVoucherSettings> {
	const row = await readRow(null);
	return { ...ruleOf(row), updatedAt: row?.updatedAt?.toISOString() ?? null };
}

/**
 * PUT /api/commerce/admin/vouchers/birthday (root, logged with the reason).
 * What is not sent stays as it is stored now (#5052), and so do vouchers
 * already given.
 */
export async function saveBirthdayVoucher(
	{ reason, ...changes }: BirthdayVoucherInput,
	actor: StaffActor
): Promise<BirthdayVoucherSettings> {
	await withTransaction(async (session) => {
		const before = ruleOf(await readRow(session));
		const next = { ...before, ...changes };
		await BirthdayVoucherSettingsModel.updateOne(
			{ key: BIRTHDAY_VOUCHER_SETTINGS_KEY },
			{ $set: { ...next, updatedBy: actor.id } },
			{ session, upsert: true }
		);
		await logStaffAction(
			actor,
			`changed the birthday gift from titan.tf (${changeText(before, next)}): ${reason}`,
			{ session }
		);
	});
	return await getBirthdayVoucher();
}
