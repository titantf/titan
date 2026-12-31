"use client";

import {
	type FixedStaffActions,
	isStaffAccessRole,
	STAFF_ACCESS,
	STAFF_ACCESS_KEYS,
	STAFF_ACCESS_ROLES,
	type StaffAccessChange,
	type StaffAccessKey,
	type StaffAccessRole,
	type StaffAccessRow,
	type StaffAccessView,
	type StaffAction,
} from "@hype/contracts/staff-access";
import { STAFF_ACCESS_TEXT } from "@hype/contracts/staff-access-text";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@hype/ui/components/accordion";
import { Badge } from "@hype/ui/components/badge";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { toastError } from "@/components/commerce/use-api-error";
import { ReasonDialog } from "@/components/core/reason-dialog";
import {
	OptionSelect,
	SettingRow,
	SettingsCard,
} from "@/components/core/setting-controls";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

const PATH = "/api/admin/access";
const ACCESS_KEY = ["admin", "access"] as const;

const ROLE_WORDS: Record<StaffAccessRole, string> = {
	admin: "Admins and up",
	mod: "Moderators and up",
	root: "Owners only",
};

const ROLE_OPTIONS = STAFF_ACCESS_ROLES.map((value) => ({
	label: ROLE_WORDS[value],
	value,
}));

/** Layout only, never shown: every feature at its built-in role. */
const SAMPLE: StaffAccessView = {
	features: STAFF_ACCESS_KEYS.map((key) => ({
		actions: [],
		default: STAFF_ACCESS[key].role,
		key,
		role: STAFF_ACCESS[key].role,
	})),
	fixed: [{ actions: [], area: "Users" }],
};

interface Change extends StaffAccessChange {
	reason: string;
}

function ActionList({ actions }: { actions: StaffAction[] }) {
	return (
		<ul className="list-disc space-y-1 pl-5 text-muted-foreground text-sm">
			{actions.map(({ id, summary }) => (
				<li className="break-words" key={id}>
					{summary}
				</li>
			))}
		</ul>
	);
}

/** One feature: who may use it, and for owners the menu that changes it. */
function FeatureRow({
	onPick,
	owner,
	row,
	saving,
}: {
	onPick: (role: StaffAccessRole) => void;
	owner: boolean;
	row: StaffAccessRow;
	/** The role being saved for this feature right now. */
	saving: StaffAccessRole | null;
}) {
	const { description, label } = STAFF_ACCESS_TEXT[row.key];
	const changed = row.role !== row.default;
	return (
		<div>
			<SettingRow
				badge={changed ? <Badge variant="outline">Changed</Badge> : null}
				description={
					changed
						? `${description} Default: ${ROLE_WORDS[row.default]}.`
						: description
				}
				id={`access-${row.key}`}
				label={label}
			>
				{owner ? (
					<OptionSelect
						aria-label={`Who may use ${label}`}
						disabled={saving !== null}
						onChange={(role) => {
							if (isStaffAccessRole(role) && role !== row.role) {
								onPick(role);
							}
						}}
						options={ROLE_OPTIONS}
						value={saving ?? row.role}
					/>
				) : (
					<span className="text-sm">{ROLE_WORDS[row.role]}</span>
				)}
			</SettingRow>
			{row.actions.length > 0 ? (
				<Accordion className="pb-2">
					<AccordionItem value={row.key}>
						<AccordionTrigger className="text-muted-foreground">
							What this includes
						</AccordionTrigger>
						<AccordionContent>
							<ActionList actions={row.actions} />
						</AccordionContent>
					</AccordionItem>
				</Accordion>
			) : null}
		</div>
	);
}

