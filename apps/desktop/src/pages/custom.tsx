import { Button } from "@hype/ui/components/button";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@hype/ui/components/input-group";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "cn";
import { FolderOpenIcon, SearchIcon } from "lucide-react";
import { useDeferredValue, useMemo } from "react";
import type { BranchedMenuSection } from "../components/branched-menu";
import { BranchedMenu } from "../components/branched-menu";
import { BackupBar } from "../components/custom-backup-bar";
import {
	InstallationRow,
	MODIFIED_CELL,
	MODIFIED_TEXT,
	TYPE_CELL,
	TYPE_TEXT,
} from "../components/installation-row";
import { LoadError } from "../components/load-error";
import { PageBody, PageHeader, Stat } from "../components/page";
import { formatBytes, formatNumber } from "../lib/format";
import {
	type CustomOverview,
	emptyText,
	filterEntries,
	type InstallFilter,
} from "../lib/installs";
import {
	rowKeys,
	setInstallsView,
	useInstallsView,
} from "../lib/installs-view";
import { useCommand, useCustom } from "../lib/queries";

const FILTERS: [InstallFilter, string][] = [
	["all", "All"],
	["enabled", "Enabled"],
	["disabled", "Disabled"],
	["conflicts", "Conflicts"],
];

const HEAD = "pt-3.5 pr-3 pb-1 font-semibold";

/** The counters, then the filters and the search of the list. */
function Overview({ data }: { data: CustomOverview | undefined }) {
	const { filter, query } = useInstallsView();
	return (
		<>
			<div className="grid grid-cols-4 gap-3 max-md:grid-cols-2">
				<Stat
					label="Entries"
					value={data ? formatNumber(data.entries.length) : "-"}
				/>
				<Stat
					label="Enabled"
					value={
						data
							? formatNumber(data.entries.filter((e) => e.enabled).length)
							: "-"
					}
				/>
				<Stat
					label="Total size"
					value={data ? formatBytes(data.totalSize) : "-"}
				/>
				<Stat
					label="Conflicting files"
					value={data ? formatNumber(data.conflictCount) : "-"}
				/>
			</div>
			<div className="flex items-center justify-between gap-3">
				<fieldset className="flex flex-wrap gap-1.5">
					<legend className="sr-only">Show</legend>
					{FILTERS.map(([value, label]) => (
						<button
							aria-pressed={filter === value}
							className={cn(
								"h-8 rounded-full px-3.5 font-semibold text-sm transition-colors",
								filter === value
									? "bg-foreground text-background"
									: "bg-card text-foreground hover:bg-tint-strong"
							)}
							key={value}
							onClick={() => setInstallsView({ filter: value })}
							type="button"
						>
							{label}
						</button>
					))}
				</fieldset>
				<InputGroup className="max-w-56 rounded-full bg-card">
					<InputGroupAddon>
						<SearchIcon aria-hidden="true" />
					</InputGroupAddon>
					<InputGroupInput
						aria-label="Filter entries"
						onChange={(e) => setInstallsView({ query: e.target.value })}
						placeholder="Search by name"
						value={query}
					/>
				</InputGroup>
			</div>
		</>
	);
}

