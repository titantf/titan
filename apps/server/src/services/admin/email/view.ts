// Staff email, pure part: join what hype saved (one row per staff member)
// with what Cloudflare holds (routing rules, destination addresses) into the
// page's view, and tie rules set up by hand in Cloudflare to staff members
// where that is obvious. No database, no network: tested on plain data.
import type {
	StaffEmail,
	StaffEmailMatch,
	StaffEmailOutsideRule,
	StaffEmailState,
} from "@hype/contracts/staff-email";
import {
	isReservedStaffHandle,
	staffHandleProblem,
} from "@hype/contracts/staff-email";
import type { CfAddress, CfRule } from "./cloudflare";
import { ruleAddress, ruleForwardTo } from "./cloudflare";

export interface AliasRecord {
	destination: string;
	handle: string;
	origin: "hype" | "imported";
	ruleId: string | null;
	updatedAt: Date | null;
	userId: string;
}

export interface StaffPerson {
	id: string;
	image: string | null;
	name: string;
	nickname: string;
	role: string;
}

export interface CloudflareState {
	addresses: CfAddress[];
	rules: CfRule[];
}

export interface Viewer {
	id: string;
	root: boolean;
}

const RULE_PREFIX = "hype staff email: ";
const RULE_MARKER = /\(user (?<userId>[a-f0-9]{24})\)$/u;

/** Name of a rule hype creates; names the user so a lost row can be found again. */
export const hypeRuleName = (address: string, userId: string): string =>
	`${RULE_PREFIX}${address} (user ${userId})`;

/** The user a hype-created rule was made for; null for any other rule. */
export function markerUserId(rule: CfRule): string | null {
	if (!rule.name.startsWith(RULE_PREFIX)) {
		return null;
	}
	return RULE_MARKER.exec(rule.name)?.[1] ?? null;
}

/** Local part of a rule's address on `domain`; null for other domains and the catch-all. */
export function ruleHandle(rule: CfRule, domain: string): string | null {
	const address = ruleAddress(rule);
	const suffix = `@${domain}`;
	if (!address?.endsWith(suffix)) {
		return null;
	}
	return address.slice(0, -suffix.length) || null;
}

const iso = (date: Date | null | undefined) =>
	date ? new Date(date).toISOString() : null;

export const findAddress = (cf: CloudflareState, email: string) =>
	cf.addresses.find((a) => a.email === email.toLowerCase()) ?? null;

export const findRule = (cf: CloudflareState, id: string | null) =>
	id ? (cf.rules.find((r) => r.id === id) ?? null) : null;

/** Whether `rule` forwards `handle@domain` to `destination` and is on. */
export function ruleMatches(
	rule: CfRule | null,
	address: string,
	destination: string
): boolean {
	return Boolean(
		rule?.enabled &&
			ruleAddress(rule) === address &&
			ruleForwardTo(rule) === destination
	);
}

function stateOf(verified: boolean, ruleOk: boolean): StaffEmailState {
	if (!verified) {
		return "waiting";
	}
	return ruleOk ? "active" : "needs_sync";
}

/** A saved address as the page shows it. */
export function recordView(
	record: AliasRecord,
	cf: CloudflareState,
	domain: string,
	viewer: Viewer
): StaffEmail {
	const address = `${record.handle}@${domain}`;
	const destination = findAddress(cf, record.destination);
	const rule = findRule(cf, record.ruleId);
	const ruleOk = ruleMatches(rule, address, record.destination);
	const current = rule?.enabled ? ruleHandle(rule, domain) : null;
	const own = record.userId === viewer.id;
	return {
		address,
		canRemove: viewer.root || (own && record.origin === "hype"),
		claimed: true,
		destination: record.destination,
		forwarding:
			rule && current && !ruleOk
				? { destination: ruleForwardTo(rule), handle: current }
				: null,
		handle: record.handle,
		match: record.origin === "hype" ? "hype" : "linked",
		origin: record.origin === "hype" ? "hype" : "outside",
		ruleId: rule ? rule.id : null,
		state: stateOf(Boolean(destination?.verified), ruleOk),
		updatedAt: iso(record.updatedAt),
		userId: record.userId,
		verificationSent: Boolean(destination),
		verifiedAt: destination?.verified ?? null,
	};
}

/** A rule set up outside hype (or a hype rule whose row is gone), matched to a member. */
function matchedView(
	rule: CfRule,
	handle: string,
	userId: string,
	match: StaffEmailMatch,
	cf: CloudflareState,
	domain: string
): StaffEmail {
	const forward = ruleForwardTo(rule) ?? "";
	const destination = forward ? findAddress(cf, forward) : null;
	return {
		address: `${handle}@${domain}`,
		canRemove: false,
		claimed: false,
		destination: forward,
		forwarding: null,
		handle,
		match,
		origin: match === "marker" ? "hype" : "outside",
		ruleId: rule.id,
		state: "outside_only",
		updatedAt: null,
		userId,
		verificationSent: Boolean(destination),
		verifiedAt: destination?.verified ?? null,
	};
}