/** Actions with a fixed role: one line per part of the site, by role inside. */
function FixedList({ areas }: { areas: FixedStaffActions[] }) {
	return (
		<Accordion>
			{areas.map(({ actions, area }) => {
				const roles = STAFF_ACCESS_ROLES.flatMap((role) => {
					const own = actions.filter((action) => action.role === role);
					return own.length > 0 ? [{ own, role }] : [];
				});
				return (
					<AccordionItem key={area} value={area}>
						<AccordionTrigger>
							<span className="min-w-0 pr-3">
								<span className="block break-words">{area}</span>
								<span className="block font-normal text-muted-foreground text-xs">
									{roles.map(({ role }) => ROLE_WORDS[role]).join(", ")}
								</span>
							</span>
						</AccordionTrigger>
						<AccordionContent>
							<div className="space-y-3">
								{roles.map(({ own, role }) => (
									<div className="space-y-1" key={role}>
										<p className="font-medium text-sm">{ROLE_WORDS[role]}</p>
										<ActionList actions={own} />
									</div>
								))}
							</div>
						</AccordionContent>
					</AccordionItem>
				);
			})}
		</Accordion>
	);
}

/**
 * /admin/staff/access: the features whose role the owner can change, then
 * every other staff action with its fixed role. Both come from the guards on
 * the API's own routes (apps/server/src/lib/staff-routes.ts).
 */
export function StaffAccessPanel({
	initial,
	owner,
}: {
	/** Read with the page; null when that failed, and the panel reads it. */
	initial: StaffAccessView | null;
	owner: boolean;
}) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [picked, setPicked] = useState<StaffAccessChange | null>(null);
	const [asking, setAsking] = useState(false);
	const { data, error, isPending, refetch } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<StaffAccessView>(PATH),
		queryKey: ACCESS_KEY,
	});
	const save = useMutation({
		mutationFn: ({ key, reason, role }: Change) =>
			api.put<StaffAccessChange>(
				`${PATH}/${key}`,
				{ reason, role },
				{ idempotencyKey: attempt.keyFor({ key, reason, role }) }
			),
		onError: (e) => {
			attempt.settle(e);
			toastError(e, "Could not change the access");
		},
		onSettled: () => {
			// Another owner may have changed it: show what the server has.
			queryClient.invalidateQueries({ queryKey: ACCESS_KEY });
		},
		onSuccess: ({ key, role }) => {
			attempt.reset();
			queryClient.setQueryData<StaffAccessView>(
				ACCESS_KEY,
				(view) =>
					view && {
						...view,
						features: view.features.map((row) =>
							row.key === key ? { ...row, role } : row
						),
					}
			);
			toast.success(
				`${STAFF_ACCESS_TEXT[key].label}: ${ROLE_WORDS[role]}. It works in a few seconds.`
			);
			// The menus of this browser follow the saved roles too.
			queryClient
				.invalidateQueries({ queryKey: ME_QUERY_KEY })
				.catch(() => undefined);
		},
	});
	const savingFor = (key: StaffAccessKey) =>
		save.isPending && save.variables.key === key ? save.variables.role : null;

	return (
		<>
			<QueryView
				data={data}
				empty={null}
				error={error}
				errorTitle="Could not load the staff access"
				isEmpty={() => false}
				label="Loading the staff access"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE}
			>
				{({ features, fixed }) => (
					<div className="space-y-5">
						<SettingsCard
							description={
								owner
									? "Pick the lowest role that may use a feature. Every change is in the staff audit log, where you can undo it."
									: "The lowest role that may use a feature. Only owners change it."
							}
							title="Set by owners"
						>
							<div className="divide-y">
								{features.map((row) => (
									<FeatureRow
										key={row.key}
										onPick={(role) => {
											setPicked({ key: row.key, role });
											setAsking(true);
										}}
										owner={owner}
										row={row}
										saving={savingFor(row.key)}
									/>
								))}
							</div>
						</SettingsCard>
						<SettingsCard
							description="Nobody can change these here. Some actions check more than the role, such as whose ban it is."
							title="Fixed"
						>
							<FixedList areas={fixed} />
						</SettingsCard>
					</div>
				)}
			</QueryView>
			<ReasonDialog
				confirmLabel="Change"
				description={
					picked
						? `${ROLE_WORDS[picked.role]} can use it from now on. The reason goes in the staff audit log.`
						: undefined
				}
				onConfirm={(reason) =>
					picked ? save.mutateAsync({ ...picked, reason }) : undefined
				}
				onOpenChange={setAsking}
				open={asking}
				title={
					picked
						? `Change who may use ${STAFF_ACCESS_TEXT[picked.key].label}?`
						: "Change the access?"
				}
			/>
		</>
	);
}
