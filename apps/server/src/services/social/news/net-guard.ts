// SSRF guard of the news fetcher: which addresses an outside fetch may reach.
// Pure (no network): the fetcher resolves the name, asks `isPublicAddress`
// for every answer and connects only to an address that passed.
import { isIP } from "node:net";

import { isOwnHost } from "@hype/contracts/news-limits";

import { FeedFetchError, fetchErrorFrom } from "./errors";

/** https on its standard port only ("" is the default port, 443). */
export const ALLOWED_PORTS: readonly string[] = ["", "443"];

type V4 = [number, number, number, number];

const V4_PART_RE = /^\d{1,3}$/u;
const V6_GROUP_RE = /^[0-9a-f]{1,4}$/u;

function parseV4(ip: string): V4 | null {
	const parts = ip.split(".");
	if (parts.length !== 4) {
		return null;
	}
	const out: number[] = [];
	for (const part of parts) {
		if (!V4_PART_RE.test(part)) {
			return null;
		}
		const n = Number(part);
		if (n > 255) {
			return null;
		}
		out.push(n);
	}
	return out as V4;
}

/**
 * The non-public IPv4 blocks inside 1.0.0.0 to 223.255.255.255, as
 * [first octet, second octet from, second octet to, third octet or null for any]:
 * shared (CGNAT 100.64/10), link-local, private 172.16/12 and 192.168/16,
 * IETF protocol assignments (192.0.0/24), documentation (192.0.2/24,
 * 198.51.100/24, 203.0.113/24), 6to4 relay (192.88.99/24) and benchmarking
 * (198.18/15).
 */
const NON_PUBLIC_V4: readonly (readonly [
	number,
	number,
	number,
	number | null,
])[] = [
	[100, 64, 127, null],
	[169, 254, 254, null],
	[172, 16, 31, null],
	[192, 168, 168, null],
	[192, 0, 0, 0],
	[192, 0, 0, 2],
	[192, 88, 88, 99],
	[198, 18, 19, null],
	[198, 51, 51, 100],
	[203, 0, 0, 113],
];

/**
 * IPv4 ranges that are not the public internet: this network, private,
 * shared (CGNAT), loopback, link-local, IETF protocol assignments, the
 * documentation nets, 6to4 relay, benchmarking, multicast and reserved.
 */
function isPublicV4([a, b, c]: V4): boolean {
	if (a === 0 || a === 10 || a === 127 || a >= 224) {
		return false;
	}
	return !NON_PUBLIC_V4.some(
		([first, secondFrom, secondTo, third]) =>
			a === first &&
			b >= secondFrom &&
			b <= secondTo &&
			(third === null || c === third)
	);
}

/** Eight 16-bit groups of an IPv6 address (dotted IPv4 tail allowed), or null. */
export function parseV6(input: string): number[] | null {
	const ip = input.toLowerCase();
	if (ip.includes("%")) {
		return null; // zone ids name an interface: never a public address
	}
	let head = ip;
	const tail: number[] = [];
	const lastColon = ip.lastIndexOf(":");
	if (ip.slice(lastColon + 1).includes(".")) {
		const v4 = parseV4(ip.slice(lastColon + 1));
		if (!v4) {
			return null;
		}
		tail.push(v4[0] * 256 + v4[1], v4[2] * 256 + v4[3]);
		// "::ffff:1.2.3.4" keeps its "::"; "1:2:3:4:5:6:1.2.3.4" drops the last ":".
		head = ip.slice(0, lastColon + 1).endsWith("::")
			? ip.slice(0, lastColon + 1)
			: ip.slice(0, lastColon);
	}
	const halves = head.split("::");
	if (halves.length > 2) {
		return null;
	}
	const toGroups = (s: string) => (s === "" ? [] : s.split(":"));
	const left = toGroups(halves[0] ?? "");
	const right = halves.length === 2 ? toGroups(halves[1] ?? "") : [];
	const want = 8 - tail.length;
	const missing = want - left.length - right.length;
	if (halves.length === 1 ? missing !== 0 : missing < 1) {
		return null;
	}
	const groups: number[] = [];
	for (const g of [...left, ...new Array(missing).fill("0"), ...right]) {
		if (!V6_GROUP_RE.test(g)) {
			return null;
		}
		groups.push(Number.parseInt(g, 16));
	}
	return [...groups, ...tail];
}

