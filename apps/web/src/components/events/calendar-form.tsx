"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { PictureField } from "@/components/core/picture-field";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useRecordDraft } from "@/hooks/use-record-draft";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import {
	CALENDAR_CONTENT_MAX,
	type CalendarFormValues,
	calendarBody,
	calendarDraftOf,
	calendarErrors,
} from "./calendar-draft";

/** Townhall calendar post editor (admin). */
export function CalendarForm({
	postId,
	initial,
}: {
	postId?: string;
	initial?: CalendarFormValues;
}) {
	const router = useRouter();
	const {
		clearDraft,
		draft: v,
		setDraft: setV,
	} = useRecordDraft("calendar-post", postId, () => calendarDraftOf(initial));
	const form = useFormErrors();
	const save = useMutation({
		mutationFn: () => {
			const body = calendarBody(v);
			return postId
				? api.patch<{ id: string }>(`/api/events/calendar/${postId}`, body)
				: api.post<{ id: string }>("/api/events/calendar", body);
		},
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Failed to save"),
		onSuccess: (res) => {
			clearDraft();
			toast.success(postId ? "Updated" : "Posted");
			router.push(`/calendar/${res.id}`);
			router.refresh();
		},
	});
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => save.mutate(),
				() => {
					const { patchId, ...errors } = calendarErrors(v);
					return { ...errors, patch: patchId };
				}
			)}
		>
			<div className="space-y-1.5">
				<Label htmlFor="title">Title</Label>
				<Input
					id="title"
					maxLength={150}
					onChange={(e) => {
						setV({ ...v, title: e.target.value });
						form.clear("title");
					}}
					placeholder="Versioning"
					required
					value={v.title}
					{...form.invalid("title")}
				/>
				{form.error("title")}
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="content">Content</Label>
				<MarkdownEditor
					describedBy={form.invalid("content")["aria-describedby"]}
					id="content"
					invalid={form.invalid("content")["aria-invalid"]}
					maxLength={CALENDAR_CONTENT_MAX}
					onChange={(content) => {
						setV((now) => ({ ...now, content }));
						form.clear("content");
					}}
					rows={12}
					value={v.content}
				/>
				{form.error("content")}
			</div>
			<div className="grid gap-4 md:grid-cols-2">
				<div className="space-y-1.5">
					<Label htmlFor="banner">Banner</Label>
					<PictureField
						id="banner"
						onChange={(banner) => {
							setV((now) => ({ ...now, banner }));
							form.clear("banner");
						}}
						value={v.banner}
						{...form.invalid("banner")}
					/>
					{form.error("banner")}
				</div>
				<div className="space-y-1.5">
					<Label htmlFor="patch">Patch ID</Label>
					<Input
						id="patch"
						onChange={(e) => {
							setV({ ...v, patchId: e.target.value });
							form.clear("patch");
						}}
						placeholder="Optional patch id"
						value={v.patchId}
						{...form.invalid("patch")}
					/>
					{form.error("patch")}
				</div>
			</div>
			<div className="flex flex-wrap gap-6">
				<div className="flex items-center gap-2">
					<Switch
						checked={v.visible}
						id="visible"
						onCheckedChange={(visible) => setV({ ...v, visible })}
					/>
					<Label htmlFor="visible">Public</Label>
				</div>
				<div className="flex items-center gap-2">
					<Switch
						checked={v.pinned}
						id="pinned"
						onCheckedChange={(pinned) => setV({ ...v, pinned })}
					/>
					<Label htmlFor="pinned">Pinned (home page news)</Label>
				</div>
			</div>
			<div className="flex justify-end">
				{/* Also once it is saved, until the post shows. */}
				<Button busy={save.isPending || save.isSuccess} type="submit">
					{postId ? "Update" : "Post"}
				</Button>
			</div>
		</form>
	);
}
