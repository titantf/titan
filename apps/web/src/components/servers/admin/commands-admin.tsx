"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ClipboardListIcon,
	PlusIcon,
	SearchXIcon,
	TerminalIcon,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import {
	FilterBar,
	FilterChips,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { EmptyState, StaffPage } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { CommandItem } from "../types";
import { CommandDialog } from "./command-dialog";
import { CommandsList } from "./commands-list";
import {
	COMMAND_SORT_OPTIONS,
	COMMANDS_KEY,
	commandCategories,
	commandSortOf,
	groupCommands,
	searchCommands,
} from "./commands-model";
import { PasteCommandsDialog } from "./paste-commands-dialog";
import {
	LoadError,
	SkeletonRows,
	useDialogTarget,
	useUrlSearch,
} from "./staff-list-parts";

const ALL = "all";
/** The list is synced from the plugins at each deploy (titantf/titan#103). */
const COMMANDS_INTRO =
	"The commands players read on the Commands page, synced from the plugins at every deploy. Edits made here last until the next deploy.";

/** Address bar state of the page (values equal to these are left out of it). */
const DEFAULTS = { cat: ALL, q: "", sort: "name" };

/** How many of `items` each category holds. */
function countByCategory(items: CommandItem[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const item of items) {
		counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
	}
	return counts;
}

/** No command at all yet: admins get the Add button. */
function NoCommands({
	addButton,
	canEdit,
}: {
	addButton: ReactNode;
	canEdit: boolean;
}) {
	return (
		<EmptyState
			action={canEdit ? addButton : null}
			hint={
				canEdit
					? "Add the chat commands players can use in game. They show on the Commands page."
					: "An admin adds the chat commands players can use in game."
			}
			icon={TerminalIcon}
			title="No commands yet"
		/>
	);
}

/** Commands exist, but none in this category or matching the search. */
function NoMatchingCommands({ search }: { search: string }) {
	const text = search.trim();
	return (
		<EmptyState
			hint={
				text
					? "Check the spelling, clear the search or look in all categories."
					: "This category has no commands. Look in all categories."
			}
			icon={SearchXIcon}
			title={text ? `No commands match "${text}"` : "No commands here"}
		/>
	);
}

/**
 * Commands manager (legacy addcommands.php): the chat command reference
 * players read on /commands. Mods and up can look; adding, editing and
 * deleting needs `canEdit`, admin unless the owner chose another role (#498).
 */
export function CommandsAdmin({ canEdit }: { canEdit: boolean }) {
	const queryClient = useQueryClient();
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const [search, setSearch] = useUrlSearch(filters.q, (q) => setFilters({ q }));
	const [pasting, setPasting] = useState(false);
	const editor = useDialogTarget<{ command: CommandItem | null }>();
	const deleting = useDialogTarget<CommandItem>();

	// The list is the public one, which browsers may keep for five minutes:
	// `no-store` so a command saved a second ago is in the table.
	const list = useQuery({
		queryFn: () =>
			api.get<{ items: CommandItem[] }>("/api/servers/commands", undefined, {
				cache: "no-store",
			}),
		queryKey: COMMANDS_KEY,
	});
	const remove = useMutation({
		mutationFn: (command: CommandItem) =>
			api.delete<{ ok: true }>(`/api/servers/admin/commands/${command.id}`),
		onError: (error, command) =>
			toast.error(errorMessage(error, "Could not delete the command"), {
				id: `delete-command-${command.id}`,
			}),
		// The dialog is gone by now: say that it runs (#1533).
		onMutate: (command) => {
			toast.loading(`Deleting ${command.command}`, {
				id: `delete-command-${command.id}`,
			});
		},
		onSuccess: (_data, command) => {
			toast.success(`Deleted ${command.command}`, {
				id: `delete-command-${command.id}`,
			});
			queryClient.invalidateQueries({ queryKey: COMMANDS_KEY });
		},
	});

	const all = list.data?.items;
	const categories = useMemo(() => commandCategories(all ?? []), [all]);
	const matches = useMemo(
		() => searchCommands(all ?? [], search),
		[all, search]
	);
	const category = categories.includes(filters.cat) ? filters.cat : ALL;
	const sort = commandSortOf(filters.sort);
	const groups = useMemo(
		() =>
			groupCommands(
				category === ALL
					? matches
					: matches.filter((item) => item.category === category),
				sort
			),
		[matches, category, sort]
	);
	const perCategory = useMemo(() => countByCategory(matches), [matches]);

	const addCommand = () => editor.show({ command: null });
	const addButton = (
		<Button onClick={addCommand}>
			<PlusIcon data-icon="inline-start" />
			Add command
		</Button>
	);

	let body = <SkeletonRows className="h-11 rounded-lg" count={8} />;
	if (all && groups.length > 0) {
		body = (
			<CommandsList
				canEdit={canEdit}
				groups={groups}
				onDelete={deleting.show}
				onEdit={(command) => editor.show({ command })}
			/>
		);
	} else if (all && all.length === 0) {
		body = <NoCommands addButton={addButton} canEdit={canEdit} />;
	} else if (all) {
		body = <NoMatchingCommands search={search} />;
	} else if (list.error) {
		body = (
			<LoadError
				error={list.error}
				onRetry={() => list.refetch()}
				title="Could not load the commands"
			/>
		);
	}

	return (
		<StaffPage
			actions={
				canEdit ? (
					<>
						<Button onClick={() => setPasting(true)} variant="outline">
							<ClipboardListIcon data-icon="inline-start" />
							Paste many
						</Button>
						{addButton}
					</>
				) : null
			}
			description={COMMANDS_INTRO}
			title="Chat commands"
		>
			<FilterBar>
				<SearchField
					className="md:max-w-xs"
					label="Search commands, aliases and descriptions"
					onChange={setSearch}
					placeholder="Search commands"
					value={search}
				/>
				{/* A row of its own from the start: the categories come with the list. */}
				<FilterChips
					className="basis-full"
					label="Category"
					onChange={(next) => setFilters({ cat: next })}
					options={[
						{
							count: all ? matches.length : undefined,
							label: "All",
							value: ALL,
						},
						...categories.map((name) => ({
							count: perCategory.get(name) ?? 0,
							label: name,
							value: name,
						})),
					]}
					value={category}
				/>
				<SortSelect
					onChange={(next) => setFilters({ sort: next })}
					options={COMMAND_SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			{body}
			{canEdit && editor.target ? (
				<CommandDialog
					categories={categories}
					command={editor.target.command}
					defaultCategory={category === ALL ? "" : category}
					existing={all ?? []}
					key={editor.id}
					onOpenChange={editor.setOpen}
					open={editor.open}
				/>
			) : null}
			{canEdit ? (
				<PasteCommandsDialog
					existing={all ?? []}
					onOpenChange={setPasting}
					open={pasting}
				/>
			) : null}
			{deleting.target ? (
				<ConfirmDialog
					confirmLabel="Delete command"
					description="Removes it from the Commands page until the next deploy, which lists every command the plugins register again. The command itself keeps working in game."
					destructive
					onConfirm={() => deleting.target && remove.mutate(deleting.target)}
					onOpenChange={deleting.setOpen}
					open={deleting.open}
					title={`Delete ${deleting.target.command} from the list?`}
				/>
			) : null}
		</StaffPage>
	);
}
