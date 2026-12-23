/**
 * Content-Security-Policy for pages (set per request by `src/proxy.ts` with a
 * fresh nonce; Next.js reads the nonce from the request header and applies
 * it to its own scripts). Server-rendered user HTML is sanitized on the API,
 * this is defence in depth.
 */

/** Hosts allowed in user-content iframes (mirror of the API sanitizers). */
export const EMBED_FRAME_HOSTS = [
	"https://www.youtube-nocookie.com",
	"https://player.vimeo.com",
	"https://www.dailymotion.com",
	"https://player.twitch.tv",
	"https://clips.twitch.tv",
];

/**
 * Where the server browser may time a player's ping (lib/ping): ping points
 * live on titan.tf subdomains, one per game server machine. Keep in step with
 * `PING_HOST_SUFFIX` in @hype/contracts/servers (lib/ping/grade.test.ts
 * checks it). A literal here, so the proxy does not bundle the contracts.
 * The region ping points (lib/ping/regions.ts, #942) follow, exact origins
 * only.
 */
export const PING_CONNECT_SOURCES = [
	"https://*.titan.tf",
	"https://titanpingeu.z1.web.core.windows.net",
	"https://titanpinghk.z7.web.core.windows.net",
	"https://titanpingus.z13.web.core.windows.net",
];

/**
 * `ownScripts: false` is for a page that is complete as the server sends it
 * (the game's join page, #1262): only inline scripts with the nonce run, and
 * the browser does not even download the site's script files.
 */
export function buildCsp(
	nonce: string,
	{ dev = false, ownScripts = true } = {}
): string {
	const directives: Record<string, string[]> = {
		"base-uri": ["'self'"],
		"connect-src": [
			"'self'",
			// The TF2 stage's GLB loader reads the textures packed inside each
			// model through object URLs it made itself; without blob: every
			// merc draws untextured white (csp.test.ts keeps it here).
			"blob:",
			...PING_CONNECT_SOURCES,
			// Self-hosted Plausible analytics (script and event endpoint).
			"https://data.amajor.ai",
			...(dev ? ["ws:", "wss:"] : []),
		],
		"default-src": ["'self'"],
		// Steam OpenID / Discord / Polar flows are top-level navigations started
		// from same-origin /api/auth endpoints.
		"form-action": ["'self'", "https://steamcommunity.com"],
		"font-src": ["'self'", "data:"],
		"frame-ancestors": ["'none'"],
		"frame-src": EMBED_FRAME_HOSTS,
		"img-src": ["'self'", "data:", "blob:", "https:"],
		"media-src": ["'self'", "https:"],
		"object-src": ["'none'"],
		"script-src": ownScripts
			? [
					"'self'",
					`'nonce-${nonce}'`,
					"'strict-dynamic'",
					// WebAssembly only, not eval(): three's meshopt decoder, which every 3D
					// stage needs to read the converted models (the Climb, Easy SFM, the
					// loadout builder). Without it no merc loads (csp.test.ts keeps it here).
					"'wasm-unsafe-eval'",
					"https://data.amajor.ai",
					...(dev ? ["'unsafe-eval'"] : []),
				]
			: [`'nonce-${nonce}'`],
		// Inline style attributes (Radix/Base UI positioning, charts) need this.
		"style-src": ["'self'", "'unsafe-inline'"],
		"worker-src": ["'self'", "blob:"],
	};
	const policy = Object.entries(directives).map(
		([name, values]) => `${name} ${values.join(" ")}`
	);
	if (!dev) {
		policy.push("upgrade-insecure-requests");
	}
	return policy.join("; ");
}

/** Static headers for every response (next.config `headers()`). */
export const SECURITY_HEADERS = [
	{ key: "X-Content-Type-Options", value: "nosniff" },
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
	{ key: "X-Frame-Options", value: "DENY" },
	{
		key: "Permissions-Policy",
		value: "camera=(), microphone=(), geolocation=(), payment=()",
	},
	{ key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
];

/** HSTS — only sent in production over https. */
export const HSTS_HEADER = {
	key: "Strict-Transport-Security",
	value: "max-age=63072000; includeSubDomains; preload",
};
