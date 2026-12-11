"use client";

import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { NativeSelect } from "@hype/ui/components/native-select";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDownIcon, ListChecksIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { hexColor } from "./author-chip";
import { MarkdownEditor } from "./markdown-editor";
import { threadHref } from "./thread-card";
import type { Category, CreateThreadResponse, DailyReward } from "./types";
import { POLL_DURATION_OPTIONS, rewardMessage } from "./types";
import { useForumViewer } from "./use-forum-viewer";

const MAX_TAGS = 3;
const POLL_OPTION_SLOTS = 10;

export interface ThreadFormInitial {
	id: string;
	locked: boolean;
	message: string;
	pinned: boolean;
	tagIds: string[];
	title: string;
}

function TagSelect({
	categories,
	value,
	onChange,
}: {
	categories: Category[];
	value: string[];
	onChange: (ids: string[]) => void;
}) {
	const toggle = (id: string) => {
		if (value.includes(id)) {
			onChange(value.filter((v) => v !== id));
		} else if (value.length < MAX_TAGS) {
			onChange([...value, id]);
		} else {
			toast.error(`You can select up to ${MAX_TAGS} tags.`);
		}
	};
	return (
		<div className="flex flex-wrap gap-1.5">
			{categories.map((c) => {
				const active = value.includes(c.id);
				return (
					<button
						aria-pressed={active}
						className={cn(
							"inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors",
							active
								? "border-foreground bg-foreground text-background"
								: "text-muted-foreground hover:bg-tint-strong hover:text-foreground"
						)}
						key={c.id}
						onClick={() => toggle(c.id)}
						type="button"
					>
						<span
							aria-hidden
							className="size-1.5 rounded-full bg-current"
							style={
								active ? undefined : { backgroundColor: hexColor(c.color) }
							}
						/>
						{c.name}
					</button>
				);
			})}
			{categories.length === 0 ? (
				<p className="text-muted-foreground text-xs">No tags yet.</p>
			) : null}
		</div>
	);
}

function PollFields({
	question,
	setQuestion,
	length,
	setLength,
	options,
	setOptions,
}: {
	question: string;
	setQuestion: (v: string) => void;
	length: number;
	setLength: (v: number) => void;
	options: string[];
	setOptions: (v: string[]) => void;
}) {
	return (
		<div className="space-y-3 p-3 pt-0">
			<p className="text-muted-foreground text-xs">
				Optional. A poll needs at least 2 options.
			</p>
			<div className="grid gap-3 sm:grid-cols-[1fr_180px]">
				<Input
					aria-label="Poll question"
					maxLength={300}
					onChange={(e) => setQuestion(e.target.value)}
					placeholder="Poll Question"
					value={question}
				/>
				<NativeSelect
					aria-label="Poll duration"
					className="w-auto"
					onChange={(e) => setLength(Number(e.target.value))}
					value={length}
				>
					{POLL_DURATION_OPTIONS.map((o) => (
						<option key={o.value} value={o.value}>
							{o.label}
						</option>
					))}
				</NativeSelect>
			</div>
			<div className="grid gap-2 sm:grid-cols-2">
				{options.map((value, i) => (
					<Input
						aria-label={`Poll option ${i + 1}`}
						key={`opt-${i.toString()}`}
						maxLength={200}
						onChange={(e) =>
							setOptions(options.map((o, j) => (j === i ? e.target.value : o)))
						}
						placeholder={`Option ${i + 1}`}
						value={value}
					/>
				))}
			</div>
		</div>
	);
}

