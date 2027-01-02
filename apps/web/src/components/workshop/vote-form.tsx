"use client";

import { hasRole } from "@hype/auth/role-rank";
import { hasSameOptions, SAME_OPTIONS_MESSAGE } from "@hype/contracts/polls";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { FieldError } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TicketIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PictureField } from "@/components/core/picture-field";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { SendError } from "@/components/core/send-error";
import { firstLoadError, QueryError } from "@/components/site/query-state";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { VOTES_PAGES } from "@/config/workshop-pages";
import { useHydrated } from "@/hooks/use-hydrated";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { sendAttempt, useAttemptKeys } from "@/lib/attempt-keys";
import { countLabel } from "@/lib/format";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";
import { fromViewerInput } from "@/lib/utc";
import { viewerZone } from "@/lib/zone";

import { errorMessage, StringListInput, TagsInput } from "./client";
import { FormSection } from "./shared";
import type { CreateVoteResult, VoteDetail } from "./types";
import { sentBefore, useVoteForm } from "./use-vote-form";
import { VoteCategoryPicker } from "./vote-category-picker";
import type { QuizDraft } from "./vote-form-state";
import { VotingPeriod } from "./vote-period";
import { movedAnswer, quizBody } from "./vote-quiz-answer";
import { VoteQuizFields } from "./vote-quiz-fields";
import { VoteSentNotice } from "./vote-sent-notice";
import { SwitchRow } from "./vote-switch-row";

