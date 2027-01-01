"use client";

// One card of the staff board (#497) and its Move menu. A card without moves
// has no menu; its last line says where the item is changed instead.
import { opensNewTab } from "@hype/contracts/own-site";
import {
	BOARD_COLUMN_LABELS,
	BOARD_SOURCE_LABELS,
	type BoardCard,
	type BoardColumn,
	type BoardMoveKind,
} from "@hype/contracts/staff-board";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { ArrowRightLeftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { OutsideMark } from "@/components/site/outside-mark";
import { RelativeTime } from "@/components/site/relative-time";
import { toast } from "@/lib/toast";

import { moveHint, moveKindOf } from "./board-text";
import { useBoardMove } from "./use-board";

/** Labels a card shows; the item's page has the rest. */
const MAX_LABELS = 3;

const linkClass =
	"rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/** Our pages open here, GitHub in a tab of its own. */
function ItemLink({ children, href }: { children: ReactNode; href: string }) {
	if (!opensNewTab(href)) {
		return (
			<Link className={linkClass} href={href as Route}>
				{children}
			</Link>
		);
	}
	return (
		<a
			className={linkClass}
			href={href}
			rel="noopener noreferrer"
			target="_blank"
		>
			{children}
			<OutsideMark className="ml-1 inline" href={href} />
		</a>
	);
}

function MoveMenu({
	card,
	kind,
	number,
}: {
	card: BoardCard;
	kind: BoardMoveKind;
	number: number;
}) {
	const [closing, setClosing] = useState(false);
	const move = useBoardMove(({ column }) =>
		toast.success(`${card.label} is in "${BOARD_COLUMN_LABELS[column]}" now.`)
	);
	const moveTo = (to: BoardColumn) =>
		move.mutate({ from: card.column, kind, number, to });
	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label={`Move ${card.label}`}
							busy={move.isPending}
							size="sm"
							variant="outline"
						>
							<ArrowRightLeftIcon aria-hidden /> Move
						</Button>
					}
				/>
				<DropdownMenuContent align="end" className="w-64" phoneTitle="Move to">
					{card.moves.map((to) => (
						<DropdownMenuItem
							key={to}
							onClick={() => (to === "done" ? setClosing(true) : moveTo(to))}
						>
							<span className="grid">
								<span className="font-medium">{BOARD_COLUMN_LABELS[to]}</span>
								<span className="text-muted-foreground text-xs">
									{moveHint(card, to)}
								</span>
							</span>
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
			<ConfirmDialog
				confirmLabel="Close it"
				description="The player sees that it is closed. You can open it again from Done lately."
				onConfirm={() => moveTo("done")}
				onOpenChange={setClosing}
				open={closing}
				title={`Close ${card.label}?`}
			/>
		</>
	);
}

function Labels({ labels }: { labels: string[] }) {
	const more = labels.slice(MAX_LABELS);
	return (
		<ul aria-label="Labels" className="flex flex-wrap gap-1 text-xs">
			{labels.slice(0, MAX_LABELS).map((label) => (
				<li
					className="wrap-anywhere rounded-md bg-tint px-1.5 py-0.5 text-muted-foreground"
					key={label}
				>
					{label}
				</li>
			))}
			{more.length > 0 ? (
				<li
					className="px-1 py-0.5 text-muted-foreground"
					title={more.join(", ")}
				>
					+{more.length} more
				</li>
			) : null}
		</ul>
	);
}

export function BoardCardView({ card }: { card: BoardCard }) {
	const kind = moveKindOf(card);
	return (
		<article className="grid gap-2 rounded-lg bg-card p-3 text-sm">
			<div className="flex items-start justify-between gap-2 text-muted-foreground text-xs">
				<span className="tabular-nums leading-6">
					{BOARD_SOURCE_LABELS[card.source]} · {card.label}
				</span>
				{card.priority ? (
					<StatusPill tone={card.urgent ? "bad" : "neutral"}>
						{card.priority}
					</StatusPill>
				) : null}
			</div>
			<h3 className="wrap-anywhere font-medium leading-snug">
				{card.href ? (
					<ItemLink href={card.href}>{card.title}</ItemLink>
				) : (
					card.title
				)}
			</h3>
			{card.detail ? (
				<p className="wrap-anywhere text-muted-foreground text-xs">
					{card.detail}
				</p>
			) : null}
			{card.labels.length > 0 ? <Labels labels={card.labels} /> : null}
			{card.issue ? (
				<p className="text-xs">
					<ItemLink href={card.issue.url}>
						GitHub issue #{card.issue.number}
					</ItemLink>
				</p>
			) : null}
			<div className="flex items-end justify-between gap-2 text-muted-foreground text-xs">
				<div className="grid min-w-0 gap-0.5">
					{card.assignees.length > 0 ? (
						<span className="wrap-anywhere">
							With {card.assignees.join(", ")}
						</span>
					) : null}
					<RelativeTime date={card.updatedAt} withTitle />
					{card.where ? <span>{card.where}</span> : null}
				</div>
				{kind && card.number && card.moves.length > 0 ? (
					<MoveMenu card={card} kind={kind} number={card.number} />
				) : null}
			</div>
		</article>
	);
}
