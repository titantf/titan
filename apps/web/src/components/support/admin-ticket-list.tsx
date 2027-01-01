"use client";

// The staff support ticket list with multi-select and bulk actions (#785):
// tick rows or the page, or take every ticket the tab and search match, then
// close, reopen, assign, set priority or status, tag or delete them at once.
import { hasRole } from "@hype/auth/role-rank";
import type { PageResult } from "@hype/contracts/pagination";
import type { TicketListItem } from "@hype/contracts/support";
import {
	TICKET_BULK_MAX,
	type TicketBulkAction,
	type TicketBulkTarget,
} from "@hype/contracts/support-bulk";
import type {
	TicketGroupId,
	TicketQueue,
	TicketSort,
} from "@hype/contracts/support-queues";
import {
	CircleCheckIcon,
	FlagIcon,
	ListChecksIcon,
	RotateCcwIcon,
	TagIcon,
	Trash2Icon,
	UserRoundIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
	type BulkAction,
	BulkActionBar,
	SelectAllMatching,
} from "@/components/admin/bulk/bulk-bar";
import { useBulkSelection } from "@/components/admin/bulk/use-bulk-selection";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { useEndless } from "@/components/site/use-endless";
import { useMe } from "@/hooks/use-me";
import { listHref } from "@/lib/search-query";
import { roleOf } from "@/lib/staff-role";
import { adminTicketPath } from "./format";
import { TicketBulkDialog } from "./ticket-bulk-dialog";
import { STAFF_TICKETS_KEY } from "./ticket-lists";
import { TicketTable } from "./ticket-table";

const ACTIONS: readonly BulkAction<TicketBulkAction>[] = [
	{
		hint: "Tell each player it is closed",
		icon: <CircleCheckIcon />,
		id: "close",
		label: "Close",
	},
	{
		hint: "Back into the open queue",
		icon: <RotateCcwIcon />,
		id: "reopen",
		label: "Reopen",
	},
	{
		hint: "Give them to a staff member",
		icon: <UserRoundIcon />,
		id: "assign",
		label: "Assign",
	},
	{
		hint: "Low, normal, high or urgent",
		icon: <FlagIcon />,
		id: "priority",
		label: "Priority",
	},
	{
		hint: "Needs reply or waiting on player",
		icon: <ListChecksIcon />,
		id: "status",
		label: "Status",
	},
	{
		hint: "Add a tag to each ticket",
		icon: <TagIcon />,
		id: "tag",
		label: "Tag",
	},
];

const DELETE: BulkAction<TicketBulkAction> = {
	destructive: true,
	hint: "Admins only, cannot be undone",
	icon: <Trash2Icon />,
	id: "delete",
	label: "Delete",
};

/**
 * The staff ticket list: the server renders the first page, the next pages
 * load as the list end nears the screen (#873). Search, tab and filters stay
 * in the address; the page number does not.
 */
export function AdminTicketList({
	category,
	first,
	group,
	hrefQuery,
	limit,
	listedAt,
	path,
	q,
	queue,
	sort,
	status,
	user,
}: {
	/** The one category the list is narrowed to. */
	category?: string;
	first: PageResult<TicketListItem>;
	/** Category group the list is narrowed to. */
	group?: TicketGroupId;
	/** The address's own params (as the page keeps them), for the next link. */
	hrefQuery: Record<string, string | undefined>;
	limit: number;
	/** When the server read the first page. */
	listedAt: string;
	/** The queue's page. */
	path: string;
	q?: string;
	queue: TicketQueue;
	sort: TicketSort;
	status: "open" | "closed" | "all";
	/** Only the tickets of this player. */
	user?: string;
}) {
	const router = useRouter();
	const me = useMe();
	const { items, lastPage, list } = useEndless<TicketListItem>({
		first,
		key: (t) => t.id,
		path: "/api/support/admin/tickets",
		query: { category, group, limit, q, queue, sort, status, user },
		queryKey: STAFF_TICKETS_KEY,
	});
	const ids = useMemo(() => items.map((t) => String(t.number)), [items]);
	const selection = useBulkSelection(
		ids,
		first.total,
		`${queue}|${status}|${group ?? ""}|${category ?? ""}|${q ?? ""}|${sort}|${user ?? ""}`
	);
	// A real link to the next page, so "Load more" works before the script.
	const next =
		lastPage && lastPage.page < lastPage.pages
			? listHref(path, {
					...hrefQuery,
					page: lastPage.page + 1,
				})
			: undefined;
	const [action, setAction] = useState<TicketBulkAction | null>(null);
	// Deleting is for admins; the server checks each ticket again.
	const actions = hasRole(roleOf(me.data), "admin")
		? [...ACTIONS, DELETE]
		: ACTIONS;
	const target: TicketBulkTarget = selection.allMatching
		? {
				filter: { category, group, q: q || undefined, queue, status, user },
				// What a player opened or wrote after that, nobody here has seen.
				listedAt,
			}
		: {
				numbers: selection.ids.map(Number),
				// A player who answered after this list was loaded keeps the ticket.
				shown: Object.fromEntries(
					items
						.filter((t) => selection.isPicked(String(t.number)))
						.map((t) => [t.number, t.lastReplyAt ?? t.createdAt])
				),
			};

	return (
		<>
			<SelectAllMatching
				max={TICKET_BULK_MAX}
				noun="ticket"
				pageSize={limit}
				selection={selection}
			/>
			<TicketTable
				hrefFor={adminTicketPath}
				items={items}
				selection={selection}
				showOwner
			/>
			<InfiniteEnd
				count={items.length}
				nextHref={next}
				noun="tickets"
				query={list}
				skeletonClassName="h-14 rounded-lg"
			/>
			<BulkActionBar
				actions={actions}
				noun="ticket"
				onAction={setAction}
				selection={selection}
			/>
			{action ? (
				<TicketBulkDialog
					action={action}
					count={selection.count}
					onClose={() => setAction(null)}
					onDone={() => {
						selection.clear();
						// The header counts come from the server; the rows from the list.
						list.refetch();
						router.refresh();
					}}
					target={target}
				/>
			) : null}
		</>
	);
}
