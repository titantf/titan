"use client";

import type {
	MultiModImport,
	MultiModItem,
	MultiModList,
} from "@hype/contracts/staff-server-multi-mod";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	queryOptions,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { CONFIGS_API, configListQuery } from "../configs/config-queries";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { templateListQuery } from "./template-queries";

const MULTI_MOD_API = `${CONFIGS_API}/multi-mod`;

const multiModQuery = queryOptions({
	queryFn: () => api.get<MultiModList>(MULTI_MOD_API),
	queryKey: ["servers", "admin", "multi-mod"],
	// Read again at each opening: staff may have made or renamed a game mode.
	staleTime: 0,
});

function holds({ mapCount, pluginCount, settingCount }: MultiModItem) {
	const parts = [
		countLabel(pluginCount, "plugin"),
		countLabel(settingCount, "setting"),
	];
	if (mapCount > 0) {
		parts.push(`${countLabel(mapCount, "map")} with changes`);
	}
	return parts.join(" · ");
}

function hereWords({ existing, name }: MultiModItem) {
	return existing && existing.name.toLowerCase() !== name.toLowerCase()
		? `Here as ${existing.name}`
		: "Already here";
}

function ModeList({ items }: { items: MultiModItem[] }) {
	return (
		<ul className="max-h-[30dvh] divide-y divide-border overflow-y-auto rounded-lg bg-tint px-3">
			{items.map((item) => (
				<li className="flex items-start gap-3 py-2" key={item.name}>
					<div className="min-w-0 flex-1">
						<p className="break-words font-medium text-sm">{item.name}</p>
						<p className="text-muted-foreground text-xs tabular-nums">
							{holds(item)}
						</p>
					</div>
					<StatusPill tone={item.existing ? "neutral" : "good"}>
						{item.existing ? hereWords(item) : "New"}
					</StatusPill>
				</li>
			))}
		</ul>
	);
}

/** The lines staff have to see to themselves, each with its game mode. */
function LeftOut({ items }: { items: MultiModItem[] }) {
	const lines = items.flatMap(({ leftOut, name }) =>
		leftOut.map((line) => ({ line, name }))
	);
	if (lines.length === 0) {
		return null;
	}
	return (
		<div className="space-y-1 text-sm">
			<p>
				{countLabel(lines.length, "line")} of the files cannot be in a game
				mode:
			</p>
			<ul className="max-h-32 space-y-1 overflow-y-auto rounded-lg bg-warning/10 px-3 py-2 text-xs">
				{lines.map(({ line, name }) => (
					<li className="break-words" key={`${name} ${line}`}>
						{name}: <span className="break-all font-mono">{line}</span>
					</li>
				))}
			</ul>
			<p className="text-muted-foreground text-xs">
				They are also in the description of the game mode. The clean-up before
				each map (unload_gamemodes.cfg) is in none: a server undoes a game mode
				by itself when its map ends.
			</p>
		</div>
	);
}

/** Create the game modes of the Multi-Mod server's files; no server uses them yet. */
export function ImportMultiModDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const modes = useQuery({ ...multiModQuery, enabled: open });
	const items = modes.data?.items ?? [];
	const missing = items.filter((item) => !item.existing).length;
	const run = useMutation({
		mutationFn: () => api.post<MultiModImport>(MULTI_MOD_API),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not import the game modes")),
		// After an error too: each game mode is a save of its own.
		onSettled: () =>
			Promise.all([
				queryClient.invalidateQueries({ queryKey: multiModQuery.queryKey }),
				queryClient.invalidateQueries({ queryKey: templateListQuery.queryKey }),
				queryClient.invalidateQueries({ queryKey: configListQuery.queryKey }),
			]),
		onSuccess: ({ created }) => {
			toast.success(`Imported ${countLabel(created.length, "game mode")}`);
			onOpenChange(false);
		},
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Import the Multi-Mod game modes</DialogTitle>
					<DialogDescription>
						Makes a game mode of each one the Multi-Mod server plays from its
						files. No server uses them until a template does, and the ones
						already here stay as they are.
					</DialogDescription>
				</DialogHeader>
				{modes.data ? (
					<>
						<ModeList items={items} />
						<LeftOut items={items} />
					</>
				) : null}
				{modes.isError && !modes.data ? (
					<LoadError
						error={modes.error}
						onRetry={() => modes.refetch()}
						title="Could not load the game modes"
					/>
				) : null}
				{modes.isPending ? (
					<SkeletonRows className="h-12 rounded-lg" count={4} />
				) : null}
				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						busy={run.isPending}
						disabled={missing === 0}
						onClick={() => run.mutate()}
					>
						{modes.data && missing === 0
							? "All are here"
							: `Import ${missing > 0 ? countLabel(missing, "game mode") : ""}`}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
