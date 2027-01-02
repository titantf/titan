"use client";

import type { StaffEmail, StaffEmailResult } from "@hype/contracts/staff-email";
import { Button } from "@hype/ui/components/button";
import { MailCheckIcon, RefreshCwIcon, SendIcon } from "lucide-react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";

import {
	EmailStatePill,
	emailPath,
	resultSentence,
	useEmailChange,
} from "./email-state";

/** What a state means, for the address's owner ("you") or for an owner looking at it. */
function stateLine(email: StaffEmail, who: string | null): string {
	switch (email.state) {
		case "active":
			return `Mail to ${email.address} arrives at ${email.destination}.`;
		case "waiting":
			return who
				? `Waiting for ${who} to click the link Cloudflare sent to ${email.destination}.`
				: `Waiting for you to click the link Cloudflare sent to ${email.destination}.`;
		case "needs_sync":
			return `${email.destination} is verified, but Cloudflare's rule for ${email.address} is missing, off or points somewhere else.`;
		default:
			return email.match === "marker"
				? `Cloudflare forwards ${email.address} to ${email.destination} with a rule hype made earlier. An owner can link it back here; until then hype only shows it.`
				: `Cloudflare forwards ${email.address} to ${email.destination} with a rule set up by hand. An owner can link it here; until then hype only shows it.`;
	}
}

/**
 * One address: where it stands and what can be done next. `who` is the
 * member's name when an owner looks at someone else's address.
 */
export function AddressStatus({
	email,
	onRemoved,
	userId,
	who,
}: {
	email: StaffEmail;
	onRemoved?: () => void;
	/** Null: the viewer's own address (the /me routes). */
	userId: string | null;
	who: string | null;
}) {
	const path = emailPath(userId);
	const sync = useEmailChange(
		() => api.post<StaffEmailResult>(`${path}/sync`),
		(r) =>
			r.email?.state === "waiting"
				? "Still waiting: the link has not been clicked yet"
				: resultSentence(r.email)
	);
	const resend = useEmailChange(
		() => api.post<StaffEmailResult>(`${path}/resend`),
		() => `Cloudflare sent a new link to ${email.destination}`
	);
	// A rule set up outside hype is deleted from Cloudflare only on an owner's
	// explicit say-so (the owners' route with deleteOutsideRule).
	const outside = email.origin === "outside";
	const remove = useEmailChange(() =>
		outside
			? api.delete<StaffEmailResult>(emailPath(email.userId), {
					deleteOutsideRule: true,
				})
			: api.delete<StaffEmailResult>(path)
	);
	const busy = sync.isPending || resend.isPending || remove.isPending;

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
				<span className="break-all font-mono font-semibold text-lg">
					{email.address}
				</span>
				<EmailStatePill state={email.state} />
			</div>
			<p className="text-sm">{stateLine(email, who)}</p>
			{email.forwarding ? (
				<p className="text-muted-foreground text-sm">
					Right now Cloudflare forwards {email.forwarding.handle}
					{email.address.slice(email.address.indexOf("@"))}
					{email.forwarding.destination
						? ` to ${email.forwarding.destination}`
						: ""}
					.
				</p>
			) : null}
			{email.verifiedAt ? (
				<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
					<MailCheckIcon aria-hidden className="size-3.5" />
					{email.destination} verified {formatDateTime(email.verifiedAt)}
				</p>
			) : null}
			{email.claimed ? (
				<div className="flex flex-wrap gap-2">
					{email.state === "waiting" ? (
						<>
							<Button
								busy={busy}
								onClick={() => sync.mutate()}
								size="sm"
								variant="outline"
							>
								<RefreshCwIcon aria-hidden />
								Check again
							</Button>
							<Button
								busy={busy}
								onClick={() => resend.mutate()}
								size="sm"
								variant="outline"
							>
								<SendIcon aria-hidden />
								Send the link again
							</Button>
						</>
					) : null}
					{email.state === "needs_sync" ? (
						<Button busy={busy} onClick={() => sync.mutate()} size="sm">
							<RefreshCwIcon aria-hidden />
							Turn forwarding on
						</Button>
					) : null}
					{email.canRemove ? (
						<ConfirmButton
							busy={busy}
							confirmLabel="Remove address"
							description={
								outside
									? `The rule for ${email.address} was set up outside hype. Removing deletes it from Cloudflare, and mail to the address stops arriving.`
									: `Cloudflare stops forwarding ${email.address}. ${email.destination} stays verified on the Cloudflare account.`
							}
							destructive
							onConfirm={() =>
								remove.mutate(undefined, { onSuccess: () => onRemoved?.() })
							}
							title={`Remove ${email.address}?`}
						>
							Remove
						</ConfirmButton>
					) : null}
				</div>
			) : null}
		</div>
	);
}
