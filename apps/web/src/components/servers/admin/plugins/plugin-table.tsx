"use client";

import type {
	PluginServerSummary,
	ServerPlugin,
} from "@hype/contracts/staff-server-plugins";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";

import { StatusPill } from "@/components/admin/kit/status-pill";

import { pendingNote, pluginState, pluginTitle } from "./plugin-model";
import { PluginPlace } from "./plugin-place";

function PluginRow({
	onOpen,
	plugin,
	server,
}: {
	onOpen: () => void;
	plugin: ServerPlugin;
	server: PluginServerSummary;
}) {
	const state = pluginState(plugin);
	const pending = pendingNote(plugin);
	return (
		<TableRow>
			<TableCell className="max-w-0 pl-4 max-md:whitespace-normal md:w-[38%]">
				<button
					className="block w-full rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={onOpen}
					type="button"
				>
					<span className="block font-medium hover:underline max-md:break-words md:truncate">
						{pluginTitle(plugin)}
					</span>
					<span className="block font-mono text-muted-foreground text-xs max-md:break-words md:truncate">
						{plugin.file}
					</span>
				</button>
			</TableCell>
			<TableCell className="hidden text-muted-foreground md:table-cell">
				{plugin.version || "-"}
			</TableCell>
			<TableCell className="max-w-0 whitespace-normal">
				<div className="flex flex-col items-start gap-1">
					<StatusPill dot tone={state.tone}>
						{state.label}
					</StatusPill>
					{pending ? (
						<span className="text-warning text-xs">{pending}</span>
					) : null}
					{plugin.error ? (
						<span className="hidden max-w-full truncate font-mono text-muted-foreground text-xs md:block">
							{plugin.error}
						</span>
					) : null}
				</div>
			</TableCell>
			<TableCell className="whitespace-normal pr-4 text-muted-foreground text-sm">
				<PluginPlace plugin={plugin} server={server} />
			</TableCell>
		</TableRow>
	);
}

/**
 * A server's plugins: name and file (opens the details), version, status at
 * the last report, and if it is on or what has it off. Version and load error
 * hide on a phone; the details show them.
 */
export function PluginTable({
	onOpen,
	plugins,
	server,
}: {
	onOpen: (plugin: ServerPlugin) => void;
	plugins: readonly ServerPlugin[];
	server: PluginServerSummary;
}) {
	return (
		<Table className="table-fixed md:table-auto">
			<TableHeader>
				<TableRow>
					<TableHead className="pl-4">Plugin</TableHead>
					<TableHead className="hidden md:table-cell">Version</TableHead>
					<TableHead>Last report</TableHead>
					<TableHead className="w-28 pr-4 md:w-48">On or off</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{plugins.map((plugin) => (
					<PluginRow
						key={plugin.file}
						onOpen={() => onOpen(plugin)}
						plugin={plugin}
						server={server}
					/>
				))}
			</TableBody>
		</Table>
	);
}
