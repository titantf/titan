/**
 * What a Titan game server is called on the site: its hostname without the
 * network's own name and region in front ("titan.tf HK | MvM x1000" is
 * "MvM x1000") and without decoration. One implementation for the server
 * list, chat, search, statistics and the saved name of a server that is down.
 */

/** The network's names, and everything up to the first `|` or ` - ` after. */
const NETWORK_RE =
	/^\s*(?:titan\.tf|winner\.tf|attack on teufort official server)(?![\w.])[^|\n]*?(?:\||-\s)\s*/i;
/**
 * A region or place code that stands between the network's name and the
 * server's. The place codes are those of `SERVER_PLACES`
 * (`@hype/game-contract/server-places`, not a dependency of this package):
 * add a new one here too.
 */
const REGIONS =
	"SEA|SG|HK|EU|US|BR|UK|AU|RU|AZ|CA|CH|DE|ES|FI|FR|GB|IA|IE|IL|IT|JP|KR|MY|NL|NO|OR|PL|SE|TX|VA|WA|WY";
const REGION_RE = new RegExp(`^\\[?(?:${REGIONS})\\]?\\s*(?:\\||-\\s)\\s*`);
/** ◄ ► ✦ and the \x01 colour byte of SourceMod. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the colour byte is the point
const DECORATION_RE = /[◄►✦\u0001]/g;

/** The place code of a hostname: "titan.tf HK | x1000", "Titan.TF [SG-1] | MvM". */
const PLACE_RE = new RegExp(
	`^\\s*(?:titan|winner)\\.tf\\s+(?:\\|\\s*)?\\[?(${REGIONS})(?!\\w)`,
	"i"
);

/** The display name; a hostname that is nothing but the prefix stays whole. */
export function cleanServerName(hostname: string): string {
	const plain = hostname
		.replace(DECORATION_RE, "")
		.replaceAll("| AOT", "/ AOT")
		.trim();
	const own = plain.replace(NETWORK_RE, "");
	const name = own === plain ? own : own.replace(REGION_RE, "");
	return name.trim() || plain;
}

/**
 * A hostname as its place code ("" when it has none) and the server's own
 * name: "titan.tf HK | x1000" is "HK" and "x1000".
 */
export function serverNameParts(hostname: string): {
	name: string;
	place: string;
} {
	const name = cleanServerName(hostname);
	const place = PLACE_RE.exec(hostname)?.[1] ?? "";
	const known = name !== hostname.trim() && place === place.toUpperCase();
	return { name, place: known ? place : "" };
}

/**
 * The name with the place in front, as the server list and Global write it:
 * "titan.tf HK | x1000" is "[HK] x1000". For a hostname that was saved with
 * something else; a name without the network's own in front stays as it is.
 */
export function placedServerName(hostname: string): string {
	const { name, place } = serverNameParts(hostname);
	return place ? `[${place}] ${name}` : name;
}
