"use client";

import {
	type LevelRole,
	ROLE_LEVELS,
	roleLevelNeed,
} from "@hype/contracts/role-levels";
import type {
	AdminRoleLevels,
	RoleLevelInput,
} from "@hype/contracts/role-levels-admin";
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
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { SimpleSelect } from "./simple-select";

/**
 * Gives a player a role level by hand (#1431, root): the level and a reason
 * for the staff log. It stays open when the save fails, so nothing typed is
 * lost.
 */
export function RoleLevelDialog({
	current,
	onOpenChange,
	onSaved,
	role,
	userId,
	userName,
}: {
	/** The level the picker starts at. */
	current: number;
	onOpenChange: (open: boolean) => void;
	onSaved: (data: AdminRoleLevels) => void;
	role: LevelRole;
	userId: string;
	userName: string;
}) {
	const { label, steps } = ROLE_LEVELS[role];
	const [value, setValue] = useState(String(current));
	const [reason, setReason] = useState("");
	const form = useFormErrors();
	const level = Number(value);
	const levelId = `role-level-${role}`;
	const reasonId = `role-level-reason-${role}`;
	const save = useMutation({
		mutationFn: (body: RoleLevelInput) =>
			api.put<AdminRoleLevels>(
				`/api/admin/users/${userId}/levels/${role}`,
				body
			),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (data) => {
			toast.success(`${label} level saved`);
			onSaved(data);
			onOpenChange(false);
		},
	});
	return (
		<Dialog onOpenChange={onOpenChange} open>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => save.mutate({ level, reason: reason.trim() }),
						() => ({
							[reasonId]:
								reason.trim().length >= MIN_REASON_LENGTH
									? null
									: "Give a reason for the audit log.",
						})
					)}
				>
					<DialogHeader>
						<DialogTitle>{`${label} level of ${userName}`}</DialogTitle>
						<DialogDescription>
							The player gets the badge and the title of this level. What
							titan.tf counts can raise it later, never lower it.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={levelId}>Level</FieldLabel>
						<div className="flex items-center gap-3">
							<StaffLevelBadge decorative kind={role} level={level} size={40} />
							<SimpleSelect
								className="min-w-0 flex-1"
								id={levelId}
								onChange={setValue}
								options={steps.map((step) => ({
									label: `${step.level}. ${step.name}`,
									value: String(step.level),
								}))}
								value={value}
							/>
						</div>
						<FieldDescription>
							{`Usual way: ${roleLevelNeed(role, level)}.`}
						</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor={reasonId}>Reason</FieldLabel>
						<Textarea
							id={reasonId}
							maxLength={500}
							onChange={(e) => {
								setReason(e.target.value);
								form.clear(reasonId);
							}}
							rows={3}
							value={reason}
							{...form.invalid(reasonId)}
						/>
						{form.error(reasonId)}
					</Field>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button disabled={save.isPending} type="submit">
							Save level
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
