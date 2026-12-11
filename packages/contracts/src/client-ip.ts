/**
 * Client IP resolution shared by the API server and the web SSR fetcher.
 *
 * The leftmost `X-Forwarded-For` entry is whatever the client sent, so it is
 * never trusted. Instead:
 * 1. `CLIENT_IP_HEADER` (e.g. `cf-connecting-ip`, `x-real-ip`) — a single-value
 *    header that the edge proxy *overwrites*. Preferred when available.
 * 2. Otherwise `TRUSTED_PROXY_HOPS` = how many proxies in front of the app
 *    *append* to `X-Forwarded-For` (nginx `proxy_add_x_forwarded_for`, a load
 *    balancer …). The client IP is the N-th entry from the right. The Next.js
 *    `/api` rewrite does not append, so it does not count as a hop.
 *    `0` ignores `X-Forwarded-For` and uses the socket address.
 *
 * The Hono port must only be reachable from the web/proxy tier.
 */

export interface ClientIpOptions {
	/** Single-value header set (overwritten) by the edge; wins when present. */
	header?: string | null | undefined;
	/** Proxies that append to X-Forwarded-For. Default 1. */
	hops?: number | null | undefined;
}

interface HeaderSource {
	get: (name: string) => string | null | undefined;
}

const MAX_IP_LENGTH = 64;
const IP_CHARS = /^[0-9a-fA-F:.]+$/u;

const clean = (value: string | null | undefined): string | null => {
	const ip = value?.trim();
	if (!ip || ip.length > MAX_IP_LENGTH || !IP_CHARS.test(ip)) {
		return null;
	}
	return ip;
};

/** Resolve the client IP from request headers (+ the socket address fallback). */
export function resolveClientIp(
	headers: HeaderSource,
	socketIp: string | null | undefined,
	options: ClientIpOptions = {}
): string | null {
	if (options.header) {
		const fromHeader = clean(headers.get(options.header.toLowerCase()));
		if (fromHeader) {
			return fromHeader;
		}
	}
	const hops = Math.max(0, Math.floor(options.hops ?? 1));
	if (hops > 0) {
		const chain = (headers.get("x-forwarded-for") ?? "")
			.split(",")
			.map((part) => part.trim())
			.filter(Boolean);
		if (chain.length > 0) {
			const ip = clean(chain[Math.max(0, chain.length - hops)]);
			if (ip) {
				return ip;
			}
		}
	}
	return clean(socketIp);
}

/** Parse the `TRUSTED_PROXY_HOPS` env value (default 1). */
export const parseProxyHops = (value: unknown): number => {
	const n = Number(value);
	return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 1;
};

const IPV4_RE =
	/^(?<first>\d{1,3})\.(?<second>\d{1,3})\.(?<third>\d{1,3})\.(?<fourth>\d{1,3})$/u;
const HEX_GROUP_RE = /^[0-9a-f]{1,4}$/u;

const isIpv4 = (value: string): boolean => {
	const m = IPV4_RE.exec(value);
	return Boolean(m?.slice(1).every((part) => Number(part) <= 255));
};

/** IPv6 text → its eight 16-bit groups (null when not a valid IPv6 address). */
function ipv6Groups(value: string): number[] | null {
	let text = value.toLowerCase();
	// An embedded IPv4 tail (`::ffff:1.2.3.4`, `64:ff9b::1.2.3.4`) → two groups.
	const lastColon = text.lastIndexOf(":");
	const tail = text.slice(lastColon + 1);
	if (tail.includes(".")) {
		if (!isIpv4(tail)) {
			return null;
		}
		const [a, b, c, d] = tail.split(".").map(Number) as [
			number,
			number,
			number,
			number,
		];
		text = `${text.slice(0, lastColon + 1)}${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`;
	}
	const halves = text.split("::");
	if (halves.length > 2) {
		return null;
	}
	const parse = (part: string | undefined): string[] | null => {
		if (!part) {
			return [];
		}
		const groups = part.split(":");
		return groups.every((g) => HEX_GROUP_RE.test(g)) ? groups : null;
	};
	const head = parse(halves[0]);
	const rest = parse(halves[1]);
	if (!(head && rest)) {
		return null;
	}
	const missing = 8 - head.length - rest.length;
	if (halves.length === 2 ? missing < 1 : missing !== 0) {
		return null;
	}
	return [...head, ...new Array<string>(missing).fill("0"), ...rest].map((g) =>
		Number.parseInt(g, 16)
	);
}

/**
 * Rate-limit subject for a client IP. IPv4 stays as is; IPv6 is bucketed to
 * its /64 (`prefix` 56 or 48 for wider buckets), because one subscriber gets
 * a whole /64 and can rotate addresses inside it freely, and a site can get
 * a whole /48. IPv4-mapped IPv6
 * (`::ffff:1.2.3.4`) collapses to the IPv4 address. Anything unparseable is
 * returned unchanged.
 */
export function rateLimitSubjectIp(
	ip: string,
	prefix: 48 | 56 | 64 = 64
): string {
	const value = ip.trim();
	if (!value.includes(":")) {
		return value;
	}
	const groups = ipv6Groups(value);
	if (!groups) {
		return value;
	}
	if (groups.slice(0, 6).every((g, i) => (i === 5 ? g === 0xff_ff : g === 0))) {
		const [hi = 0, lo = 0] = groups.slice(6);
		return [
			Math.floor(hi / 256),
			hi % 256,
			Math.floor(lo / 256),
			lo % 256,
		].join(".");
	}
	const kept = groups.slice(0, 4);
	if (prefix === 56) {
		const group = kept[3] ?? 0;
		kept[3] = group - (group % 256);
	} else if (prefix === 48) {
		kept[3] = 0;
	}
	return `${kept.map((g) => g.toString(16)).join(":")}::/${prefix}`;
}
