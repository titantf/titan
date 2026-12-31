"use client";

// The facts of one player or content report (/admin/reports/:number, #1629)
// with its Edit and Delete buttons. The page puts the conversation under it.
import { REPORTS_PATH, type ReportDetail } from "@hype/contracts/admin-reports";
import { ticketCategoryLabel } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

import { SOURCE_TEXT } from "@/components/admin/bug-reports/bug-report-detail";
import {
	statusTone,
	statusWords,
} from "@/components/admin/bug-reports/bug-report-text";
import { Fact } from "@/components/admin/kit/fact";
import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel } from "@/components/admin/kit/surface";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { toast } from "@/lib/toast";

import { aboutWords, REPORTS_KEY } from "./report-text";
import { ReportedContentPanel } from "./reported-content";
import { ReportedPlayerPanel } from "./reported-player";
import { useDeleteReport, useReport } from "./use-reports";

/** The Edit button brings its whole form, so it loads after the page. */
const EditReportButton = dynamic(
	() => import("./report-editor").then((module) => module.EditReportButton),
	{
		loading: () => (
			<Button
				className="pointer-coarse:h-11 max-sm:h-11"
				disabled
				variant="secondary"
			>
				Edit
			</Button>
		),
		ssr: false,
	}
);

function DeleteButton({ number }: { number: number }) {
	const router = useRouter();
	const remove = useDeleteReport(number, () => {
		toast.success(`Report #${number} deleted.`);
		router.replace(REPORTS_PATH as Route);
	});
	return (
		<ConfirmDialog
			confirmLabel="Delete report"
			description="The report, its conversation and its files are gone for good. What was reported stays. Logged in the staff log."
			destructive
			onConfirm={() => remove.mutate(null)}
			title={`Delete report #${number}?`}
			trigger={
				<Button
					busy={remove.isPending}
					className="pointer-coarse:h-11 max-sm:h-11"
					variant="destructive"
				/>
			}
		>
			Delete
		</ConfirmDialog>
	);
}

/**
 * The facts of a report and, under them, the content it is about (#529) and
 * the reported player with Ban (#2066).
 */
export function ReportDetailView({
	initial,
	canDelete,
	seen,
	viewerId,
}: {
	initial: ReportDetail;
	/** Admins delete (the API checks the same). */
	canDelete: boolean;
	/** The player's answers on the page (`answersSeen`). */
	seen?: number | undefined;
	viewerId: string;
}) {
	const client = useQueryClient();
	const { data: r = initial } = useReport(initial.number, initial);
	return (
		<>
			<Panel className="grid gap-4">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<Person
						avatar={r.reporter.avatar}
						id={r.reporter.id}
						name={r.reporter.name}
						steamId={r.reporter.steamId}
						sub="Reported it"
					/>
					<div className="flex flex-wrap items-center gap-2">
						<StatusPill tone={statusTone(r.status)}>
							{statusWords(r.status)}
						</StatusPill>
						<EditReportButton key={r.number} report={r} seen={seen} />
						{canDelete ? <DeleteButton number={r.number} /> : null}
					</div>
				</div>
				<dl className="grid gap-3 text-sm">
					<Fact label="Category">{ticketCategoryLabel(r.category)}</Fact>
					<Fact label="About">
						{aboutWords(r.about) ?? (
							<span className="text-muted-foreground">Not named</span>
						)}
					</Fact>
					<Fact label="Sent from">{SOURCE_TEXT[r.source] ?? r.source}</Fact>
					<Fact label="Reported">
						<StaffTime date={r.createdAt} />
					</Fact>
					<Fact label="Replies">{r.replyCount.toLocaleString("en-US")}</Fact>
					<Fact label="Last reply">
						<StaffTime date={r.lastReplyAt} empty="No replies yet" />
					</Fact>
				</dl>
			</Panel>
			{r.content ? (
				<ReportedContentPanel content={r.content} viewerId={viewerId} />
			) : null}
			<ReportedPlayerPanel
				onChanged={() => client.invalidateQueries({ queryKey: REPORTS_KEY })}
				report={r}
			/>
		</>
	);
}
