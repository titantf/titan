"use client";

// Staff list of hire jobs: open and ended, end one with a fair split (#1758).
import type { HireAdminJobs, HireJobView } from "@hype/contracts/hire";
import {
	HIRE_END_TEXT,
	HIRE_WAIT_TEXT,
	hireSplit,
} from "@hype/contracts/hire-rules";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { HandshakeIcon } from "lucide-react";
import type { ReactNode } from "react";

import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { toastError } from "@/components/commerce/use-api-error";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

const DEFAULTS = { status: "open" };
const TABS = [
	{ label: "Open", value: "open" },
	{ label: "Ended", value: "ended" },
] as const;
type Tab = (typeof TABS)[number]["value"];
const JOBS_KEY = ["admin", "hire", "jobs"] as const;

const STATUS: Record<HireJobView["status"], { text: string; tone: Tone }> = {
	asked: { text: "Asked", tone: "neutral" },
	declined: { text: "Declined", tone: "neutral" },
	done: { text: "Ended", tone: "neutral" },
	expired: { text: "Not answered", tone: "neutral" },
	running: { text: "Running", tone: "good" },
	waiting: { text: "Clock stopped", tone: "wait" },
};

function EndButton({ job }: { job: HireJobView }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const end = useMutation({
		mutationFn: (reason: string) =>
			api.post(
				`/api/hire/admin/jobs/${job.id}/end`,
				{ reason },
				{ idempotencyKey: attempt.keyFor(reason) }
			),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		// Not returned: the question closes at the answer, not after the list.
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: JOBS_KEY });
		},
		onSuccess: () => {
			attempt.reset();
			// It is over: gone before the list is read, so nobody ends it twice.
			changeLists<HireJobView>(
				queryClient,
				[...JOBS_KEY, "open"],
				({ id }) => id === job.id,
				() => null
			);
			toast.success("Job ended. The gems are shared.");
		},
	});
	return (
		<ReasonDialog
			confirmLabel="End job"
			description="Every full minute worked is paid to the target, minus the fee. The rest goes back to the hirer."
			destructive
			onConfirm={(reason) => end.mutateAsync(reason)}
			title="End this job?"
			trigger={<Button busy={end.isPending} size="sm" variant="secondary" />}
		>
			End job
		</ReasonDialog>
	);
}

function Job({ job }: { job: HireJobView }) {
	const { text, tone } = STATUS[job.status];
	const open = job.status === "running" || job.status === "waiting";
	const why = job.endedWhy
		? HIRE_END_TEXT[job.endedWhy]
		: job.waitWhy && HIRE_WAIT_TEXT[job.waitWhy];
	return (
		<li>
			<Panel className="flex flex-wrap items-start justify-between gap-4">
				<div className="min-w-0 space-y-3">
					<div className="flex flex-wrap gap-x-8 gap-y-3">
						<Person
							avatar={job.hirer.avatar}
							name={job.hirer.name}
							steamId={job.hirer.steamId}
							sub="Hirer"
						/>
						<Person
							avatar={job.target.avatar}
							name={job.target.name}
							steamId={job.target.steamId}
							sub="Target"
						/>
					</div>
					<p className="text-sm">
						{hireSplit(job).workedMinutes} of {job.minutes} minutes worked, each{" "}
						<CurrencyAmount amount={job.pricePerMinute} currency="gems" />. To
						the target <CurrencyAmount amount={job.paidGems} currency="gems" />,
						fee <CurrencyAmount amount={job.feeGems} currency="gems" />,{" "}
						{open ? "held" : "back to the hirer"}{" "}
						<CurrencyAmount
							amount={open ? job.heldGems : job.refundedGems}
							currency="gems"
						/>
						.
					</p>
					<p className="text-muted-foreground text-xs">
						Asked <RelativeTime date={job.createdAt} />
						{job.endedAt ? (
							<>
								, ended <RelativeTime date={job.endedAt} />
							</>
						) : null}
						. {why}
					</p>
				</div>
				<div className="flex items-center gap-2">
					<StatusPill tone={tone}>{text}</StatusPill>
					{open ? <EndButton job={job} /> : null}
				</div>
			</Panel>
		</li>
	);
}

/** The jobs; `children` stands below them, hidden until they are known (#5643). */
export function HireAdminList({ children }: { children?: ReactNode }) {
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const tab: Tab = filters.status === "ended" ? "ended" : "open";
	const query = useInfiniteQuery({
		getNextPageParam: (last: HireAdminJobs) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		// The jobs stay while the tab changes, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<HireAdminJobs>("/api/hire/admin/jobs", {
				cursor: pageParam,
				tab,
			}),
		queryKey: [...JOBS_KEY, tab],
	});
	const jobs = query.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<div className="space-y-4">
			<FilterBar>
				<FilterChips<Tab>
					label="Jobs"
					onChange={(status) => setFilters({ status })}
					options={TABS}
					value={tab}
				/>
			</FilterBar>
			<QueryState
				empty={
					<EmptyState
						icon={HandshakeIcon}
						title={tab === "open" ? "No open jobs" : "No ended jobs"}
					/>
				}
				error={firstLoadError(query)}
				isEmpty={jobs.length === 0}
				loading={
					query.isPending || (query.isPlaceholderData && jobs.length === 0)
				}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-28" count={3} />}
			>
				<ul className="grid grid-cols-1 gap-3">
					{jobs.map((job) => (
						<Job job={job} key={job.id} />
					))}
				</ul>
				<InfiniteEnd
					count={jobs.length}
					noun="jobs"
					query={query}
					skeletonClassName="h-28 rounded-xl"
				/>
			</QueryState>
			<div className="pt-1" hidden={query.isPending}>
				{children}
			</div>
		</div>
	);
}
