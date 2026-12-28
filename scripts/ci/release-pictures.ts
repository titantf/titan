// Pictures in the GitHub releases (#4588): what a player can see in a release,
// shown with the proof pictures of its issues. Run every hour by
// .github/workflows/release-pictures.yml:
//   bun scripts/ci/release-pictures.ts [days]
//
// A commit names its issue (`Refs #n`). When that issue is closed as done, its
// last comment with pictures is the proof that the change is live. One picture
// of it goes to the end of the newest release that has the change and was out
// before the proof. The updates on titan.tf read the same section
// (apps/server/src/services/updates/release-pictures.ts).
//
// Only a picture with its own alt text is used, by someone who can push here,
// never one of a staff page, and never one of work players cannot see. The
// comment has to say that the names of players are blurred, or that there are no
// player names, or release-pictures.json has the picture as looked at: true shows
// it, false never does. Text outside the two marks is left as it is.

import { spawnSync } from "bun";
import lookedAt from "./release-pictures.json";

const REPO = "titantf/titan";
const API = "https://api.github.com";
const START = "<!-- pictures -->";
const END = "<!-- /pictures -->";
const SECTION_RE = /\n*<!-- pictures -->[\s\S]*?<!-- \/pictures -->/g;
const DAY_MS = 86_400_000;
const MAX_PICTURES = 6;
const ALT_MAX = 160;
/** Issues in one GraphQL request. */
const AT_ONCE = 30;
const COMMENTS = 15;

const PICTURE_RE = /!\[([^\]\n]*)\]\((https:\/\/[^\s)]+)\)/g;
const REFS_RE = /\brefs?:?\s+(#\d+(?:(?:,\s*|\s+and\s+|\s+)#\d+)*)/gi;
const NUMBER_RE = /#(\d+)/g;
const SERIES_RE = /^(plugins|desktop)-v\d/;
const HOST_RE =
	/^https:\/\/(?:gist\.githubusercontent\.com|raw\.githubusercontent\.com)\/([^/]+)\//;
const FILE_RE = /\.(?:png|jpe?g|webp|gif)(?:\?|$)/i;

/** Not for players, by the words of a title or an alt text. */
const INSIDE_RE =
	/\b(?:admins?|staff|root|moderat\w*|owner|before|old|logs?|database|terminal|console output|workflows?|ci|github|runners?|sentry|grafana|billing|invoices?|e-?mails?|ip|address\w*|tokens?|secrets?|exploit\w*|vulnerab\w*|security|bans?|banned|reports?|editor|designer|portal|dashboard)\b/i;
/** Staff pages in the proof itself: which picture is theirs is not known. */
const STAFF_PAGE_RE = /\/admin\b|\badmin\b|\bstaff\b/i;
/** Two states in one picture: without its comment nobody can read it. */
const PAIR_RE = /\bbefore\b[^\n]{0,30}\b(?:left|right|top|above)\b/i;
/**
 * Nearly every page can show a player's name, so the proof has to say that they
 * are blurred. A test account is not enough: it stands between real names.
 */
const NAMES_HIDDEN_RE =
	/\bno player names?\b|\bnames?\b(?![^.\n]{0,40}\bnot\b)[^.\n|]{0,40}\b(?:blurred|pixelated)\b/i;
/** Pictures that were looked at one by one: may players see it? */
const LOOKED_AT = new Map<string, boolean>(Object.entries(lookedAt));
const INSIDE_LABELS = new Set([
	"area:docs",
	"area:infra",
	"area:moderation",
	"area:ops",
	"documentation",
	"type:chore",
	"type:docs",
	"type:question",
	"type:refactor",
	"type:security",
	"type:test",
]);
/** Alt text that only says on what the picture was taken. */
const DEVICE_RE =
	/\b(?:desktop|computer|phone|ipad|tablet|mobile|light|dark|theme|mode|wide|small|after|now|live|with|screenshot|picture|first|second|titan\.tf|\d+(?:x\d+|px)?)\b/gi;
const WORD_RE = /[a-z]{3,}/gi;
/** A caption, not a note: `storage zero` is one. */
const CAPTION_RE = /^[A-Z0-9]/;
/** A title's own marks: `[Launcher]`, `Pets:` stays. */
const TITLE_MARK_RE = /^(?:\s*(?:\[[^\]]*\]|\([^)]*\)))+\s*/;
const SMALL_RE = /\b(?:phone|mobile)\b/i;
const TABLET_RE = /\b(?:ipad|tablet)\b/i;

