// Staff email (Admin → People → Staff email): each admin's handle@titan.tf,
// forwarded by Cloudflare Email Routing to an inbox of their own. Admins
// manage their own address, owners (root) everyone's; every change is in the
// staff log. Cloudflare holds the live state, so every answer is computed
// from a fresh read of its rules and destination addresses.
//
// Setting an address: the destination is added to the Cloudflare account if
// it is new (Cloudflare mails it a verification link) and the routing rule is
// written once the destination is verified (Cloudflare refuses to forward to
// an unverified one). Until then the page shows "waiting" and a re-check
// (`syncStaffEmail`) writes the rule.
import { ADMIN_ROLE_PATTERN, hasRole } from "@hype/auth";
import {
	maskEmail,
	normalizeStaffHandle,
	type StaffEmail,
	type StaffEmailInput,
	type StaffEmailMember,
	type StaffEmailOverview,
	type StaffEmailStatus,
	staffHandleProblem,
} from "@hype/contracts/staff-email";
import { ProfileModel, StaffEmailAliasModel, UserModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { DomainError, HttpError, isDomainError } from "../../../lib/errors";
import { logStaffAction, type StaffActor } from "../logs";
import { staffGrantsBySteamId } from "../staff";
import {
	type CfRule,
	createAddress,
	createRule,
	listAddresses,
	listRules,
	ruleAddress,
	updateRule,
} from "./cloudflare";
import {
	type EmailRoutingContext,
	emailRoutingConfig,
	emailRoutingContext,
	notConfiguredReason,
} from "./config";
import {
	type AliasRecord,
	buildBoard,
	type CloudflareState,
	findAddress,
	findRule,
	hypeRuleName,
	markerUserId,
	recordView,
	ruleMatches,
	type StaffPerson,
	type Viewer,
} from "./view";

export interface EmailTarget extends StaffPerson {
	steamId: string | null;
}

interface UserLean {
	_id: unknown;
	image?: string | null;
	name: string;
	role?: string | null;
	steamId?: string | null;
}

const PEOPLE_LIMIT = 500;

export async function loadCloudflare(
	ctx: EmailRoutingContext
): Promise<CloudflareState> {
	const [rules, addresses] = await Promise.all([
		listRules(ctx),
		listAddresses(ctx),
	]);
	return { addresses, rules };
}

async function toPeople(users: UserLean[]): Promise<EmailTarget[]> {
	const [grants, profiles] = await Promise.all([
		staffGrantsBySteamId(users.flatMap((u) => u.steamId || [])),
		ProfileModel.find(
			{ userId: { $in: users.map((u) => String(u._id)) } },
			{ avatar: 1, userId: 1 }
		).lean<{ avatar?: string | null; userId: unknown }[]>(),
	]);
	const avatarOf = new Map(profiles.map((p) => [String(p.userId), p.avatar]));
	return users.map((u) => ({
		id: String(u._id),
		image: avatarOf.get(String(u._id)) || u.image || null,
		name: u.name,
		nickname: (u.steamId && grants.get(u.steamId)?.nickname) || "",
		role: u.role ?? "user",
		steamId: u.steamId ?? null,
	}));
}

/** Admins and owners, plus anyone else who still has a saved address. */
async function loadPeople(extraIds: string[]): Promise<EmailTarget[]> {
	const users = await UserModel.find(
		{
			$or: [
				{ role: { $regex: ADMIN_ROLE_PATTERN } },
				{ _id: { $in: extraIds } },
			],
		},
		{ image: 1, name: 1, role: 1, steamId: 1 }
	)
		.sort({ name: 1 })
		.limit(PEOPLE_LIMIT)
		.lean<UserLean[]>();
	return toPeople(users);
}

/** The user an address is for; 404 when unknown. */
export async function loadEmailTarget(userId: string): Promise<EmailTarget> {
	const user = await UserModel.findById(userId, {
		image: 1,
		name: 1,
		role: 1,
		steamId: 1,
	}).lean<UserLean>();
	if (!user) {
		throw new HttpError(404, "NOT_FOUND", "User not found");
	}
	const [person] = await toPeople([user]);
	if (!person) {
		throw new HttpError(404, "NOT_FOUND", "User not found");
	}
	return person;
}

/** Staff log label of the person an address is for. */
export const personLabel = (target: EmailTarget, actor: StaffActor) =>
	String(actor.id) === target.id
		? "their own"
		: `the one of "${target.steamId ?? target.id}" (${target.name})`;

export async function loadRecord(userId: string): Promise<AliasRecord | null> {
	const row = await StaffEmailAliasModel.findOne({ userId }).lean();
	return row ? toRecord(row) : null;
}

export function toRecord(row: {
	destination: string;
	handle: string;
	origin: string;
	ruleId?: string | null;
	updatedAt?: Date | null;
	userId: unknown;
}): AliasRecord {
	return {
		destination: row.destination,
		handle: row.handle,
		origin: row.origin === "imported" ? "imported" : "hype",
		ruleId: row.ruleId ?? null,
		updatedAt: row.updatedAt ?? null,
		userId: String(row.userId),
	};
}

const statusOf = (
	viewer: Viewer,
	domain: string,
	reason: string | null,
	error: string | null
): StaffEmailStatus => ({
	configured: reason === null,
	domain,
	error,
	reason:
		reason && !viewer.root
			? "An owner still has to connect staff email to Cloudflare."
			: reason,
});

/** GET /api/admin/email: the viewer's address; for owners everyone's too. */
export async function staffEmailOverview(
	viewer: Viewer
): Promise<StaffEmailOverview> {
	const config = emailRoutingConfig();
	const reason = notConfiguredReason(config);
	const empty = {
		canManageAll: viewer.root,
		members: [],
		mine: null,
		outside: [],
	};
	if (reason) {
		return { ...empty, status: statusOf(viewer, config.domain, reason, null) };
	}
	const ctx = emailRoutingContext();
	let cf: CloudflareState;
	try {
		cf = await loadCloudflare(ctx);
	} catch (error) {
		if (!isDomainError(error)) {
			throw error;
		}
		return {
			...empty,
			status: statusOf(viewer, ctx.domain, null, error.message),
		};
	}
	const rows = await StaffEmailAliasModel.find({}).lean();
	const records = rows.map(toRecord);
	const people = await loadPeople(records.map((r) => r.userId));
	const board = buildBoard(records, people, cf, ctx.domain, viewer);
	const members: StaffEmailMember[] = viewer.root
		? people.map((p) => ({
				email: board.byUser.get(p.id) ?? null,
				id: p.id,
				image: p.image,
				name: p.name,
				nickname: p.nickname,
				role: p.role,
				steamId: p.steamId,
			}))
		: [];
	const mine = board.byUser.get(viewer.id) ?? null;
	return {
		canManageAll: viewer.root,
		members,
		// A rule only guessed to be theirs: an admin sees where it goes, masked,
		// in case the guess is wrong.
		mine:
			mine && !mine.claimed && !viewer.root
				? { ...mine, destination: maskEmail(mine.destination) }
				: mine,
		outside: viewer.root ? board.outside : [],
		status: statusOf(viewer, ctx.domain, null, null),
	};
}

/** Only admins and owners have an address. */
export function assertEligible(target: EmailTarget) {
	if (!hasRole(target.role, "admin")) {
		throw new HttpError(
			409,
			"NOT_ADMIN",
			`${target.name} is not an admin or owner, so they cannot have a staff address.`
		);
	}
}

/** The rule now tied to an address: its saved rule, else a hype rule made for the user. */
function ownRule(
	cf: CloudflareState,
	record: AliasRecord | null,
	userId: string
): CfRule | null {
	return (
		findRule(cf, record?.ruleId ?? null) ??
		cf.rules.find((r) => markerUserId(r) === userId) ??
		null
	);
}

/** Replace (or add) one rule in a Cloudflare snapshot. */
const withRule = (cf: CloudflareState, rule: CfRule): CloudflareState => ({
	...cf,
	rules: [...cf.rules.filter((r) => r.id !== rule.id), rule],
});

/**
 * Make Cloudflare forward `address` to `destination` through `rule` (or a
 * new rule). A rule set up outside hype keeps its name and priority.
 */
export async function writeRule(
	ctx: EmailRoutingContext,
	cf: CloudflareState,
	rule: CfRule | null,
	want: { address: string; destination: string; origin: string; userId: string }
): Promise<{ cf: CloudflareState; rule: CfRule }> {
	if (rule && ruleMatches(rule, want.address, want.destination)) {
		return { cf, rule };
	}
	const name =
		rule && want.origin === "imported"
			? rule.name
			: hypeRuleName(want.address, want.userId);
	const input = { address: want.address, destination: want.destination, name };
	const saved = rule
		? await updateRule(ctx, rule.id, { ...input, priority: rule.priority })
		: await createRule(ctx, input);
	if (!saved.id) {
		throw new HttpError(
			502,
			"CLOUDFLARE_ERROR",
			"Cloudflare did not return the routing rule it wrote."
		);
	}
	return { cf: withRule(cf, saved), rule: saved };
}

function checkDestination(destination: string, domain: string) {
	if (destination.endsWith(`@${domain}`)) {
		throw new HttpError(
			400,
			"INVALID_DESTINATION",
			`Forward to an inbox outside ${domain}; a ${domain} address would forward to itself.`
		);
	}
}

async function assertHandleFree(
	cf: CloudflareState,
	handle: string,
	address: string,
	userId: string,
	own: CfRule | null
) {
	const taken = await StaffEmailAliasModel.exists({
		handle,
		userId: { $ne: userId },
	});
	if (taken) {
		throw new HttpError(
			409,
			"HANDLE_TAKEN",
			`${address} already belongs to another staff member.`
		);
	}
	const outside = cf.rules.find(
		(r) =>
			ruleAddress(r) === address &&
			r.id !== own?.id &&
			markerUserId(r) !== userId
	);
	if (outside) {
		throw new HttpError(
			409,
			"HANDLE_TAKEN",
			`${address} is already used by a Cloudflare rule set up outside hype. An owner can link that rule to its staff member.`
		);
	}
}

/** PUT /api/admin/email/me and /users/:userId: set or change an address. */
export async function setStaffEmail(
	actor: StaffActor,
	target: EmailTarget,
	input: StaffEmailInput,
	viewer: Viewer
): Promise<StaffEmail> {
	const ctx = emailRoutingContext();
	assertEligible(target);
	const handle = normalizeStaffHandle(input.handle, ctx.domain);
	const problem = staffHandleProblem(handle);
	if (problem) {
		throw new HttpError(400, "INVALID_HANDLE", problem);
	}
	const destination = input.destination.toLowerCase();
	checkDestination(destination, ctx.domain);
	const address = `${handle}@${ctx.domain}`;

	const record = await loadRecord(target.id);
	let cf = await loadCloudflare(ctx);
	let rule = ownRule(cf, record, target.id);
	await assertHandleFree(cf, handle, address, target.id, rule);

	let sentLink = false;
	if (!findAddress(cf, destination)) {
		const added = await createAddress(ctx, destination);
		cf = { ...cf, addresses: [...cf.addresses, added] };
		sentLink = true;
	}
	const origin = record?.origin ?? "hype";
	if (findAddress(cf, destination)?.verified) {
		({ cf, rule } = await writeRule(ctx, cf, rule, {
			address,
			destination,
			origin,
			userId: target.id,
		}));
	}
	const saved = await saveRecord(target.id, actor, {
		destination,
		handle,
		origin,
		ruleId: rule?.id ?? null,
	});
	const view = recordView(saved, cf, ctx.domain, viewer);
	const note =
		view.state === "active"
			? "forwarding"
			: `waiting for verification${sentLink ? ", Cloudflare sent the link" : ""}`;
	await logStaffAction(
		actor,
		`set staff email ${address} → ${maskEmail(destination)} (${note}), ${personLabel(target, actor)}`
	);
	return view;
}

export async function saveRecord(
	userId: string,
	actor: StaffActor,
	fields: Pick<AliasRecord, "destination" | "handle" | "origin" | "ruleId">
): Promise<AliasRecord> {
	try {
		const row = await StaffEmailAliasModel.findOneAndUpdate(
			{ userId },
			{ $set: { ...fields, updatedBy: actor.id } },
			{ returnDocument: "after", upsert: true }
		).lean();
		if (!row) {
			throw new Error("staff email row missing after upsert");
		}
		return toRecord(row);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
			throw new DomainError(
				409,
				"HANDLE_TAKEN",
				`${fields.handle} was just taken by another staff member.`,
				undefined,
				{ cause: error }
			);
		}
		throw error;
	}
}

