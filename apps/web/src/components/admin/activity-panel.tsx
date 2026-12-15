"use client";

import type { ActivityResponse, ServerLogRow } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	CheckIcon,
	MessageSquareTextIcon,
	TriangleAlertIcon,
	XIcon,
} from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { ADMIN_ACTIVITY_KEY, adminActivityKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { EmptyState, Panel } from "./kit/surface";
import {
	errorMessage,
	LogStatusBadge,
	Section,
	TableSkeleton,
	When,
} from "./shared";

const FOLLOWUP_MAX = 2000;

type View = "team" | "mine";

function LogTable({
	rows,
	empty,
	actions,
	showExplanation = true,
}: {
	rows: ServerLogRow[];
	empty: string;
	actions?: (row: ServerLogRow) => React.ReactNode;
	showExplanation?: boolean;
}) {
	if (rows.length === 0) {
		return <EmptyState className="py-8" title={empty} />;
	}
	return (
		<Panel flush>
			<Table aria-label="Staff actions">
				<TableHeader>
					<TableRow>
						<TableHead className="w-28 pl-4">Follow up</TableHead>
						<TableHead className="w-44">When (UTC)</TableHead>
						<TableHead className="hidden w-32 lg:table-cell">Where</TableHead>
						<TableHead>What happened</TableHead>
						{actions ? <TableHead className="w-28 pr-4 text-right" /> : null}
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map((row) => (
						<TableRow key={row.id}>
							<TableCell className="pl-4 align-top">
								<LogStatusBadge status={row.status} />
							</TableCell>
							<TableCell className="align-top">
								<When date={row.createdAt} />
							</TableCell>
							<TableCell className="hidden max-w-32 truncate align-top text-muted-foreground text-xs lg:table-cell">
								{row.hostname}
							</TableCell>
							<TableCell className="min-w-64 whitespace-normal break-words align-top text-sm">
								{row.message}
								{showExplanation && row.explanation ? (
									<p className="mt-1 rounded-md bg-tint px-2 py-1 text-muted-foreground text-xs">
										Follow up: {row.explanation}
									</p>
								) : null}
							</TableCell>
							{actions ? (
								<TableCell className="pr-4 text-right align-top">
									{actions(row)}
								</TableCell>
							) : null}
						</TableRow>
					))}
				</TableBody>
			</Table>
		</Panel>
	);
}

