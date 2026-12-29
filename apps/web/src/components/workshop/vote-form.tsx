"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TicketIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PictureField } from "@/components/core/picture-field";
import { SendError } from "@/components/core/send-error";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { VOTES_PAGES } from "@/config/workshop-pages";
import { useHydrated } from "@/hooks/use-hydrated";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";
import { fromViewerInput, toViewerInput } from "@/lib/utc";
import { viewerZone, zonePlace } from "@/lib/zone";

import {
	errorMessage,
	ReasonDialog,
	StringListInput,
	TagsInput,
} from "./client";
import { FormSection } from "./shared";
import type { CreateVoteResult, VoteDetail } from "./types";
import { useVoteForm } from "./use-vote-form";
import { VoteCategoryPicker } from "./vote-category-picker";
import type { QuizDraft } from "./vote-form-state";
import { movedAnswer, quizBody } from "./vote-quiz-answer";
import { VoteQuizFields } from "./vote-quiz-fields";

const toCents = (value: string) => {
	const n = Number.parseFloat(value);
	return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

function SwitchRow({
	id,
	label,
	description,
	checked,
	onChange,
}: {
	id: string;
	label: string;
	description?: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	return (
		<div className="flex items-start justify-between gap-4 rounded-lg bg-tint p-3">
			<div className="space-y-0.5">
				<Label htmlFor={id}>{label}</Label>
				{description ? (
					<p className="text-muted-foreground text-xs">{description}</p>
				) : null}
			</div>
			<Switch checked={checked} id={id} onCheckedChange={onChange} />
		</div>
	);
}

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
			extraAction={
				isRepeating
					? {
							label: "Delete All (including repeats)",
							onConfirm: (reason) => remove.mutate({ all: true, reason }),
						}
					: undefined
			}
			onConfirm={(reason) => remove.mutate({ all: false, reason })}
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
				description="One option is the correct answer. It shows when the vote is over. Needs an end date, and cannot be Multiple Choice."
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
	const { attemptKey, clearDraft, form, renewAttempt, set } = useVoteForm({
		hasResponses,
		initial,
		userId: me?.user.id,
		zone,
	});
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
		// Never null by accident (that is "No End"): the API refuses "".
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

	const queryClient = useQueryClient();
	const save = useMutation({
		mutationFn: () =>
			editing && v
				? api.patch<{ id: string }>(`/api/workshop/votes/${v.id}`, body())
				: api.post<CreateVoteResult>("/api/workshop/votes", body(), {
						idempotencyKey: attemptKey,
					}),
		onError: (error) => {
			renewAttempt(error);
			toast.error(errorMessage(error));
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
			<Empty className="bg-tint">
				<EmptyHeader>
					<TicketIcon className="mx-auto size-8 text-muted-foreground" />
					<EmptyTitle>No Voting Tickets</EmptyTitle>
					<EmptyDescription>
						You need 1 voting ticket to create a vote. Get these from the item
						shop or from opening chests and supplies.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<FormSection step={1} title="Vote Details">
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
						id="vote-banner"
						onChange={(next) => set({ banner: next })}
						placeholder="https://… (leave empty for a default)"
						value={banner}
					/>
				</div>
				<div className="grid gap-2">
					<Label htmlFor="vote-description">Details</Label>
					<MarkdownEditor
						id="vote-description"
						onChange={(next) => set({ description: next })}
						value={description}
					/>
				</div>
			</FormSection>
			<FormSection step={2} title="Additional Details">
				{isMaster ? (
					<div className="grid grid-cols-2 gap-3">
						<div className="grid gap-2">
							<Label htmlFor="vote-min">Min Reward ($)</Label>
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
							<Label htmlFor="vote-max">Max Reward ($)</Label>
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
					label="Multiple Choice"
					onChange={(on) => set({ allowMultiple: on })}
				/>
				<SwitchRow
					checked={allowTickets}
					description="Voters can spend voting tickets for extra votes."
					id="vote-tickets"
					label="Allow Voting Tickets"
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
			<FormSection step={3} title="Options">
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
					min={1}
					onChange={changeOptions}
					placeholder={(i) => `Option ${i + 1}`}
					values={options}
				/>
				<QuizRows
					canSetReward={isMaster}
					locked={quizLocked}
					onChange={(next) => set({ quiz: next })}
					options={options}
					quiz={quiz}
					saved={Boolean(initial?.quiz)}
				/>
			</FormSection>
			<FormSection step={4} title="Voting Period">
				<SwitchRow
					checked={noEnd}
					description="Keep the vote open until it is closed manually."
					id="vote-noend"
					label="No End"
					onChange={(on) => set({ noEnd: on })}
				/>
				{noEnd ? null : (
					<div className="flex flex-wrap items-end gap-2">
						<div className="grid gap-2">
							<Label htmlFor="vote-ends">
								{hydrated ? `Ends On (${zonePlace(zone)})` : "Ends On"}
							</Label>
							<Input
								disabled={!hydrated}
								id="vote-ends"
								onChange={(e) => set({ endsAt: e.target.value })}
								required
								type="datetime-local"
								value={hydrated ? endsAt : ""}
							/>
						</div>
						<Button
							disabled={!hydrated}
							onClick={() => set({ endsAt: toViewerInput(Date.now(), zone) })}
							type="button"
							variant="outline"
						>
							Now
						</Button>
					</div>
				)}
			</FormSection>
			<SendError error={save.error} say={errorMessage} />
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
