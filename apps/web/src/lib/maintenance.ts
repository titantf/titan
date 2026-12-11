/**
 * Maintenance switch (legacy cutover, restores): with MAINTENANCE_MODE on,
 * every page renders /maintenance (503) and /api/* answers 503 JSON, except
 * for client IPs in MAINTENANCE_ALLOW_IPS (staff smoke-testing the import).
 * Pure so `src/proxy.ts` and its tests share it. See docs/ops/cutover.md.
 */

import type { RuntimeEnv } from "./runtime-env";
import { containerEnv, readRuntimeEnv } from "./runtime-env";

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

const SEPARATORS = /[\s,]+/u;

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

/**
 * The page every route answers with during maintenance (503). Self-contained
 * HTML from the proxy: Next serves a rewrite to the prerendered /maintenance
 * page with 200 whatever status the rewrite asks for, which caches/monitors
 * would take for a healthy page. /maintenance itself stays as the
 * shell-styled version of the same message.
 */
export const MAINTENANCE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Under Maintenance</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#0a0a0a;--muted:#737373}
@media (prefers-color-scheme:dark){:root{--bg:#000;--fg:#fafafa;--muted:#a3a3a3}}
body{margin:0;min-height:100svh;display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--fg);font-family:ui-sans-serif,system-ui,sans-serif;text-align:center;padding:16px;box-sizing:border-box}
h1{font-size:1.25rem;font-weight:600;letter-spacing:-0.01em;margin:0 0 8px}
p{margin:0 auto;max-width:28rem;color:var(--muted);font-size:.875rem;line-height:1.5}
</style>
</head>
<body>
<main>
<h1>Under Maintenance</h1>
<p>We are currently performing scheduled maintenance. We will be back shortly. Follow our Steam group for updates.</p>
</main>
</body>
</html>
`;

/** Body of the 503 API answer (standard error shape). */
export const MAINTENANCE_API_BODY = {
	error: {
		code: "MAINTENANCE",
		message: "titan.tf is down for maintenance. Please try again shortly.",
	},
};
