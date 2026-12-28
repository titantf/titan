"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { LAST_LIFE_MODES } from "@hype/contracts/game-modes";
// Task templates of a contract (legacy job_task): a contract without tasks is
// never offered by the restock, so staff edit them here.
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ActionNotice } from "@/components/admin/action-notice";
import { QueryView } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { ContractAcceptSound } from "./contract-sound";
import { useOpenForm } from "./open-form";
import { isTrackable, taskModes } from "./task-modes";

const BASE = "/api/progression/admin";

interface TaskRow {
	description: string;
	gamemode: string;
	goal: number;
	key: string;
	lawModuleId: string;
	map: string;
	parameters: string;
}

interface Templates {
	rewards: { id: string; itemId: string; name: string; quantity: number }[];
	tasks: (Omit<TaskRow, "key" | "lawModuleId"> & {
		id: string;
		lawModuleId: string | null;
	})[];
	/** Sent back with a save, which is refused when the tasks changed. */
	tasksVersion: string;
}

interface LawModules {
	items: { code: string; description: string; id: string }[];
}

/** Layout only: a contract with two tasks, never shown. */
const SAMPLE_TASKS: { modules: LawModules; templates: Templates } = {
	modules: { items: [] },
	templates: {
		rewards: [{ id: "sample", itemId: "sample", name: "Credits", quantity: 1 }],
		tasks: [0, 1].map((n) => ({
			description: "Kill 25 robots on any payload map",
			gamemode: "",
			goal: 25,
			id: `sample-${n}`,
			lawModuleId: null,
			map: "pl_",
			parameters: "robot!ENEMY,alive",
		})),
		tasksVersion: "sample",
	},
};

const rowsOf = ({ tasks }: Templates): TaskRow[] =>
	tasks.map((t) => ({
		description: t.description,
		gamemode: t.gamemode,
		goal: t.goal,
		key: t.id,
		lawModuleId: t.lawModuleId ?? "",
		map: t.map,
		parameters: t.parameters,
	}));

const tasksChanged = (error: unknown) =>
	error instanceof ApiError && error.code === "TASKS_CHANGED";

let rowSeq = 0;
const newKey = () => {
	rowSeq += 1;
	return `row-${rowSeq}`;
};

/** What the game servers make of the game modes typed for a task. */
function ModeHint({
	code,
	gamemode,
}: {
	code: string | undefined;
	gamemode: string;
}) {
	const { modes, unknown } = taskModes(gamemode);
	if (unknown.length > 0) {
		return (
			<p className="text-warning text-xs">
				No game mode is named {unknown.join(" or ")}.
			</p>
		);
	}
	if (code === "outlive" && modes.length === 0) {
		return (
			<p className="text-muted-foreground text-xs">
				Counts only in modes without respawns: {LAST_LIFE_MODES.join(", ")}.
			</p>
		);
	}
	return code && !isTrackable(gamemode, code) ? (
		<p className="text-warning text-xs">
			Servers with this game mode cannot count {code}.
		</p>
	) : null;
}

