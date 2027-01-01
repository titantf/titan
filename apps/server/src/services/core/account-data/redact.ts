// Turns a stored document into what the account export shows: plain JSON,
// without secrets, and without other players' ids. Rows where the player is
// one side of a trade or a game still name the other side, so those ids are
// replaced, and the name next to a SteamID with it; the player's own stay.
import { isSteamId64 } from "@hype/contracts/tf2-shared/steam-id64";
import { mongoose } from "@hype/db";

/** Keys never exported: credentials, provably-fair seeds and the like. */
export const SECRET_KEY =
	/token|password|secret|signature|serverseed|apikey|hash$/i;

/** What another player's id or SteamID is replaced with. */
export const OTHER_PLAYER = "another player";

const USER_ID_LEAF =
	/^(author|blocked|blocker|buyer|challenger|claimedBy|completer|creator|followee|follower|giver|host|issuer|killer|looter|member|opponent|owner|participant|partner|placer|player|recipient|referred|referrer|reporter|santa|seller|sender|source|target|user|victim|voter|winner)Id$/;

export interface RedactContext {
	/** The player's own SteamID64. */
	steamId: string | null;
	/** The player's own user id, as a string. */
	userId: string;
	/** Paths that hold user ids (array indexes left out). */
	userRefs: ReadonlySet<string>;
}

const isUserPath = (path: string, ctx: RedactContext) =>
	ctx.userRefs.has(path) || USER_ID_LEAF.test(path.split(".").at(-1) ?? "");

const HEX_ID = /^[a-f0-9]{24}$/;

function redactString(value: string, path: string, ctx: RedactContext) {
	if (isSteamId64(value) && value !== ctx.steamId) {
		return OTHER_PLAYER;
	}
	if (isUserPath(path, ctx) && HEX_ID.test(value)) {
		return value === ctx.userId ? value : OTHER_PLAYER;
	}
	return value;
}

/**
 * True for the name of another player: `name` next to their `steamId`, or
 * `victimName` next to `victimSteamId`.
 */
function namesOther(
	doc: Record<string, unknown>,
	key: string,
	ctx: RedactContext
): boolean {
	if (!((key === "name" || key.endsWith("Name")) && doc[key])) {
		return false;
	}
	const steamId =
		doc[key === "name" ? "steamId" : `${key.slice(0, -"Name".length)}SteamId`];
	return (
		typeof steamId === "string" &&
		isSteamId64(steamId) &&
		steamId !== ctx.steamId
	);
}

/** BSON values with no JSON form of their own; undefined when not one. */
function bsonValue(value: object, path: string, ctx: RedactContext): unknown {
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? null : value.toISOString();
	}
	if (value instanceof mongoose.Types.ObjectId) {
		const id = value.toHexString();
		return isUserPath(path, ctx) && id !== ctx.userId ? OTHER_PLAYER : id;
	}
	if (value instanceof mongoose.mongo.Binary) {
		return "(binary data)";
	}
	const bson = value as { _bsontype?: string; toString: () => string };
	if (bson._bsontype === "Decimal128" || bson._bsontype === "Long") {
		return bson.toString();
	}
	return undefined;
}

function redactValue(
	value: unknown,
	path: string,
	ctx: RedactContext
): unknown {
	if (value === null || value === undefined) {
		return null;
	}
	if (typeof value === "string") {
		return redactString(value, path, ctx);
	}
	if (typeof value === "bigint") {
		return value.toString();
	}
	if (Array.isArray(value)) {
		return value.map((item) => redactValue(item, path, ctx));
	}
	if (typeof value === "object") {
		return (
			bsonValue(value, path, ctx) ??
			redactObject(value as Record<string, unknown>, path, ctx)
		);
	}
	return value;
}

function redactObject(
	doc: Record<string, unknown>,
	prefix: string,
	ctx: RedactContext
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(doc)) {
		if (key === "__v" || SECRET_KEY.test(key)) {
			continue;
		}
		const path = prefix ? `${prefix}.${key}` : key;
		out[key] = namesOther(doc, key, ctx)
			? OTHER_PLAYER
			: redactValue(value, path, ctx);
	}
	return out;
}

/** One stored document as export JSON. */
export function redactDocument(
	doc: Record<string, unknown>,
	ctx: RedactContext
): Record<string, unknown> {
	return redactObject(doc, "", ctx);
}
