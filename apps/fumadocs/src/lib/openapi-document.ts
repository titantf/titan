/**
 * Shapes the server's OpenAPI document (`openapi.json`, a committed copy of
 * `/api/openapi.json`, see apps/server `bun run openapi:export`) for the
 * public API reference rendered by Fumadocs OpenAPI.
 */
import type { Document, OperationItem } from "fumadocs-openapi";

/**
 * Routes the public reference shows: open routes (no `x-required-role`),
 * signed-in players, registered apps (/api/v1) and game servers (community
 * server operators). Staff
 * routes (mod, admin, root) and internal service tokens (trade bot, Discord
 * bot, CI, jobs) stay out; `/api/openapi.json` still lists every route.
 */
const PUBLIC_ROLES = new Set(["app", "game-server", "user"]);

const HTTP_METHODS = new Set([
	"delete",
	"get",
	"head",
	"options",
	"patch",
	"post",
	"put",
	"trace",
]);

/** Sidebar names of tags whose generated name reads wrong. */
const TAG_TITLES: Record<string, string> = {
	auth: "Sign-in",
	"client-versions": "Client versions",
	docs: "API docs",
	hud: "HUD",
	"oauth-apps": "Login with Titan",
	"openapi.json": "OpenAPI",
	"player-contracts": "Player contracts",
	"public-api": "Public API",
	"secret-santa": "Secret Santa",
	seo: "SEO",
	tf2: "TF2",
	"tf2-creations": "TF2 creations",
	"tf2-data": "TF2 data",
	"tf2-steam": "TF2 Steam",
};

interface OperationLike {
	operationId?: string;
	summary?: string;
	tags?: string[];
	"x-required-role"?: string;
}

type PathItem = Record<string, unknown>;

const API_PREFIX_RE = /^\/api(?=\/)/u;
const ID_API_RE = /^(?<method>[a-z]+)_api_/u;
const NON_WORD_RE = /[^a-zA-Z0-9]+/gu;
const TRAILING_UNDERSCORE_RE = /_+$/u;

const isMethod = (key: string) => HTTP_METHODS.has(key);

export function isPublicOperation(operation: OperationLike): boolean {
	const role = operation["x-required-role"];
	return role === undefined || PUBLIC_ROLES.has(role);
}

export function tagTitle(name: string): string {
	const known = TAG_TITLES[name];
	if (known) {
		return known;
	}
	const words = name.replaceAll("-", " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** `/api/market/listings/{id}` → `/market/listings/{id}`: the sidebar title of a route with no summary. */
export const routeTitle = (path: string) => path.replace(API_PREFIX_RE, "");

/**
 * The public part of the document: public operations only, a summary on
 * every operation (its route when the server gave none), named tags and the
 * site origin as the server, so code samples show real URLs.
 */
export function publicReference(doc: Document, serverUrl: string): Document {
	const paths: Record<string, PathItem> = {};
	const tags = new Set<string>();
	for (const [path, rawItem] of Object.entries(doc.paths ?? {})) {
		const item: PathItem = {};
		let operations = 0;
		for (const [key, value] of Object.entries(rawItem ?? {})) {
			if (!isMethod(key)) {
				item[key] = value;
				continue;
			}
			const operation = value as OperationLike;
			if (!isPublicOperation(operation)) {
				continue;
			}
			operations += 1;
			for (const tag of operation.tags ?? []) {
				tags.add(tag);
			}
			item[key] = {
				...operation,
				summary: operation.summary || routeTitle(path),
			};
		}
		if (operations > 0) {
			paths[path] = item;
		}
	}
	return {
		...doc,
		paths,
		servers: [{ url: serverUrl }],
		tags: [...tags].sort().map((name) => ({
			name,
			"x-displayName": tagTitle(name),
		})),
	} as Document;
}

/**
 * The document cut down to the operations of one page. Every schema in the
 * server's document is inline (no `$ref` into `components.schemas` other than
 * the small shared ones, which stay), so a page needs only its own path items;
 * sending the whole document would put megabytes into every page.
 */
export function pickOperations(
	doc: Document,
	operations: readonly OperationItem[]
): Document {
	const paths: Record<string, PathItem> = {};
	for (const { method, path } of operations) {
		const item = doc.paths?.[path] as PathItem | undefined;
		const operation = item?.[method];
		if (!(item && operation)) {
			continue;
		}
		const kept = Object.fromEntries(
			Object.entries(item).filter(([key]) => !isMethod(key))
		);
		paths[path] = { ...paths[path], ...kept, [method]: operation };
	}
	return { ...doc, paths } as Document;
}

/**
 * Markdown of a reference page for `.md` / llms routes: the route line, the
 * description and, unless `brief`, the operation itself as JSON (parameters,
 * request body and responses).
 */
export function operationsMarkdown(
	doc: Document,
	operations: readonly OperationItem[],
	{ brief = false } = {}
): string {
	const parts: string[] = [];
	for (const { method, path } of operations) {
		const operation = (doc.paths?.[path] as PathItem | undefined)?.[method] as
			| (OperationLike & { description?: string })
			| undefined;
		if (!operation) {
			continue;
		}
		parts.push(`\`${method.toUpperCase()} ${path}\``);
		if (operation.description) {
			parts.push(operation.description);
		}
		if (!brief) {
			parts.push(`\`\`\`json\n${JSON.stringify(operation, null, 2)}\n\`\`\``);
		}
	}
	return parts.join("\n\n");
}

/**
 * Page file name inside its tag folder, from the operation ID without the
 * `api` and tag parts: `get_api_market_listings` in `market` → `get-listings`.
 * Operation IDs are unique, so the names are too.
 */
export function operationFileName(operationId: string, tag: string): string {
	const tagPart = `${tag.replace(NON_WORD_RE, "_")}_`;
	let name = operationId.replace(ID_API_RE, "$<method>_");
	const method = name.slice(0, name.indexOf("_") + 1);
	const rest = name.slice(method.length);
	if (`${rest}_`.startsWith(tagPart)) {
		name = method + rest.slice(tagPart.length);
	}
	return name
		.replace(TRAILING_UNDERSCORE_RE, "")
		.replaceAll("_", "-")
		.toLowerCase();
}
