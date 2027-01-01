"use client";

import type { ThreadDraftPart } from "@hype/contracts/social-limits";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon, ListChecksIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { SendError } from "@/components/core/send-error";
import { pollFields } from "@/components/social/poll-draft";
import { PollFields } from "@/components/social/poll-fields";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { errorMessage } from "@/lib/error-message";
import { draftKey, draftVersion } from "@/lib/form-draft";
import { goBack } from "@/lib/go-back";
import type { DraftSession } from "@/lib/post-draft-session";
import { MarkdownEditor } from "./markdown-editor";
import { ReactionsSwitch } from "./reactions-switch";
import { MAX_TAGS, TagSelect } from "./tag-select";
import { THREAD_MAX_LENGTH, textProblem } from "./text-check";
import { ThreadDrafts } from "./thread-drafts";
import { reactionsFromDraft, reactionsToSend } from "./thread-flags";
import type { Category } from "./types";
import { useForumViewer } from "./use-forum-viewer";
import { NEW_THREAD_BOX, useNewThread } from "./use-new-thread";
import { useSaveThread } from "./use-save-thread";

export interface ThreadFormInitial {
	allowReactions: boolean;
	id: string;
	locked: boolean;
	message: string;
	pinned: boolean;
	tagIds: string[];
	title: string;
}

interface ThreadFormProps {
	categories: Category[];
	initial?: ThreadFormInitial;
}

/** New Thread / Edit Thread form (legacy forum.php?new and ?edit). */
export function ThreadForm({ categories, initial }: ThreadFormProps) {
	return initial ? (
		<EditedThread categories={categories} initial={initial} />
	) : (
		<NewThread categories={categories} />
	);
}

/** An edit keeps itself in this tab until it is saved or cancelled. */
function EditedThread({ categories, initial }: Required<ThreadFormProps>) {
	const [message, setMessage] = useState(initial.message);
	const [allowReactions, setAllowReactions] = useState(initial.allowReactions);
	const [thread, setThread] = useState<ThreadDraftPart>({
		locked: initial.locked,
		pinned: initial.pinned,
		poll: null,
		tagIds: initial.tagIds,
		title: initial.title,
	});
	const { data: me } = useMe();
	const [version] = useState(() =>
		draftVersion([initial.message, initial.tagIds, initial.title])
	);
	const clearDraft = useKeptDraft(
		draftKey("thread-edit", me?.user.id, `${initial.id}:${version}`),
		{
			message,
			reactions: reactionsToSend(allowReactions, initial),
			tagIds: thread.tagIds,
			title: thread.title,
		},
		({ message: text, reactions, ...kept }) => {
			setAllowReactions(reactionsFromDraft(reactions, initial));
			setMessage(text);
			setThread((now) => ({ ...now, ...kept }));
		}
	);
	return (
		<ThreadFields
			allowReactions={allowReactions}
			categories={categories}
			initial={initial}
			message={message}
			onAllowReactions={setAllowReactions}
			onCancel={clearDraft}
			onMessage={setMessage}
			onSaved={clearDraft}
			onThread={(part) => setThread((now) => ({ ...now, ...part }))}
			thread={thread}
		/>
	);
}

/**
 * A new thread keeps itself while it is written (#240): text, title, tags
 * and poll are back after a reload. "Drafts" has the ones put away.
 */
function NewThread({ categories }: ThreadFormProps) {
	const { key, session, ...fields } = useNewThread(categories);
	return (
		<ThreadFields
			{...fields}
			categories={categories}
			drafts={(locked) =>
				session ? (
					<ThreadDrafts
						box={NEW_THREAD_BOX}
						locked={locked}
						session={session}
					/>
				) : null
			}
			key={key}
			ready={session !== null}
			session={session}
		/>
	);
}

