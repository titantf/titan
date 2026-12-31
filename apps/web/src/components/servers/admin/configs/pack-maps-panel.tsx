"use client";

import {
	CONFIG_MAPS_MAX,
	isMapMatch,
	MAP_MATCH_HINT,
	packForMap,
} from "@hype/contracts/staff-server-configs";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import {
	ChevronDownIcon,
	FileInputIcon,
	PlusIcon,
	Trash2Icon,
} from "lucide-react";
import { type FormEvent, useId, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { countLabel } from "@/lib/format";

import {
	addMap,
	addPart,
	type ConfigDraft,
	editPart,
	removeMap,
} from "./config-draft";
import { ImportCfgDialog } from "./import-cfg-dialog";
import { PluginList, SettingList } from "./part-editor";

function AddMapForm({
	draft,
	onAdd,
}: {
	draft: ConfigDraft;
	onAdd: (map: string) => void;
}) {
	const id = useId();
	const [map, setMap] = useState("");
	const [problem, setProblem] = useState<string | null>(null);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		const name = map.trim();
		if (name === "*" || !isMapMatch(name)) {
			setProblem(`${MAP_MATCH_HINT}.`);
		} else if (!packForMap([draft], name)) {
			setProblem(
				`${name} is not one of this game mode's maps. Add it, or its start with a star, under Maps of this game mode.`
			);
		} else if (draft.maps.length >= CONFIG_MAPS_MAX) {
			setProblem(
				`A game mode holds ${CONFIG_MAPS_MAX} maps with their own settings at most.`
			);
		} else {
			onAdd(name);
			setMap("");
			setProblem(null);
		}
	};
	return (
		<form className="space-y-2" onSubmit={submit}>
			<label className="sr-only" htmlFor={id}>
				Map with its own settings
			</label>
			<div className="flex gap-2">
				<Input
					autoComplete="off"
					className="font-mono"
					id={id}
					onChange={(e) => {
						setMap(e.target.value);
						setProblem(null);
					}}
					placeholder="vsh_military_area"
					spellCheck={false}
					value={map}
				/>
				<Button disabled={!map.trim()} type="submit" variant="outline">
					<PlusIcon data-icon="inline-start" />
					Add map
				</Button>
			</div>
			{problem ? (
				<p className="text-sm text-warning" role="alert">
					{problem}
				</p>
			) : null}
		</form>
	);
}

function MapEntry({
	entry,
	canEdit,
	onEdit,
	onImport,
	onRemove,
}: {
	entry: ConfigDraft["maps"][number];
	canEdit: boolean;
	onEdit: (draft: (d: ConfigDraft) => ConfigDraft) => void;
	onImport: () => void;
	onRemove: () => void;
}) {
	const [open, setOpen] = useState(false);
	const target = { map: entry.map };
	const count = entry.plugins.length + entry.settings.length;
	return (
		<li className="rounded-lg bg-tint">
			<button
				aria-expanded={open}
				className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => setOpen((o) => !o)}
				type="button"
			>
				<span className="min-w-0 flex-1 break-all font-mono text-sm">
					{entry.map}
				</span>
				<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
					{count > 0 ? countLabel(count, "change") : "No changes"}
				</span>
				<ChevronDownIcon
					aria-hidden
					className={cn(
						"size-4 shrink-0 text-muted-foreground transition-transform",
						open && "rotate-180"
					)}
				/>
			</button>
			{open ? (
				<div className="space-y-4 px-3 pt-1 pb-3">
					<PluginList
						canEdit={canEdit}
						onChange={(part) => onEdit((d) => editPart(d, target, () => part))}
						part={entry}
					/>
					<SettingList
						canEdit={canEdit}
						onChange={(part) => onEdit((d) => editPart(d, target, () => part))}
						part={entry}
					/>
					{canEdit ? (
						<div className="flex flex-wrap gap-2">
							<Button onClick={onImport} size="sm" variant="outline">
								<FileInputIcon data-icon="inline-start" />
								Read a .cfg file
							</Button>
							<Button onClick={onRemove} size="sm" variant="outline">
								<Trash2Icon data-icon="inline-start" />
								Remove {entry.map}
							</Button>
						</div>
					) : null}
				</div>
			) : null}
		</li>
	);
}

/** Maps of a game mode with their own plugins and settings: the last level. */
export function PackMapsPanel({
	draft,
	canEdit,
	onEdit,
}: {
	draft: ConfigDraft;
	canEdit: boolean;
	onEdit: (edit: (d: ConfigDraft) => ConfigDraft) => void;
}) {
	const [importing, setImporting] = useState<string | null>(null);
	return (
		<Panel aria-label="Single maps" className="space-y-3">
			<PanelTitle
				hint="A map here wins over the game mode and the server's exceptions, for that map only. vsh_moon_* is for every map that starts so; the entry that fits a map best counts."
				title="Single maps"
			/>
			{draft.maps.length > 0 ? (
				<ul className="space-y-2">
					{draft.maps.map((entry) => (
						<MapEntry
							canEdit={canEdit}
							entry={entry}
							key={entry.map}
							onEdit={onEdit}
							onImport={() => setImporting(entry.map)}
							onRemove={() => onEdit((d) => removeMap(d, entry.map))}
						/>
					))}
				</ul>
			) : (
				<p className="text-muted-foreground text-sm">
					No map has its own settings.
				</p>
			)}
			{canEdit ? (
				<AddMapForm
					draft={draft}
					onAdd={(map) => onEdit((d) => addMap(d, map))}
				/>
			) : null}
			<ImportCfgDialog
				onAdd={(part) =>
					importing
						? onEdit((d) =>
								editPart(d, { map: importing }, (old) => addPart(old, part))
							)
						: undefined
				}
				onOpenChange={(open) => (open ? undefined : setImporting(null))}
				open={importing !== null}
				show="both"
				target={importing ?? ""}
			/>
		</Panel>
	);
}
