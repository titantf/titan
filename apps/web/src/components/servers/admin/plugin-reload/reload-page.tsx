"use client";

import {
	emptyTargets,
	type PluginUploadOptions,
	type PluginUploadTargets,
	serversOfTargets,
} from "@hype/contracts/staff-plugin-uploads";
import {
	RELOAD_CFG_MAX,
	RELOAD_SERVERS_MAX,
	type ReloadParts,
	reloadCommands,
	reloadProblem,
} from "@hype/contracts/staff-server-reload";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { RotateCwIcon } from "lucide-react";
import { useId, useState } from "react";

import { Panel, PanelTitle, StaffPage } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { countLabel } from "@/lib/format";

import { TargetPicker } from "../plugin-uploads/target-picker";
import { uploadsQuery } from "../plugin-uploads/upload-queries";
import { AllServersButton } from "../plugins/plugins-buttons";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { useReload } from "./reload-queries";
import { ReloadResults } from "./reload-results";

const NOTHING: ReloadParts = { cfg: "", phrases: false, plugin: "" };

/** Who a choice reaches, in the words of a reload. */
const HINTS = {
	packIds: "Every server that plays the game mode, whatever map it is on now.",
	serverIds: "The reload runs on these servers.",
	templateIds: "Every server on the template.",
} satisfies Record<keyof PluginUploadTargets, string>;

/** What the button does now, or what is still missing. */
function statusText(problem: string | null, servers: number): string {
	if (problem) {
		return problem;
	}
	if (servers === 0) {
		return "Pick the servers to reload on";
	}
	return servers > RELOAD_SERVERS_MAX
		? `Pick ${RELOAD_SERVERS_MAX} servers at most, now ${servers}`
		: `Runs on ${countLabel(servers, "server")} right away.`;
}

