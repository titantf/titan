// Player email settings (core). useSend sends; the site only needs its URL,
// an API key and a sender. Any of the three missing = sending is off: nothing
// is queued (triggers answer "disabled") and the Settings card says so.
import { ENV } from "../../env.server";

export interface EmailSendConfig {
	readonly apiKey: string;
	readonly baseUrl: string;
	readonly from: string;
	readonly replyTo: string | null;
}

const clean = (value: string | undefined | null): string | null => {
	const trimmed = (value ?? "").trim();
	return trimmed === "" ? null : trimmed;
};

const TRAILING_SLASH = /\/+$/;

/** The send settings, or null when sending is off. */
export function emailSendConfig(
	env: {
		EMAIL_FROM?: string;
		EMAIL_REPLY_TO?: string;
		USESEND_API_KEY?: string;
		USESEND_URL?: string;
	} = ENV
): EmailSendConfig | null {
	const baseUrl = clean(env.USESEND_URL);
	const apiKey = clean(env.USESEND_API_KEY);
	const from = clean(env.EMAIL_FROM);
	if (!(baseUrl && apiKey && from)) {
		return null;
	}
	return {
		apiKey,
		baseUrl: baseUrl.replace(TRAILING_SLASH, ""),
		from,
		replyTo: clean(env.EMAIL_REPLY_TO),
	};
}

export const emailSendingEnabled = (): boolean => emailSendConfig() !== null;
