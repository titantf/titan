// Does a push change the API without its list (apps/fumadocs/openapi.json)?
// Part of the pre-push check (precheck.ts, #3495). Only the server's tests can
// make that list, and they need a database, so this does not make it: it looks
// for a new address, or a new field beside fields that are in the list whose
// name the list does not have once more than before. New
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
const FIELD = /(?:^|[\s{,])([A-Za-z_]\w*): (?:z\b|\w+Schema\b)/gm;
const LIST_PATH = /^\s*"(\/[^"]*)": ?\{/;
const LIST_METHOD = /"(get|post|put|patch|delete)": ?\{/g;
const PARAM = /:\w+(?:\{[^}]*\})?|\{\w+\}/g;
const LAST_SLASH = /\/$/;
const LISTED = /"(\w+)": ?\{|"name": ?"(\w+)"/g;
/** `response: petSchema` says what a route answers; it is not a field. */
const ANSWER = "response";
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

type Counts = Map<string, number>;

function countNames(names: Iterable<string>): Counts {
	const counts: Counts = new Map();
	for (const name of names) {
		counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	return counts;
}

/** How often each field is in a file's schemas. */
export const fieldsOf = (text: string): Counts =>
	countNames(
		[...code(text).matchAll(FIELD)]
			.map(([, name = ""]) => name)
			.filter((name) => name !== ANSWER)
	);

const without = (all: Set<string>, others: Set<string>) =>
	[...all].filter((one) => !others.has(one));

/** How often the list describes each name, questions in an address included. */
export const listedNames = (list: string): Counts =>
	countNames([...list.matchAll(LISTED)].map(([, a, b]) => a ?? b ?? ""));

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

/**
 * Fields that a push adds and its list does not. A name is often in the list
 * already, for another route, so this counts: the code has it once more, the
 * list must too. A field that only moves to another file adds nothing.
 */
function missingFields(files: ApiFile[], listed: Counts, was: Counts) {
	const net: Counts = new Map();
	const added = new Map<string, string>();
	for (const { after, before, path } of files) {
		const [old, now] = [fieldsOf(before), fieldsOf(after)];
		const known = [...(old.size > 0 ? old : now).keys()];
		const share = known.filter((name) => was.has(name)).length;
		const answers = known.length >= FEW && share >= known.length * MOSTLY;
		for (const name of new Set([...old.keys(), ...now.keys()])) {
			const more = (now.get(name) ?? 0) - (old.get(name) ?? 0);
			net.set(name, (net.get(name) ?? 0) + more);
			if (answers && more > 0) {
				added.set(name, path);
			}
		}
	}
	return [...added]
		.filter(
			([name]) =>
				(net.get(name) ?? 0) > 0 &&
				(listed.get(name) ?? 0) <= (was.get(name) ?? 0)
		)
		.map(([name, path]) => `field ${name} (${path})`);
}

/** What in these files the list cannot have yet. `was`: the list before the push. */
export function missingInList(
	files: ApiFile[],
	list: string,
	was = list
): string[] {
	const routes = listedRoutes(list);
	if (routes.length === 0) {
		return []; // no list, or not one this can read: CI judges
	}
	const added = new Set<string>();
	for (const { after, before, path } of files) {
		if (inFolder(path, [ROUTES])) {
			for (const route of without(routesOf(after), routesOf(before))) {
				added.add(route);
			}
		}
	}
	return [
		...[...added]
			.filter((route) => !isListed(route, routes))
			.map((route) => `new ${route}`),
		...missingFields(files, listedNames(list), listedNames(was)),
	];
}
/** What to tell the person who pushes, or "" when the push may go on. */
export function apiListMessage(
	files: ApiFile[],
	list: string,
	messages: string,
	was = list
): string {
	if (ON_PURPOSE.test(messages)) {
		return "";
	}
	const missing = missingInList(files, list, was);
	if (missing.length === 0) {
		return "";
	}
	const more = missing.length - SHOWN;
	return [
		`This push changes the API, but its list (${API_LIST}) lacks:`,
		...missing.slice(0, SHOWN).map((one) => `  ${one}`),
		...(more > 0 ? [`  and ${more} more`] : []),
		"Have GitHub make the list (about 3 minutes), then add it to your commit:",
		"  gh workflow run regen.yml --ref main -f patch=<base commit>:<blob>   (scripts/ci/apply-patch.sh says how)",
		"  gh run download <run id> -n regen",
		"Kept out of the list on purpose? Add this line to the commit message: API list: unchanged",
	].join("\n");
}