const toCents = (value: string) => {
	const n = Number.parseFloat(value);
	return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

function DeleteVoteButton({ vote }: { vote: VoteDetail["vote"] }) {
	const router = useRouter();
	const remove = useMutation({
		mutationFn: ({ reason, all }: { reason: string; all: boolean }) =>
			api.delete(`/api/workshop/votes/${vote.id}`, { all, reason }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Vote deleted.");
			router.push(VOTES_PAGES.mine.path);
			router.refresh();
		},
	});
	const isRepeating = Boolean(vote.parentId) || vote.repeatInterval !== "0";
	return (
		<ReasonDialog
			confirmLabel="Delete"
			description="The vote will be hidden from the board."
			destructive
			extraAction={
				isRepeating
					? {
							label: "Delete all (including repeats)",
							onConfirm: (reason) => remove.mutateAsync({ all: true, reason }),
						}
					: undefined
			}
			onConfirm={(reason) => remove.mutateAsync({ all: false, reason })}
			optional
			pending={remove.isPending}
			title="Delete vote"
			trigger={
				<Button type="button" variant="destructive">
					Delete
				</Button>
			}
		/>
	);
}

/** The quiz switch and, when it is on, its fields (#394). */
function QuizRows({
	canSetReward,
	locked,
	onChange,
	options,
	quiz,
	saved,
}: {
	canSetReward: boolean;
	/** The quiz can no longer change, so nothing shows. */
	locked: boolean;
	onChange: (quiz: QuizDraft) => void;
	options: readonly string[];
	quiz: QuizDraft;
	saved: boolean;
}) {
	if (locked) {
		return null;
	}
	return (
		<>
			<SwitchRow
				checked={quiz.on}
				description="One option is the correct answer. It shows when the vote is over. Needs an end date, and cannot be multiple choice."
				id="vote-quiz"
				label="Quiz"
				onChange={(on) => onChange({ ...quiz, on })}
			/>
			{quiz.on ? (
				<VoteQuizFields
					canSetReward={canSetReward}
					correct={quiz.correct}
					onCorrect={(correct) => onChange({ ...quiz, correct })}
					onReward={(reward) => onChange({ ...quiz, reward })}
					options={options}
					reward={quiz.reward}
					saved={saved}
				/>
			) : null}
		</>
	);
}

/** No ticket to make a vote with, or how many there are did not load. */
function NoTickets({
	error,
	onRetry,
}: {
	error: unknown;
	onRetry: () => void;
}) {
	if (error) {
		return (
			<QueryError
				className="bg-tint"
				error={error}
				onRetry={onRetry}
				title="Couldn't load your voting tickets"
			/>
		);
	}
	return (
		<Empty className="bg-tint">
			<EmptyHeader>
				<TicketIcon className="mx-auto size-8 text-muted-foreground" />
				<EmptyTitle>No voting tickets</EmptyTitle>
				<EmptyDescription>
					You need 1 voting ticket to create a vote. Get these from the item
					shop or from opening chests and supplies.
				</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

/** Create (/forum/votes/new) or edit (/forum/votes/[id]/edit) a vote. */
export function VoteForm({
	initial,
	hasResponses = false,
}: {
	initial?: VoteDetail;
	hasResponses?: boolean;
}) {
	const router = useRouter();
	const invalidateMe = useInvalidateMe();
	const { data: me, isLoading: meLoading } = useMe();
	const role = roleOf(me);
	const isMod = hasRole(role, "mod");
	const isMaster = hasRole(role, "root");
	const editing = Boolean(initial);
	const v = initial?.vote;

	const tickets = useQuery({
		enabled: !editing && Boolean(me),
		queryFn: () => api.get<{ count: number }>("/api/workshop/votes/tickets"),
		queryKey: ["workshop", "tickets"],
	});

	// The end is typed in the viewer's time zone, the same one for as long as
	// the form is open. The server doesn't know it, so the field is empty and
	// locked until hydrated.
	const hydrated = useHydrated();
	const [zone] = useState(viewerZone);
	const { attemptKey, clearDraft, form, nextAttempt, renewAttempt, set } =
		useVoteForm({ hasResponses, initial, userId: me?.user.id, zone });
	const {
		allowMultiple,
		allowTickets,
		banner,
		category,
		description,
		endsAt,
		maxReward,
		minReward,
		noEnd,
		official,
		options,
		quiz,
		tags,
		title,
	} = form;

	const optionsLocked = editing && hasResponses;
	const sameOptions = !optionsLocked && hasSameOptions(options);
	// Said once it was sent like that: "Blue" and "Blue" may become "Blue 2".
	const [saySame, setSaySame] = useState(false);
	// Once players voted, or saw the answer, the quiz stays as it is.
	const quizLocked = optionsLocked || Boolean(initial?.quiz?.answer);
	const changeOptions = (next: string[]) => {
		const correct = movedAnswer(options, next, quiz.correct);
		set({ options: next, quiz: { ...quiz, correct } });
	};

	const body = () => ({
		allowMultiple,
		allowVotingTickets: allowTickets,
		banner: banner.trim(),
		category,
		description,
		// Never null by accident (that is "No end"): the API refuses "".
		endsAt: noEnd ? null : (fromViewerInput(endsAt, zone) ?? ""),
		...(isMaster
			? { maxReward: toCents(maxReward), minReward: toCents(minReward) }
			: {}),
		...(isMod ? { official } : {}),
		options: options.map((o) => o.trim()).filter(Boolean),
		...(quizLocked
			? {}
			: quizBody(options, quiz, isMaster ? toCents(quiz.reward) : undefined)),
		tags,
		title: title.trim(),
	});

	// The edit this form began with: the server refuses to save over a later one.
	const [editedAt] = useState(v?.editedAt);
	const edits = useAttemptKeys();
	const sendEdit = (id: string) => {
		const edit = { ...body(), editedAt };
		return sendAttempt(edits, edit, (init) =>
			api.patch<{ id: string }>(`/api/workshop/votes/${id}`, edit, init)
		);
	};

	const queryClient = useQueryClient();
	const save = useMutation({
		mutationFn: (idempotencyKey: string) =>
			editing && v
				? sendEdit(v.id)
				: api.post<CreateVoteResult>("/api/workshop/votes", body(), {
						idempotencyKey,
					}),
		onError: (error) => {
			renewAttempt(error);
			if (!sentBefore(error)) {
				toast.error(errorMessage(error));
			}
		},
		onSuccess: (data) => {
			clearDraft();
			toast.success(
				editing ? "Vote updated." : "Vote was successfully created."
			);
			invalidateMe();
			// The page would show the copy it kept from before the edit.
			queryClient.removeQueries({ queryKey: ["workshop", "vote", data.id] });
			router.push(`/forum/votes/${data.id}`);
			router.refresh();
		},
	});

	if (!editing && (meLoading || tickets.isLoading)) {
		return <Skeleton className="h-96 w-full" />;
	}
	const ticketCount = tickets.data?.count ?? 0;
	if (!editing && ticketCount === 0) {
		return (
			<NoTickets error={firstLoadError(tickets)} onRetry={tickets.refetch} />
		);
	}

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				setSaySame(sameOptions);
				if (sameOptions) {
					toast.error(SAME_OPTIONS_MESSAGE);
				} else {
					save.mutate(attemptKey);
				}
			}}
		>
			<FormSection title="Vote details">
				<div className="grid gap-2">
					<Label htmlFor="vote-title">Question *</Label>
					<Input
						id="vote-title"
						maxLength={200}
						onChange={(e) => set({ title: e.target.value })}
						required
						value={title}
					/>
				</div>
				<div className="grid gap-2">
					<Label htmlFor="vote-banner">Banner</Label>
					<PictureField
						aria-describedby="vote-banner-hint"
						id="vote-banner"
						onChange={(next) => set({ banner: next })}
						value={banner}
					/>
					<p className="text-muted-foreground text-xs" id="vote-banner-hint">
						Leave it empty for a default picture.
					</p>
				</div>
				<div className="grid gap-2">
					<Label htmlFor="vote-description">Details</Label>
					<MarkdownEditor
						id="vote-description"
						maxLength={20_000}
						onChange={(next) => set({ description: next })}
						value={description}
					/>
				</div>
			</FormSection>
			<FormSection title="Additional details">
				{isMaster ? (
					<div className="grid grid-cols-2 gap-3">
						<div className="grid gap-2">
							<Label htmlFor="vote-min">Min reward ($)</Label>
							<Input
								id="vote-min"
								min="0"
								onChange={(e) => set({ minReward: e.target.value })}
								step="0.1"
								type="number"
								value={minReward}
							/>
						</div>
						<div className="grid gap-2">
							<Label htmlFor="vote-max">Max reward ($)</Label>
							<Input
								id="vote-max"
								min="0"
								onChange={(e) => set({ maxReward: e.target.value })}
								step="0.1"
								type="number"
								value={maxReward}
							/>
						</div>
					</div>
				) : null}
				<VoteCategoryPicker
					onChange={(next) => set({ category: next })}
					value={category}
				/>
				<div className="grid gap-2">
					<Label htmlFor="vote-tags">Tags</Label>
					<TagsInput
						id="vote-tags"
						onChange={(next) => set({ tags: next })}
						value={tags}
					/>
				</div>
				<SwitchRow
					checked={allowMultiple}
					description="Voters may pick more than one option."
					id="vote-multiple"
					label="Multiple choice"
					onChange={(on) => set({ allowMultiple: on })}
				/>
				<SwitchRow
					checked={allowTickets}
					description="Voters can spend voting tickets for extra votes."
					id="vote-tickets"
					label="Allow voting tickets"
					onChange={(on) => set({ allowTickets: on })}
				/>
				{isMod ? (
					<SwitchRow
						checked={official}
						description="Show this vote in the Featured section."
						id="vote-official"
						label="Featured"
						onChange={(on) => set({ official: on })}
					/>
				) : null}
			</FormSection>
			<FormSection title="Options">
				{optionsLocked ? (
					<Alert>
						<AlertTitle>Options are locked</AlertTitle>
						<AlertDescription>
							People have already started voting. To change the options, close
							this vote and make a new one.
						</AlertDescription>
					</Alert>
				) : null}
				<StringListInput
					disabled={optionsLocked}
					maxLength={200}
					min={1}
					onChange={changeOptions}
					placeholder={(i) => `Option ${i + 1}`}
					values={options}
				/>
				{saySame && sameOptions ? (
					<FieldError>{SAME_OPTIONS_MESSAGE}</FieldError>
				) : null}
				<QuizRows
					canSetReward={isMaster}
					locked={quizLocked}
					onChange={(next) => set({ quiz: next })}
					options={options}
					quiz={quiz}
					saved={Boolean(initial?.quiz)}
				/>
			</FormSection>
			<VotingPeriod
				editing={editing}
				endsAt={endsAt}
				hydrated={hydrated}
				noEnd={noEnd}
				onChange={set}
				zone={zone}
			/>
			{sentBefore(save.error) ? (
				<VoteSentNotice
					busy={save.isPending}
					onCreateAnother={() => save.mutate(nextAttempt())}
				/>
			) : (
				<SendError error={save.error} say={errorMessage} />
			)}
			<div className="flex flex-wrap items-center justify-between gap-2 pt-4">
				{v && !v.deleted ? <DeleteVoteButton vote={v} /> : <span />}
				<Button busy={save.isPending} disabled={!hydrated} type="submit">
					{editing
						? "Save"
						: `Create (1 / ${countLabel(ticketCount, "ticket")})`}
				</Button>
			</div>
		</form>
	);
}
