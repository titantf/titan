"use client";

import {
	LEVEL_ROLES,
	type LevelRole,
	ROLE_LEVELS,
	roleLevelName,
} from "@hype/contracts/role-levels";
import type {
	AdminRoleLevel,
	AdminRoleLevels,
} from "@hype/contracts/role-levels-admin";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ReasonDialog } from "@/components/core/reason-dialog";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";
import { QueryView } from "@/components/site/query-state";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { Panel, PanelTitle } from "./kit/surface";
import { RoleLevelDialog } from "./role-level-dialog";
import { formatDate } from "./shared";

/** Layout only, never shown. */
const SAMPLE: AdminRoleLevels = {
	roles: LEVEL_ROLES.map((role) => ({
		byHand: null,
		counted: 1,
		level: 1,
		role,
	})),
};

const levelsKey = (userId: string) =>
	["admin", "user", userId, "levels"] as const;

/** "Guardian, level 3", or "No level". */
const levelText = (role: LevelRole, level: number) =>
	level > 0 ? `${roleLevelName(role, level)}, level ${level}` : "No level";

function LevelRow({
	canEdit,
	onSaved,
	row,
	userId,
	userName,
}: {
	canEdit: boolean;
	onSaved: (data: AdminRoleLevels) => void;
	row: AdminRoleLevel;
	userId: string;
	userName: string;
}) {
	const { byHand, counted, level, role } = row;
	const { label } = ROLE_LEVELS[role];
	const [open, setOpen] = useState(false);
	const clear = useMutation({
		mutationFn: (reason: string) =>
			api.delete<AdminRoleLevels>(`/api/admin/users/${userId}/levels/${role}`, {
				reason,
			}),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (data) => {
			toast.success(`${label} level taken away`);
			onSaved(data);
		},
	});
	return (
		<li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
			<span className="grid size-10 shrink-0 place-items-center">
				{level > 0 ? (
					<StaffLevelBadge decorative kind={role} level={level} size={40} />
				) : (
					<span
						aria-hidden="true"
						className="size-8 rounded-full border border-border border-dashed"
					/>
				)}
			</span>
			<div className="min-w-0 flex-1 basis-52 text-sm">
				<p>
					<span className="font-semibold">{label}</span>{" "}
					<span className="text-muted-foreground">
						{levelText(role, level)}
					</span>
				</p>
				<p className="text-muted-foreground text-xs">
					{counted > 0
						? `Counted by titan.tf: level ${counted}.`
						: "Nothing counted by titan.tf yet."}
				</p>
				{byHand ? (
					<p className="break-words text-muted-foreground text-xs">
						{`Set by staff: level ${byHand.level}, by ${byHand.setBy.name}, ${formatDate(byHand.setAt)}. Reason: ${byHand.reason}`}
					</p>
				) : null}
			</div>
			{canEdit ? (
				<div className="flex flex-wrap gap-2">
					<Button
						aria-label={`${byHand ? "Change" : "Set"} the ${label} level`}
						disabled={clear.isPending}
						onClick={() => setOpen(true)}
						size="sm"
						variant="outline"
					>
						{byHand ? "Change" : "Set level"}
					</Button>
					{byHand ? (
						<ReasonDialog
							confirmLabel="Take away"
							description={
								counted > 0
									? `Takes away the level staff set. ${userName} keeps ${levelText(role, counted)}, which titan.tf counted.`
									: `${userName} loses the ${label} badge and title. Nothing was counted by titan.tf.`
							}
							destructive
							onConfirm={(reason) => clear.mutate(reason)}
							title={`Take away the ${label} level of ${userName}?`}
							trigger={
								<Button
									aria-label={`Take away the ${label} level`}
									disabled={clear.isPending}
									size="sm"
									variant="ghost"
								/>
							}
						>
							Take away
						</ReasonDialog>
					) : null}
				</div>
			) : null}
			{open ? (
				<RoleLevelDialog
					current={byHand?.level ?? Math.max(1, counted)}
					onOpenChange={setOpen}
					onSaved={onSaved}
					role={role}
					userId={userId}
					userName={userName}
				/>
			) : null}
		</li>
	);
}

/**
 * "Badges and levels" card on the admin player page (#1431): the player's
 * Contributor, Donor, Hero, YouTube and Twitch levels, what was counted and
 * what staff set. Root gives, changes and takes away a level with a reason;
 * everyone else sees them read-only.
 */
export function RoleLevelsPanel({
	canEdit,
	userId,
	userName,
}: {
	canEdit: boolean;
	userId: string;
	userName: string;
}) {
	const client = useQueryClient();
	const { data, error, refetch } = useQuery({
		queryFn: () =>
			api.get<AdminRoleLevels>(`/api/admin/users/${userId}/levels`),
		queryKey: levelsKey(userId),
	});
	const onSaved = (next: AdminRoleLevels) =>
		client.setQueryData(levelsKey(userId), next);
	return (
		<Panel>
			<PanelTitle
				hint="The higher of the counted level and the one staff set"
				title="Badges and levels"
			/>
			<QueryView
				className="mt-4"
				data={data}
				error={error}
				errorTitle="Couldn't load the levels"
				label="Loading the levels"
				onRetry={() => refetch()}
				sample={SAMPLE}
			>
				{({ roles }) => (
					<ul className="divide-y divide-border">
						{roles.map((row) => (
							<LevelRow
								canEdit={canEdit}
								key={row.role}
								onSaved={onSaved}
								row={row}
								userId={userId}
								userName={userName}
							/>
						))}
					</ul>
				)}
			</QueryView>
		</Panel>
	);
}
