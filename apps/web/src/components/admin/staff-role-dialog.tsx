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
import { DateField } from "@/components/core/date-field";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { ApiError, api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { formatViewerDateTime, toViewerInput } from "@/lib/utc";
import { zonePlace } from "@/lib/zone";
import { shiftInput } from "@/lib/zoned-input";

import { isAllServers, scopeProblem, scopeValue } from "./people/server-scope";
import { ServerScopePicker } from "./people/server-scope-picker";
import { parseStaffFlags, staffFlagsSummary } from "./people/sourcemod-flags";
import { StaffFlagPicker } from "./people/staff-flag-picker";
import {
	formatGrantFlags,
	ROLE_PRESETS,
	type StaffRoleKey,
	seenRole,
} from "./people/staff-presets";
import { SimpleSelect } from "./simple-select";

const ROLE_OPTIONS = [
	{ label: "Moderator", value: "mod" },
	{ label: "Admin", value: "admin" },
	{ label: "Owner (root)", value: "root" },
] as const;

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

const DAY_MS = 86_400_000;

const END_FIELD = "staff-exp";
const SCOPE_FIELD = "staff-servers";
const IMMUNITY_FIELD = "staff-immunity";

/** Why the typed end cannot be saved, or null. Empty = permanent. */
function endProblem(value: string, iso: string | null): string | null {
	if (!value) {
		return null;
	}
	if (!iso) {
		return "Enter a full date and time, or choose Permanent.";
	}
	return new Date(iso).getTime() > Date.now()
		? null
		: "The end must be in the future.";
}

/** What the end field means, in one line under it. */
function EndPreview({ iso, value }: { iso: string | null; value: string }) {
	if (!iso) {
		return (
			<FieldDescription>
				{value
					? "Enter a full date and time."
					: "Permanent: the role stays until an owner removes it."}
			</FieldDescription>
		);
	}
	return <FieldDescription>Ends {formatViewerDateTime(iso)}.</FieldDescription>;
}

/** What the ticked flags allow, and the stored form. */
function FlagsPreview({ stored }: { stored: string }) {
	return (
		<FieldDescription>
			{staffFlagsSummary(stored)} Saved as{" "}
			<span className="font-mono">{stored}</span>. Changing the role loads its
			preset.
		</FieldDescription>
	);
}

/** Why the immunity cannot be saved, or null. */
function immunityProblem(value: string): string | null {
	const n = Number(value);
	return value.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 100
		? null
		: "Enter a whole number from 0 to 100.";
}

/** The starting flags: the current grant, or the role's preset. */
function initialFlags(current: StaffMeta | null, role: StaffRoleKey) {
	if (!current) {
		const preset = ROLE_PRESETS[role];
		return { immunity: String(preset.immunity), letters: preset.letters };
	}
	const parsed = parseStaffFlags(current.flags);
	return {
		immunity: String(parsed.immunity ?? 0),
		letters: parsed.letters,
	};
}

/** Add or edit a staff role (legacy manage.php). Root only. */
export function StaffRoleDialog({
	open,
	onOpenChange,
	userId,
	onDone,
	current,
	initialRole,
	userName,
}: {
	current: StaffMeta | null;
	/** The role to start on, such as the one applied for; still to be saved. */
	initialRole?: StaffRoleKey;
	onDone: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	userId: string;
	userName: string;
}) {
	const formId = useId();
	const [role, setRole] = useState<StaffRoleKey>(
		initialRole ??
			ROLE_OPTIONS.find((r) => r.value === current?.role)?.value ??
			"mod"
	);
	// Another role than the one they have starts from its own preset.
	const [start] = useState(() =>
		initialFlags(
			initialRole && initialRole !== current?.role ? null : current,
			role
		)
	);
	const [nickname, setNickname] = useState(current?.nickname ?? userName);
	const [letters, setLetters] = useState(start.letters);
	const [immunity, setImmunity] = useState(start.immunity);
	const [allServers, setAllServers] = useState(isAllServers(current?.servers));
	const [picked, setPicked] = useState<string[]>(
		isAllServers(current?.servers) ? [] : (current?.servers ?? [])
	);
	const stored = formatGrantFlags(role, letters, Number(immunity) || 0);
	// Typed on the viewer's clock; empty = permanent.
	const ends = useZonedInput(current?.expiresAt);
	// The role as it was opened: the server refuses to undo a newer one.
	const [seen] = useState(current);
	const form = useFormErrors();
	const changeRole = (next: StaffRoleKey) => {
		setRole(next);
		setLetters(ROLE_PRESETS[next].letters);
		setImmunity(String(ROLE_PRESETS[next].immunity));
		form.clear(IMMUNITY_FIELD);
	};
	const setEnd = (value: string) => {
		ends.onChange(value);
		form.clear(END_FIELD);
	};

	const save = useMutation({
		mutationFn: () =>
			api.put(`/api/admin/staff/${userId}`, {
				expiresAt: ends.iso,
				flags: stored,
				nickname: nickname.trim(),
				role,
				seen: seen ? seenRole(seen) : undefined,
				servers: role === "root" ? ["*"] : scopeValue(allServers, picked),
			}),
		onError: (e) => {
			toast.error(errorMessage(e));
			if (e instanceof ApiError && e.status === 409) {
				// The page reads the newer role; the form keeps what is typed.
				onDone();
			}
		},
		onSuccess: () => {
			toast.success("Role saved. Online game servers reload their admins.");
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
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>
						{current
							? `Edit the role of ${userName}`
							: `Add ${userName} to the team`}
					</DialogTitle>
					<DialogDescription>
						One role per player. It works on the website, gives the ticked flags
						on the chosen game servers, and comes with Titan+ while it lasts.
						Every change goes in the staff audit log.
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
						() => ({
							[END_FIELD]: endProblem(ends.value, ends.iso),
							[IMMUNITY_FIELD]: immunityProblem(immunity),
							[SCOPE_FIELD]:
								role === "root" ? null : scopeProblem(allServers, picked),
						})
					)}
				>
					<Field>
						<FieldLabel htmlFor="staff-role">Role</FieldLabel>
						<SimpleSelect
							id="staff-role"
							onChange={changeRole}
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
						<FieldLabel id={`${formId}-flags`}>
							Game server flags (SourceMod)
						</FieldLabel>
						<StaffFlagPicker
							idPrefix={`${formId}-flag`}
							letters={letters}
							onChange={setLetters}
							role={role}
						/>
						<FlagsPreview stored={stored} />
					</Field>
					<Field>
						<FieldLabel htmlFor={IMMUNITY_FIELD}>
							Immunity (0 to 100)
						</FieldLabel>
						<Input
							className="tabular-nums"
							id={IMMUNITY_FIELD}
							inputMode="numeric"
							max={100}
							min={0}
							onChange={(e) => {
								setImmunity(e.target.value);
								form.clear(IMMUNITY_FIELD);
							}}
							type="number"
							value={immunity}
							{...form.invalid(IMMUNITY_FIELD)}
						/>
						{form.error(IMMUNITY_FIELD) ?? (
							<FieldDescription>
								Staff with a lower number cannot kick or ban this player.
							</FieldDescription>
						)}
					</Field>
					<Field className="sm:col-span-2">
						<FieldLabel htmlFor={END_FIELD}>
							Ends ({zonePlace(ends.zone)})
						</FieldLabel>
						<DateField
							id={END_FIELD}
							kind="datetime"
							onChange={setEnd}
							value={ends.value}
							{...form.invalid(END_FIELD)}
						/>
						<div className="flex flex-wrap gap-1.5">
							{END_CHOICES.map((choice) => (
								<Button
									key={choice.label}
									onClick={() =>
										setEnd(
											choice.days
												? shiftInput(
														toViewerInput(new Date(), ends.zone),
														choice.days * DAY_MS
													)
												: ""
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
						{form.error(END_FIELD) ?? (
							<EndPreview iso={ends.iso} value={ends.value} />
						)}
					</Field>
					<Field className="sm:col-span-2">
						<FieldLabel id={SCOPE_FIELD}>Game servers</FieldLabel>
						{role === "root" ? (
							<FieldDescription>
								Owners have every server, now and later.
							</FieldDescription>
						) : (
							<ServerScopePicker
								all={allServers}
								allHint="The flags work on every game server, now and later."
								error={form.error(SCOPE_FIELD)}
								idPrefix={`${formId}-scope`}
								onAllChange={(all) => {
									setAllServers(all);
									form.clear(SCOPE_FIELD);
								}}
								onPickedChange={(next) => {
									setPicked(next);
									form.clear(SCOPE_FIELD);
								}}
								picked={picked}
								someHint="Only on the modes and servers ticked below. Elsewhere this player has no flags."
							/>
						)}
					</Field>
				</form>
				{/* One row on phones too: "Remove role" is quiet and on the far side,
				    "Save role" is the wide one under the thumb. */}
				<DialogFooter className="flex-row items-center sm:justify-between">
					{current ? (
						<ReasonDialog
							confirmLabel="Remove role"
							description={`${userName} stops being ${ROLE_PHRASE[current.role] ?? "staff"} on the website and on the game servers at once. The reason goes in the staff audit log.`}
							destructive
							onConfirm={(reason) => remove.mutateAsync(reason)}
							title={`Remove the staff role of ${userName}?`}
							trigger={
								<Button
									busy={remove.isPending}
									className="text-destructive hover:bg-destructive/10 hover:text-destructive aria-expanded:text-destructive dark:hover:bg-destructive/10"
									type="button"
									variant="ghost"
								/>
							}
						>
							Remove role
						</ReasonDialog>
					) : null}
					<div className="ml-auto flex gap-2 max-md:flex-1">
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button
							busy={save.isPending}
							className="max-md:flex-1"
							form={formId}
							type="submit"
						>
							Save role
						</Button>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