export interface Picture {
	alt: string;
	url: string;
}
export interface Comment {
	author: string;
	body: string;
	createdAt: string;
}
export interface Issue {
	comments: Comment[];
	done: boolean;
	labels: string[];
	number: number;
	title: string;
}
export interface Release {
	body: string;
	id: number;
	/** The issues its commits name. */
	issues: number[];
	publishedAt: string;
	tag: string;
}

const plain = (text: string): string =>
	text
		.replace(/[[\]<>`*_\\]/g, " ")
		.replace(/\s+/g, " ")
		.trim();

/** The issues a commit message names. */
export const refsIn = (message: string): number[] => [
	...new Set(
		[...message.matchAll(REFS_RE)].flatMap((match) =>
			[...(match[1] ?? "").matchAll(NUMBER_RE)].map((n) => Number(n[1]))
		)
	),
];

/**
 * What the picture shows: its own words. When it has none, the title of a new
 * feature says it; the title of a bug says what was wrong, so that one is out.
 */
function altOf(alt: string, issue: Issue): string | null {
	const words = alt.replace(DEVICE_RE, " ");
	if (CAPTION_RE.test(alt) && (words.match(WORD_RE)?.length ?? 0) > 1) {
		return alt.slice(0, ALT_MAX);
	}
	return issue.labels.includes("type:feature")
		? plain(issue.title.replace(TITLE_MARK_RE, "")).slice(0, ALT_MAX)
		: null;
}

/** A desktop picture says the most; then a tablet, then a phone. */
const size = (alt: string): number => {
	if (SMALL_RE.test(alt)) {
		return 2;
	}
	return TABLET_RE.test(alt) ? 1 : 0;
};

/** The pictures of a comment that may be shown to players. */
function picturesOf(comment: Comment): Picture[] {
	if (STAFF_PAGE_RE.test(comment.body) || PAIR_RE.test(comment.body)) {
		return [];
	}
	return [...comment.body.matchAll(PICTURE_RE)].flatMap((match) => {
		const alt = plain(match[1] ?? "");
		const url = match[2] ?? "";
		const owner = HOST_RE.exec(url)?.[1]?.toLowerCase();
		const ours = owner === "titantf" || owner === comment.author.toLowerCase();
		const file = url.slice(url.lastIndexOf("/") + 1).replace(/[-_.]/g, " ");
		return alt && ours && FILE_RE.test(url) && !INSIDE_RE.test(`${alt} ${file}`)
			? [{ alt, url }]
			: [];
	});
}

/** The proof picture of an issue and when it was posted, or null. */
export function proofOf(
	issue: Issue,
	trusted: (login: string) => boolean
): { at: string; picture: Picture } | null {
	if (
		!issue.done ||
		INSIDE_RE.test(issue.title) ||
		issue.labels.some((label) => INSIDE_LABELS.has(label))
	) {
		return null;
	}
	for (const comment of issue.comments.toReversed()) {
		const hidden = NAMES_HIDDEN_RE.test(comment.body);
		const pictures = (
			trusted(comment.author) ? picturesOf(comment) : []
		).filter(({ url }) => LOOKED_AT.get(url) ?? hidden);
		const [picture] = pictures
			.toSorted((a, b) => size(a.alt) - size(b.alt))
			.flatMap(({ alt, url }) => {
				const text = altOf(alt, issue);
				return text ? [{ alt: text, url }] : [];
			});
		if (picture) {
			return { at: comment.createdAt, picture };
		}
		if (pictures.length > 0) {
			return null;
		}
	}
	return null;
}

/** New things before repairs, the newest issue first. */
const rank = (issue: Issue): number =>
	(issue.labels.includes("type:feature") ? 2 : 0) +
	(issue.labels.some((label) => label.endsWith("enhancement")) ? 1 : 0);

/** The pictures of every release, by tag. Each issue is in one release only. */
export function assign(
	releases: readonly Release[],
	issues: readonly Issue[],
	trusted: (login: string) => boolean
): Map<string, Picture[]> {
	const newest = releases.toSorted((a, b) =>
		b.publishedAt.localeCompare(a.publishedAt)
	);
	const found = new Map<string, Picture[]>(
		releases.map((release) => [release.tag, []])
	);
	const used = new Set<string>();
	const best = issues.toSorted(
		(a, b) => rank(b) - rank(a) || b.number - a.number
	);
	for (const issue of best) {
		const proof = proofOf(issue, trusted);
		const release =
			proof &&
			newest.find(
				({ issues: named, publishedAt }) =>
					publishedAt < proof.at && named.includes(issue.number)
			);
		const pictures = release && found.get(release.tag);
		if (
			proof &&
			pictures &&
			pictures.length < MAX_PICTURES &&
			!used.has(proof.picture.url)
		) {
			used.add(proof.picture.url);
			pictures.push(proof.picture);
		}
	}
	return found;
}

/** The notes with these pictures at the end, in place of the ones they had. */
export function withPictures(
	body: string,
	pictures: readonly Picture[]
): string {
	const text = body.replace(SECTION_RE, "").trimEnd();
	return pictures.length === 0
		? text
		: [
				text,
				START,
				"## Pictures",
				...pictures.map(({ alt, url }) => `![${alt}](${url})`),
				END,
			].join("\n\n");
}

async function ask(path: string, init: RequestInit = {}): Promise<unknown> {
	const res = await fetch(`${API}${path}`, {
		...init,
		headers: {
			accept: "application/vnd.github+json",
			authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
			"user-agent": "titan-release-pictures",
		},
	});
	if (!res.ok) {
		throw new Error(`GitHub answered ${res.status} for ${path}`);
	}
	return res.json();
}

interface ReleaseRow {
	body: string | null;
	draft: boolean;
	id: number;
	published_at: string | null;
	tag_name: string;
}

/** The commit messages of a release: since the one before it in its series. */
function messages(tag: string, before: string): string {
	const launcher = tag.startsWith("desktop-");
	const { exitCode, stderr, stdout } = spawnSync([
		"git",
		"log",
		"--format=%B",
		`refs/tags/${before}..refs/tags/${tag}`,
		"--",
		...(launcher ? ["apps/desktop"] : [".", ":(exclude)apps/desktop"]),
	]);
	if (exitCode !== 0) {
		throw new Error(`git log ${before}..${tag}: ${stderr.toString().trim()}`);
	}
	return stdout.toString();
}

/** The releases since `since`, each with the issues of its commits. */
async function readReleases(since: string): Promise<Release[]> {
	const rows: ReleaseRow[] = [];
	for (let page = 1; page <= 40; page += 1) {
		// The next page is only asked for when this one is all recent
		const next = (await ask(
			`/repos/${REPO}/releases?per_page=100&page=${page}`
		)) as ReleaseRow[];
		rows.push(...next);
		const last = next.findLast((row) => row.published_at)?.published_at;
		// A page more, for the release before the oldest one.
		if (next.length < 100 || (last && last < since)) {
			break;
		}
	}
	const out = rows
		.filter((row) => !row.draft && row.published_at)
		.toSorted((a, b) =>
			(b.published_at ?? "").localeCompare(a.published_at ?? "")
		);
	return out.flatMap((row, i) => {
		const series = SERIES_RE.exec(row.tag_name)?.[1];
		const before =
			series &&
			out
				.slice(i + 1)
				.find(({ tag_name: tag }) => tag.startsWith(`${series}-v`));
		return before && (row.published_at ?? "") >= since
			? [
					{
						body: row.body ?? "",
						id: row.id,
						issues: refsIn(messages(row.tag_name, before.tag_name)),
						publishedAt: row.published_at ?? "",
						tag: row.tag_name,
					},
				]
			: [];
	});
}

interface IssueNode {
	comments: {
		nodes: {
			author: { login: string } | null;
			body: string;
			createdAt: string;
		}[];
	};
	labels: { nodes: { name: string }[] };
	number: number;
	stateReason: string | null;
	title: string;
}

async function readIssues(numbers: readonly number[]): Promise<Issue[]> {
	const [owner, name] = REPO.split("/");
	const found: Issue[] = [];
	for (let i = 0; i < numbers.length; i += AT_ONCE) {
		const fields = numbers
			.slice(i, i + AT_ONCE)
			.map(
				(n) =>
					`i${n}: issueOrPullRequest(number: ${n}) { ... on Issue { number title stateReason labels(first: 20) { nodes { name } } comments(last: ${COMMENTS}) { nodes { author { login } body createdAt } } } }`
			);
		// A burst of requests is refused
		const { data } = (await ask("/graphql", {
			body: JSON.stringify({
				query: `{ repository(owner: "${owner}", name: "${name}") { ${fields.join(" ")} } }`,
			}),
			method: "POST",
		})) as { data?: { repository: Record<string, Partial<IssueNode> | null> } };
		if (!data) {
			throw new Error("GitHub sent no issues");
		}
		for (const node of Object.values(data.repository)) {
			// A pull request comes back empty, an unknown number as null.
			if (node?.number) {
				found.push({
					comments: (node.comments?.nodes ?? []).map((comment) => ({
						author: comment.author?.login ?? "",
						body: comment.body,
						createdAt: comment.createdAt,
					})),
					done: node.stateReason === "COMPLETED",
					labels: (node.labels?.nodes ?? []).map((label) => label.name),
					number: node.number,
					title: node.title ?? "",
				});
			}
		}
	}
	return found;
}

/** Of these people, the ones who can push to the repository. */
async function whoCanPush(logins: readonly string[]): Promise<Set<string>> {
	const can = new Set<string>();
	for (const login of logins) {
		// One or two people
		const answer = (await ask(
			`/repos/${REPO}/collaborators/${encodeURIComponent(login)}/permission`
		).catch(() => null)) as { permission?: string } | null;
		if (answer?.permission === "admin" || answer?.permission === "write") {
			can.add(login);
		}
	}
	return can;
}

/** The releases of the last days and the pictures each one gets. */
export async function plan(
	since: string
): Promise<{ pictures: Map<string, Picture[]>; releases: Release[] }> {
	const releases = await readReleases(since);
	const issues = await readIssues([
		...new Set(releases.flatMap((release) => release.issues)),
	]);
	const authors = new Set(
		issues.flatMap((issue) =>
			issue.comments
				.filter((comment) => picturesOf(comment).length > 0)
				.map((comment) => comment.author)
		)
	);
	const can = await whoCanPush([...authors]);
	return {
		pictures: assign(releases, issues, (login) => can.has(login)),
		releases,
	};
}

async function main(): Promise<void> {
	const days = Number(process.argv[2] || 4);
	if (!(days > 0 && days <= 60)) {
		throw new Error("days is a number from 1 to 60");
	}
	const since = new Date(Date.now() - days * DAY_MS).toISOString();
	const { pictures, releases } = await plan(since);
	let changed = 0;
	for (const release of releases) {
		const body = withPictures(release.body, pictures.get(release.tag) ?? []);
		if (body !== release.body.trimEnd()) {
			// GitHub refuses many writes at once
			await ask(`/repos/${REPO}/releases/${release.id}`, {
				body: JSON.stringify({ body }),
				method: "PATCH",
			});
			changed += 1;
		}
	}
	const shown = [...pictures.values()].filter((list) => list.length > 0).length;
	console.log(
		`${releases.length} releases since ${since}: ${shown} with pictures, ${changed} changed.`
	);
}

if (import.meta.main) {
	await main();
}