function FollowupDialog({
	row,
	onClose,
}: {
	row: ServerLogRow | null;
	onClose: () => void;
}) {
	const queryClient = useQueryClient();
	const [text, setText] = useState("");
	const mutation = useMutation({
		mutationFn: (vars: { id: string; explanation: string }) =>
			api.post(`/api/admin/activity/${vars.id}/followup`, {
				explanation: vars.explanation,
			}),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Follow up submitted");
			queryClient.invalidateQueries({ queryKey: ADMIN_ACTIVITY_KEY });
			queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
			setText("");
			onClose();
		},
	});
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open={row !== null}
		>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Write a follow up</DialogTitle>
					<DialogDescription>
						Briefly describe what happened and why you took this action.
					</DialogDescription>
				</DialogHeader>
				{row ? (
					<div className="space-y-3">
						<div className="rounded-lg bg-tint p-3 text-xs">
							<div className="mb-1 text-muted-foreground">{row.hostname}</div>
							{row.message}
						</div>
						<Textarea
							aria-label="Explanation"
							maxLength={FOLLOWUP_MAX}
							onChange={(e) => setText(e.target.value)}
							placeholder={row.explanation || "Explanation"}
							rows={5}
							value={text}
						/>
						<div className="text-right text-[11px] text-muted-foreground">
							{text.length}/{FOLLOWUP_MAX}
						</div>
					</div>
				) : null}
				<DialogFooter>
					<Button onClick={onClose} variant="outline">
						Cancel
					</Button>
					<Button
						disabled={!(row && text.trim()) || mutation.isPending}
						onClick={() =>
							row && mutation.mutate({ explanation: text, id: row.id })
						}
					>
						Submit
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** Moderation activity: root reviews the team, staff answer follow-ups. */
export function ActivityPanel({ isRoot }: { isRoot: boolean }) {
	const queryClient = useQueryClient();
	const [view, setView] = useState<View>(isRoot ? "team" : "mine");
	const [followup, setFollowup] = useState<ServerLogRow | null>(null);
	const { data, isPending, isError, error } = useQuery({
		queryFn: () => api.get<ActivityResponse>("/api/admin/activity", { view }),
		queryKey: adminActivityKey(view),
		refetchInterval: livePoll(60_000),
	});
	const review = useMutation({
		mutationFn: (vars: { id: string; action: "request" | "reject" }) =>
			api.post(`/api/admin/activity/${vars.id}/review`, {
				action: vars.action,
			}),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (_, vars) => {
			toast.success(
				vars.action === "request"
					? "Follow up requested"
					: "Follow up rejected. A new one was requested."
			);
			queryClient.invalidateQueries({ queryKey: ADMIN_ACTIVITY_KEY });
			queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
		},
	});

	const reviewActions = (row: ServerLogRow) => {
		if (row.status === "submitted") {
			return (
				<Button
					disabled={review.isPending}
					onClick={() => review.mutate({ action: "reject", id: row.id })}
					size="xs"
					title="Reject submitted follow up, require a resubmission"
					variant="destructive"
				>
					<XIcon />
					Reject
				</Button>
			);
		}
		if (row.status === "required") {
			return (
				<span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
					<CheckIcon className="size-3.5" />
					Requested
				</span>
			);
		}
		return (
			<Button
				disabled={review.isPending}
				onClick={() => review.mutate({ action: "request", id: row.id })}
				size="xs"
				title="Request a follow up"
				variant="outline"
			>
				<TriangleAlertIcon />
				Request
			</Button>
		);
	};

	const followupActions = (row: ServerLogRow) => {
		const label: Partial<Record<ServerLogRow["status"], string>> = {
			not_accepted: "Resubmit",
			optional: "Explain",
			rejected: "Resubmit",
			required: "Write",
			submitted: "Edit",
		};
		return (
			<Button
				onClick={() => setFollowup(row)}
				size="xs"
				variant={row.status === "required" ? "default" : "outline"}
			>
				<MessageSquareTextIcon />
				{label[row.status] ?? "Explain"}
			</Button>
		);
	};

	return (
		<div className="space-y-6">
			{isRoot ? (
				<Tabs onValueChange={(v) => setView(v as View)} value={view}>
					<TabsList>
						<TabsTrigger value="team">Team activity</TabsTrigger>
						<TabsTrigger value="mine">My activity</TabsTrigger>
					</TabsList>
				</Tabs>
			) : null}
			{isPending ? <TableSkeleton /> : null}
			{isError ? (
				<p className="text-destructive text-sm">{errorMessage(error)}</p>
			) : null}
			{data?.view === "team" ? (
				<>
					<Section
						description="Follow ups requested or awaiting review (last 7 days)"
						title="Asked for or sent in"
					>
						<LogTable
							actions={reviewActions}
							empty="No follow ups pending."
							rows={data.queue}
						/>
					</Section>
					<Section
						description="Every staff action logged in the last 7 days"
						title="Past 7 days"
					>
						<LogTable
							actions={reviewActions}
							empty="No staff actions in the last 7 days."
							rows={data.past}
						/>
					</Section>
				</>
			) : null}
			{data?.view === "mine" ? (
				<>
					<Section
						description="Follow ups you must write (required, rejected or not accepted)"
						title="Action required"
					>
						<LogTable
							actions={followupActions}
							empty="You're all caught up."
							rows={data.actionRequired}
						/>
					</Section>
					<Section
						description="Your actions in the last 7 days"
						title="Past 7 days"
					>
						<LogTable
							actions={followupActions}
							empty="No actions logged in the last 7 days."
							rows={data.past}
						/>
					</Section>
				</>
			) : null}
			<FollowupDialog onClose={() => setFollowup(null)} row={followup} />
		</div>
	);
}
