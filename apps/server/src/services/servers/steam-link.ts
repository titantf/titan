// The steam://connect link of a server (#1457). Steam fails on a DNS name in
// that link (nothing happens, TF2 never starts), so a server that goes by a
// titan.tf name gets the name's numeric address. `address` everywhere else
// stays the name: favourites, presence and stats match on it.
import { lookup } from "node:dns/promises";

import { log } from "evlog";

const SITE_NAME = /^((?:[a-z\d-]+\.)+titan\.tf)(?::(\d{1,5}))?$/i;
/** Steam's port when an address names none. */
const DEFAULT_PORT = "27015";
const LOOKUP_MS = 2000;
const FRESH_MS = 5 * 60_000;
/** After a failed lookup the next one waits this long. */
const RETRY_MS = 30_000;
const MAX_NAMES = 200;

/** DNS; tests put their own answer here. */
export const dns = {
	ipv4: async (name: string) => (await lookup(name, { family: 4 })).address,
};

/** The last answer per name; `ip` null while it has none. */
const known = new Map<string, { ip: string | null; until: number }>();
const asking = new Map<string, Promise<string | null>>();

/** Whether an address is a titan.tf name, the only kind looked up. */
export const isSiteName = (address: string) => SITE_NAME.test(address);

async function ask(name: string): Promise<string | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(
			() => reject(new Error("DNS did not answer in time")),
			LOOKUP_MS
		);
	});
	const last = known.get(name)?.ip ?? null;
	if (known.size >= MAX_NAMES) {
		known.clear();
	}
	try {
		const ip = await Promise.race([dns.ipv4(name), late]);
		known.set(name, { ip, until: Date.now() + FRESH_MS });
		return ip;
	} catch (error) {
		log.warn({
			action: "servers.steam-link",
			error: error instanceof Error ? error.message : String(error),
			name,
		});
		known.set(name, { ip: last, until: Date.now() + RETRY_MS });
		return last;
	} finally {
		clearTimeout(timer);
	}
}

async function ipv4Of(name: string): Promise<string | null> {
	const last = known.get(name);
	if (last && last.until > Date.now()) {
		return last.ip;
	}
	const running = asking.get(name) ?? ask(name);
	asking.set(name, running);
	try {
		return await running;
	} finally {
		asking.delete(name);
	}
}

/**
 * The link that joins `target` (`host[:port]`). A titan.tf name becomes its
 * IPv4 address; without a DNS answer the link keeps the name, which the
 * launcher looks up itself.
 */
export async function steamLink(target: string): Promise<string> {
	const [, name, port = DEFAULT_PORT] = SITE_NAME.exec(target) ?? [];
	const ip = name ? await ipv4Of(name.toLowerCase()) : null;
	const host = ip ? `${ip}:${port}` : target;
	return `steam://connect/${host}`;
}

/** The links of several targets at once, by target. */
export async function steamLinks(
	targets: Iterable<string>
): Promise<Map<string, string>> {
	return new Map(
		await Promise.all(
			[...new Set(targets)].map(
				async (target) => [target, await steamLink(target)] as const
			)
		)
	);
}