function WhatPanel({
	disabled,
	onChange,
	parts,
}: {
	disabled: boolean;
	onChange: (parts: ReloadParts) => void;
	parts: ReloadParts;
}) {
	const id = useId();
	return (
		<Panel aria-label="What to reload" className="space-y-4">
			<PanelTitle
				hint="One of these, or more: the phrases go first, then the plugin, then the config."
				title="What to reload"
			/>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field>
					<FieldLabel htmlFor={`${id}-plugin`}>Plugin</FieldLabel>
					<Input
						autoCapitalize="none"
						autoComplete="off"
						disabled={disabled}
						id={`${id}-plugin`}
						maxLength={200}
						onChange={(event) =>
							onChange({ ...parts, plugin: event.target.value })
						}
						placeholder="dodgeball/rocket"
						spellCheck={false}
						value={parts.plugin}
					/>
					<FieldDescription>
						Its path in the plugins folder. It has to be running already.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-cfg`}>Config</FieldLabel>
					<Input
						autoCapitalize="none"
						autoComplete="off"
						disabled={disabled}
						id={`${id}-cfg`}
						maxLength={RELOAD_CFG_MAX}
						onChange={(event) =>
							onChange({ ...parts, cfg: event.target.value })
						}
						placeholder="sourcemod/rocket.cfg"
						spellCheck={false}
						value={parts.cfg}
					/>
					<FieldDescription>Its path in the cfg folder.</FieldDescription>
				</Field>
			</div>
			<Field orientation="horizontal">
				<Switch
					checked={parts.phrases}
					disabled={disabled}
					id={`${id}-phrases`}
					onCheckedChange={(phrases) => onChange({ ...parts, phrases })}
				/>
				<FieldLabel htmlFor={`${id}-phrases`}>
					Phrases (the texts of all plugins)
				</FieldLabel>
			</Field>
		</Panel>
	);
}

function WherePanel({
	disabled,
	error,
	onChange,
	onRetry,
	options,
	targets,
}: {
	disabled: boolean;
	error: unknown;
	onChange: (targets: PluginUploadTargets) => void;
	onRetry: () => void;
	options: PluginUploadOptions | undefined;
	targets: PluginUploadTargets;
}) {
	let body = <SkeletonRows className="h-10 rounded-lg" count={4} />;
	if (options) {
		body = (
			<TargetPicker
				disabled={disabled}
				hints={HINTS}
				onChange={onChange}
				options={options}
				targets={targets}
			/>
		);
	} else if (error) {
		body = (
			<LoadError
				error={error}
				onRetry={onRetry}
				title="Could not load the servers"
			/>
		);
	}
	const all = options?.servers.map(({ id }) => id) ?? [];
	const allPicked =
		all.length > 0 && all.every((id) => targets.serverIds.includes(id));
	return (
		<Panel aria-label="Where">
			<PanelTitle
				actions={
					all.length > 0 ? (
						<Button
							disabled={disabled}
							onClick={() =>
								onChange({ ...emptyTargets(), serverIds: allPicked ? [] : all })
							}
							size="sm"
							variant="outline"
						>
							{allPicked ? "Clear" : "Pick all servers"}
						</Button>
					) : null
				}
				hint="A server that is offline gets nothing."
				title="Where"
			/>
			<div className="mt-3">{body}</div>
		</Panel>
	);
}

/** Reload a plugin, the phrases or a config on servers, and what each said. */
export function ReloadPage() {
	const list = useQuery(uploadsQuery);
	const reload = useReload();
	const [parts, setParts] = useState(NOTHING);
	const [targets, setTargets] = useState(emptyTargets);
	const options = list.data?.options;
	const serverIds = options ? serversOfTargets(targets, options) : [];
	const problem = reloadProblem(parts);
	const ready =
		!problem && serverIds.length > 0 && serverIds.length <= RELOAD_SERVERS_MAX;
	return (
		<StaffPage
			actions={<AllServersButton />}
			description="Restart a plugin or read its phrases and config again on running servers, without a map change. An uploaded version that waits for the next map change loads now if you reload its plugin."
			title="Reload plugins"
		>
			<WhatPanel
				disabled={reload.isPending}
				onChange={setParts}
				parts={parts}
			/>
			<WherePanel
				disabled={reload.isPending}
				error={list.error}
				onChange={setTargets}
				onRetry={() => list.refetch()}
				options={options}
				targets={targets}
			/>
			{reload.data ? (
				<Panel aria-label="Answers" className="space-y-3">
					<PanelTitle
						hint="What each server printed."
						title={`Sent to ${countLabel(
							reload.data.servers.filter((s) => s.commandIds.length > 0).length,
							"server"
						)}`}
					/>
					<ReloadResults
						busy={reload.isPending}
						onReloadHeld={(held) =>
							reload.mutate({
								...reload.variables,
								duringRun: true,
								serverIds: held,
							})
						}
						sent={reload.data}
						sentAt={reload.submittedAt}
					/>
				</Panel>
			) : null}
			{/* Over the page only once it can be pressed: before that it would
			    cover the servers that still have to be picked. */}
			<div
				className={cn(
					(ready || reload.isPending) &&
						"sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 pb-3 md:bottom-0"
				)}
			>
				<div className="flex flex-col gap-3 rounded-xl bg-popover/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
					<p
						aria-live="polite"
						className="wrap-anywhere min-w-0 text-muted-foreground text-sm"
						role="status"
					>
						{statusText(problem, serverIds.length)}
					</p>
					<ConfirmButton
						busy={reload.isPending}
						className="shrink-0"
						confirmLabel="Reload"
						description={`${reloadCommands(parts).join(", ")}. A plugin that restarts stops for a moment, also while people play. A server with players in an MvM run is asked about first.`}
						disabled={!ready}
						onConfirm={() => reload.mutate({ ...parts, serverIds })}
						size="default"
						title={`Reload on ${countLabel(serverIds.length, "server")}?`}
						variant="default"
					>
						<RotateCwIcon data-icon="inline-start" />
						Reload
					</ConfirmButton>
				</div>
			</div>
		</StaffPage>
	);
}
