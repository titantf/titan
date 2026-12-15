"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

export interface CalendarFormValues {
	banner: string;
	content: string;
	patchId: string | null;
	pinned: boolean;
	title: string;
	visible: boolean;
}

/** Townhall calendar post editor (admin). */
export function CalendarForm({
	postId,
	initial,
}: {
	postId?: string;
	initial?: CalendarFormValues;
}) {
	const router = useRouter();
	const [v, setV] = useState<CalendarFormValues>(
		initial ?? {
			banner: "",
			content: "",
			patchId: null,
			pinned: false,
			title: "",
			visible: true,
		}
	);
	const save = useMutation({
		mutationFn: () =>
			postId
				? api.patch<{ id: string }>(`/api/events/calendar/${postId}`, v)
				: api.post<{ id: string }>("/api/events/calendar", v),
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Failed to save"),
		onSuccess: (res) => {
			toast.success(postId ? "Updated" : "Posted");
			router.push(`/calendar/${res.id}`);
			router.refresh();
		},
	});
	return (
		<form
			className="space-y-4"
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<div className="space-y-1.5">
				<Label htmlFor="title">Title</Label>
				<Input
					id="title"
					maxLength={150}
					onChange={(e) => setV({ ...v, title: e.target.value })}
					placeholder="Versioning"
					required
					value={v.title}
				/>
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="content">Content</Label>
				<MarkdownEditor
					id="content"
					maxLength={50_000}
					onChange={(content) => setV({ ...v, content })}
					rows={12}
					value={v.content}
				/>
			</div>
			<div className="grid gap-4 md:grid-cols-2">
				<div className="space-y-1.5">
					<Label htmlFor="banner">Banner URL</Label>
					<Input
						id="banner"
						onChange={(e) => setV({ ...v, banner: e.target.value })}
						placeholder="https://"
						type="url"
						value={v.banner}
					/>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor="patch">Patch ID</Label>
					<Input
						id="patch"
						onChange={(e) =>
							setV({ ...v, patchId: e.target.value.trim() || null })
						}
						placeholder="Optional patch id"
						value={v.patchId ?? ""}
					/>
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
				<Button disabled={save.isPending} type="submit">
					{postId ? "Update" : "Post"}
				</Button>
			</div>
		</form>
	);
}