/** The high and low byte of a 16-bit group (0 to 65535). */
const bytesOf = (group: number): [number, number] => [
	Math.floor(group / 256),
	group % 256,
];

const embeddedV4 = (g: number[]): V4 => [
	...bytesOf(g[6] ?? 0),
	...bytesOf(g[7] ?? 0),
];

/**
 * Only global unicast (2000::/3) counts, minus the IETF protocol block
 * (Teredo and friends, 2001::/23), documentation (2001:db8::/32) and 6to4
 * (2002::/16). IPv4-mapped and NAT64 (64:ff9b::/96) addresses are judged by
 * the IPv4 address inside them.
 */
function isPublicV6(g: number[]): boolean {
	const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0] = g;
	const zeroTo = (n: number) => g.slice(0, n).every((x) => x === 0);
	if (zeroTo(5) && g5 === 0xff_ff) {
		return isPublicV4(embeddedV4(g)); // ::ffff:a.b.c.d
	}
	if (
		g0 === 0x64 &&
		g1 === 0xff_9b &&
		g2 === 0 &&
		g3 === 0 &&
		g4 === 0 &&
		g5 === 0
	) {
		return isPublicV4(embeddedV4(g)); // 64:ff9b::a.b.c.d
	}
	// The top three bits of the first group are 001 (0x2000 to 0x3fff).
	if (g0 < 0x20_00 || g0 > 0x3f_ff) {
		return false; // not 2000::/3: loopback, unspecified, ULA, link-local, multicast…
	}
	if (g0 === 0x20_01 && g1 < 0x02_00) {
		return false;
	}
	if (g0 === 0x20_01 && g1 === 0x0d_b8) {
		return false;
	}
	return g0 !== 0x20_02;
}

/** True only for an address on the public internet. Anything unparsable is false. */
export function isPublicAddress(ip: string): boolean {
	const bare = ip.startsWith("[") && ip.endsWith("]") ? ip.slice(1, -1) : ip;
	const family = isIP(bare);
	if (family === 4) {
		const v4 = parseV4(bare);
		return v4 ? isPublicV4(v4) : false;
	}
	if (family === 6) {
		const v6 = parseV6(bare);
		return v6 ? isPublicV6(v6) : false;
	}
	return false;
}

/** The host of a URL without IPv6 brackets. */
export const bareHost = (url: URL): string =>
	url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;

/**
 * Parses an address: http(s) only, no user name or password, a host name.
 * Throws `BAD_ADDRESS`. Whether it may be fetched is `assertFetchable`.
 */
export function parseHttpAddress(raw: string, base?: string): URL {
	let url: URL;
	try {
		url = base ? new URL(raw, base) : new URL(raw);
	} catch (error) {
		throw fetchErrorFrom(
			error,
			"BAD_ADDRESS",
			"This is not a full web address."
		);
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") {
		throw new FeedFetchError("BAD_ADDRESS", "Use an https:// address.");
	}
	if (url.username || url.password) {
		throw new FeedFetchError(
			"BAD_ADDRESS",
			"An address with a user name or password is refused."
		);
	}
	if (!bareHost(url)) {
		throw new FeedFetchError("BAD_ADDRESS", "The address has no host name.");
	}
	return url;
}

/**
 * The rules every outside fetch follows, on the first address and on every
 * redirect: https on port 443 only, never the site's own domain, and a
 * literal IP only when it is public. Host names are checked again after
 * they are resolved (`isPublicAddress` on every answer, in fetch.ts).
 */
export function assertFetchable(url: URL): void {
	if (url.protocol !== "https:") {
		throw new FeedFetchError("BAD_ADDRESS", "Use an https:// address.");
	}
	if (!ALLOWED_PORTS.includes(url.port)) {
		throw new FeedFetchError(
			"BAD_ADDRESS",
			"Use the standard https port (443)."
		);
	}
	const host = bareHost(url);
	if (isOwnHost(host)) {
		throw new FeedFetchError(
			"BAD_ADDRESS",
			"This is the site's own address. Its posts are already here."
		);
	}
	if (isIP(host) && !isPublicAddress(host)) {
		throw new FeedFetchError(
			"PRIVATE_ADDRESS",
			"The address points inside a private network."
		);
	}
}

/** `parseHttpAddress` and `assertFetchable` in one: an address staff may save. */
export function parseFetchUrl(raw: string, base?: string): URL {
	const url = parseHttpAddress(raw, base);
	assertFetchable(url);
	return url;
}
