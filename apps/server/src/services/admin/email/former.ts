// Staff email after the role: only admins and owners have an address, so the
// address of somebody who is neither any more is removed with its Cloudflare
// rule. Runs when an owner changes or removes a role (routes/admin/staff.ts)
// and every hour for everybody (jobs/pkg-core.ts), which also covers roles
// that ran out, strikes, deleted accounts and a try Cloudflare did not answer.
import { hasRole } from "@hype/auth";
import { maskEmail } from "@hype/contracts/staff-email";
import { StaffEmailAliasModel, UserModel } from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import { type LogActor, logStaffAction } from "../logs";
import { deleteRule } from "./cloudflare";
import {
	type EmailRoutingContext,
	emailRoutingConfig,
	emailRoutingContext,
	notConfiguredReason,
} from "./config";
import { loadCloudflare, toRecord } from "./service";
import {
	type AliasRecord,
	type CloudflareState,
	findRule,
	markerUserId,
} from "./view";

/** Who the staff log names when no owner did it. */
const SYSTEM: LogActor = { id: null, name: "Staff email" };

interface UserLean {
	_id: unknown;
	name: string;
	role?: string | null;
	steamId?: string | null;
}

interface Former {
	label: string;
	record: AliasRecord;
}

/** Saved addresses of people who are no admin or owner now. */
async function formerRecords(userId?: string): Promise<Former[]> {
	const rows = await StaffEmailAliasModel.find(userId ? { userId } : {}).lean();
	if (rows.length === 0) {
		return [];
	}
	const records = rows.map(toRecord);
	const users = await UserModel.find(
		{ _id: { $in: records.map((r) => r.userId) } },
		{ name: 1, role: 1, steamId: 1 }
	).lean<UserLean[]>();
	const byId = new Map(users.map((u) => [String(u._id), u]));
	return records.flatMap((record) => {
		const user = byId.get(record.userId);
		if (user && hasRole(user.role, "admin")) {
			return [];
		}
		const label = user
			? `"${user.steamId ?? record.userId}" (${user.name})`
			: `a deleted account (${record.userId})`;
		return [{ label, record }];
	});
}

/** Delete the rules hype made for the address, then the saved row. */
async function removeOne(
	ctx: EmailRoutingContext,
	cf: CloudflareState,
	actor: LogActor,
	{ label, record }: Former
): Promise<void> {
	const saved = findRule(cf, record.ruleId);
	const rules = cf.rules.filter(
		(r) => r.id === saved?.id || markerUserId(r) === record.userId
	);
	for (const rule of rules) {
		// biome-ignore lint/performance/noAwaitInLoops: one rule in nearly every case; the row goes only after all of them
		await deleteRule(ctx, rule.id);
	}
	await StaffEmailAliasModel.deleteOne({ userId: record.userId });
	await logStaffAction(
		actor,
		`removed staff email ${record.handle}@${ctx.domain} (→ ${maskEmail(record.destination)}) of ${label}: no longer an admin or owner`
	);
}

/**
 * Remove the addresses of former admins and owners: of one user, or of
 * everybody. A rule set up by hand in Cloudflare is only ever deleted by an
 * owner who asks for it, so that one stays; when an owner just changed the
 * role (`actor`), the staff log says that it still forwards.
 *
 * Never throws: a role change must not fail because Cloudflare does not
 * answer. The row stays then, and the hourly run tries again.
 */
export async function endFormerStaffEmail({
	actor,
	userId,
}: {
	actor?: LogActor;
	userId?: string;
} = {}): Promise<number> {
	if (notConfiguredReason(emailRoutingConfig())) {
		return 0;
	}
	let removed = 0;
	const failed = (error: unknown) =>
		logEvent("warn", { action: "staff_email.end_failed", userId }, error);
	try {
		const former = await formerRecords(userId);
		if (former.length === 0) {
			return 0;
		}
		const ctx = emailRoutingContext();
		const byHand = former.find((f) => f.record.origin === "imported");
		if (actor && byHand) {
			await logStaffAction(
				actor,
				`left staff email ${byHand.record.handle}@${ctx.domain} of ${byHand.label} on: its Cloudflare rule was set up outside hype, an owner can delete it on the Staff email page`
			);
		}
		const ours = former.filter((f) => f.record.origin === "hype");
		if (ours.length === 0) {
			return 0;
		}
		const cf = await loadCloudflare(ctx);
		for (const one of ours) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: few rows, and Cloudflare limits how fast it is asked
				await removeOne(ctx, cf, actor ?? SYSTEM, one);
				removed += 1;
			} catch (error) {
				failed(error);
			}
		}
	} catch (error) {
		failed(error);
	}
	return removed;
}