export function CustomPage() {
	const custom = useCustom();
	const open = useCommand("open_custom_folder");
	const { filter, query } = useInstallsView();
	const { data } = custom;
	// The box shows each letter at once; a long list follows (#2484).
	const wanted = useDeferredValue(query);
	// The folder could not be listed (TF2 missing, permissions): nothing to act on.
	const unavailable = Boolean(custom.error) && !data;

	const entries = useMemo(
		() => filterEntries(data?.entries ?? [], filter, wanted),
		[data, filter, wanted]
	);

	const keyOf = useMemo(() => rowKeys(data?.entries ?? []), [data]);

	// One branch per entry that ships the file. Entries come sorted the way TF2
	// searches tf/custom, so the first one is the copy the game loads.
	const conflictTree = useMemo<BranchedMenuSection[]>(
		() =>
			(data?.conflicts ?? []).slice(0, 100).map((c) => ({
				active: c.entries[0],
				children: c.entries.map((name, i) => ({
					label: name,
					meta:
						i === 0 ? (
							<span className="rounded-full bg-success/15 px-2 py-0.5 font-semibold text-[11px] text-success">
								Loaded
							</span>
						) : (
							<span className="text-[11px] text-muted-foreground">
								Overridden
							</span>
						),
					title: `Show ${name} in its folder`,
					value: name,
				})),
				key: c.path,
				label: c.path,
				meta: `${c.entries.length} entries`,
				title: c.path,
			})),
		[data]
	);

	return (
		<>
			<PageHeader
				actions={
					<>
						<Button
							disabled={unavailable}
							onClick={() => open.mutate({})}
							variant="outline"
						>
							<FolderOpenIcon data-icon="inline-start" />
							Open folder
						</Button>
						<BackupBar unavailable={unavailable} />
					</>
				}
				description={
					<span className="selectable font-mono text-xs">
						{data?.customDir ?? "tf/custom"}
					</span>
				}
				title="Installations"
			/>
			<PageBody className="space-y-4">
				{custom.error ? (
					<LoadError
						error={custom.error}
						query={custom}
						title="Installations unavailable"
					/>
				) : null}
				{unavailable ? null : <Overview data={data} />}
				{custom.isPending ? <Skeleton className="h-64" /> : null}
				{custom.isPending || unavailable ? null : (
					<div className="@container overflow-hidden rounded-2xl bg-card">
						<table className="w-full table-fixed text-sm">
							<thead className="text-left font-semibold text-[11px] text-muted-foreground uppercase tracking-[0.08em]">
								<tr>
									<th className="w-[4.5rem] pt-3.5 pb-1 pl-4 font-semibold">
										On
									</th>
									<th className="pt-3.5 pr-3 pb-1 font-semibold">Name</th>
									<th className={cn(HEAD, "w-32", TYPE_CELL)}>
										<span className={TYPE_TEXT}>Type</span>
									</th>
									<th className={cn(HEAD, "w-24 text-right", TYPE_CELL)}>
										<span className={TYPE_TEXT}>Size</span>
									</th>
									<th className={cn(HEAD, "w-24 text-right", MODIFIED_CELL)}>
										<span className={MODIFIED_TEXT}>Modified</span>
									</th>
									<th
										className={cn(
											"pt-3.5 pr-4 pb-1",
											entries.some((entry) => entry.source) ? "w-40" : "w-24"
										)}
									/>
								</tr>
							</thead>
							<tbody>
								{entries.map((entry) => (
									<InstallationRow entry={entry} key={keyOf(entry)} />
								))}
								{entries.length === 0 ? (
									<tr>
										<td
											className="py-10 text-center text-muted-foreground"
											colSpan={6}
										>
											{emptyText(data?.entries.length ?? 0, filter, wanted)}
										</td>
									</tr>
								) : null}
							</tbody>
						</table>
					</div>
				)}
				{data &&
				data.conflicts.length > 0 &&
				(filter === "conflicts" || filter === "all") ? (
					<section className="space-y-2">
						<h2 className="px-1 font-semibold text-muted-foreground text-xs uppercase tracking-[0.14em]">
							Conflicts
						</h2>
						<p className="text-muted-foreground text-xs">
							These files are in more than one enabled entry. TF2 loads the
							first one alphabetically. Click an entry to show it in its folder.
						</p>
						<div className="rounded-2xl bg-card px-4 py-2">
							<BranchedMenu
								aria-label="Conflicting files"
								defaultOpen={[0, 1, 2]}
								onSelect={(_, child) =>
									open.mutate({ enabled: true, name: child.value })
								}
								sections={conflictTree}
							/>
						</div>
						{data.conflictCount > 100 ? (
							<p className="text-muted-foreground text-xs">
								…and {formatNumber(data.conflictCount - 100)} more
							</p>
						) : null}
					</section>
				) : null}
			</PageBody>
		</>
	);
}
