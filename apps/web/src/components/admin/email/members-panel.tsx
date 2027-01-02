"use client";

import { byText } from "@hype/contracts/list-options";
import type {
	StaffEmailMember,
	StaffEmailResult,
} from "@hype/contracts/staff-email";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Link2Icon, UsersIcon } from "lucide-react";
import { useState } from "react";

import {
	ListTools,
	NoListMatch,
	useListTools,
} from "@/components/admin/kit/list-tools";
import type {
	ListFilter,
	ListSort,
} from "@/components/admin/kit/list-tools-rows";
import { Person } from "@/components/admin/kit/person";
import { RolePill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { api } from "@/lib/api-client";

import { AddressForm } from "./address-form";
import { AddressStatus } from "./address-status";
import { EmailStatePill, useEmailChange } from "./email-state";

/** Link the rule hype matched to this member (an owner confirms the guess). */
function LinkMatched({
	member,
	onLinked,
}: {
	member: StaffEmailMember;
	onLinked: () => void;
}) {
	const { email } = member;
	const link = useEmailChange(
		() =>
			api.post<StaffEmailResult>(
				`/api/admin/email/outside/${encodeURIComponent(email?.ruleId ?? "")}/link`,
				{ userId: member.id }
			),
		() => `${email?.address} is linked to ${member.name}`
	);
	if (!email?.ruleId) {
		return null;
	}
	return (
		<Button
			busy={link.isPending}
			onClick={() => link.mutate(undefined, { onSuccess: onLinked })}
			size="sm"
		>
			<Link2Icon aria-hidden />
			Link to {member.name}
		</Button>
	);
}

/** Everything an owner can do with one member's address. */
function ManageDialog({
	domain,
	member,
	onOpenChange,
	open,
	viewerId,
}: {
	domain: string;
	member: StaffEmailMember;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	viewerId: string;
}) {
	const { email } = member;
	const self = member.id === viewerId;
	const close = () => onOpenChange(false);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>
						{self ? "Your staff email" : `Staff email of ${member.name}`}
					</DialogTitle>
					<DialogDescription>
						Changes go to Cloudflare at once and into the staff audit log.
					</DialogDescription>
				</DialogHeader>
				{email ? (
					<AddressStatus
						email={email}
						onRemoved={close}
						userId={member.id}
						who={self ? null : member.name}
					/>
				) : null}
				{email && !email.claimed ? (
					<LinkMatched member={member} onLinked={close} />
				) : (
					<AddressForm
						domain={domain}
						initial={
							email
								? { destination: email.destination, handle: email.handle }
								: null
						}
						onSaved={close}
						owner={self ? null : member.name}
						userId={member.id}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}

function MemberRow({
	domain,
	member,
	viewerId,
}: {
	domain: string;
	member: StaffEmailMember;
	viewerId: string;
}) {
	const [open, setOpen] = useState(false);
	const { email } = member;
	return (
		<li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-tint p-3">
			<Person
				avatar={member.image}
				className="w-56"
				id={member.id}
				name={member.name}
				steamId={member.steamId}
				sub={member.nickname || undefined}
			/>
			<RolePill role={member.role} />
			<div className="min-w-0 flex-1 basis-64 space-y-0.5">
				{email ? (
					<>
						<div className="flex flex-wrap items-center gap-2">
							<span className="break-all font-mono text-sm">
								{email.address}
							</span>
							<EmailStatePill state={email.state} />
						</div>
						<p className="wrap-anywhere text-muted-foreground text-xs">
							to {email.destination}
						</p>
					</>
				) : (
					<span className="text-muted-foreground text-sm">No address</span>
				)}
			</div>
			<Button onClick={() => setOpen(true)} size="sm" variant="outline">
				{email ? "Manage" : "Set up"}
			</Button>
			{open ? (
				<ManageDialog
					domain={domain}
					member={member}
					onOpenChange={setOpen}
					open={open}
					viewerId={viewerId}
				/>
			) : null}
		</li>
	);
}

const FILTERS: readonly ListFilter<StaffEmailMember>[] = [
	{ label: "With an address", match: (m) => m.email !== null, value: "set" },
	{ label: "No address", match: (m) => m.email === null, value: "none" },
];

const SORTS: readonly ListSort<StaffEmailMember>[] = [
	{ label: "Rank", value: "rank" },
	{ compare: byText((row) => row.name), label: "Name", value: "name" },
];

const memberText = ({ email, name, nickname, role }: StaffEmailMember) =>
	[name, nickname, role, email?.address ?? "", email?.destination ?? ""].join(
		" "
	);

/** Owners only: every admin and owner with their address. */
export function MembersPanel({
	domain,
	members,
	viewerId,
}: {
	domain: string;
	members: StaffEmailMember[];
	viewerId: string;
}) {
	const { shown, tools } = useListTools({
		filters: FILTERS,
		rows: members,
		sorts: SORTS,
		textOf: memberText,
	});
	return (
		<Panel className="space-y-3" flush>
			<PanelTitle
				className="px-4 pt-4 md:px-5 md:pt-5"
				hint="Admins and owners. As an owner you can set, check and remove anyone's address."
				icon={UsersIcon}
				title="Everyone's addresses"
			/>
			<div className="px-4 md:px-5">
				<ListTools
					label="Search members"
					placeholder="Name or address"
					tools={tools}
				/>
				{shown.length === 0 ? (
					<NoListMatch noun="members" tools={tools} />
				) : null}
			</div>
			<ul className="space-y-1.5 px-2 pb-2 md:px-3 md:pb-3">
				{shown.map((member) => (
					<MemberRow
						domain={domain}
						key={member.id}
						member={member}
						viewerId={viewerId}
					/>
				))}
			</ul>
		</Panel>
	);
}
