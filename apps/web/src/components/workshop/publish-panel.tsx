"use client";

// How far an accepted item is on its way to players (#679), for moderators:
// each step of the `workshop-publish` job with its status icon (#1756), what
// it waits for or what went wrong, and Retry. Nothing is shown for an item
// that was never published.
import {
	WORKSHOP_PUBLISH_STATE_LABEL,
	WORKSHOP_PUBLISH_STEP_LABEL,
	WORKSHOP_PUBLISH_STEPS,
	type WorkshopPublishStepView,
	type WorkshopPublishView,
} from "@hype/contracts/workshop-publish";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { SIDE_TITLE } from "@/components/site/section-title";
import { LoadingPart } from "@/components/site/skullet";
import { JobSteps, type JobStepView } from "@/components/steps/job-steps";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { errorMessage } from "./client";
import { publishPath, publishQuery } from "./publish-query";

/** Short, so a step is seen running before it is done. */
const RUNNING_MS = 2000;
/** A step waits or failed: the job tries again by itself, but not soon. */
const STUCK_MS = 60_000;

/** The size of a finished card, for the skeleton. Never shown as text. */
const SAMPLE_STEPS: JobStepView[] = WORKSHOP_PUBLISH_STEPS.map((id) => ({
	detail: "What this step did",
	id,
	label: WORKSHOP_PUBLISH_STEP_LABEL[id],
	state: "done",
	stateLabel: WORKSHOP_PUBLISH_STATE_LABEL.done,
}));

function toJobStep(
	{ at, id, message, price, state }: WorkshopPublishStepView,
	retry: ReactNode
): JobStepView {
	return {
		action: state === "failed" || state === "waiting" ? retry : null,
		at,
		detail: price ? (
			<>
				{message} at{" "}
				<CurrencyAmount amount={price.amount} currency={price.currency} />
			</>
		) : (
			message
		),
		id,
		label: WORKSHOP_PUBLISH_STEP_LABEL[id],
		state,
		stateLabel: WORKSHOP_PUBLISH_STATE_LABEL[state],
	};
}

function Panel({ steps, title }: { steps: JobStepView[]; title: string }) {
	return (
		<section className="space-y-3">
			<h2 className={SIDE_TITLE}>{title}</h2>
			<JobSteps steps={steps} />
		</section>
	);
}

export function PublishPanel({
	result,
	submissionId,
}: {
	/** Its review result: read again once it is accepted or closed. */
	result: string;
	submissionId: string;
}) {
	const client = useQueryClient();
	const query = publishQuery(submissionId, result);
	const { data: view, isPending } = useQuery({
		...query,
		refetchInterval: livePoll<WorkshopPublishView>((now) => {
			if (!now?.running) {
				return false;
			}
			return now.canRetry ? STUCK_MS : RUNNING_MS;
		}),
	});
	const retry = useMutation({
		mutationFn: () =>
			api.post<WorkshopPublishView>(`${publishPath(submissionId)}/retry`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (data) => client.setQueryData(query.queryKey, data),
	});
	if (isPending && result === "accepted") {
		return (
			<LoadingPart label="Loading the publishing steps" loading>
				<Panel steps={SAMPLE_STEPS} title="Publishing" />
			</LoadingPart>
		);
	}
	if (!view?.exists) {
		return null;
	}
	const retryButton = view.canRetry ? (
		<Button
			busy={retry.isPending}
			onClick={() => retry.mutate()}
			size="sm"
			type="button"
			variant="outline"
		>
			Retry
		</Button>
	) : null;
	return (
		<Panel
			steps={view.steps.map((step) => toJobStep(step, retryButton))}
			title={view.removing ? "Taking it out" : "Publishing"}
		/>
	);
}
