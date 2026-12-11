"use client";

// Staff tools on a guild page: rename (mod) and disband (admin). The server
// checks the role again (requireRole) and writes the staff log.
import type { GuildDetail } from "@hype/contracts/guilds";
import {
	normalizeGuildName,
	normalizeGuildTag,
} from "@hype/contracts/guilds-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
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

import {
	MIN_REASON_LENGTH,
	ReasonDialog,
} from "@/components/core/reason-dialog";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";

import { useGuildAction } from "./use-guild-action";

type Detail = GuildDetail;

/** Staff rename: new name and/or tag plus the reason for the audit log. */
export function StaffRename({ detail }: { detail: Detail }) {
	const router = useRouter();
	const form = useFormErrors();
	const { guild } = detail;
	const [open, setOpen] = useState(false);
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
				setOpen(false);
				setReason("");
				if (nextTag !== guild.tag) {
					router.replace(`/guilds/${encodeURIComponent(nextTag)}` as Route);
				}
			},
			success: "Guild renamed.",
		}
	);
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button size="sm" variant="outline" />}>
				Rename (staff)
			</DialogTrigger>
			<DialogContent>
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
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button disabled={rename.isPending} type="submit">
							Rename
						</Button>
					</DialogFooter>
				</form>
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
			description="Every member is removed and told the reason. This cannot be undone."
			destructive
			onConfirm={(reason) => disband.mutate(reason)}
			title="Disband guild (staff)"
			trigger={<Button size="sm" variant="destructive" />}
		>
			Disband (staff)
		</ReasonDialog>
	);
}
