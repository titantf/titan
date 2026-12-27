"use client";

// The facts of one bug report (/admin/bug-reports/:number, #1363) with its
// Edit and Delete buttons. The page puts the conversation under it.
import {
	BUG_AREA_LABELS,
	BUG_REPORTS_PATH,
	BUG_SEVERITY_LABELS,
	type BugReportDetail,
} from "@hype/contracts/bug-reports";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel } from "@/components/admin/kit/surface";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { useCloseDialog } from "@/components/site/route-dialog/context";
import { toast } from "@/lib/toast";

import { SEVERITY_TONE, statusTone, statusWords } from "./bug-report-text";
import { useBugReport, useDeleteBugReport } from "./use-bug-reports";

/** The Edit button brings its whole form, so it loads after the page. */
const EditBugReportButton = dynamic(
	() =>
		import("./bug-report-editor").then((module) => module.EditBugReportButton),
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

/** Where a report came from, in words. */
export const SOURCE_TEXT: Record<string, string> = {
	discord: "Discord",
	game: "In game (!report)",
	site: "Website",
	steam: "Steam",
};

const quiet = "text-muted-foreground";

/** One line of a report's facts. */
export function Fact({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="grid gap-0.5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
			<dt className={quiet}>{label}</dt>
			<dd className="min-w-0 break-words">{children}</dd>
		</div>
	);
}

function DeleteButton({ number }: { number: number }) {
	const router = useRouter();
	const closeDialog = useCloseDialog();
	const remove = useDeleteBugReport(number, () => {
		toast.success(`Bug report #${number} deleted.`);
		if (closeDialog) {
			closeDialog({ refresh: true });
		} else {
			router.replace(BUG_REPORTS_PATH as Route);
		}
	});
	return (
		<ConfirmDialog
			confirmLabel="Delete bug report"
			description="The report, its conversation and its files are gone for good. A linked GitHub issue stays. Logged in the staff log."
			destructive
			onConfirm={() => remove.mutate(null)}
			title={`Delete bug report #${number}?`}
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

function IssueText({ report }: { report: BugReportDetail }) {
	if (report.issue) {
		return (
			<a
				className="text-primary underline-offset-4 hover:underline"
				href={report.issue.url}
				rel="noopener noreferrer"
				target="_blank"
			>
				titantf/titan#{report.issue.number}
			</a>
		);
	}
	return (
		<span className={quiet}>
			{report.issueSkip ? "None, not to be filed" : "None yet"}
		</span>
	);
}

export function BugReportDetailView({
	initial,
	canDelete,
}: {
	initial: BugReportDetail;
	/** Admins delete (the API checks the same). */
	canDelete: boolean;
}) {
	const { data: b } = useBugReport(initial.number, initial);
	return (
		<Panel className="grid gap-4">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<Person
					avatar={b.reporter.avatar}
					id={b.reporter.id}
					name={b.reporter.name}
					steamId={b.reporter.steamId}
					sub="Reported it"
				/>
				<div className="flex flex-wrap items-center gap-2">
					<StatusPill tone={statusTone(b.status)}>
						{statusWords(b.status)}
					</StatusPill>
					<EditBugReportButton key={b.number} report={b} />
					{canDelete ? <DeleteButton number={b.number} /> : null}
				</div>
			</div>
			<dl className="grid gap-3 text-sm">
				<Fact label="Category">{b.category}</Fact>
				<Fact label="Severity">
					{b.severity ? (
						<StatusPill tone={SEVERITY_TONE[b.severity]}>
							{BUG_SEVERITY_LABELS[b.severity]}
						</StatusPill>
					) : (
						<span className={quiet}>Not set</span>
					)}
				</Fact>
				<Fact label="Area">
					{b.area ? (
						BUG_AREA_LABELS[b.area]
					) : (
						<span className={quiet}>Not set</span>
					)}
				</Fact>
				<Fact label="GitHub issue">
					<IssueText report={b} />
				</Fact>
				<Fact label="Sent from">{SOURCE_TEXT[b.source] ?? b.source}</Fact>
				<Fact label="Reported">
					<StaffTime date={b.createdAt} />
				</Fact>
				<Fact label="Replies">{b.replyCount.toLocaleString("en-US")}</Fact>
				<Fact label="Last reply">
					<StaffTime date={b.lastReplyAt} empty="No replies yet" />
				</Fact>
			</dl>
		</Panel>
	);
}
