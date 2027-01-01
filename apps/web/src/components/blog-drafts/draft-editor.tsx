"use client";

import {
	BLOG_DRAFTS_HREF,
	BLOG_DRAFTS_PATH,
	blogDraftHref,
} from "@hype/contracts/blog-drafts";
import type { BlogDraft } from "@hype/contracts/blog-drafts-schemas";
import { Button } from "@hype/ui/components/button";
import { FieldDescription, FieldGroup } from "@hype/ui/components/field";
import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { blogErrorToast } from "@/components/social/blog-save-error";
import {
	BlogEditorLayout,
	BlogTextFields,
	type BlogTextValues,
	EMPTY_BLOG_TEXT,
} from "@/components/social/blog-text-fields";
import { useLeaveWarning } from "@/hooks/use-leave-warning";
import { useMe } from "@/hooks/use-me";
import { useHandedDraft, useKeptDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { draftKey, draftVersion } from "@/lib/form-draft";
import { sendWithPictures } from "@/lib/picture-hold";
import { toast } from "@/lib/toast";

import { DeleteDraftButton } from "./draft-buttons";
import { keptText } from "./kept-text";

const FIELDS = ["banner", "content", "patchNumber", "title"] as const;

const textOf = (draft: BlogTextValues): BlogTextValues => ({
	banner: draft.banner,
	content: draft.content,
	patchNumber: draft.patchNumber,
	title: draft.title,
});

/**
 * A writer's own post (#232): the staff blog editor's fields, saved as a
 * draft or sent to staff. It has no way to publish. Sending saves first, so
 * staff always read the text on the screen.
 */
export function DraftEditor({ draft }: { draft?: BlogDraft }) {
	const router = useRouter();
	const [id, setId] = useState(draft?.id ?? null);
	const [values, setValues] = useState(draft ? textOf(draft) : EMPTY_BLOG_TEXT);
	const [saved, setSaved] = useState(values);
	// The version `saved` is: the server refuses to write over a newer one.
	const [version, setVersion] = useState(draft?.updatedAt);
	const changed = FIELDS.some((field) => values[field] !== saved[field]);
	const { data: me } = useMe();
	// Text typed over an older version never goes over what was saved since.
	const over = draftVersion(textOf(saved));
	const clearKept = useKeptDraft(
		draftKey("blog-draft", me?.user.id, draft?.id ?? ""),
		{ over, values },
		(kept) => setValues(keptText(kept, saved))
	);
	// The first save of a new post opens the draft's own page. What is typed until
	// that page shows waits for it there (#5082).
	useHandedDraft(
		!draft && id ? draftKey("blog-draft", me?.user.id, id) : null,
		changed ? { over, values } : null
	);
	const filled = Boolean(values.title.trim() && values.content.trim());

	/** Saves what is on the screen and returns which version that is. */
	const store = async () => {
		if (id && !changed) {
			return { id, updatedAt: version };
		}
		const row = id
			? await api.patch<BlogDraft>(`${BLOG_DRAFTS_PATH}/${id}`, {
					...values,
					updatedAt: version,
				})
			: await api.post<BlogDraft>(BLOG_DRAFTS_PATH, values);
		// Kept even when sending fails after this: trying again changes this
		// draft and does not start a second one.
		setId(row.id);
		setVersion(row.updatedAt);
		// The server trims the text. What is typed next is kept over its version,
		// which is the one a refresh compares it with.
		const stored = textOf(row);
		setSaved(stored);
		setValues((now) => (now === values ? stored : now));
		return { id: row.id, updatedAt: row.updatedAt };
	};
	const open = (savedId: string) => {
		if (!draft) {
			clearKept();
			router.replace(blogDraftHref(savedId) as Route);
		}
		router.refresh();
	};
	const save = useMutation({
		mutationFn: store,
		onError: blogErrorToast,
		onSuccess: ({ id: savedId }) => {
			toast.success("Draft saved");
			open(savedId);
		},
	});
	const send = useMutation({
		mutationFn: async () => {
			const { id: savedId, updatedAt } = await store();
			// Staff get the text on this screen, or nothing: another tab may have
			// saved a newer one.
			await api.post<BlogDraft>(`${BLOG_DRAFTS_PATH}/${savedId}/submit`, {
				updatedAt,
			});
			return savedId;
		},
		onError: blogErrorToast,
		onSuccess: (savedId) => {
			toast.success("Sent to staff. You get a notification when they decide.");
			open(savedId);
		},
	});
	const box = useRef<HTMLDivElement>(null);
	const busy = save.isPending || send.isPending;
	useLeaveWarning(changed && !busy);

	return (
		<BlogEditorLayout
			content={values.content}
			form={
				<FieldGroup data-picture-box ref={box}>
					<BlogTextFields
						onChange={(patch) => setValues((v) => ({ ...v, ...patch }))}
						values={values}
					/>
					<FieldDescription>
						Staff read your post before it goes on the blog. You can't change it
						while they do, but you can take it back.
					</FieldDescription>
					<div className="flex flex-wrap items-center justify-end gap-2">
						{id ? (
							<div className="mr-auto">
								<DeleteDraftButton disabled={busy} id={id} />
							</div>
						) : (
							<Button
								className="pointer-coarse:h-11 max-sm:h-11"
								nativeButton={false}
								render={<Link href={BLOG_DRAFTS_HREF as Route} />}
								variant="ghost"
							>
								Cancel
							</Button>
						)}
						<Button
							busy={save.isPending}
							className="pointer-coarse:h-11 max-sm:h-11"
							disabled={!(filled && changed) || send.isPending}
							onClick={() => sendWithPictures(box.current, () => save.mutate())}
							type="button"
							variant="secondary"
						>
							Save draft
						</Button>
						<Button
							busy={send.isPending}
							className="pointer-coarse:h-11 max-sm:h-11"
							disabled={!filled || save.isPending}
							onClick={() => sendWithPictures(box.current, () => send.mutate())}
							type="button"
						>
							Send for review
						</Button>
					</div>
				</FieldGroup>
			}
		/>
	);
}
