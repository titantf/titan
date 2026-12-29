"use client";

// "Submit to Workshop" for one saved mission (titantf/titan#1490, #1531):
// what the server's checks say comes first, then the Workshop fields. The
// Mission Maker opens it in a dialog, /workshop/new shows it on the page.
import {
	type MissionCheck,
	type MissionSubmission,
	missionMakerHref,
} from "@hype/contracts/mission-submissions";
import { buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { draftKey } from "@/lib/form-draft";

import { fixesOf } from "./mission-review-text";
import { MissionSubmitFields } from "./mission-submit-fields";
import { GEMS_REQUIRED } from "./mission-submit-state";
import { ReviewChecks } from "./review-checks";
import {
	type SubmitStart,
	useSendMission,
	useSubmitStart,
} from "./use-mission-review";

export interface SubmitViewProps {
	/** From the last send while it named problems, else from the load. */
	checks: readonly MissionCheck[];
	gems: number;
	/** The mission in the Mission Maker; null when that page is open already. */
	makerHref: string | null;
	onChange: (values: SubmitStart["values"]) => void;
	onSend: (values: SubmitStart["values"]) => void;
	sending: boolean;
	start: SubmitStart;
	values: SubmitStart["values"];
}

function Checks({
	checks,
	makerHref,
}: Pick<SubmitViewProps, "checks" | "makerHref">) {
	if (checks.length === 0) {
		return (
			<p className="text-muted-foreground text-sm">
				The checks found nothing wrong with this mission.
			</p>
		);
	}
	const blocked = checks.some((check) => check.level === "error");
	return (
		<div className="grid gap-2" role={blocked ? "alert" : undefined}>
			<p className="font-medium text-sm">
				{blocked
					? "Fix this before you send it in"
					: "You can send it in, but look at this first"}
			</p>
			<ReviewChecks checks={checks} />
			{blocked && makerHref ? (
				<Link
					className={cn(buttonVariants({ variant: "outline" }), "sm:w-fit")}
					href={makerHref as Route}
				>
					Open in the Mission Maker
				</Link>
			) : null}
		</div>
	);
}

/** The form without its requests, so every state can be drawn in a test. */
export function SubmitView({
	checks,
	gems,
	makerHref,
	onChange,
	onSend,
	sending,
	start,
	values,
}: SubmitViewProps) {
	const { submission } = start;
	if (submission?.result === "pending") {
		return (
			<p className="text-sm">
				Version {submission.version} waits for staff. To send in a new version,
				take it back in the Mission Maker first.{" "}
				<Link
					className="underline underline-offset-4"
					href={`/workshop/${submission.id}` as Route}
				>
					Open its Workshop page
				</Link>
			</p>
		);
	}
	if (!submission && gems < GEMS_REQUIRED) {
		return (
			<p className="text-sm">
				You need <CurrencyAmount amount={GEMS_REQUIRED} currency="gems" /> on
				your account to submit to the Workshop. They are not spent.
			</p>
		);
	}
	return (
		<div className="grid gap-5">
			<Checks checks={checks} makerHref={makerHref} />
			{checks.some((check) => check.level === "error") ? null : (
				<MissionSubmitFields
					onChange={onChange}
					onSubmit={() => onSend(values)}
					sending={sending}
					update={submission !== null}
					values={values}
				/>
			)}
		</div>
	);
}

interface MissionSubmitFormProps {
	onSent: (submission: MissionSubmission) => void;
	slug: string;
}

/**
 * The form with what was typed kept in this tab, one draft for each version:
 * a refresh, Back, a closed dialog, a new sign-in or a stop at the Mission
 * Maker to fix something keeps it.
 */
function LoadedForm({
	onSent,
	slug,
	start,
}: MissionSubmitFormProps & { start: SubmitStart }) {
	const { data: me } = useMe();
	const [values, setValues] = useState(start.values);
	const clear = useKeptDraft(
		draftKey(
			"mission-submit",
			me?.user.id,
			`${slug}:${start.submission?.version ?? 0}`
		),
		values,
		setValues
	);
	const send = useSendMission(slug, (submission) => {
		clear();
		onSent(submission);
	});
	const maker = missionMakerHref(slug);
	const inMaker = usePathname() === maker.split("?")[0];
	const refused = fixesOf(send.error);
	return (
		<SubmitView
			checks={refused.length > 0 ? refused : start.checks}
			gems={me?.balances.gems ?? 0}
			makerHref={inMaker ? null : maker}
			onChange={setValues}
			onSend={send.mutate}
			sending={send.isPending}
			start={start}
			values={values}
		/>
	);
}

/** Sends one of the viewer's own saved missions to the Workshop. */
export function MissionSubmitForm({ onSent, slug }: MissionSubmitFormProps) {
	const start = useSubmitStart(slug);
	if (start.data) {
		return <LoadedForm onSent={onSent} slug={slug} start={start.data} />;
	}
	if (start.isError) {
		return (
			<QueryError
				error={start.error}
				onRetry={() => start.refetch()}
				title="Couldn't load this mission"
			/>
		);
	}
	return (
		<div aria-busy="true" className="grid gap-4">
			<span className="sr-only">Checking the mission</span>
			<Skeleton className="h-16 rounded-xl" />
			<Skeleton className="h-9 rounded-lg" />
			<Skeleton className="h-32 rounded-xl" />
			<Skeleton className="h-9 rounded-lg" />
		</div>
	);
}
