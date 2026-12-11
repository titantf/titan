// Staff alerts for new tickets / replies (legacy: hardcoded Discord webhook URLs).
// Configure with SUPPORT_DISCORD_WEBHOOK_URL (unset → alerts are skipped).

import { ENV } from "../../env.server";
import { toPlainText } from "../../lib/sanitize";
import { postJsonWebhook } from "../../lib/webhook";
import { SITE_URL } from "./constants";

export const DISCORD_COLORS = {
	closed: 0xaa_2f_48,
	created: 0xff_9d_00,
	reply: 0x2f_a8_43,
} as const;

export interface StaffAlert {
	color: number;
	/** Plain text / markdown; stripped and cut to 250 chars like the legacy embeds. */
	description?: string;
	/** Ticket number the alert links to (admin ticket view). */
	ticketNumber?: number;
	title: string;
}

/** "first 250 chars, stripped, with ..." (legacy mb_strimwidth(stripTags(x), 0, 250, "...")). */
export function embedExcerpt(text: string, max = 250): string {
	const plain = toPlainText(text);
	return plain.length > max ? `${plain.slice(0, max - 3)}...` : plain;
}

/** Fire-and-forget; never throws (call after the DB transaction committed). */
export function alertStaff(alert: StaffAlert): void {
	const url = ENV.SUPPORT_DISCORD_WEBHOOK_URL;
	if (!url || ENV.NODE_ENV === "test") {
		return;
	}
	const embed = {
		color: alert.color,
		description: alert.description ? embedExcerpt(alert.description) : "",
		title: alert.title.slice(0, 256),
		url:
			alert.ticketNumber === undefined
				? undefined
				: `${SITE_URL}/admin/support/tickets/${alert.ticketNumber}`,
	};
	postJsonWebhook(
		"support.discord",
		url,
		{ allowed_mentions: { parse: [] }, embeds: [embed] },
		{ timeoutMs: 5000 }
	);
}
