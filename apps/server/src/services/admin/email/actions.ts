// Staff email: sending Cloudflare's verification link again, removing an
// address, and the owner-only handling of rules set up outside hype (link
// one to a staff member, delete one). A rule hype did not create is only
// ever deleted by an owner who asked for exactly that rule.
import type { StaffEmail } from "@hype/contracts/staff-email";
import { maskEmail } from "@hype/contracts/staff-email";
import { StaffEmailAliasModel } from "@hype/db";

import { HttpError } from "../../../lib/errors";
import type { StaffActor } from "../logs";
import { logStaffAction } from "../logs";
import {
	createAddress,
	deleteAddress,
	deleteRule,
	ruleForwardTo,
} from "./cloudflare";
import { emailRoutingContext } from "./config";
import type { EmailTarget } from "./service";
import {
	assertEligible,
	loadCloudflare,
	loadRecord,
	personLabel,
	requireRecord,
	saveRecord,
} from "./service";
import type { Viewer } from "./view";
import {
	findAddress,
	findRule,
	linkableHandle,
	markerUserId,
	recordView,
	ruleHandle,
} from "./view";

/**
 * POST …/resend: Cloudflare has no "send again", so an unverified
 * destination is removed and added again, which mails a fresh link.
 */
export async function resendVerification(
	actor: StaffActor,
	target: EmailTarget,
	viewer: Viewer
): Promise<StaffEmail> {
	const ctx = emailRoutingContext();
	const record = await requireRecord(target.id);
	let cf = await loadCloudflare(ctx);
	const existing = findAddress(cf, record.destination);
	if (existing?.verified) {
		throw new HttpError(
			409,
			"ALREADY_VERIFIED",
			`${record.destination} is already verified; check again to turn forwarding on.`
		);
	}
	if (existing) {
		const inUse = cf.rules.some(
			(r) => ruleForwardTo(r) === existing.email && r.id !== record.ruleId
		);
		if (inUse) {
			throw new HttpError(
				409,
				"DESTINATION_IN_USE",
				"Another Cloudflare rule uses this destination, so it cannot be added again. Ask an owner to verify it in Cloudflare."
			);
		}
		await deleteAddress(ctx, existing.id);
	}
	const added = await createAddress(ctx, record.destination);
	cf = {
		...cf,
		addresses: [
			...cf.addresses.filter((a) => a.email !== record.destination),
			added,
		],
	};
	await logStaffAction(
		actor,
		`sent the Cloudflare verification link for staff email ${record.handle}@${ctx.domain} again to ${maskEmail(record.destination)}, ${personLabel(target, actor)}`
	);
	return recordView(record, cf, ctx.domain, viewer);
}

/**
 * DELETE …: remove an address and its Cloudflare rule. A rule set up outside
 * hype (linked by an owner) is only deleted by an owner who confirms it.
 */
export async function removeStaffEmail(
	actor: StaffActor,
	target: EmailTarget,
	{
		asOwner,
		deleteOutsideRule: confirmed = false,
	}: { asOwner: boolean; deleteOutsideRule?: boolean }
): Promise<void> {
	const ctx = emailRoutingContext();
	const record = await requireRecord(target.id);
	if (record.origin === "imported" && !asOwner) {
		throw new HttpError(
			403,
			"OWNER_ONLY",
			"This address was set up in Cloudflare outside hype; only an owner can remove it."
		);
	}
	if (record.origin === "imported" && !confirmed) {
		throw new HttpError(
			409,
			"CONFIRM_OUTSIDE_RULE",
			"This address was set up in Cloudflare outside hype. Confirm that its Cloudflare rule should be deleted."
		);
	}
	const cf = await loadCloudflare(ctx);
	const rule = findRule(cf, record.ruleId);
	if (rule) {
		await deleteRule(ctx, rule.id);
	}
	await StaffEmailAliasModel.deleteOne({ userId: target.id });
	await logStaffAction(
		actor,
		`removed staff email ${record.handle}@${ctx.domain} (→ ${maskEmail(record.destination)})${rule ? `, deleted Cloudflare rule ${rule.id}` : ""}${record.origin === "imported" ? " set up outside hype" : ""}, ${personLabel(target, actor)}`
	);
}

/** An unclaimed rule on the domain by id, or 404. */
async function outsideRule(ruleId: string) {
	const ctx = emailRoutingContext();
	const cf = await loadCloudflare(ctx);
	const rule = findRule(cf, ruleId);
	const handle = rule ? ruleHandle(rule, ctx.domain) : null;
	if (!(rule && handle)) {
		throw new HttpError(
			404,
			"RULE_NOT_FOUND",
			`No Cloudflare rule for a ${ctx.domain} address has this id.`
		);
	}
	const owner = await StaffEmailAliasModel.findOne(
		{ ruleId },
		{ userId: 1 }
	).lean();
	if (owner) {
		throw new HttpError(
			409,
			"RULE_LINKED",
			"This rule already belongs to a staff address; change or remove it there."
		);
	}
	return { cf, ctx, handle, rule };
}

/** POST /outside/:ruleId/link (owners): make a hand-made rule a member's address. */
export async function linkOutsideRule(
	actor: StaffActor,
	ruleId: string,
	target: EmailTarget,
	viewer: Viewer
): Promise<StaffEmail> {
	const { cf, ctx, handle, rule } = await outsideRule(ruleId);
	assertEligible(target);
	const destination = ruleForwardTo(rule);
	if (!(destination && linkableHandle(rule, ctx.domain))) {
		throw new HttpError(
			409,
			"RULE_NOT_LINKABLE",
			`${handle}@${ctx.domain} cannot be a staff address: only a forward of a handle that is not kept for a team mailbox can.`
		);
	}
	if (await loadRecord(target.id)) {
		throw new HttpError(
			409,
			"ALREADY_HAS_EMAIL",
			`${target.name} already has a staff address; remove it first.`
		);
	}
	const marker = markerUserId(rule);
	const saved = await saveRecord(target.id, actor, {
		destination,
		handle,
		origin: marker ? "hype" : "imported",
		ruleId: rule.id,
	});
	await logStaffAction(
		actor,
		`linked Cloudflare rule ${rule.id} (${handle}@${ctx.domain} → ${maskEmail(destination)}${marker ? "" : ", set up outside hype"}) as staff email of "${target.steamId ?? target.id}" (${target.name})`
	);
	return recordView(saved, cf, ctx.domain, viewer);
}

/**
 * DELETE /outside/:ruleId (owners): delete a rule no staff address uses. The
 * owner types its handle again; nothing else ever deletes such a rule.
 */
export async function deleteOutsideRule(
	actor: StaffActor,
	ruleId: string,
	confirmHandle: string
): Promise<void> {
	const { ctx, handle, rule } = await outsideRule(ruleId);
	const typed = confirmHandle.trim().toLowerCase();
	if (typed !== handle && typed !== `${handle}@${ctx.domain}`) {
		throw new HttpError(
			400,
			"CONFIRMATION_MISMATCH",
			`Type ${handle} to delete this rule.`
		);
	}
	await deleteRule(ctx, rule.id);
	const forward = ruleForwardTo(rule);
	await logStaffAction(
		actor,
		`deleted Cloudflare rule ${rule.id} (${handle}@${ctx.domain}${forward ? ` → ${maskEmail(forward)}` : ` (${rule.actions[0]?.type ?? "no action"})`}, "${rule.name}")`
	);
}
