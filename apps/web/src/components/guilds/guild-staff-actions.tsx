"use client";

// Staff tools on a guild page: rename (mod), a new owner and disband (admin). The server
// checks the role again (requireRole) and writes the staff log.
import type { GuildDetail } from "@hype/contracts/guilds";
import {
	GUILD_RANK_LABELS,
	normalizeGuildName,
	normalizeGuildTag,
} from "@hype/contracts/guilds-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { SimpleSelect } from "@/components/admin/simple-select";
import {
	MIN_REASON_LENGTH,
	ReasonDialog,
} from "@/components/core/reason-dialog";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";

import { useGuildAction } from "./use-guild-action";

type Detail = GuildDetail;

/** The rename form. Made anew at each opening, so it starts from the guild as it is now. */
function RenameForm({
	detail,
	onClose,
}: {
	detail: Detail;
	onClose: () => void;
}) {
	const router = useRouter();
	const form = useFormErrors();
	const { guild } = detail;
	const [name, setName] = useState(guild.name);
	const [tag, setTag] = useState(guild.tag);
	const [reason, setReason] = useState("");
	const nextName = normalizeGuildName(name);
	const nextTag = normalizeGuildTag(tag);
	const rename = useGuildAction(
		() =>
			api.patch(`/api/guilds/admin/${guild.id}`, {
				reason: reason.trim(),
				...(nextName === guild.name ? {} : { name: nextName }),
				...(nextTag === guild.tag ? {} : { tag: nextTag }),
			}),
		{
			onDone: () => {
				onClose();
				if (nextTag !== guild.tag) {
					router.replace(`/guilds/${encodeURIComponent(nextTag)}` as Route);
				}
			},
			success: "Guild renamed.",
		}
	);
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => rename.mutate(),
				() => ({
					"staff-guild-name":
						nextName === guild.name && nextTag === guild.tag
							? "Change the name or the tag."
							: null,
					"staff-guild-reason":
						reason.trim().length >= MIN_REASON_LENGTH
							? null
							: "Give a reason for the audit log.",
				})
			)}
		>
			<DialogHeader>
				<DialogTitle>Rename guild (staff)</DialogTitle>
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor="staff-guild-name">Name</FieldLabel>
				<Input
					id="staff-guild-name"
					onChange={(e) => {
						setName(e.target.value);
						form.clear("staff-guild-name");
					}}
					value={name}
					{...form.invalid("staff-guild-name")}
				/>
				{form.error("staff-guild-name")}
			</Field>
			<Field>
				<FieldLabel htmlFor="staff-guild-tag">Tag</FieldLabel>
				<Input
					className="w-32 uppercase"
					id="staff-guild-tag"
					maxLength={5}
					onChange={(e) => {
						setTag(e.target.value);
						form.clear("staff-guild-name");
					}}
					value={tag}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor="staff-guild-reason">Reason</FieldLabel>
				<Textarea
					id="staff-guild-reason"
					maxLength={500}
					onChange={(e) => {
						setReason(e.target.value);
						form.clear("staff-guild-reason");
					}}
					rows={3}
					value={reason}
					{...form.invalid("staff-guild-reason")}
				/>
				{form.error("staff-guild-reason")}
			</Field>
			<DialogFooter>
				<Button onClick={onClose} type="button" variant="outline">
					Cancel
				</Button>
				<Button busy={rename.isPending} type="submit">
					Rename
				</Button>
			</DialogFooter>
		</form>
	);
}

/** Staff rename: new name and/or tag plus the reason for the audit log. */
export function StaffRename({ detail }: { detail: Detail }) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button size="sm" variant="outline" />}>
				Rename (staff)
			</DialogTrigger>
			<DialogContent>
				<RenameForm detail={detail} onClose={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

const OWNER = GUILD_RANK_LABELS.owner;

/** The form for a new owner, made anew at each opening. */
function NewOwnerForm({
	guildId,
	onClose,
	options,
}: {
	guildId: string;
	onClose: () => void;
	options: { label: string; value: string }[];
}) {
	const form = useFormErrors();
	const [userId, setUserId] = useState("");
	const [reason, setReason] = useState("");
	const give = useGuildAction(
		() =>
			api.post(`/api/guilds/admin/${guildId}/owner`, {
				reason: reason.trim(),
				userId,
			}),
		{
			onDone: onClose,
			success: `The guild has a new ${OWNER}.`,
		}
	);
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => give.mutate(),
				() => ({
					"staff-owner-member": userId ? null : "Pick a member.",
					"staff-owner-reason":
						reason.trim().length >= MIN_REASON_LENGTH
							? null
							: "Give a reason for the audit log.",
				})
			)}
		>
			<DialogHeader>
				<DialogTitle>New {OWNER} (staff)</DialogTitle>
				<DialogDescription>
					Only works while the {OWNER} is banned for good. They stay in the
					guild as an {GUILD_RANK_LABELS.officer}.
				</DialogDescription>
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor="staff-owner-member">Member</FieldLabel>
				<SimpleSelect
					className="w-full"
					id="staff-owner-member"
					onChange={(value) => {
						setUserId(value);
						form.clear("staff-owner-member");
					}}
					options={options}
					value={userId}
				/>
				{form.error("staff-owner-member")}
			</Field>
			<Field>
				<FieldLabel htmlFor="staff-owner-reason">Reason</FieldLabel>
				<Textarea
					id="staff-owner-reason"
					maxLength={500}
					onChange={(e) => {
						setReason(e.target.value);
						form.clear("staff-owner-reason");
					}}
					rows={3}
					value={reason}
					{...form.invalid("staff-owner-reason")}
				/>
				{form.error("staff-owner-reason")}
			</Field>
			<DialogFooter>
				<Button onClick={onClose} type="button" variant="outline">
					Cancel
				</Button>
				<Button busy={give.isPending} type="submit">
					Give the guild
				</Button>
			</DialogFooter>
		</form>
	);
}

/** Staff: the guild of an owner who is banned for good goes to a member (#3030). */
export function StaffNewOwner({ detail }: { detail: Detail }) {
	const [open, setOpen] = useState(false);
	const options = detail.members
		.filter((m) => m.rank !== "owner")
		.map((m) => ({
			label: `${m.name} (${GUILD_RANK_LABELS[m.rank]})`,
			value: m.userId,
		}));
	if (options.length === 0) {
		return null;
	}
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button size="sm" variant="outline" />}>
				New {OWNER} (staff)
			</DialogTrigger>
			<DialogContent>
				<NewOwnerForm
					guildId={detail.guild.id}
					onClose={() => setOpen(false)}
					options={options}
				/>
			</DialogContent>
		</Dialog>
	);
}

/** Staff disband: every member is told the reason. */
export function StaffDisband({ detail }: { detail: Detail }) {
	const router = useRouter();
	const disband = useGuildAction(
		(reason: string) =>
			api.delete(`/api/guilds/admin/${detail.guild.id}`, { reason }),
		{
			onDone: () => router.replace("/guilds"),
			success: "Guild disbanded.",
		}
	);
	return (
		<ReasonDialog
			confirmLabel="Disband"
			description="Every member is removed and told the reason. The guild's farm land goes too, with the crop still growing on it. This cannot be undone."
			destructive
			onConfirm={(reason) => disband.mutateAsync(reason)}
			title="Disband guild (staff)"
			trigger={
				<Button busy={disband.isPending} size="sm" variant="destructive" />
			}
		>
			Disband (staff)
		</ReasonDialog>
	);
}
