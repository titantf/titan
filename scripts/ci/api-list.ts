// Does a push change the API without its list (apps/fumadocs/openapi.json)?
// Part of the pre-push check (precheck.ts, #3495). Only the server's tests can
// make that list, and they need a database, so this does not make it: it looks
// for a new address, or a new field beside fields that are in the list. New
// values of a field, changed texts and removed routes are left to CI (openapi-snapshot.test.ts).
//
// A route or field that is kept out of the list on purpose: say so in the
// commit message, `API list: unchanged`.

export const API_LIST = "apps/fumadocs/openapi.json";
const ROUTES = "apps/server/src/routes/";
const FIELDS = [ROUTES, "packages/contracts/src/"];
const CODE = /(?<!\.test|\.d)\.ts$/;
const ON_PURPOSE = /^API list: unchanged\b/im;
const COMMENT_LINE = /^\s*(?:\/\/|\/?\*).*$/gm;
const ROUTE = /\.(get|post|put|patch|delete)\(\s*"(\/[^"]*)"/g;
const FIELD = /^\s*([A-Za-z_]\w*): (?:z\b|\w+Schema\b)/gm;
const LIST_PATH = /^\s*"(\/[^"]*)": ?\{/;
const LIST_METHOD = /"(get|post|put|patch|delete)": ?\{/g;
const PARAM = /:\w+(?:\{[^}]*\})?|\{\w+\}/g;
const LAST_SLASH = /\/$/;
const LISTED = /"(\w+)": ?\{/g;
/** A file's fields are answers of the API when this share of them is listed. */
const MOSTLY = 0.8;
const FEW = 3;
const SHOWN = 8;

/** A changed file: its text before and after, "" when there is none. */
export interface ApiFile {
	after: string;
	before: string;
	path: string;
}

const inFolder = (path: string, folders: string[]) =>
	CODE.test(path) && folders.some((folder) => path.startsWith(folder));

/** Can a change to this file change the list? */
export const touchesApi = (path: string): boolean => inFolder(path, FIELDS);

const code = (text: string) => text.replace(COMMENT_LINE, "");

/** "GET /me" for each route a file documents. */
export function routesOf(text: string): Set<string> {
	if (!text.includes("describe(")) {
		return new Set();
	}
	return new Set(
		[...code(text).matchAll(ROUTE)].map(
			([, method = "", path]) => `${method.toUpperCase()} ${path}`
		)
	);
}

/** The names of the fields in a file's schemas. */
export const fieldsOf = (text: string): Set<string> =>
	new Set([...code(text).matchAll(FIELD)].map(([, name = ""]) => name));

const without = (all: Set<string>, others: Set<string>) =>
	[...all].filter((one) => !others.has(one));

/** Every name in the list that has a description of its own. */
export const listedNames = (list: string): Set<string> =>
	new Set([...list.matchAll(LISTED)].map(([, name = ""]) => name));

const shape = (path: string) =>
	path.replace(PARAM, ":").replace(LAST_SLASH, "");

/** "GET /api/pets/:" for each route in the list, names of parameters left out. */
export function listedRoutes(list: string): string[] {
	const routes: string[] = [];
	let path = "";
	for (const line of list.split("\n")) {
		path = LIST_PATH.exec(line)?.[1] ?? path;
		if (path !== "") {
			for (const [, method = ""] of line.matchAll(LIST_METHOD)) {
				routes.push(`${method.toUpperCase()} ${shape(path)}`);
			}
		}
	}
	return routes;
}

/**
 * Is a route of a file in the list? The file knows only the end of its address,
 * so a route of another file with the same end counts, and "/" says nothing.
 */
function isListed(route: string, routes: string[]): boolean {
	const [method = "", path = ""] = route.split(" ");
	const end = shape(path);
	return routes.some(
		(one) => one.startsWith(`${method} `) && one.endsWith(end)
	);
}

/** What in these files the list cannot have yet. */
export function missingInList(files: ApiFile[], list: string): string[] {
	const listed = listedNames(list);
	const routes = listedRoutes(list);
	if (routes.length === 0) {
		return []; // no list, or not one this can read: CI judges
	}
	const added = new Set<string>();
	const fields: string[] = [];
	for (const { after, before, path } of files) {
		if (inFolder(path, [ROUTES])) {
			const [old, now] = [routesOf(before), routesOf(after)];
			for (const route of without(now, old)) {
				added.add(route);
			}
		}
		const known = [...fieldsOf(before)];
		const share = known.filter((name) => listed.has(name)).length;
		if (known.length >= FEW && share >= known.length * MOSTLY) {
			for (const name of without(fieldsOf(after), new Set(known))) {
				if (!listed.has(name)) {
					fields.push(`field ${name} (${path})`);
				}
			}
		}
	}
	return [
		...[...added]
			.filter((route) => !isListed(route, routes))
			.map((route) => `new ${route}`),
		...fields,
	];
}

/** What to tell the person who pushes, or "" when the push may go on. */
export function apiListMessage(
	files: ApiFile[],
	list: string,
	messages: string
): string {
	if (ON_PURPOSE.test(messages)) {
		return "";
	}
	const missing = missingInList(files, list);
	if (missing.length === 0) {
		return "";
	}
	const more = missing.length - SHOWN;
	return [
		`This push changes the API, but not its list (${API_LIST}):`,
		...missing.slice(0, SHOWN).map((one) => `  ${one}`),
		...(more > 0 ? [`  and ${more} more`] : []),
		"Have GitHub make the list (about 3 minutes), then add it to your commit:",
		"  gh workflow run regen.yml --ref main -f patch=<base commit>:<blob>   (scripts/ci/apply-patch.sh says how)",
		"  gh run download <run id> -n regen",
		"Kept out of the list on purpose? Add this line to the commit message: API list: unchanged",
	].join("\n");
}
