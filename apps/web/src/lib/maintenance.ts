/**
 * Maintenance switch (legacy cutover, restores): with MAINTENANCE_MODE on,
 * every page renders /maintenance (503) and /api/* answers 503 JSON, except
 * for client IPs in MAINTENANCE_ALLOW_IPS (staff smoke-testing the import).
 * Pure so `src/proxy.ts` and its tests share it. See docs/ops/cutover.md.
 */

import {
	apiDownTitle,
	backLine,
	type DownStatus,
	detailLine,
} from "./api-down-copy";
import { containerEnv, type RuntimeEnv, readRuntimeEnv } from "./runtime-env";
import { statusPageHtml } from "./status-html";

export const MAINTENANCE_PATH = "/maintenance";
/** Seconds clients are told to wait before retrying. */
export const MAINTENANCE_RETRY_AFTER = "600";

export type MaintenanceAction = "pass" | "page" | "api";

export interface MaintenanceInput {
	/** Comma/space separated client IPs that bypass maintenance. */
	allowIps?: string | null | undefined;
	enabled: boolean | null | undefined;
	/** Client IP resolved with the trusted-proxy rule (null = unknown). */
	ip: string | null;
	pathname: string;
}

const SEPARATORS = /[\s,]+/;

const TRUE_VALUES = new Set(["true", "1", "yes", "on"]);
const MODE_KEY = ["MAINTENANCE", "MODE"].join("_");
const MODE_ALLOW_KEY = ["MAINTENANCE", "ALLOW", "IPS"].join("_");

/**
 * MAINTENANCE_MODE / MAINTENANCE_ALLOW_IPS as set on the running process,
 * read at request time (lib/runtime-env.ts). Not through `ENV` / plain
 * `process.env`: both carry the value frozen into the build, so setting
 * MAINTENANCE_MODE=true on the container did nothing and the cutover/restore
 * runbooks could not turn maintenance on.
 */
export function maintenanceConfig(
	env: RuntimeEnv = process.env,
	original: RuntimeEnv | undefined = env === process.env
		? containerEnv()
		: undefined
): {
	allowIps: string;
	enabled: boolean;
} {
	return {
		allowIps: readRuntimeEnv(MODE_ALLOW_KEY, env, original),
		enabled: TRUE_VALUES.has(
			readRuntimeEnv(MODE_KEY, env, original).toLowerCase()
		),
	};
}

export const parseAllowList = (value: string | null | undefined): Set<string> =>
	new Set((value ?? "").split(SEPARATORS).filter(Boolean));

export function maintenanceAction(input: MaintenanceInput): MaintenanceAction {
	if (!input.enabled) {
		return "pass";
	}
	if (input.ip && parseAllowList(input.allowIps).has(input.ip)) {
		return "pass";
	}
	if (input.pathname === "/api" || input.pathname.startsWith("/api/")) {
		return "api";
	}
	if (input.pathname === MAINTENANCE_PATH) {
		return "pass";
	}
	return "page";
}

/** The switch's headline when no planned stop is set (status file, MAINTENANCE_ETA). */
export const MAINTENANCE_TITLE = "titan.tf is closed for maintenance.";

/** What the maintenance switch's page says (the proxy's 503 and /maintenance). */
export interface MaintenanceCopy {
	/** "Back about 16:30 SGT." or "Back soon." (never an invented time). */
	back: string;
	/** What an import is, when the runbook's "importing data" is set; else null. */
	detail: string | null;
	title: string;
}

/**
 * The switch's copy for the planned-stop status (lib/maintenance-status.ts):
 * with the status file (or MAINTENANCE_ETA) set, the import is named, like
 * the API-down page: "titan.tf is importing data." and what that means;
 * with nothing set, "titan.tf is closed for maintenance.".
 */
export function maintenanceCopy(
	status: DownStatus,
	now: number = Date.now()
): MaintenanceCopy {
	return {
		back: backLine(status.until, now),
		detail: detailLine(status),
		title: status.what ? apiDownTitle(status) : MAINTENANCE_TITLE,
	};
}

/**
 * The page every route answers with during maintenance (503), from the
 * proxy (lib/status-html.ts says why it is not the prerendered page), built
 * per request so a status file written during the cutover shows within the
 * reader's 30 s cache. /maintenance is the shell-styled version.
 */
export function maintenancePageHtml(
	status: DownStatus,
	{ nonce, now }: { nonce?: string; now?: number } = {}
): string {
	const copy = maintenanceCopy(status, now);
	return statusPageHtml({
		description: copy.back,
		detail: copy.detail,
		nonce,
		title: copy.title,
	});
}

const ETA_KEY = ["MAINTENANCE", "ETA"].join("_");

/**
 * MAINTENANCE_ETA (ISO time, e.g. `2026-12-09T14:30:00+08:00`) as set on the
 * running process: the fallback for the status file's `until`
 * (lib/maintenance-status.ts). Empty when unset.
 */
export function maintenanceEta(
	env: RuntimeEnv = process.env,
	original: RuntimeEnv | undefined = env === process.env
		? containerEnv()
		: undefined
): string {
	return readRuntimeEnv(ETA_KEY, env, original);
}

/** Body of the 503 API answer (standard error shape). */
export const MAINTENANCE_API_BODY = {
	error: {
		code: "MAINTENANCE",
		message: "titan.tf is down for maintenance. Please try again shortly.",
	},
};
