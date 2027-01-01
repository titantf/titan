// One folder or file of tf/custom on the Installations page: what it is, on or
// off, and the files in it, read when the row is opened.
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@hype/ui/components/alert-dialog";
import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import {
	ChevronRightIcon,
	FileIcon,
	FolderIcon,
	FolderOpenIcon,
	InfoIcon,
	PackageIcon,
	RefreshCwIcon,
	Trash2Icon,
	TriangleAlertIcon,
} from "lucide-react";
import { memo, useDeferredValue, useId, useState } from "react";

import { customMenuItems } from "../lib/element-menus";
import { fileCount } from "../lib/files-tree";
import { formatBytes, formatNumberFull } from "../lib/format";
import { modKey } from "../lib/gamebanana";
import {
	aboutEntry,
	type ContentType,
	type CustomEntry,
	fromDownloads,
	placeOf,
	TYPE_LABEL,
	TYPE_TEAM,
} from "../lib/installs";
import {
	carryRow,
	type OpenRow,
	rowId,
	toggleRow,
	updateRow,
	useOpenRow,
} from "../lib/installs-view";
import { useModInstall, useModUpdates } from "../lib/mod-install";
import { goTo } from "../lib/nav-history";
import { keys, useCommand, useIsActive } from "../lib/queries";
import { call } from "../lib/tauri";
import { timeAgo } from "../lib/time";
import { useHudSwitch } from "../lib/use-hud-switch";
import { ConfirmAction } from "./confirm-action";
import { menuKeys, useContextMenu } from "./context-menu";
import { FileSearch, FileTree } from "./file-tree";
import { ModPicture } from "./mod-picture";

/** A row with more files than this has a search box. */
const SEARCH_FROM = 20;

const INVALIDATE = [keys.custom, keys.content];

/*
 * Columns that go when the list (an `@container`) is narrow, so that names keep
 * their room next to the sidebar. They shrink and their text goes, but the cell
 * stays: a file tree spans every column, and a missing one would come back as an
 * empty strip.
 */
export const MODIFIED_CELL = "@max-[52rem]:w-px @max-[52rem]:p-0";
export const MODIFIED_TEXT = "@max-[52rem]:hidden";
export const TYPE_CELL = "@max-[44rem]:w-px @max-[44rem]:p-0";
export const TYPE_TEXT = "@max-[44rem]:hidden";

function TypeChip({ type }: { type: ContentType }) {
	const team = TYPE_TEAM[type];
	return (
		<span
			className={cn(
				"inline-block rounded-full px-2.5 py-0.5 font-semibold text-xs",
				team && "ln-team",
				!team && type === "titan_pack" && "bg-brand text-brand-foreground",
				!team && type !== "titan_pack" && "bg-muted text-muted-foreground"
			)}
			data-team={team}
		>
			{TYPE_LABEL[type]}
		</span>
	);
}

const KIND_ICON = {
	file: FileIcon,
	folder: FolderIcon,
	vpk: PackageIcon,
} as const;

/** Icon or picture, name and the line that says what it is. */
function EntryName({ entry }: { entry: CustomEntry }) {
	const Icon = KIND_ICON[entry.kind];
	const about = aboutEntry(entry);
	return (
		<>
			<ModPicture
				blank={<Icon className="size-4 shrink-0 text-muted-foreground" />}
				className="h-8 w-12 shrink-0 rounded-md object-cover"
				url={entry.source?.picture}
			/>
			<span className="min-w-0 flex-1">
				<span className="flex items-center gap-2">
					<span
						className={cn(
							"truncate",
							!entry.enabled && "text-muted-foreground line-through"
						)}
						title={entry.name}
					>
						{entry.source?.name ?? entry.name}
					</span>
					{entry.conflicts > 0 ? (
						<span
							className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-warning text-xs [&_svg]:size-3"
							title="Files also provided by another entry"
						>
							<TriangleAlertIcon aria-hidden="true" />
							{entry.conflicts}
							<span className="sr-only">
								{entry.conflicts === 1 ? " conflict" : " conflicts"}
							</span>
						</span>
					) : null}
				</span>
				<span
					className="block truncate text-muted-foreground text-xs"
					title={about}
				>
					{about}
					<span className="@min-[44rem]:hidden">
						{` · ${TYPE_LABEL[entry.contentType]} · ${formatBytes(entry.size)}`}
					</span>
				</span>
			</span>
		</>
	);
}

