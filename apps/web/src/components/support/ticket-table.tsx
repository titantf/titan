import {
	TICKET_SOURCE_LABELS,
	type TicketListItem,
	ticketCategoryLabel,
} from "@hype/contracts/support";
import { TICKET_PRIORITY_LABELS } from "@hype/contracts/support-bulk";
import { Badge } from "@hype/ui/components/badge";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import type { Route } from "next";
import Link from "next/link";
import {
	RowCheckbox,
	SelectPageCheckbox,
} from "@/components/admin/bulk/bulk-bar";
import type { BulkSelection } from "@/components/admin/bulk/use-bulk-selection";
import { Highlight } from "@/components/site/highlight";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";
import { StaffPersonLine } from "./person-chip";
import { TicketStatusBadge } from "./status-badge";

interface RowProps {
	hrefFor: (n: number, ticket: TicketListItem) => string;
	selection?: BulkSelection;
	showOwner: boolean;
	ticket: TicketListItem;
	words: readonly string[];
}

/** Staff-only marks under the subject: a raised priority and the tags. */
function StaffMarks({ ticket }: { ticket: TicketListItem }) {
	const raised =
		ticket.priority === "high" || ticket.priority === "urgent"
			? ticket.priority
			: null;
	if (!(raised || ticket.tags?.length)) {
		return null;
	}
	return (
		<span className="mt-1 flex flex-wrap gap-1">
			{raised ? (
				<Badge variant={raised === "urgent" ? "destructive" : "outline"}>
					{TICKET_PRIORITY_LABELS[raised]}
				</Badge>
			) : null}
			{ticket.tags?.map((tag) => (
				<Badge className="font-normal" key={tag} variant="secondary">
					{tag}
				</Badge>
			))}
		</span>
	);
}

/** The last reply, or the ticket itself while nobody has replied. */
const updatedAt = (t: TicketListItem): string => t.lastReplyAt ?? t.createdAt;

function SubjectCell({
	hrefFor,
	selection,
	showOwner,
	ticket: t,
	words,
}: RowProps) {
	const source =
		showOwner && t.source !== "site"
			? ` · ${TICKET_SOURCE_LABELS[t.source]}`
			: "";
	return (
		<TableCell className="relative w-full max-w-0">
			{/* On a phone or tablet the subject gets a second line before it is
			    cut, and on a phone the whole cell opens the ticket. */}
			<Link
				className="block truncate font-medium hover:underline max-lg:line-clamp-2 max-lg:whitespace-normal max-lg:break-words max-sm:after:absolute max-sm:after:inset-0"
				href={hrefFor(t.number, t) as Route}
			>
				<Highlight text={t.subject} words={words} />
			</Link>
			<span className="block truncate text-muted-foreground text-xs">
				<Highlight text={ticketCategoryLabel(t.category)} words={words} />
				{source}
				{t.replyCount > 0
					? ` · ${countLabel(t.replyCount, "reply", "replies")}`
					: ""}
				{selection && t.assignee ? (
					<span className="lg:hidden"> · {t.assignee.name}</span>
				) : null}
			</span>
			{/* Phones have no Last updated column: the time gets its own line. */}
			<span className="block whitespace-normal text-muted-foreground text-xs sm:hidden">
				Updated <RelativeTime date={updatedAt(t)} />
			</span>
			{selection ? <StaffMarks ticket={t} /> : null}
		</TableCell>
	);
}

function PersonCell({
	person,
	words,
	empty,
	className,
}: {
	person: TicketListItem["owner"] | TicketListItem["assignee"];
	words: readonly string[];
	empty?: string;
	className: string;
}) {
	return (
		<TableCell className={className}>
			{person ? (
				<StaffPersonLine person={person}>
					<Highlight text={person.name} words={words} />
				</StaffPersonLine>
			) : (
				<span className="text-muted-foreground text-xs">{empty}</span>
			)}
		</TableCell>
	);
}

function TicketTableRow(props: RowProps) {
	const { selection, showOwner, ticket: t, words } = props;
	const id = String(t.number);
	return (
		<TableRow
			className={t.status === 0 ? "text-muted-foreground" : ""}
			data-state={selection?.isPicked(id) ? "selected" : undefined}
		>
			{selection ? (
				<TableCell>
					<RowCheckbox
						id={id}
						label={`ticket #${t.number}`}
						selection={selection}
					/>
				</TableCell>
			) : null}
			<TableCell className="text-muted-foreground text-xs tabular-nums">
				<Highlight text={`#${t.number}`} words={words} />
			</TableCell>
			<SubjectCell {...props} />
			{showOwner ? (
				<PersonCell
					className="hidden md:table-cell"
					person={t.owner}
					words={words}
				/>
			) : null}
			{selection ? (
				<PersonCell
					className="hidden lg:table-cell"
					empty="Nobody"
					person={t.assignee}
					words={[]}
				/>
			) : null}
			<TableCell className="hidden text-muted-foreground text-xs md:table-cell">
				<RelativeTime date={t.createdAt} />
			</TableCell>
			<TableCell className="hidden text-muted-foreground text-xs sm:table-cell">
				<RelativeTime date={updatedAt(t)} withTitle />
			</TableCell>
			<TableCell className="text-right">
				<TicketStatusBadge label={t.statusLabel} status={t.status} />
			</TableCell>
		</TableRow>
	);
}

/**
 * Ticket list table (user & staff). With `selection` (the staff list, #785)
 * each row gets a checkbox, and the assignee, priority and tags show.
 */
export function TicketTable({
	items,
	hrefFor,
	showOwner = false,
	words = [],
	selection,
}: {
	items: TicketListItem[];
	hrefFor: (n: number, ticket: TicketListItem) => string;
	showOwner?: boolean;
	/** Searched words to mark in the number, subject, category and owner. */
	words?: readonly string[];
	selection?: BulkSelection;
}) {
	return (
		<div className="overflow-hidden rounded-2xl bg-card">
			<Table>
				<TableHeader>
					<TableRow>
						{selection ? (
							<TableHead className="w-10">
								<SelectPageCheckbox selection={selection} />
							</TableHead>
						) : null}
						<TableHead className="w-20">Number</TableHead>
						<TableHead>Subject</TableHead>
						{showOwner ? (
							<TableHead className="hidden md:table-cell">User</TableHead>
						) : null}
						{selection ? (
							<TableHead className="hidden lg:table-cell">Assignee</TableHead>
						) : null}
						<TableHead className="hidden md:table-cell">Submitted</TableHead>
						<TableHead className="hidden sm:table-cell">Last updated</TableHead>
						<TableHead className="text-right">Status</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((t) => (
						<TicketTableRow
							hrefFor={hrefFor}
							key={t.id}
							selection={selection}
							showOwner={showOwner}
							ticket={t}
							words={words}
						/>
					))}
				</TableBody>
			</Table>
		</div>
	);
}
