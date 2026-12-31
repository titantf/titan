"use client";

import type {
	ActivityResponse,
	ReviewAction,
	ServerLogRow,
} from "@hype/contracts/admin";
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
	TableBody,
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
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api } from "@/lib/api-client";
import { ADMIN_ACTIVITY_KEY, adminActivityKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { LoadError } from "./kit/load-error";
import { StackCell, StackTable } from "./kit/stack-table";
import { EmptyState, Panel } from "./kit/surface";
import { IN_PLACE, useUrlFilters } from "./kit/use-url-filters";
import {
	errorMessage,
	LogStatusBadge,
	Section,
	TableSkeleton,
	When,
} from "./shared";

const FOLLOWUP_MAX = 2000;

/**
 * Rows a list draws at first and adds per "Show more". The API sends up to
 * 500; all of them at once were over 8,000 elements, each row with its own
 * clock and button, and the page stopped answering (#1459).
 */
export const LOG_ROWS_STEP = 25;

type View = "team" | "mine";

/**
 * Kept in the address: `activity` is empty for the team (root) or the only
 * view, `entry` is the one log that a link names (#3323).
 */
const DEFAULTS = { activity: "", entry: "" };
const ENTRY_ID = /^[a-f0-9]{24}$/;

const rowId = (id: string) => `log-${id}`;

/** The linked entry comes first, so a list of hundreds need not be drawn. */
function linkedFirst(rows: ServerLogRow[], linked: string): ServerLogRow[] {
	const row = linked ? rows.find(({ id }) => id === linked) : undefined;
	return row ? [row, ...rows.filter((other) => other !== row)] : rows;
}

const LINKED_ROW = {
	"aria-current": true,
	className: "outline-2 outline-brand -outline-offset-2",
	"data-state": "selected",
} as const;

const REVIEWED: Record<ReviewAction, string> = {
	accept: "Follow up accepted",
	reject: "Follow up rejected. A new one was requested.",
	request: "Follow up requested",
};

export function LogTable({
	rows,
	empty,
	actions,
	linked = "",
	showExplanation = true,
}: {
	rows: ServerLogRow[];
	empty: string;
	actions?: (row: ServerLogRow) => React.ReactNode;
	/** The id of the entry that the address names: first and marked. */
	linked?: string;
	showExplanation?: boolean;
}) {
	const [limit, setLimit] = useState(LOG_ROWS_STEP);
	const body = useRef<HTMLTableSectionElement>(null);
	if (rows.length === 0) {
		return <EmptyState className="py-8" title={empty} />;
	}
	const shown = linkedFirst(rows, linked).slice(0, limit);
	const left = rows.length - limit;
	const showMore = () => {
		flushSync(() => setLimit(limit + LOG_ROWS_STEP));
		// The button goes with the last rows; keyboard focus goes on at the first
		// new one instead of back to the top of the page.
		const next = left <= LOG_ROWS_STEP ? body.current?.rows[limit] : null;
		if (next) {
			next.tabIndex = -1;
			next.focus();
		}
	};
	return (
		<Panel flush>
			<StackTable aria-label="Staff actions" stack="3xl">
				<TableHeader>
					<TableRow>
						<TableHead className="w-28 pl-4">Follow up</TableHead>
						<TableHead className="w-44">When</TableHead>
						<TableHead className="hidden w-32 lg:table-cell">Where</TableHead>
						<TableHead>What happened</TableHead>
						{actions ? <TableHead className="w-28 pr-4 text-right" /> : null}
					</TableRow>
				</TableHeader>
				<TableBody ref={body}>
					{shown.map((row) => (
						<TableRow
							{...(row.id === linked ? LINKED_ROW : {})}
							id={rowId(row.id)}
							key={row.id}
						>
							<StackCell className="pl-4 align-top" label="Follow up">
								<LogStatusBadge status={row.status} />
							</StackCell>
							<StackCell className="align-top" label="When">
								<When date={row.createdAt} />
							</StackCell>
							<StackCell
								className="hidden max-w-32 truncate align-top text-muted-foreground text-xs lg:table-cell"
								label="Where"
							>
								{row.hostname}
							</StackCell>
							<StackCell
								className="min-w-64 whitespace-normal break-words align-top text-sm"
								lead
							>
								{row.message}
								{showExplanation && row.explanation ? (
									<p className="mt-1 rounded-md bg-tint px-2 py-1 text-muted-foreground text-xs">
										Follow up: {row.explanation}
									</p>
								) : null}
							</StackCell>
							{actions ? (
								<StackCell className="pr-4 text-right align-top">
									{actions(row)}
								</StackCell>
							) : null}
						</TableRow>
					))}
				</TableBody>
			</StackTable>
			{left > 0 ? (
				<div className="p-3 text-center">
					<Button onClick={showMore} size="sm" variant="outline">
						Show more ({left} left)
					</Button>
				</div>
			) : null}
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
	const router = useRouter();
	const [text, setText] = useState("");
	// The text belongs to one entry: the next one starts empty.
	const close = () => {
		setText("");
		onClose();
	};
	const mutation = useMutation({
		mutationFn: (vars: { id: string; explanation: string }) =>
			api.post(`/api/admin/activity/${vars.id}/followup`, {
				explanation: vars.explanation,
			}),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Follow up submitted");
			queryClient.invalidateQueries({ queryKey: ADMIN_ACTIVITY_KEY });
			// The tiles above the list come with the page from the server.
			router.refresh();
			close();
		},
	});
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					close();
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
					<Button onClick={close} variant="outline">
						Cancel
					</Button>
					<Button
						busy={mutation.isPending}
						disabled={!(row && text.trim())}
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
	const router = useRouter();
	const [address, setAddress] = useUrlFilters(DEFAULTS, IN_PLACE);
	const view: View = isRoot && address.activity !== "mine" ? "team" : "mine";
	const linked = ENTRY_ID.test(address.entry) ? address.entry : "";
	const [followup, setFollowup] = useState<ServerLogRow | null>(null);
	const { data, isPending, isError, error, refetch } = useQuery({
		queryFn: () =>
			api.get<ActivityResponse>("/api/admin/activity", {
				entry: linked || undefined,
				view,
			}),
		queryKey: [...adminActivityKey(view), linked],
		refetchInterval: livePoll(60_000),
	});
	// Once per link: a later refresh of the list does not move the page.
	const scrolledTo = useRef("");
	useEffect(() => {
		if (data && linked && scrolledTo.current !== linked) {
			scrolledTo.current = linked;
			document
				.getElementById(rowId(linked))
				?.scrollIntoView({ block: "center" });
		}
	}, [data, linked]);
	const review = useMutation({
		mutationFn: (vars: { id: string; action: ReviewAction }) =>
			api.post(`/api/admin/activity/${vars.id}/review`, {
				action: vars.action,
			}),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (_, vars) => {
			toast.success(REVIEWED[vars.action]);
			queryClient.invalidateQueries({ queryKey: ADMIN_ACTIVITY_KEY });
			// The tiles above the list come with the page from the server.
			router.refresh();
		},
	});

	const reviewActions = (row: ServerLogRow) => {
		if (row.status === "submitted") {
			return (
				<div className="flex justify-end gap-1.5">
					<Button
						busy={review.isPending}
						onClick={() => review.mutate({ action: "accept", id: row.id })}
						size="xs"
						title="Accept submitted follow up, nothing more to write"
						variant="outline"
					>
						<CheckIcon />
						Accept
					</Button>
					<Button
						busy={review.isPending}
						onClick={() => review.mutate({ action: "reject", id: row.id })}
						size="xs"
						title="Reject submitted follow up, require a resubmission"
						variant="destructive"
					>
						<XIcon />
						Reject
					</Button>
				</div>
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
		if (!row.actorId) {
			// No staff member is linked to it: nobody could answer.
			return null;
		}
		return (
			<Button
				busy={review.isPending}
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
		// Accepted is closed until root asks again.
		if (row.status === "accepted") {
			return null;
		}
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
				<Tabs
					onValueChange={(v) =>
						setAddress({ activity: v === "mine" ? v : "", entry: "" })
					}
					value={view}
				>
					<TabsList>
						<TabsTrigger value="team">Team activity</TabsTrigger>
						<TabsTrigger value="mine">My activity</TabsTrigger>
					</TabsList>
				</Tabs>
			) : null}
			{isPending ? <TableSkeleton /> : null}
			{isError && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the activity"
				/>
			) : null}
			{data?.view === "team" ? (
				<>
					<Section
						description="Follow ups requested or awaiting review, however old"
						title="Asked for or sent in"
					>
						<LogTable
							actions={reviewActions}
							empty="No follow ups pending."
							linked={linked}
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
							linked={linked}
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
							linked={linked}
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
							linked={linked}
							rows={data.past}
						/>
					</Section>
				</>
			) : null}
			<FollowupDialog onClose={() => setFollowup(null)} row={followup} />
		</div>
	);
}