function EntryFiles({
	entry,
	id,
	row,
}: {
	entry: CustomEntry;
	id: string;
	row: OpenRow;
}) {
	const { enabled, fileCount: total, kind, modified, name, size } = entry;
	const { data, error, refetch } = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () => call("list_custom_entry_files", { enabled, name }),
		// An update, or a change by hand, shows in the list first.
		queryKey: [...keys.files, "custom", id, total, size, modified],
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const query = useDeferredValue(row.search.trim());
	const where = `${kind === "vpk" ? "inside" : "in"} ${placeOf(entry)}/${name}`;
	return (
		<div className="space-y-2">
			<div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-2">
				<p className="selectable min-w-0 text-muted-foreground text-xs [overflow-wrap:anywhere]">
					{data ? `${fileCount(data.length)} ${where}` : `Files ${where}`}
				</p>
				{(data && data.length > SEARCH_FROM) || row.search ? (
					<FileSearch
						label={`Search files in ${name}`}
						onChange={(search) => updateRow(id, { search })}
						value={row.search}
					/>
				) : null}
			</div>
			<FileTree
				error={error}
				files={data}
				label={`Files in ${name}`}
				onOpenChange={(folders) => updateRow(id, { folders })}
				onRetry={refetch}
				query={query}
				root={name}
				startOpen={row.folders}
			/>
		</div>
	);
}

