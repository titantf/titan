"use client";

import {
	isReservedStaffHandle,
	type StaffEmailMember,
	type StaffEmailOutsideRule,
	type StaffEmailResult,
} from "@hype/contracts/staff-email";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { CloudIcon, Link2Icon, Trash2Icon } from "lucide-react";
import { useId, useState } from "react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { api } from "@/lib/api-client";

import { SimpleSelect } from "../simple-select";
import { useEmailChange } from "./email-state";
import { linkTarget } from "./link-target";

const outsidePath = (ruleId: string) =>
	`/api/admin/email/outside/${encodeURIComponent(ruleId)}`;

/** What the rule does, in one line. */
function actionLine(rule: StaffEmailOutsideRule): string {
	if (rule.action === "forward") {
		const to = rule.destination ?? "an address";
		return rule.verifiedAt
			? `Forwards to ${to}`
			: `Forwards to ${to} (not verified)`;
	}
	if (rule.action === "worker") {
		return `Runs the Worker ${rule.destination ?? ""}`.trim();
	}
	if (rule.action === "drop") {
		return "Drops the mail";
	}
	return `Action: ${rule.action}`;
}

/** Why a rule cannot become a member's address. */
function notLinkableReason(rule: StaffEmailOutsideRule): string {
	if (isReservedStaffHandle(rule.handle)) {
		return "Team mailbox";
	}
	if (rule.action !== "forward") {
		return "Not a forward";
	}
	return "Not a valid handle";
}

/** Link a rule to a member picked from the list. */
function LinkDialog({
	members,
	rule,
}: {
	members: StaffEmailMember[];
	rule: StaffEmailOutsideRule;
}) {
	const id = useId();
	const [open, setOpen] = useState(false);
	const [picked, setPicked] = useState<string | null>(null);
	const userId = linkTarget(members, picked);
	const link = useEmailChange(
		(target: string) =>
			api.post<StaffEmailResult>(`${outsidePath(rule.ruleId)}/link`, {
				userId: target,
			}),
		() => `${rule.address} is linked`
	);
	return (
		<>
			<Button
				disabled={members.length === 0}
				onClick={() => setOpen(true)}
				size="sm"
				variant="outline"
			>
				<Link2Icon aria-hidden />
				Link to a member
			</Button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Link {rule.address}</DialogTitle>
						<DialogDescription>
							The member then sees it as their address. The rule stays as it is
							in Cloudflare until it is changed here.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={id}>Member</FieldLabel>
						<SimpleSelect
							id={id}
							onChange={setPicked}
							options={members.map((m) => ({ label: m.name, value: m.id }))}
							value={userId}
						/>
					</Field>
					<DialogFooter>
						<Button onClick={() => setOpen(false)} variant="outline">
							Cancel
						</Button>
						<Button
							busy={link.isPending}
							disabled={!userId}
							onClick={() =>
								link.mutate(userId, { onSuccess: () => setOpen(false) })
							}
						>
							Link
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

/** Delete a rule hype did not create: the handle must be typed again. */
function DeleteRuleDialog({ rule }: { rule: StaffEmailOutsideRule }) {
	const id = useId();
	const [open, setOpen] = useState(false);
	const [typed, setTyped] = useState("");
	const remove = useEmailChange(
		() =>
			api.delete<StaffEmailResult>(outsidePath(rule.ruleId), {
				confirmHandle: typed.trim(),
			}),
		() => `The rule for ${rule.address} is deleted`
	);
	const matches = [rule.handle, rule.address].includes(
		typed.trim().toLowerCase()
	);
	return (
		<>
			<Button
				aria-label={`Delete the rule for ${rule.address}`}
				onClick={() => {
					setTyped("");
					setOpen(true);
				}}
				size="icon-sm"
				variant="ghost"
			>
				<Trash2Icon aria-hidden />
			</Button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Delete the rule for {rule.address}?</DialogTitle>
						<DialogDescription>
							It was set up outside hype. Cloudflare stops handling mail to{" "}
							{rule.address} at once; the catch-all rule takes it if there is
							one. This cannot be undone here.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={id}>Type {rule.handle} to confirm</FieldLabel>
						<Input
							autoCapitalize="none"
							autoComplete="off"
							id={id}
							onChange={(e) => setTyped(e.target.value)}
							spellCheck={false}
							value={typed}
						/>
						<FieldDescription>{actionLine(rule)}.</FieldDescription>
					</Field>
					<DialogFooter>
						<Button onClick={() => setOpen(false)} variant="outline">
							Cancel
						</Button>
						<Button
							busy={remove.isPending}
							disabled={!matches}
							onClick={() =>
								remove.mutate(undefined, { onSuccess: () => setOpen(false) })
							}
							variant="destructive"
						>
							Delete rule
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

function RuleRow({
	members,
	rule,
}: {
	members: StaffEmailMember[];
	rule: StaffEmailOutsideRule;
}) {
	const { suggestion } = rule;
	const link = useEmailChange(
		() =>
			api.post<StaffEmailResult>(`${outsidePath(rule.ruleId)}/link`, {
				userId: suggestion?.userId,
			}),
		() => `${rule.address} is linked to ${suggestion?.name ?? "the member"}`
	);
	return (
		<li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-tint p-3">
			<div className="min-w-0 flex-1 basis-64 space-y-0.5">
				<div className="flex flex-wrap items-center gap-2">
					<span className="break-all font-medium font-mono">
						{rule.address}
					</span>
					{rule.enabled ? null : <StatusPill tone="bad">Off</StatusPill>}
					{rule.linkable ? null : (
						<StatusPill>{notLinkableReason(rule)}</StatusPill>
					)}
				</div>
				<p className="text-muted-foreground text-sm">{actionLine(rule)}</p>
				<p className="wrap-anywhere text-muted-foreground text-xs">
					{rule.name}
				</p>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				{rule.linkable && suggestion ? (
					<Button
						busy={link.isPending}
						onClick={() => link.mutate()}
						size="sm"
						variant="outline"
					>
						<Link2Icon aria-hidden />
						Link to {suggestion.name}
					</Button>
				) : null}
				{rule.linkable && !suggestion ? (
					<LinkDialog members={members} rule={rule} />
				) : null}
				<DeleteRuleDialog rule={rule} />
			</div>
		</li>
	);
}

/** Owners only: the domain's rules that are nobody's hype address. */
export function OutsideRules({
	domain,
	members,
	rules,
}: {
	domain: string;
	members: StaffEmailMember[];
	rules: StaffEmailOutsideRule[];
}) {
	// Only members without a saved address can take a rule.
	const free = members.filter((m) => !m.email?.claimed);
	return (
		<Panel className="space-y-3" flush>
			<PanelTitle
				className="px-4 pt-4 md:px-5 md:pt-5"
				hint={`Rules for @${domain} made by hand in Cloudflare. hype never changes them unless you link or delete one here. The catch-all rule is not listed.`}
				icon={CloudIcon}
				title="Set up outside hype"
			/>
			{rules.length === 0 ? (
				<p className="px-4 pb-4 text-muted-foreground text-sm md:px-5">
					Every rule on {domain} is a hype address.
				</p>
			) : (
				<ul className="space-y-1.5 px-2 pb-2 md:px-3 md:pb-3">
					{rules.map((rule) => (
						<RuleRow key={rule.ruleId} members={free} rule={rule} />
					))}
				</ul>
			)}
		</Panel>
	);
}