function TaskEditor({
	contractId,
	initial,
	loadAgain,
	loading,
	modules,
	onDone,
}: {
	contractId: string;
	initial: Templates;
	/** Reads the saved tasks again; true when that worked. */
	loadAgain: () => Promise<boolean>;
	loading: boolean;
	modules: LawModules["items"];
	onDone: () => void;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const {
		base,
		change: setRows,
		reset,
		value: rows,
	} = useOpenForm(initial, rowsOf);
	const save = useMutation({
		mutationFn: (tasks: TaskRow[]) =>
			api.put(`${BASE}/contracts/${contractId}/tasks`, {
				tasks: tasks.map(({ key: _key, ...task }) => task),
				version: base.tasksVersion,
			}),
		meta: { silent: true },
		onError: (error) => {
			if (!tasksChanged(error)) {
				toast.error(
					error instanceof ApiError ? error.message : "Request failed"
				);
			}
		},
		onSuccess: () => {
			toast.success("Contract tasks saved");
			queryClient.invalidateQueries({
				queryKey: ["contract-templates", contractId],
			});
			router.refresh();
			onDone();
		},
	});
	const update = (key: string, patch: Partial<TaskRow>) =>
		setRows((list) =>
			list.map((r) => (r.key === key ? { ...r, ...patch } : r))
		);

	const loadNew = async () => {
		if (await loadAgain()) {
			reset();
			save.reset();
		} else {
			toast.error("The new tasks could not be loaded. Try again.");
		}
	};

	return (
		<form
			className="space-y-3"
			onSubmit={(event) => {
				event.preventDefault();
				save.mutate(rows);
			}}
		>
			{rows.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No tasks: this contract is never offered.
				</p>
			) : null}
			{rows.map((row, i) => (
				<fieldset
					className="grid gap-2 rounded-md bg-tint p-3 sm:grid-cols-2"
					key={row.key}
				>
					<legend className="px-1 text-muted-foreground text-xs">
						Task {i + 1}
					</legend>
					<div className="space-y-1 sm:col-span-2">
						<Label htmlFor={`${row.key}-desc`}>Description</Label>
						<Input
							id={`${row.key}-desc`}
							maxLength={200}
							onChange={(e) => update(row.key, { description: e.target.value })}
							required
							value={row.description}
						/>
					</div>
					<div className="space-y-1">
						<Label htmlFor={`${row.key}-module`}>LAW module</Label>
						<OptionSelect
							id={`${row.key}-module`}
							onValueChange={(next) => update(row.key, { lawModuleId: next })}
							options={modules
								.filter(
									(m) =>
										m.id === row.lawModuleId ||
										isTrackable(row.gamemode, m.code)
								)
								.map((m) => ({
									label: `${m.code}${m.description ? `: ${m.description}` : ""}`,
									value: m.id,
								}))}
							placeholder="Choose…"
							required
							value={row.lawModuleId}
						/>
					</div>
					<div className="space-y-1">
						<Label htmlFor={`${row.key}-goal`}>Goal</Label>
						<Input
							id={`${row.key}-goal`}
							min={1}
							onChange={(e) =>
								update(row.key, { goal: Number(e.target.value) })
							}
							required
							type="number"
							value={row.goal}
						/>
					</div>
					<div className="space-y-1 sm:col-span-2">
						<Label htmlFor={`${row.key}-params`}>
							LAW parameters (e.g. robot!ENEMY,alive)
						</Label>
						<Input
							className="font-mono"
							id={`${row.key}-params`}
							onChange={(e) => update(row.key, { parameters: e.target.value })}
							value={row.parameters}
						/>
					</div>
					<div className="space-y-1">
						<Label htmlFor={`${row.key}-map`}>Maps (blank = any)</Label>
						<Input
							className="font-mono"
							id={`${row.key}-map`}
							onChange={(e) => update(row.key, { map: e.target.value })}
							value={row.map}
						/>
					</div>
					<div className="space-y-1">
						<Label htmlFor={`${row.key}-mode`}>Game modes (blank = any)</Label>
						<Input
							className="font-mono"
							id={`${row.key}-mode`}
							onChange={(e) => update(row.key, { gamemode: e.target.value })}
							value={row.gamemode}
						/>
						<ModeHint
							code={modules.find((m) => m.id === row.lawModuleId)?.code}
							gamemode={row.gamemode}
						/>
					</div>
					<div className="sm:col-span-2">
						<Button
							onClick={() =>
								setRows((list) => list.filter((r) => r.key !== row.key))
							}
							size="sm"
							type="button"
							variant="outline"
						>
							Remove task
						</Button>
					</div>
				</fieldset>
			))}
			{initial.rewards.length > 0 ? (
				<p className="text-muted-foreground text-xs">
					Rewards:{" "}
					{initial.rewards
						.map((r) => `${r.quantity}× ${plainText(r.name)}`)
						.join(", ")}
				</p>
			) : null}
			{tasksChanged(save.error) ? (
				<ActionNotice
					action="Load the new tasks"
					busy={loading}
					onAction={loadNew}
					title="These tasks were saved again"
				>
					Somebody saved them after you opened this window, so your changes are
					not saved. Copy what you want to keep, then load the new tasks.
				</ActionNotice>
			) : null}
			<div className="flex gap-2">
				<Button
					disabled={rows.length >= 10}
					onClick={() =>
						setRows((list) => [
							...list,
							{
								description: "",
								gamemode: "",
								goal: 1,
								key: newKey(),
								lawModuleId: "",
								map: "",
								parameters: "",
							},
						])
					}
					size="sm"
					type="button"
					variant="outline"
				>
					Add task
				</Button>
				<Button busy={save.isPending} size="sm" type="submit">
					Save tasks
				</Button>
			</div>
		</form>
	);
}

export function ContractTasksDialog({
	acceptSound,
	contractId,
	name,
	onOpenChange,
	open,
}: {
	/** The contract's accept voice line (#328), null = the generic sound. */
	acceptSound: string | null;
	contractId: string;
	name: string;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const templates = useQuery({
		enabled: open,
		queryFn: () =>
			api.get<Templates>(`${BASE}/contracts/${contractId}/templates`),
		queryKey: ["contract-templates", contractId],
	});
	const modules = useQuery({
		enabled: open,
		queryFn: () => api.get<LawModules>("/api/challenges/law-modules"),
		queryKey: ["law-modules"],
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Tasks of {name}</DialogTitle>
					<DialogDescription>
						Players get a copy of these tasks when they accept the contract;
						runs in progress keep theirs.
					</DialogDescription>
				</DialogHeader>
				<ContractAcceptSound contractId={contractId} initial={acceptSound} />
				<QueryView
					data={
						templates.data && modules.data
							? { modules: modules.data, templates: templates.data }
							: undefined
					}
					error={templates.error ?? modules.error}
					label="Loading the contract tasks"
					onRetry={() => {
						templates.refetch();
						modules.refetch();
					}}
					sample={SAMPLE_TASKS}
				>
					{(data, isSample) => (
						<TaskEditor
							contractId={contractId}
							initial={data.templates}
							key={isSample ? "sample" : contractId}
							loadAgain={async () => (await templates.refetch()).isSuccess}
							loading={templates.isFetching}
							modules={data.modules.items}
							onDone={() => onOpenChange(false)}
						/>
					)}
				</QueryView>
			</DialogContent>
		</Dialog>
	);
}