function DeleteEntry({
	entry,
	onOpenChange,
	open,
}: {
	entry: CustomEntry;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const { enabled, name } = entry;
	const remove = useCommand("delete_custom_entry", INVALIDATE, {
		success: () => `Deleted ${name}`,
	});
	const files =
		entry.fileCount === 1
			? "1 file"
			: `${formatNumberFull(entry.fileCount)} files`;
	return (
		<AlertDialog onOpenChange={onOpenChange} open={open}>
			<AlertDialogTrigger
				render={
					<Button
						aria-label={`Delete ${name}`}
						busy={remove.isPending}
						size="icon-sm"
						variant="ghost"
					/>
				}
			>
				<Trash2Icon />
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Delete {name}?</AlertDialogTitle>
					<AlertDialogDescription>
						This permanently removes {files} ({formatBytes(entry.size)}) from{" "}
						{placeOf(entry)}. Consider a backup or disabling it instead.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<ConfirmAction
						onClick={() => remove.mutate({ enabled, name })}
						variant="destructive"
					>
						Delete
					</ConfirmAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

/** The name, as the button that opens the row's files. A lone file has none. */
function NameCell({
	entry,
	filesId,
	onToggle,
	open,
}: {
	entry: CustomEntry;
	filesId: string;
	onToggle: () => void;
	open: boolean;
}) {
	if (entry.kind === "file") {
		return (
			<div className="flex items-center gap-2 py-1 pl-6">
				<EntryName entry={entry} />
			</div>
		);
	}
	return (
		<button
			aria-controls={open ? filesId : undefined}
			aria-expanded={open}
			className="flex w-full cursor-pointer items-center gap-2 rounded-lg py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
			onClick={onToggle}
			type="button"
		>
			<ChevronRightIcon
				aria-hidden="true"
				className={cn(
					"size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
					open && "rotate-90"
				)}
			/>
			<EntryName entry={entry} />
		</button>
	);
}

/** A GameBanana mod's own page, and its update when there is a newer file. */
function useModActions({ enabled, source }: CustomEntry) {
	const updates = useModUpdates(Boolean(source));
	const { start } = useModInstall();
	const [starting, setStarting] = useState(false);
	const active = useIsActive(source ? modKey(source.id) : "");
	if (!source) {
		return null;
	}
	const { id, name } = source;
	const page = () => goTo(`downloads/mods/${id}`);
	const update = enabled ? updates.find((u) => u.id === id) : undefined;
	return {
		name,
		page,
		update: update && {
			busy: starting || active,
			run: async () => {
				if (!update.fileId) {
					page();
					return;
				}
				setStarting(true);
				await start({ id, name }, update.fileId);
				setStarting(false);
			},
		},
	};
}

const NUMBER_CELL =
	"py-2 pr-3 text-right font-mono text-muted-foreground text-xs tabular-nums";

function EntryRow({ entry }: { entry: CustomEntry }) {
	const { enabled, name } = entry;
	const id = rowId(entry);
	const row = useOpenRow(id);
	const filesId = useId();
	const toggle = useCommand("set_custom_entry_enabled", INVALIDATE);
	const open = useCommand("open_custom_folder");
	const menuFor = useContextMenu();
	// Controlled so the right-click menu's Delete… opens the same question.
	const [confirming, setConfirming] = useState(false);
	// These are removed from the Downloads page (uninstall), so installs and
	// updates stay consistent.
	const isDownload = fromDownloads(entry);
	const mod = useModActions(entry);
	const use = useHudSwitch(mod?.name ?? name);
	const turn = (on: boolean) => {
		carryRow(id, rowId({ enabled: on, name }));
		// TF2 uses one HUD at a time, so the others make room.
		if (on && entry.contentType === "hud") {
			use.mutate({ enabled, name });
			return;
		}
		toggle.mutate({ enabled: on, name });
	};
	const menuItems = () =>
		customMenuItems(entry, {
			delete: isDownload ? undefined : () => setConfirming(true),
			open: () => open.mutate({ enabled, name }),
			page: mod?.page,
			toggle: () => turn(!enabled),
			update: mod?.update?.busy ? undefined : mod?.update?.run,
		});
	return (
		<>
			<tr
				className="transition-colors hover:bg-tint"
				onContextMenu={menuFor(menuItems, name)}
				onKeyDown={menuKeys(menuItems)}
			>
				<td className="py-2 pr-3 pl-4">
					<Switch
						aria-label={enabled ? `Disable ${name}` : `Enable ${name}`}
						checked={enabled}
						onCheckedChange={turn}
						// Not `disabled`: that takes the keyboard off the switch.
						readOnly={toggle.isPending || use.isPending}
					/>
				</td>
				<td className="max-w-0 py-1 pr-3">
					<NameCell
						entry={entry}
						filesId={filesId}
						onToggle={() => toggleRow(id)}
						open={Boolean(row)}
					/>
				</td>
				<td className={cn("py-2 pr-3", TYPE_CELL)}>
					<span className={TYPE_TEXT}>
						<TypeChip type={entry.contentType} />
					</span>
				</td>
				<td className={cn(NUMBER_CELL, TYPE_CELL)}>
					<span className={TYPE_TEXT}>{formatBytes(entry.size)}</span>
				</td>
				<td className={cn(NUMBER_CELL, MODIFIED_CELL)}>
					<span className={MODIFIED_TEXT}>
						{entry.modified ? timeAgo(entry.modified) : "-"}
					</span>
				</td>
				<td className="py-2 pr-4">
					<div className="flex justify-end gap-1">
						{mod?.update ? (
							<Button
								aria-label={`Update ${mod.name}`}
								busy={mod.update.busy}
								onClick={mod.update.run}
								size="icon-sm"
								variant="ghost"
							>
								<RefreshCwIcon />
							</Button>
						) : null}
						{mod ? (
							<Button
								aria-label={`${mod.name}: its page`}
								onClick={mod.page}
								size="icon-sm"
								variant="ghost"
							>
								<InfoIcon />
							</Button>
						) : null}
						<Button
							aria-label={`Show ${name}`}
							onClick={() => open.mutate({ enabled, name })}
							size="icon-sm"
							variant="ghost"
						>
							<FolderOpenIcon />
						</Button>
						{isDownload ? (
							<span
								className="flex size-7 items-center justify-center text-muted-foreground"
								title="Uninstall from the Downloads page"
							>
								<PackageIcon className="size-4" />
							</span>
						) : (
							<DeleteEntry
								entry={entry}
								onOpenChange={setConfirming}
								open={confirming}
							/>
						)}
					</div>
				</td>
			</tr>
			{row ? (
				<tr id={filesId}>
					<td className="pr-5 pb-4 pl-20 max-md:pl-5" colSpan={6}>
						<EntryFiles entry={entry} id={id} row={row} />
					</td>
				</tr>
			) : null}
		</>
	);
}

/** Drawn again only when its entry changed: the list can have hundreds. */
export const InstallationRow = memo(EntryRow);
