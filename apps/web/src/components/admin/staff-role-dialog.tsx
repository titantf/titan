"use client";

import type { StaffMeta } from "@hype/contracts/admin";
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
import { useMutation } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import {
	formatUtcDateTime,
	formatViewerDateTime,
	fromUtcInputValue,
	toUtcInputValue,
} from "@/lib/utc";

import { inDaysIso } from "./people/people-format";
import { immunitySummary, staffFlagsSummary } from "./people/sourcemod-flags";
import { SimpleSelect } from "./simple-select";

const ROLE_OPTIONS = [
	{ label: "Moderator", value: "mod" },
	{ label: "Admin", value: "admin" },
	{ label: "Owner (root)", value: "root" },
] as const;
type StaffRoleKey = (typeof ROLE_OPTIONS)[number]["value"];

/** "stops being a moderator". */
const ROLE_PHRASE: Record<string, string> = {
	admin: "an admin",
	mod: "a moderator",
	root: "an owner",
};

/** Quick choices for the end of a role; 0 days = permanent. */
const END_CHOICES = [
	{ days: 0, label: "Permanent" },
	{ days: 30, label: "30 days" },
	{ days: 90, label: "90 days" },
	{ days: 365, label: "1 year" },
] as const;

const END_FIELD = "staff-exp";

/** Why the typed end cannot be saved, or null. Empty = permanent. */
function endProblem(value: string): string | null {
	if (!value) {
		return null;
	}
	const iso = fromUtcInputValue(value);
	if (!iso) {
		return "Enter a full date and time, or choose Permanent.";
	}
	return new Date(iso).getTime() > Date.now()
		? null
		: "The end must be in the future.";
}

/** What the end field means, in one line under it. */
function EndPreview({ value }: { value: string }) {
	const iso = value ? fromUtcInputValue(value) : null;
	if (!iso) {
		return (
			<FieldDescription>
				{value
					? "Enter a full date and time."
					: "Permanent: the role stays until an owner removes it."}
			</FieldDescription>
		);
	}
	return (
		<FieldDescription>
			Ends {formatUtcDateTime(iso)}. Your time: {formatViewerDateTime(iso)}
		</FieldDescription>
	);
}

/** The flags in plain words, as typed. */
function FlagsPreview({ flags }: { flags: string }) {
	const typed = flags.trim();
	return (
		<FieldDescription>
			{typed
				? [staffFlagsSummary(typed), immunitySummary(typed)]
						.filter(Boolean)
						.join(" ")
				: "Empty uses the default, abcfjkot:80. The number after the colon is the immunity."}{" "}
			When you save, the letter of the chosen role is added and letters of a
			higher role are dropped.
		</FieldDescription>
	);
}

/** Add or edit a staff role (legacy manage.php). Root only. */
export function StaffRoleDialog({
	open,
	onOpenChange,
	userId,
	onDone,
	current,
	userName,
}: {
	current: StaffMeta | null;
	onDone: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	userId: string;
	userName: string;
}) {
	const formId = useId();
	const [role, setRole] = useState<StaffRoleKey>(
		ROLE_OPTIONS.find((r) => r.value === current?.role)?.value ?? "mod"
	);
	const [nickname, setNickname] = useState(current?.nickname ?? userName);
	const [flags, setFlags] = useState(current?.flags ?? "");
	// `datetime-local` value read as UTC; empty = permanent.
	const [ends, setEnds] = useState(toUtcInputValue(current?.expiresAt));
	const form = useFormErrors();
	const setEnd = (value: string) => {
		setEnds(value);
		form.clear(END_FIELD);
	};

	const save = useMutation({
		mutationFn: () =>
			api.put(`/api/admin/staff/${userId}`, {
				expiresAt: ends ? fromUtcInputValue(ends) : null,
				flags: flags.trim() || undefined,
				nickname: nickname.trim(),
				role,
			}),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: () => {
			toast.success("Role saved");
			onOpenChange(false);
			onDone();
		},
	});
	const remove = useMutation({
		mutationFn: (reason: string) =>
			api.delete(`/api/admin/staff/${userId}`, { reason }),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: () => {
			toast.success("Role removed");
			onOpenChange(false);
			onDone();
		},
	});

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{current
							? `Edit the role of ${userName}`
							: `Add ${userName} to the team`}
					</DialogTitle>
					<DialogDescription>
						One role per player. It works on the website and on the game
						servers, and comes with Titan Plus while it lasts.
					</DialogDescription>
				</DialogHeader>
				{/* The footer stays outside the form: the "Remove role" dialog has a
				    form of its own, and its submit must not reach this one. */}
				<form
					className="grid gap-4 sm:grid-cols-2"
					id={formId}
					noValidate
					onSubmit={form.onSubmit(
						() => save.mutate(),
						() => ({ [END_FIELD]: endProblem(ends) })
					)}
				>
					<Field>
						<FieldLabel htmlFor="staff-role">Role</FieldLabel>
						<SimpleSelect
							id="staff-role"
							onChange={setRole}
							options={ROLE_OPTIONS}
							value={role}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="staff-nick">Nickname</FieldLabel>
						<Input
							id="staff-nick"
							maxLength={64}
							onChange={(e) => setNickname(e.target.value)}
							value={nickname}
						/>
					</Field>
					<Field className="sm:col-span-2">
						<FieldLabel htmlFor="staff-flags">
							Game server flags (SourceMod)
						</FieldLabel>
						<Input
							autoCapitalize="none"
							autoComplete="off"
							className="tabular-nums"
							id="staff-flags"
							onChange={(e) => setFlags(e.target.value)}
							placeholder="abcfjkot:80"
							spellCheck={false}
							value={flags}
						/>
						<FlagsPreview flags={flags} />
					</Field>
					<Field className="sm:col-span-2">
						<FieldLabel htmlFor={END_FIELD}>Ends (UTC)</FieldLabel>
						<Input
							className="tabular-nums"
							id={END_FIELD}
							onChange={(e) => setEnd(e.target.value)}
							type="datetime-local"
							value={ends}
							{...form.invalid(END_FIELD)}
						/>
						<div className="flex flex-wrap gap-1.5">
							{END_CHOICES.map((choice) => (
								<Button
									key={choice.label}
									onClick={() =>
										setEnd(
											choice.days ? toUtcInputValue(inDaysIso(choice.days)) : ""
										)
									}
									size="sm"
									type="button"
									variant="outline"
								>
									{choice.label}
								</Button>
							))}
						</div>
						{form.error(END_FIELD) ?? <EndPreview value={ends} />}
					</Field>
				</form>
				<DialogFooter className="sm:justify-between">
					{current ? (
						<ReasonDialog
							confirmLabel="Remove role"
							description={`${userName} stops being ${ROLE_PHRASE[current.role] ?? "staff"} on the website and on the game servers at once. The reason goes in the staff audit log.`}
							destructive
							onConfirm={(reason) => remove.mutate(reason)}
							title={`Remove the staff role of ${userName}?`}
							trigger={
								<Button
									disabled={remove.isPending}
									type="button"
									variant="destructive"
								/>
							}
						>
							Remove role
						</ReasonDialog>
					) : (
						<span />
					)}
					<div className="flex gap-2">
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button disabled={save.isPending} form={formId} type="submit">
							Save role
						</Button>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