/** The saved address of a user, or 404 NO_STAFF_EMAIL. */
export async function requireRecord(userId: string): Promise<AliasRecord> {
	const record = await loadRecord(userId);
	if (!record) {
		throw new HttpError(
			404,
			"NO_STAFF_EMAIL",
			"There is no staff address to change yet."
		);
	}
	return record;
}

/**
 * POST …/sync: read Cloudflare again; once the destination is verified, write
 * the routing rule (or repair one that was changed or turned off).
 */
export async function syncStaffEmail(
	actor: StaffActor,
	target: EmailTarget,
	viewer: Viewer
): Promise<StaffEmail> {
	const ctx = emailRoutingContext();
	const record = await requireRecord(target.id);
	let cf = await loadCloudflare(ctx);
	const address = `${record.handle}@${ctx.domain}`;
	let rule = ownRule(cf, record, target.id);
	const before = recordView(record, cf, ctx.domain, viewer).state;
	if (findAddress(cf, record.destination)?.verified) {
		await assertHandleFree(cf, record.handle, address, target.id, rule);
		({ cf, rule } = await writeRule(ctx, cf, rule, {
			address,
			destination: record.destination,
			origin: record.origin,
			userId: target.id,
		}));
	}
	let saved = record;
	if ((rule?.id ?? null) !== record.ruleId) {
		saved = await saveRecord(target.id, actor, {
			destination: record.destination,
			handle: record.handle,
			origin: record.origin,
			ruleId: rule?.id ?? null,
		});
	}
	const view = recordView(saved, cf, ctx.domain, viewer);
	let outcome = "still waiting for verification";
	if (view.state === "active") {
		outcome = before === "active" ? "already forwarding" : "forwarding is on";
	}
	await logStaffAction(
		actor,
		`checked staff email ${address}: ${outcome}, ${personLabel(target, actor)}`
	);
	return view;
}
