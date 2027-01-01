"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useEffect } from "react";

import { COMPOSER_ID } from "@/components/site/anchors";
import { CommentBox } from "@/components/social/comment-box";
import { SEND_LOOK } from "@/components/social/composer-card";
import { useFormErrors } from "@/hooks/use-form-errors";
import { moveFocus } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { MarkdownEditor } from "./markdown-editor";
import { ReactionsSwitch } from "./reactions-switch";
import { TagSelect } from "./tag-select";
import { THREAD_MAX_LENGTH, textProblem } from "./text-check";
import { ThreadDrafts } from "./thread-drafts";
import type { Category } from "./types";
import { NEW_THREAD_BOX, useNewThread } from "./use-new-thread";
import { useSaveThread } from "./use-save-thread";

const TITLE_ID = "home-thread-title";
const TEXT_ID = "home-thread-text";

/**
 * A new forum thread in Home's box (#529). It is the draft of the New Thread
 * page, which also has the poll. `focused` puts the caret in the title;
 * `onPost` goes back to a feed post, and `onCreated` after the thread is out.
 */
export function NewThreadBox({
	focused,
	onCreated,
	onPost,
}: {
	focused: boolean;
	onCreated: () => void;
	onPost: () => void;
}) {
	// The key of the forum's own list of tags.
	const { data } = useQuery({
		queryFn: () => api.get<{ items: Category[] }>("/api/forum/categories"),
		queryKey: ["forum", "categories"],
		staleTime: 60_000,
	});
	const {
		allowReactions,
		key,
		message,
		onAllowReactions,
		onMessage,
		onThread,
		session,
		thread,
	} = useNewThread(data?.items);
	const { poll, tagIds, title } = thread;
	const save = useSaveThread({
		allowReactions,
		message,
		onSaved: onCreated,
		session,
		thread,
	});
	const form = useFormErrors();
	useEffect(() => {
		if (focused) {
			moveFocus(`#${TITLE_ID}`);
		}
	}, [focused]);
	return (
		<CommentBox
			className="mx-4 mt-1 mb-3 scroll-mt-28 md:scroll-mt-20"
			id={COMPOSER_ID}
		>
			<form
				aria-label="New forum thread"
				className="space-y-2"
				noValidate
				onSubmit={form.onSubmit(
					() => save.mutate(),
					() => ({
						[TEXT_ID]: textProblem(
							message,
							THREAD_MAX_LENGTH,
							"Write the thread content."
						),
						[TITLE_ID]: title.trim() ? null : "Enter a title.",
					})
				)}
			>
				<div className="space-y-1.5">
					<Input
						aria-label="Thread title"
						className="bg-background/60"
						id={TITLE_ID}
						maxLength={200}
						onChange={(e) => {
							onThread({ title: e.target.value });
							form.clear(TITLE_ID);
						}}
						placeholder="Thread title"
						value={title}
						{...form.invalid(TITLE_ID)}
					/>
					{form.error(TITLE_ID)}
				</div>
				<div>
					<MarkdownEditor
						aria-label="Thread content"
						describedBy={form.invalid(TEXT_ID)["aria-describedby"]}
						id={TEXT_ID}
						invalid={form.invalid(TEXT_ID)["aria-invalid"]}
						key={key}
						maxLength={THREAD_MAX_LENGTH}
						minimal
						onChange={(value) => {
							onMessage(value);
							form.clear(TEXT_ID);
						}}
						placeholder="Write your thread…"
						value={message}
					/>
					{form.error(TEXT_ID)}
				</div>
				{data?.items.length ? (
					<TagSelect
						categories={data.items}
						onChange={(ids) => onThread({ tagIds: ids })}
						value={tagIds}
					/>
				) : null}
				<ReactionsSwitch
					checked={allowReactions}
					disabled={!session}
					onChange={onAllowReactions}
				/>
				<div className="flex flex-wrap items-center justify-end gap-2">
					{session ? (
						<ThreadDrafts
							box={NEW_THREAD_BOX}
							locked={save.isPending}
							session={session}
						/>
					) : null}
					<Link
						className={buttonVariants({ size: "sm", variant: "ghost" })}
						href={"/forum/new" as Route}
					>
						{poll ? "Edit the poll" : "Add a poll"}
					</Link>
					<Button
						disabled={save.isPending}
						onClick={onPost}
						size="sm"
						type="button"
						variant="ghost"
					>
						Write a post
					</Button>
					<Button
						busy={save.isPending}
						className={SEND_LOOK}
						disabled={!session}
						type="submit"
					>
						Create thread
					</Button>
				</div>
			</form>
		</CommentBox>
	);
}
