"use client";

// "Submit to Workshop" under the Save row of the Mission Maker
// (titantf/titan#1490, #1531): saves the mission, opens the form that sends
// it in, and shows what staff decided with a link to its Workshop page.
import type { MissionSubmission } from "@hype/contracts/mission-submissions";
import type { Visibility } from "@hype/contracts/tf2-creations/index";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { SendIcon, Undo2Icon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { ConfirmButton } from "@/components/core/confirm-button";
import { RelativeTime } from "@/components/site/relative-time";
import { toast } from "@/lib/toast";

import {
	type MissionDetail,
	missionErrorText,
	missionPayload,
	saveProblem,
	useRefreshMissions,
} from "./mission-account";
import type { Draft } from "./mission-drafts";
import {
	canSend,
	canTakeBack,
	needsSave,
	REVIEW_STATUS,
	sendLabel,
	statusHint,
	versionText,
} from "./mission-review-text";
import { SAVED_TEXT, saveDraft } from "./mission-save";
import { TOUCH_ROW } from "./touch";
import { useMissionReview } from "./use-mission-review";

// Opens on a click, so the form and its text editor stay out of the Mission
// Maker's first load (bundle-budget.ts).
const MissionSubmitForm = dynamic(
	() => import("./mission-submit-form").then((m) => m.MissionSubmitForm),
	{ loading: () => <Skeleton className="h-64 rounded-xl" />, ssr: false }
);

export interface ReviewBoxProps {
	busy: "save" | "take-back" | null;
	/** The status did not load. */
	failed: boolean;
	loading: boolean;
	onRetry: () => void;
	onSend: () => void;
	onTakeBack: () => void;
	submission: MissionSubmission | null;
}

function ReviewStatus({ submission }: { submission: MissionSubmission }) {
	const { label, tone } = REVIEW_STATUS[submission.result];
	const version = versionText(submission);
	return (
		<div className="grid gap-1.5">
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
				<StatusPill tone={tone}>{label}</StatusPill>
				<RelativeTime
					className="text-muted-foreground text-xs"
					date={submission.decidedAt ?? submission.submittedAt}
					prefix={submission.decidedAt ? undefined : "Sent"}
				/>
			</div>
			{version ? <p>{version}</p> : null}
			{submission.reason ? (
				<p className="wrap-anywhere whitespace-pre-line">
					<span className="text-muted-foreground">Staff wrote:</span>{" "}
					{submission.reason}
				</p>
			) : null}
			<p className="text-muted-foreground text-xs">
				{statusHint(submission.result)}
			</p>
		</div>
	);
}

/** The box without its data, so every state can be drawn in a test. */
export function ReviewBox({
	busy,
	failed,
	loading,
	onRetry,
	onSend,
	onTakeBack,
	submission,
}: ReviewBoxProps) {
	if (loading) {
		return (
			<div aria-busy="true">
				<span className="sr-only">Loading the review status</span>
				<Skeleton className="h-16 rounded-xl" />
			</div>
		);
	}
	if (failed) {
		return (
			<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2 text-sm">
				<span>The review status didn't load.</span>
				<Button
					className={TOUCH_ROW}
					onClick={onRetry}
					size="sm"
					variant="outline"
				>
					Try again
				</Button>
			</div>
		);
	}
	return (
		<section
			aria-label="Review for the game servers"
			className="grid gap-3 rounded-xl bg-muted/50 px-3 py-3 text-sm"
		>
			{submission ? (
				<ReviewStatus submission={submission} />
			) : (
				<p className="text-muted-foreground">
					Want this mission on the game servers? Submit it to the Workshop:
					players vote on it and staff review it. It is saved to your account
					first.
				</p>
			)}
			<div className="flex flex-wrap items-center gap-2">
				{canSend(submission) ? (
					<Button
						busy={busy !== null}
						className={cn("w-full sm:w-auto", TOUCH_ROW)}
						onClick={onSend}
						size="sm"
						variant="outline"
					>
						{busy === "save" ? <Spinner /> : <SendIcon aria-hidden />}
						{sendLabel(submission)}
					</Button>
				) : null}
				{submission ? (
					<Button
						className={cn("w-full sm:w-auto", TOUCH_ROW)}
						nativeButton={false}
						render={<Link href={`/workshop/${submission.id}` as Route} />}
						size="sm"
						variant="outline"
					>
						Open Workshop page
					</Button>
				) : null}
				{canTakeBack(submission) ? (
					<ConfirmButton
						busy={busy !== null}
						className={cn("w-full sm:w-auto", TOUCH_ROW)}
						confirmLabel="Take it back"
						description="Staff no longer review it. Its Workshop page, votes and comments stay, and you can send in a new version."
						onConfirm={onTakeBack}
						title="Take this mission back?"
						variant="ghost"
					>
						{busy === "take-back" ? <Spinner /> : <Undo2Icon aria-hidden />}
						Take back
					</ConfirmButton>
				) : null}
			</div>
		</section>
	);
}

export function SubmitReview({
	draft,
	mine,
	onSaved,
	viewerId,
	visibility,
}: {
	draft: Draft;
	/** The draft is one of the viewer's own saved missions. */
	mine: boolean;
	onSaved: (draftId: string, detail: MissionDetail, startedAt: number) => void;
	viewerId: string;
	/** Who can see it, as picked next to Save. */
	visibility: Visibility;
}) {
	const slug = mine ? (draft.remote?.slug ?? null) : null;
	const { state, takeBack } = useMissionReview(slug);
	const refreshMissions = useRefreshMissions();
	const [open, setOpen] = useState(false);
	const save = useMutation({
		mutationFn: () =>
			saveDraft({
				draft,
				// As of 0: the draft still has changes to save.
				onCopied: (copy) => onSaved(draft.id, copy, 0),
				viewerId,
				visibility,
			}),
		onError: (error) => toast.error(missionErrorText(error)),
		onMutate: () => ({ startedAt: Date.now() }),
		onSuccess: ({ as, detail }, _none, { startedAt }) => {
			onSaved(draft.id, detail, startedAt);
			if (as === "apart") {
				// Not the mission they meant to send any more, so they look first.
				toast.info(SAVED_TEXT.apart);
			} else {
				setOpen(true);
			}
			refreshMissions();
		},
	});

	const press = () => {
		const problem = saveProblem(
			draft.mission.name.trim(),
			missionPayload(draft.mission)
		);
		if (problem) {
			toast.error(problem);
		} else if (needsSave(draft, mine, visibility)) {
			save.mutate();
		} else {
			setOpen(true);
		}
	};

	let busy: ReviewBoxProps["busy"] = null;
	if (save.isPending) {
		busy = "save";
	} else if (takeBack.isPending) {
		busy = "take-back";
	}
	const submission = state.data?.submission ?? null;
	return (
		<>
			<ReviewBox
				busy={busy}
				failed={state.isError && !state.data}
				loading={slug !== null && state.isPending}
				onRetry={() => state.refetch()}
				onSend={press}
				onTakeBack={() => {
					if (slug) {
						takeBack.mutate(slug);
					}
				}}
				submission={submission}
			/>
			<Dialog onOpenChange={setOpen} open={open && slug !== null}>
				<DialogContent className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>
							{submission ? "Send a new version" : "Submit to Workshop"}
						</DialogTitle>
						<DialogDescription>
							Players see it in the Workshop. Staff play it before it goes on
							the servers.
						</DialogDescription>
					</DialogHeader>
					{slug ? (
						<MissionSubmitForm onSent={() => setOpen(false)} slug={slug} />
					) : null}
				</DialogContent>
			</Dialog>
		</>
	);
}