/** New Thread / Edit Thread form (legacy forum.php?new and ?edit). */
export function ThreadForm({
	categories,
	initial,
}: {
	categories: Category[];
	initial?: ThreadFormInitial;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const { isAdmin } = useForumViewer();
	const editing = Boolean(initial);

	const [title, setTitle] = useState(initial?.title ?? "");
	const [message, setMessage] = useState(initial?.message ?? "");
	const [tagIds, setTagIds] = useState<string[]>(initial?.tagIds ?? []);
	const [locked, setLocked] = useState(initial?.locked ?? false);
	const [pinned, setPinned] = useState(initial?.pinned ?? false);
	const [pollOpen, setPollOpen] = useState(false);
	const [question, setQuestion] = useState("");
	const [length, setLength] = useState(0);
	const [options, setOptions] = useState<string[]>(
		Array.from({ length: POLL_OPTION_SLOTS }, () => "")
	);

	const attempt = useAttemptKey();
	const mutation = useMutation({
		mutationFn: () => {
			const filledOptions = options.map((o) => o.trim()).filter(Boolean);
			const wantsPoll = pollOpen && question.trim().length > 0;
			if (wantsPoll && filledOptions.length < 2) {
				return Promise.reject(new Error("A poll needs at least 2 options."));
			}
			const body = {
				message,
				tagIds,
				title,
				...(isAdmin ? { locked, pinned } : {}),
			};
			if (initial) {
				return api.patch<{ id: string }>(
					`/api/forum/threads/${initial.id}`,
					body,
					{ idempotencyKey: attempt.keyFor({ body, id: initial.id }) }
				);
			}
			const createBody = {
				...body,
				poll: wantsPoll
					? { length, options: filledOptions, question: question.trim() }
					: null,
			};
			return api.post<CreateThreadResponse>("/api/forum/threads", createBody, {
				idempotencyKey: attempt.keyFor(createBody),
			});
		},
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (result) => {
			attempt.reset();
			queryClient.invalidateQueries({ queryKey: ["forum"] });
			const reward =
				"reward" in result ? rewardMessage(result.reward as DailyReward) : null;
			if (reward) {
				toast.success(reward);
				invalidateMe();
			} else {
				toast.success(editing ? "Thread updated." : "Thread created.");
			}
			router.push(threadHref(result.id));
			router.refresh();
		},
	});

	const form = useFormErrors();
	const submitLabel = editing ? "Save changes" : "Create Thread";
	const buttonLabel = mutation.isPending ? "Saving…" : submitLabel;

	return (
		<form
			className="space-y-5"
			noValidate
			onSubmit={form.onSubmit(
				() => mutation.mutate(),
				() => ({
					"thread-content": message.trim() ? null : "Write the thread content.",
					"thread-title": title.trim() ? null : "Enter a title.",
				})
			)}
		>
			<div className="space-y-1.5">
				<Label htmlFor="thread-title">Title</Label>
				<Input
					className="h-10 text-base"
					id="thread-title"
					maxLength={200}
					onChange={(e) => {
						setTitle(e.target.value);
						form.clear("thread-title");
					}}
					placeholder="Title"
					value={title}
					{...form.invalid("thread-title")}
				/>
				{form.error("thread-title")}
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="thread-content">Content</Label>
				<MarkdownEditor
					describedBy={form.invalid("thread-content")["aria-describedby"]}
					id="thread-content"
					invalid={form.invalid("thread-content")["aria-invalid"]}
					minRows={12}
					onChange={(value) => {
						setMessage(value);
						form.clear("thread-content");
					}}
					placeholder="Write your thread… Markdown supported."
					value={message}
				/>
				{form.error("thread-content")}
			</div>
			<div className="space-y-1.5">
				{/* biome-ignore lint/a11y/noLabelWithoutControl: caption for a group of tag toggle buttons, which has no labelable control */}
				<Label>
					Tags{" "}
					<span className="text-muted-foreground font-normal">
						({tagIds.length}/{MAX_TAGS})
					</span>
				</Label>
				<TagSelect
					categories={categories}
					onChange={setTagIds}
					value={tagIds}
				/>
			</div>
			{isAdmin ? (
				<div className="flex flex-wrap gap-5">
					<Label className="flex items-center gap-2 font-normal">
						<Checkbox
							checked={locked}
							onCheckedChange={(v) => setLocked(Boolean(v))}
						/>
						Lock thread
					</Label>
					<Label className="flex items-center gap-2 font-normal">
						<Checkbox
							checked={pinned}
							onCheckedChange={(v) => setPinned(Boolean(v))}
						/>
						Pin thread
					</Label>
				</div>
			) : null}
			{editing ? null : (
				<Collapsible
					className="rounded-lg border"
					onOpenChange={setPollOpen}
					open={pollOpen}
				>
					<CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium">
						<ListChecksIcon className="size-4" />
						Poll
						<span className="text-muted-foreground text-xs font-normal">
							(optional)
						</span>
						<ChevronDownIcon
							className={cn(
								"ml-auto size-4 transition-transform",
								pollOpen && "rotate-180"
							)}
						/>
					</CollapsibleTrigger>
					<CollapsibleContent>
						<PollFields
							length={length}
							options={options}
							question={question}
							setLength={setLength}
							setOptions={setOptions}
							setQuestion={setQuestion}
						/>
					</CollapsibleContent>
				</Collapsible>
			)}
			<div className="flex items-center justify-end gap-2">
				<Button onClick={() => router.back()} type="button" variant="ghost">
					Cancel
				</Button>
				<Button disabled={mutation.isPending} type="submit">
					{buttonLabel}
				</Button>
			</div>
		</form>
	);
}
