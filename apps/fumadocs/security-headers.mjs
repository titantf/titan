// Static security headers for every docs response (next.config.mjs).
// Mirrors apps/web (src/lib/csp.ts SECURITY_HEADERS + HSTS). The docs have no
// user content and embed nothing, so framing is refused outright.

/** @typedef {{ key: string, value: string }} Header */

/** @type {Header[]} */
export const SECURITY_HEADERS = [
	{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
	{ key: "X-Frame-Options", value: "DENY" },
	{ key: "X-Content-Type-Options", value: "nosniff" },
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
	{
		key: "Permissions-Policy",
		value: "camera=(), microphone=(), geolocation=(), payment=()",
	},
	{ key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

/** HSTS: production only (dev runs on plain http://localhost). */
export const HSTS_HEADER = {
	key: "Strict-Transport-Security",
	value: "max-age=63072000; includeSubDomains; preload",
};

/**
 * @param {{ production: boolean }} options
 * @returns {{ source: string, headers: Header[] }[]}
 */
export function securityHeaderRules({ production }) {
	return [
		{
			headers: production
				? [...SECURITY_HEADERS, HSTS_HEADER]
				: SECURITY_HEADERS,
			source: "/:path*",
		},
	];
}
