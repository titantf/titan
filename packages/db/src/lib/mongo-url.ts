/**
 * Dependency-free reading of a MongoDB connection string. `new URL()` cannot
 * parse the multi-host seed lists production uses
 * (`mongodb://a:27017,b:27017,c:27017/hype?replicaSet=rs0` throws
 * ERR_INVALID_URL), so scripts that need the database name or want to print
 * where they are connected go through here.
 */
export interface MongoUrlInfo {
	/** Database from the path ("" when the URL names none). */
	database: string;
	hosts: string[];
	/** Options from the query string (keys as written). */
	options: URLSearchParams;
	scheme: "mongodb" | "mongodb+srv";
}

const SCHEME = /^(mongodb(?:\+srv)?):\/\//;
/** What follows the credentials: hosts, then an optional /database and ?options. */
const AFTER_CREDENTIALS = /^([^@/?]+)(?:\/([^?]*))?(?:\?(.*))?$/;
const NOT_MONGO = "not a mongodb:// or mongodb+srv:// connection string";

/**
 * Credentials are everything up to the LAST "@": a password may hold a raw
 * "@", "/", ":" or "?" (the driver wants them percent-encoded, but a mistyped
 * URL must still never put part of a password into `hosts`). An "@" inside an
 * option value must be written as %40. Errors never quote the URL.
 */
export function parseMongoUrl(url: string): MongoUrlInfo {
	const trimmed = url.trim();
	const scheme = SCHEME.exec(trimmed);
	if (!scheme) {
		throw new Error(NOT_MONGO);
	}
	const rest = trimmed.slice(scheme[0].length);
	const match = AFTER_CREDENTIALS.exec(rest.slice(rest.lastIndexOf("@") + 1));
	if (!match) {
		throw new Error(NOT_MONGO);
	}
	return {
		scheme: scheme[1] as MongoUrlInfo["scheme"],
		hosts: (match[1] ?? "").split(",").filter(Boolean),
		database: decodeURIComponent(match[2] ?? ""),
		options: new URLSearchParams(match[3] ?? ""),
	};
}

/** Case-insensitive option lookup (the driver treats option keys that way). */
export function mongoUrlOption(url: string, key: string): string | undefined {
	const lower = key.toLowerCase();
	for (const [k, v] of parseMongoUrl(url).options) {
		if (k.toLowerCase() === lower) {
			return v;
		}
	}
	return undefined;
}

/** `hosts/database` without credentials or options, for logs and prompts. */
export function describeMongoUrl(url: string): string {
	const { hosts, database, options } = parseMongoUrl(url);
	const rs = options.get("replicaSet");
	return `${hosts.join(",")}/${database || "(default db)"}${rs ? ` (replicaSet=${rs})` : ""}`;
}

/**
 * The appName to connect with: an `appName` in the URL wins (operators use it
 * to tell replicas apart in currentOp and the mongod log) and is suffixed with
 * the process role; otherwise the role, else "hype".
 */
export function resolveAppName(url: string, role?: string): string {
	const fromUrl = mongoUrlOption(url, "appName");
	if (fromUrl) {
		return role ? `${fromUrl}:${role}` : fromUrl;
	}
	return role ?? "hype";
}