/** Whether a rule could become an admin's address (forward, a valid handle, not reserved). */
export function linkableHandle(rule: CfRule, domain: string): string | null {
	const handle = ruleHandle(rule, domain);
	if (!handle || ruleForwardTo(rule) === null) {
		return null;
	}
	if (staffHandleProblem(handle) || isReservedStaffHandle(handle)) {
		return null;
	}
	return handle;
}

const simple = (value: string) => value.trim().toLowerCase();

interface Guess {
	match: StaffEmailMatch;
	userId: string;
}

/**
 * The one staff member a rule obviously belongs to: the user a hype rule
 * names, else the only member whose staff nickname, else display name, is
 * the handle. Null when nobody (or more than one) fits.
 */
function guessOwner(
	rule: CfRule,
	handle: string,
	people: StaffPerson[]
): Guess | null {
	const marker = markerUserId(rule);
	if (marker) {
		return people.some((p) => p.id === marker)
			? { match: "marker", userId: marker }
			: null;
	}
	for (const [match, key] of [
		["nickname", (p: StaffPerson) => p.nickname],
		["name", (p: StaffPerson) => p.name],
	] as const) {
		const hits = people.filter((p) => key(p) && simple(key(p)) === handle);
		if (hits.length === 1 && hits[0]) {
			return { match, userId: hits[0].id };
		}
		if (hits.length > 1) {
			return null;
		}
	}
	return null;
}

export interface StaffEmailBoard {
	/** Address per user id: saved ones, then obvious matches of outside rules. */
	byUser: Map<string, StaffEmail>;
	outside: StaffEmailOutsideRule[];
}

interface Pending {
	guess: Guess | null;
	handle: string;
	rule: CfRule;
}

/** The domain's rules nobody saved, each with its guessed owner (if linkable). */
function unclaimedRules(
	cf: CloudflareState,
	domain: string,
	claimed: Set<string>,
	free: StaffPerson[]
): Pending[] {
	const pending: Pending[] = [];
	for (const rule of cf.rules) {
		const handle = ruleHandle(rule, domain);
		if (handle && !claimed.has(rule.id)) {
			const linkable = linkableHandle(rule, domain) !== null;
			const guess = linkable ? guessOwner(rule, handle, free) : null;
			pending.push({ guess, handle, rule });
		}
	}
	// Two rules pointing at one person is not obvious: both stay unmatched.
	const counts = new Map<string, number>();
	for (const { guess } of pending) {
		if (guess) {
			counts.set(guess.userId, (counts.get(guess.userId) ?? 0) + 1);
		}
	}
	return pending.map((p) =>
		p.guess && counts.get(p.guess.userId) !== 1 ? { ...p, guess: null } : p
	);
}

/** Where a rule sends mail: the forward address, or the Worker's name. */
function ruleTarget(rule: CfRule): string | null {
	const forward = ruleForwardTo(rule);
	if (forward) {
		return forward;
	}
	const [first] = rule.actions;
	return first?.type === "worker" ? (first.value?.[0] ?? null) : null;
}

function outsideView(
	{ handle, rule }: Pending,
	person: StaffPerson | null,
	cf: CloudflareState,
	domain: string
): StaffEmailOutsideRule {
	const forward = ruleForwardTo(rule);
	return {
		action: rule.actions[0]?.type ?? "none",
		address: `${handle}@${domain}`,
		destination: ruleTarget(rule),
		enabled: rule.enabled,
		handle,
		linkable: linkableHandle(rule, domain) !== null,
		name: rule.name,
		ruleId: rule.id,
		suggestion: person ? { name: person.name, userId: person.id } : null,
		verifiedAt: forward ? (findAddress(cf, forward)?.verified ?? null) : null,
	};
}

/**
 * Everything on the page: each member's address (saved, or an outside rule
 * that obviously is theirs) and the domain's other rules.
 */
export function buildBoard(
	records: AliasRecord[],
	people: StaffPerson[],
	cf: CloudflareState,
	domain: string,
	viewer: Viewer
): StaffEmailBoard {
	const byUser = new Map<string, StaffEmail>();
	const claimed = new Set<string>();
	for (const record of records) {
		byUser.set(record.userId, recordView(record, cf, domain, viewer));
		if (record.ruleId) {
			claimed.add(record.ruleId);
		}
	}
	// Free people: staff without a saved address (a guess may only go to them).
	const free = people.filter((p) => !byUser.has(p.id));
	const outside: StaffEmailOutsideRule[] = [];
	for (const pending of unclaimedRules(cf, domain, claimed, free)) {
		const { guess, handle, rule } = pending;
		if (guess) {
			byUser.set(
				guess.userId,
				matchedView(rule, handle, guess.userId, guess.match, cf, domain)
			);
		}
		const person = guess
			? (people.find((p) => p.id === guess.userId) ?? null)
			: null;
		outside.push(outsideView(pending, person, cf, domain));
	}
	outside.sort((a, b) => a.handle.localeCompare(b.handle));
	return { byUser, outside };
}
