"use client";

import type {
	StaffContentKind,
	StaffContentRow,
} from "@hype/contracts/staff-content";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import type { RowAction } from "./post-row";
import { PostRow } from "./post-row";

const COLUMN: Record<StaffContentKind, string> = {
	comment: "Comment",
	post: "Post",
	wall: "Profile comment",
};

/**
 * The list of one kind. Rows that can be removed get a checkbox; the header
 * checkbox takes or drops all of them on this page.
 */
export function PostsTable({
	kind,
	items,
	selected,
	busy,
	onSelect,
	onSelectAll,
	onOpen,
	onAction,
}: {
	kind: StaffContentKind;
	items: StaffContentRow[];
	/** Ids selected for "Remove selected". */
	selected: ReadonlySet<string>;
	busy: boolean;
	onSelect: (id: string, checked: boolean) => void;
	onSelectAll: (checked: boolean) => void;
	onOpen: (row: StaffContentRow) => void;
	onAction: (row: StaffContentRow, action: RowAction) => void;
}) {
	const removable = items.filter((r) => r.can.remove);
	const selectable = removable.length > 0;
	const picked = removable.filter((r) => selected.has(r.id)).length;
	const showCounts = kind !== "wall";
	return (
		<Table aria-label={`${COLUMN[kind]}s`}>
			<TableHeader>
				<TableRow>
					{selectable ? (
						<TableHead className="w-8 pl-3">
							<Checkbox
								aria-label="Select all on this page"
								checked={picked > 0 && picked === removable.length}
								disabled={busy}
								indeterminate={picked > 0 && picked < removable.length}
								onCheckedChange={(checked) => onSelectAll(checked === true)}
							/>
						</TableHead>
					) : null}
					<TableHead
						className={cn("hidden md:table-cell", selectable ? null : "pl-3")}
					>
						Author
					</TableHead>
					<TableHead className={selectable ? undefined : "pl-3 md:pl-2"}>
						{COLUMN[kind]}
					</TableHead>
					{showCounts ? (
						<TableHead className="hidden text-right lg:table-cell">
							{kind === "post" ? "Likes and comments" : "Likes"}
						</TableHead>
					) : null}
					<TableHead className="hidden md:table-cell">Written</TableHead>
					<TableHead>
						<span className="sr-only md:not-sr-only">State</span>
					</TableHead>
					<TableHead className="w-10 pr-3">
						<span className="sr-only">Actions</span>
					</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{items.map((row) => (
					<PostRow
						busy={busy}
						key={row.id}
						onAction={(action) => onAction(row, action)}
						onOpen={() => onOpen(row)}
						onSelect={(checked) => onSelect(row.id, checked)}
						row={row}
						selectable={selectable}
						selected={selected.has(row.id)}
						showCounts={showCounts}
					/>
				))}
			</TableBody>
		</Table>
	);
}
