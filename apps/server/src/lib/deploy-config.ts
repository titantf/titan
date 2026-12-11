/**
 * Deployment guards (pure; no ENV import so they are unit-testable).
 * `assertProductionConfig` in app.ts runs them at boot.
 */

export interface DeployEnv {
	BETTER_AUTH_URL: string;
	CLIENT_IP_HEADER?: string | undefined;
	HOST?: string | undefined;
	NODE_ENV: string;
	TRUSTED_PROXY_HOPS?: number | undefined;
}

/** Problems that must stop a production boot (empty = fine). */
export function productionConfigErrors(env: DeployEnv): string[] {
	const errors: string[] = [];
	if (
		env.BETTER_AUTH_URL.startsWith("https://") &&
		env.NODE_ENV !== "production"
	) {
		errors.push(
			`NODE_ENV is "${env.NODE_ENV}" but BETTER_AUTH_URL is https: set NODE_ENV=production for deployments.`
		);
	}
	if (
		env.NODE_ENV === "production" &&
		!env.CLIENT_IP_HEADER &&
		env.TRUSTED_PROXY_HOPS === undefined
	) {
		// No silent default: the right value depends on the proxies in front
		// of the web app, and a wrong one lets clients pick their own IP for
		// every by-IP rate limit and session record.
		errors.push(
			"Set CLIENT_IP_HEADER (edge overwrites it, e.g. cf-connecting-ip) or TRUSTED_PROXY_HOPS (proxies that append to X-Forwarded-For; 0 = none) explicitly for production."
		);
	}
	return errors;
}

/**
 * Interface Bun binds. Production defaults to loopback: the API is reached
 * through the web tier's /api rewrite only. Containers set HOST=0.0.0.0 and
 * keep the port on a private network. Dev keeps all interfaces (phones and
 * game servers on the LAN talk to the dev API).
 */
export const listenHost = (env: Pick<DeployEnv, "HOST" | "NODE_ENV">) =>
	env.HOST || (env.NODE_ENV === "production" ? "127.0.0.1" : "0.0.0.0");
