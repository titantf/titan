"use client";

import type {
	StaffThreadDetail,
	StaffThreadRow,
} from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { SkeletonOf } from "@/components/site/skullet";
import { api, errorMessage } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";

import {
	DetailSheet,
	Fact,
	NoActionNote,
	PlainText,
	removalLine,
	SiteLink,
} from "../content/parts";
import { Person } from "../kit/person";
import { StaffTime } from "../kit/staff-time";
import { RolePill } from "../kit/status-pill";
import { FORUM_KEY, FORUM_STAFF_API, noActionReason } from "./forum-shared";
import type { ThreadAction } from "./thread-action";
import { ACTION_LABEL, ThreadActionIcon, threadActions } from "./thread-action";
import { CategoryChips, ThreadPills } from "./thread-row";

/** Layout only, never shown: a thread's text of a few lines. */
const SAMPLE_MESSAGE = {
	text: "Hi all, the payload map rotation on the EU servers has been stuck on the same three maps since the last update. Could someone take a look and add the rest back? Thanks for keeping the servers running.",
};

/** The thread's text, read from the staff route (it also answers for removed threads). */
function Message({
	detail,
	loading,
	error,
	onRetry,
}: {
	detail: StaffThreadDetail | undefined;
	loading: boolean;
	error: unknown;
	onRetry: () => void;
}) {
	if (detail || loading) {
		return (
			<SkeletonOf
				data={detail ? { text: detail.message } : null}
				label="Loading the text"
				sample={SAMPLE_MESSAGE}
			>
				{({ text }) => <PlainText text={text} />}
			</SkeletonOf>
		);
	}
	return (
		<div className="bg-tint space-y-2 rounded-lg p-3">
			<p className="font-medium">Could not load the text</p>
			<p className="text-muted-foreground">
				{errorMessage(error, "Check your connection and try again.")}
			</p>
			<Button onClick={onRetry} size="sm" variant="secondary">
				Try again
			</Button>
		</div>
	);
}

function Facts({
	row,
	detail,
}: {
	row: StaffThreadRow;
	detail: StaffThreadDetail | undefined;
}) {
	return (
		<dl className="text-sm">
			<Fact label="Author">
				<span className="flex flex-col items-end gap-1">
					<Person
						avatar={row.author.avatar}
						id={row.author.id}
						name={row.author.name}
						size="sm"
					/>
					<span className="text-muted-foreground text-xs tabular-nums">
						{row.author.steamId}
					</span>
					{row.author.role === "user" ? null : (
						<RolePill role={row.author.role} />
					)}
				</span>
			</Fact>
			<Fact label="Categories">
				{row.categories.length > 0 ? (
					<span className="flex justify-end">
						<CategoryChips categories={row.categories} />
					</span>
				) : (
					"None"
				)}
			</Fact>
			<Fact label="Started">
				<StaffTime className="text-right" date={row.createdAt} />
			</Fact>
			<Fact label="Last activity">
				<StaffTime className="text-right" date={row.lastActivityAt} />
			</Fact>
			{detail?.editedAt ? (
				<Fact label="Edited">
					<StaffTime className="text-right" date={detail.editedAt} />
				</Fact>
			) : null}
			<Fact label="Replies">
				<span className="tabular-nums">{formatNumber(row.commentCount)}</span>
			</Fact>
			<Fact label="Views">
				<span className="tabular-nums">{formatNumber(row.viewCount)}</span>
			</Fact>
			{detail ? (
				<Fact label="Reactions">
					<span className="tabular-nums">
						{formatNumber(detail.reactionCount)}
					</span>
				</Fact>
			) : null}
			{detail?.hasPoll ? <Fact label="Poll">Has a poll</Fact> : null}
		</dl>
	);
}

/** Text, facts and actions of one thread. Reads the staff route while open. */
export function ThreadSheet({
	row,
	open,
	viewerId,
	busy,
	onClose,
	onAction,
}: {
	/** The row last opened; it stays while the panel slides out. */
	row: StaffThreadRow | null;
	open: boolean;
	viewerId: string;
	busy: boolean;
	onClose: () => void;
	onAction: (row: StaffThreadRow, action: ThreadAction) => void;
}) {
	const id = row?.id;
	const query = useQuery({
		enabled: open && Boolean(id),
		queryFn: () =>
			api.get<StaffThreadDetail>(`${FORUM_STAFF_API}/threads/${id}`),
		queryKey: [...FORUM_KEY, "thread", id],
	});
	// The detail is the newer copy of the row once it has loaded.
	const shown: StaffThreadRow | null = query.data ?? row;
	const blocked = shown ? noActionReason(shown, viewerId, "thread") : null;
	const removal = shown ? removalLine(shown) : null;
	return (
		<DetailSheet
			description={shown ? `Thread by ${shown.author.name}` : undefined}
			footer={
				shown ? (
					<>
						{threadActions(shown).map((action) => (
							<Button
								disabled={busy}
								key={action}
								onClick={() => onAction(shown, action)}
								variant={action === "remove" ? "destructive" : "secondary"}
							>
								<ThreadActionIcon action={action} />
								{ACTION_LABEL[action]}
							</Button>
						))}
						{blocked ? <NoActionNote>{blocked}</NoActionNote> : null}
					</>
				) : null
			}
			onOpenChange={(next) => {
				if (!next) {
					onClose();
				}
			}}
			open={open && shown !== null}
			title={shown?.title ?? "Thread"}
		>
			{shown ? (
				<>
					<ThreadPills row={shown} withReason={false} />
					{removal ? (
						<div className="bg-tint rounded-lg p-3">
							<p className="font-medium tabular-nums">{removal}</p>
							{shown.state === "removedByStaff" ? (
								<p className="text-muted-foreground mt-1 break-words whitespace-pre-wrap">
									Reason: {shown.removalReason ?? "None given"}
								</p>
							) : null}
						</div>
					) : null}
					<Message
						detail={query.data}
						error={query.error}
						loading={query.isPending}
						onRetry={() => query.refetch()}
					/>
					<Facts detail={query.data} row={shown} />
					<div className="flex flex-wrap gap-x-5 gap-y-2">
						<SiteLink href={shown.href} />
						<Link
							className="text-brand-text font-medium underline-offset-4 hover:underline"
							href={
								`/admin/forum?view=replies&state=all&thread=${shown.id}` as Route
							}
						>
							See its replies
						</Link>
					</div>
				</>
			) : null}
		</DetailSheet>
	);
}
