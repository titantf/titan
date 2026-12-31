"use client";

// What a report is about (#529), on the report's page: the text as typed
// (removed and folded content too), its author, a link, how many other open
// reports it has, and Remove or Restore. The buttons use the staff actions,
// dialogs and words of /admin/posts and /admin/forum.
import type {
	ReportedContent,
	ReportedItem,
} from "@hype/contracts/admin-reports";
import type { ContentReportType } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { RotateCcwIcon, Trash2Icon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import {
	NoActionNote,
	PlainText,
	RemovalState,
	removalLine,
	SiteLink,
} from "@/components/admin/content/parts";
import { reasonWords as forumReasonWords } from "@/components/admin/forum/forum-shared";
import { useForumActions } from "@/components/admin/forum/use-thread-actions";
import { Fact } from "@/components/admin/kit/fact";
import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { RolePill, StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import type { RowAction } from "@/components/admin/posts/post-row";
import { useContentAction } from "@/components/admin/posts/use-content-action";
import {
	KIND_NOUN,
	noActionReason,
	reasonWords,
} from "@/components/admin/posts/words";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { EditHistoryButton } from "@/components/social/edit-history";
import { countLabel } from "@/lib/format";

import { REPORTS_KEY } from "./report-text";
import { ReportedPicture } from "./reported-picture";

type StaffKind = NonNullable<ReportedItem["staffKind"]>;

const TITLE: Record<ContentReportType, string> = {
	comment: "Reported comment",
	contract: "Reported contract",
	forum_comment: "Reported forum reply",
	forum_thread: "Reported forum thread",
	gallery_picture: "Reported picture",
	group_message: "Reported group message",
	post: "Reported post",
	private_message: "Reported private message",
	profile_comment: "Reported profile comment",
	profile_look: "Reported profile design",
	profile_theme: "Reported profile theme",
	trade_offer: "Reported trade",
	trade_post: "Reported trade post",
	trade_rating: "Reported trade rating",
};

/** What the title of an item is; a trade post and a trade have none. */
const TITLE_LABEL: Partial<Record<ContentReportType, string>> = {
	forum_comment: "Thread",
	forum_thread: "Title",
	trade_rating: "Rating",
};

/** Where staff act on what has no Remove button here. */
const ELSEWHERE: Partial<Record<ContentReportType, ReactNode>> = {
	contract: (
		<>
			Staff take a contract down in the{" "}
			<Link
				className="font-medium text-brand-text underline-offset-4 hover:underline"
				href={"/admin/progression/player-bounties/reported" as Route}
				prefetch={false}
			>
				contract queue
			</Link>
			.
		</>
	),
	group_message:
		"Only the players in the chat can open it. The report below has the few messages around this one. That you read it is in the staff log.",
	private_message:
		"Only the two players can open the conversation. The report below has the few messages around this one. That you read it is in the staff log.",
	trade_offer:
		"Only the two players can open a trade. The report below has its record.",
	trade_post: "Staff close an open trade post on its own page.",
	trade_rating:
		"Staff remove a rating in the trades of the player it is about.",
};

/** A guestbook post keeps its edit history as a post. */
const historyOf = (kind: StaffKind) => (kind === "wall" ? "post" : kind);

const nounOf = (kind: StaffKind): string =>
	kind === "reply" || kind === "thread" ? kind : KIND_NOUN[kind];

const dialogWords = (kind: StaffKind, action: RowAction) =>
	kind === "reply" || kind === "thread"
		? forumReasonWords(kind, action)
		: reasonWords(kind, action);

/** Remove and restore by the routes of the staff list the item is in. */
function useItemAction() {
	const client = useQueryClient();
	const router = useRouter();
	const forum = useForumActions();
	const social = useContentAction();
	// Also after an error: someone else may have removed it meanwhile.
	const onSettled = () => {
		client.invalidateQueries({ queryKey: REPORTS_KEY });
		router.refresh();
	};
	const act = (
		{ id, kind }: { id: string; kind: StaffKind },
		action: RowAction,
		reason: string
	) => {
		if (kind === "thread") {
			return forum.moderateThread({ action, id, reason }, { onSettled });
		}
		if (kind === "reply") {
			return forum.moderateReply({ action, id, reason }, { onSettled });
		}
		return social.mutateAsync(
			{ action, reason, row: { id, kind } },
			{ onSettled }
		);
	};
	return { act, busy: forum.busy || social.isPending };
}

/** Remove or Restore with its reason, or why this viewer can do neither. */
function ItemActions({
	item,
	kind,
	viewerId,
}: {
	item: ReportedItem;
	kind: StaffKind;
	viewerId: string;
}) {
	const { act, busy } = useItemAction();
	const [asking, setAsking] = useState(false);
	const [action, setAction] = useState<RowAction>("remove");
	const noun = nounOf(kind);
	const blocked = noActionReason(item, viewerId, noun);
	const words = dialogWords(kind, action);
	const ask = (next: RowAction) => {
		setAction(next);
		setAsking(true);
	};
	return (
		<>
			{item.can.remove ? (
				<Button
					busy={busy}
					className="pointer-coarse:h-11 max-sm:h-11"
					onClick={() => ask("remove")}
					variant="destructive"
				>
					<Trash2Icon data-icon="inline-start" />
					Remove {noun}
				</Button>
			) : null}
			{item.can.restore ? (
				<Button
					busy={busy}
					className="pointer-coarse:h-11 max-sm:h-11"
					onClick={() => ask("restore")}
				>
					<RotateCcwIcon data-icon="inline-start" />
					Restore {noun}
				</Button>
			) : null}
			{blocked ? <NoActionNote>{blocked}</NoActionNote> : null}
			<ReasonDialog
				confirmLabel={words.confirmLabel}
				description={words.description}
				destructive={words.destructive}
				onConfirm={(reason) => act({ id: item.id, kind }, action, reason)}
				onOpenChange={setAsking}
				open={asking}
				title={words.title}
			/>
		</>
	);
}

/** Up or removed; an open, closed or traded thing says that instead. */
function ItemState({ item }: { item: ReportedItem }) {
	if (item.state === "visible" && item.status) {
		return <StatusPill tone="neutral">{item.status}</StatusPill>;
	}
	return (
		<RemovalState authorId={item.author?.id} row={item} withReason={false} />
	);
}

/** Who removed it and when, with staff's reason. */
function ItemRemoval({ item }: { item: ReportedItem }) {
	const removal = removalLine(item);
	if (!removal) {
		return null;
	}
	return (
		<div className="rounded-lg bg-tint p-3 text-sm">
			<p className="break-words font-medium tabular-nums">{removal}</p>
			{item.state === "removedByStaff" ? (
				<p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">
					Reason: {item.removalReason ?? "None given"}
				</p>
			) : null}
		</div>
	);
}

function ItemAuthor({ author }: { author: ReportedItem["author"] }) {
	if (!author) {
		return "Titan (the site)";
	}
	return (
		<span className="flex flex-wrap items-center gap-2">
			<Person
				avatar={author.avatar}
				id={author.id}
				name={author.name}
				size="sm"
				steamId={author.steamId}
				sub={author.steamId}
			/>
			{author.role === "user" ? null : <RolePill role={author.role} />}
		</span>
	);
}

function Item({
	item,
	type,
	viewerId,
}: {
	item: ReportedItem;
	type: ContentReportType;
	viewerId: string;
}) {
	const elsewhere = item.state === "visible" ? ELSEWHERE[type] : null;
	if (item.picture) {
		return (
			<>
				<ItemRemoval item={item} />
				<ReportedPicture
					item={item}
					picture={item.picture}
					sender={item.author ? <ItemAuthor author={item.author} /> : null}
				/>
			</>
		);
	}
	return (
		<>
			<ItemRemoval item={item} />
			{item.text === null ? null : <PlainText text={item.text} />}
			<dl className="grid gap-3 text-sm">
				{item.title ? (
					<Fact label={TITLE_LABEL[type] ?? "Name"}>{item.title}</Fact>
				) : null}
				<Fact label="Author" long>
					<ItemAuthor author={item.author} />
				</Fact>
				<Fact label="Written">
					<StaffTime date={item.createdAt} />
				</Fact>
				{item.editedAt ? (
					<Fact label="Edited">
						<StaffTime date={item.editedAt} />
					</Fact>
				) : null}
			</dl>
			{item.editedAt && item.staffKind ? (
				<div className="flex flex-wrap items-center gap-x-5 gap-y-2">
					<NoActionNote>
						This is the text as it is now. What it said before is in its edit
						history.
					</NoActionNote>
					<EditHistoryButton id={item.id} type={historyOf(item.staffKind)} />
				</div>
			) : null}
			{item.href ? <SiteLink href={item.href} /> : null}
			{item.staffKind || elsewhere ? (
				<div className="flex flex-wrap items-center gap-2">
					{item.staffKind ? (
						<ItemActions
							item={item}
							kind={item.staffKind}
							viewerId={viewerId}
						/>
					) : (
						<NoActionNote>{elsewhere}</NoActionNote>
					)}
				</div>
			) : null}
		</>
	);
}

/** The reported content, or that it is gone, on the report's page. */
export function ReportedContentPanel({
	content,
	viewerId,
}: {
	content: ReportedContent;
	viewerId: string;
}) {
	const { item, otherOpenReports, type } = content;
	return (
		<Panel aria-label={TITLE[type]} className="space-y-4">
			<PanelTitle
				actions={item ? <ItemState item={item} /> : null}
				hint={
					otherOpenReports > 0
						? `${countLabel(otherOpenReports, "other open report")} about it`
						: "No other open report about it"
				}
				title={TITLE[type]}
			/>
			{item ? (
				<Item item={item} type={type} viewerId={viewerId} />
			) : (
				<NoActionNote>
					It no longer exists on the site, so there is nothing to show or
					remove.
				</NoActionNote>
			)}
		</Panel>
	);
}
