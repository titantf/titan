// Staff email settings (Admin → People → Staff email). Cloudflare Email
// Routing forwards handle@STAFF_EMAIL_DOMAIN to each admin's own inbox; the
// token (CLOUDFLARE_EMAIL_ROUTING_TOKEN_FILE in production) only edits Email
// Routing addresses and rules and never leaves this process. Without the
// token, account id or zone id the page says which one is missing and every
// change answers 503 EMAIL_ROUTING_NOT_CONFIGURED.
import { ENV } from "../../../env.server";
import { HttpError } from "../../../lib/errors";

export const CLOUDFLARE_API_URL = "https://api.cloudflare.com/client/v4";
export const DEFAULT_STAFF_EMAIL_DOMAIN = "titan.tf";

const CLOUDFLARE_ID = /^[a-f0-9]{32}$/u;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface EmailRoutingConfig {
	accountId: string | null;
	baseUrl: string;
	domain: string;
	fetch: FetchLike;
	token: string | null;
	zoneId: string | null;
}

/** A configured feature: every setting present. */
export interface EmailRoutingContext extends EmailRoutingConfig {
	accountId: string;
	token: string;
	zoneId: string;
}

let override: Partial<EmailRoutingConfig> | undefined;

/**
 * Tests point the feature at a fake Cloudflare (`fetch`) and settings of
 * their own; `undefined` restores the environment. Refused in production.
 */
export function setEmailRoutingConfigForTests(
	config: Partial<EmailRoutingConfig> | undefined
) {
	if (ENV.NODE_ENV === "production") {
		throw new Error("setEmailRoutingConfigForTests: test-only");
	}
	override = config;
}

const clean = (value: string | undefined | null) => value?.trim() || null;

/** The settings of this process (environment, or a test's override). */
export function emailRoutingConfig(): EmailRoutingConfig {
	const fromEnv: EmailRoutingConfig = {
		accountId: clean(ENV.CLOUDFLARE_ACCOUNT_ID),
		baseUrl: CLOUDFLARE_API_URL,
		domain: (
			clean(ENV.STAFF_EMAIL_DOMAIN) ?? DEFAULT_STAFF_EMAIL_DOMAIN
		).toLowerCase(),
		fetch: (input, init) => fetch(input, init),
		token: clean(ENV.CLOUDFLARE_EMAIL_ROUTING_TOKEN),
		zoneId: clean(ENV.CLOUDFLARE_ZONE_ID),
	};
	return override ? { ...fromEnv, ...override } : fromEnv;
}

/** Why the feature is off (for owners: which setting); null when configured. */
export function notConfiguredReason(config: EmailRoutingConfig): string | null {
	const missing: string[] = [];
	if (!config.token) {
		missing.push("CLOUDFLARE_EMAIL_ROUTING_TOKEN");
	}
	if (!config.accountId) {
		missing.push("CLOUDFLARE_ACCOUNT_ID");
	}
	if (!config.zoneId) {
		missing.push("CLOUDFLARE_ZONE_ID");
	}
	if (missing.length > 0) {
		return `${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set on the website's server`;
	}
	const bad = [
		["CLOUDFLARE_ACCOUNT_ID", config.accountId],
		["CLOUDFLARE_ZONE_ID", config.zoneId],
	].find(([, value]) => !CLOUDFLARE_ID.test(value ?? ""));
	if (bad) {
		return `${bad[0]} is not a Cloudflare id (32 hex characters)`;
	}
	return null;
}

/** The configured feature, or 503 EMAIL_ROUTING_NOT_CONFIGURED with the reason. */
export function emailRoutingContext(): EmailRoutingContext {
	const config = emailRoutingConfig();
	const reason = notConfiguredReason(config);
	if (reason || !config.token || !config.accountId || !config.zoneId) {
		throw new HttpError(
			503,
			"EMAIL_ROUTING_NOT_CONFIGURED",
			`Staff email is not set up: ${reason}`
		);
	}
	return {
		...config,
		accountId: config.accountId,
		token: config.token,
		zoneId: config.zoneId,
	};
}