function ThreadFields({
	allowReactions,
	categories,
	drafts,
	initial,
	message,
	onAllowReactions,
	onCancel,
	onMessage,
	onSaved,
	onThread,
	ready = true,
	session = null,
	thread,
}: ThreadFormProps & {
	allowReactions: boolean;
	/** The draft buttons; `locked` while the thread is on its way. */
	drafts?: (locked: boolean) => ReactNode;
	message: string;
	onAllowReactions: (next: boolean) => void;
	onCancel?: () => void;
	onMessage: (message: string) => void;
	onSaved?: () => void;
	onThread: (part: Partial<ThreadDraftPart>) => void;
	/** False until its draft is there: what is typed before that would be lost. */
	ready?: boolean;
	session?: DraftSession | null;
	thread: ThreadDraftPart;
}) {
	const router = useRouter();
	const { isAdmin } = useForumViewer();
	const editing = Boolean(initial);

	const { locked, pinned, tagIds, title } = thread;
	const pollOpen = thread.poll !== null;
	// Closing the poll leaves it out, and opening it again brings it back.
	const [poll, setPoll] = useState(() => pollFields(thread.poll));

	const mutation = useSaveThread({
		allowReactions,
		message,
		onSaved,
		opened: initial,
		session,
		thread,
	});
	const form = useFormErrors();
	const submitLabel = editing ? "Save changes" : "Create thread";
	const buttonLabel = mutation.isPending ? "Saving…" : submitLabel;

	return (
		<form
			className="space-y-5"
			noValidate
			onSubmit={form.onSubmit(
				() => mutation.mutate(),
				() => ({
					"thread-content": textProblem(
						message,
						THREAD_MAX_LENGTH,
						"Write the thread content."
					),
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
						onThread({ title: e.target.value });
						form.clear("thread-title");
					}}
					placeholder="Title"
					readOnly={!ready}
					value={title}
					{...form.invalid("thread-title")}
				/>
				{form.error("thread-title")}
			</div>
			<div className="space-y-1.5" inert={!ready}>
				<Label htmlFor="thread-content">Content</Label>
				<MarkdownEditor
					describedBy={form.invalid("thread-content")["aria-describedby"]}
					id="thread-content"
					invalid={form.invalid("thread-content")["aria-invalid"]}
					maxLength={THREAD_MAX_LENGTH}
					minRows={12}
					onChange={(value) => {
						onMessage(value);
						form.clear("thread-content");
					}}
					placeholder="Write your thread… Markdown supported."
					value={message}
				/>
				{form.error("thread-content")}
			</div>
			<div className="space-y-1.5">
				<p className="flex items-center gap-2 font-medium text-sm leading-none">
					Tags{" "}
					<span className="font-normal text-muted-foreground">
						({tagIds.length}/{MAX_TAGS})
					</span>
				</p>
				<TagSelect
					categories={categories}
					onChange={(ids) => onThread({ tagIds: ids })}
					value={tagIds}
				/>
			</div>
			<ReactionsSwitch
				checked={allowReactions}
				disabled={!ready}
				onChange={onAllowReactions}
			/>
			{isAdmin ? (
				<div className="flex flex-wrap gap-5">
					<Label className="flex items-center gap-2 font-normal">
						<Checkbox
							checked={locked}
							onCheckedChange={(v) => onThread({ locked: Boolean(v) })}
						/>
						Lock thread
					</Label>
					<Label className="flex items-center gap-2 font-normal">
						<Checkbox
							checked={pinned}
							onCheckedChange={(v) => onThread({ pinned: Boolean(v) })}
						/>
						Pin thread
					</Label>
				</div>
			) : null}
			{editing ? null : (
				<Collapsible
					className="rounded-lg bg-tint"
					onOpenChange={(open) => onThread({ poll: open ? poll : null })}
					open={pollOpen}
				>
					<CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2.5 text-left font-medium text-sm">
						<ListChecksIcon className="size-4" />
						Poll
						<span className="font-normal text-muted-foreground text-xs">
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
							className="p-3 pt-0"
							onChange={(next) => {
								setPoll(next);
								onThread({ poll: next });
							}}
							poll={poll}
						/>
					</CollapsibleContent>
				</Collapsible>
			)}
			<SendError error={mutation.error} say={errorMessage} />
			<div className="flex flex-wrap items-center justify-end gap-2">
				{drafts?.(mutation.isPending)}
				<Button
					onClick={() => {
						onCancel?.();
						goBack(router, initial ? `/forum/thread/${initial.id}` : "/forum");
					}}
					type="button"
					variant="ghost"
				>
					Cancel
				</Button>
				<Button busy={mutation.isPending} disabled={!ready} type="submit">
					{buttonLabel}
				</Button>
			</div>
		</form>
	);
}
