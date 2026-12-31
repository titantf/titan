"use client";

// What an admin can do with a daily contract (#1699): in the menu of its row
// in the pool, and as buttons in the reports of a contract. The server checks
// the role again and writes every change to the staff log.
import { hasRole } from "@hype/auth/role-rank";
import type { QuestSummary } from "@hype/contracts/progression";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useMutation } from "@tanstack/react-query";
import {
	CopyIcon,
	EllipsisIcon,
	type LucideIcon,
	PencilIcon,
	PlusIcon,
	PowerIcon,
	PowerOffIcon,
	Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";

import { DAILY_ADMIN } from "./daily-draft";
import { DailyEditorDialog, type DailySource } from "./daily-editor";

function useIsAdmin(): boolean {
	const { data: me } = useMe();
	return Boolean(me && hasRole(roleOf(me), "admin"));
}

export function AddDailyContract() {
	const router = useRouter();
	const isAdmin = useIsAdmin();
	const [open, setOpen] = useState(false);
	if (!isAdmin) {
		return null;
	}
	return (
		<>
			<Button onClick={() => setOpen(true)}>
				<PlusIcon aria-hidden /> Add contract
			</Button>
			<DailyEditorDialog
				onOpenChange={setOpen}
				onSaved={() => {
					setOpen(false);
					router.refresh();
				}}
				open={open}
				source={null}
			/>
		</>
	);
}

interface Action {
	destructive?: boolean;
	Icon: LucideIcon;
	label: string;
	run: () => void;
}

function ActionButtons({
	actions,
	busy,
}: {
	actions: Action[];
	busy: boolean;
}) {
	return (
		<div className="flex flex-wrap gap-2">
			{actions.map(({ destructive, Icon, label, run }) => (
				<Button
					busy={busy}
					key={label}
					onClick={run}
					size="sm"
					variant={destructive ? "destructive" : "outline"}
				>
					<Icon aria-hidden /> {label}
				</Button>
			))}
		</div>
	);
}

function ActionMenu({
	actions,
	busy,
	name,
}: {
	actions: Action[];
	busy: boolean;
	name: string;
}) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button
						aria-label={`Actions for ${name}`}
						busy={busy}
						className="-my-1 shrink-0"
						size="icon-sm"
						variant="ghost"
					/>
				}
			>
				<EllipsisIcon aria-hidden />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-40" phoneTitle="Actions">
				{actions.map(({ destructive, Icon, label, run }) => (
					<DropdownMenuItem
						key={label}
						onClick={run}
						variant={destructive ? "destructive" : "default"}
					>
						<Icon aria-hidden /> {label}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Edit, copy, turn on or off, remove; nothing for staff who are no admin. */
export function DailyContractActions({
	layout = "menu",
	onDone,
	quest,
}: {
	layout?: "buttons" | "menu";
	/** After a change was saved. */
	onDone?: () => void;
	quest: QuestSummary;
}) {
	const router = useRouter();
	const isAdmin = useIsAdmin();
	const [source, setSource] = useState<DailySource>(null);
	const [editing, setEditing] = useState(false);
	const [removing, setRemoving] = useState(false);
	const path = `${DAILY_ADMIN}/${quest.id}`;
	const finish = () => {
		router.refresh();
		onDone?.();
	};
	const change = useMutation({
		mutationFn: ({ run }: { done: string; run: () => Promise<unknown> }) =>
			run(),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (_result, { done }) => {
			toast.success(done);
			finish();
		},
	});
	// A sponsored one is changed on its own page, so its credits go back.
	if (!isAdmin || quest.sponsor) {
		return null;
	}

	const edit = (copy: boolean) => {
		setSource({ copy, id: quest.id });
		setEditing(true);
	};
	const enabled = !quest.enabled;
	const actions: Action[] = [
		{ Icon: PencilIcon, label: "Edit", run: () => edit(false) },
		{ Icon: CopyIcon, label: "Copy", run: () => edit(true) },
		{
			Icon: enabled ? PowerIcon : PowerOffIcon,
			label: enabled ? "Turn on" : "Turn off",
			run: () =>
				change.mutate({
					done: `Daily contract turned ${enabled ? "on" : "off"}`,
					run: () => api.patch(path, { enabled }),
				}),
		},
		{
			destructive: true,
			Icon: Trash2Icon,
			label: "Remove",
			run: () => setRemoving(true),
		},
	];

	return (
		<>
			{layout === "menu" ? (
				<ActionMenu
					actions={actions}
					busy={change.isPending}
					name={quest.description}
				/>
			) : (
				<ActionButtons actions={actions} busy={change.isPending} />
			)}
			{source ? (
				<DailyEditorDialog
					onOpenChange={setEditing}
					onSaved={() => {
						setEditing(false);
						finish();
					}}
					open={editing}
					source={source}
				/>
			) : null}
			<ConfirmDialog
				confirmLabel="Remove"
				description={`"${quest.description}" stops dropping and leaves this list for good. Players who hold it can still finish it for the same reward, and finished ones stay in their history.`}
				destructive
				onConfirm={() =>
					change.mutate({
						done: "Daily contract removed",
						run: () => api.delete(path),
					})
				}
				onOpenChange={setRemoving}
				open={removing}
				title="Remove this daily contract?"
			/>
		</>
	);
}
