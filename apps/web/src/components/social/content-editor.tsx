"use client";

import { Button } from "@hype/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import { useMutation } from "@tanstack/react-query";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { blogHref, patchHref } from "./content-cards";
import { errorToast } from "./feedback";
import { MarkdownEditor, MarkdownPreview } from "./markdown-editor";

const CONTENT_MAX = 100_000;

interface CommonValues {
	banner: string;
	content: string;
	pinned: boolean;
	title: string;
	visible: boolean;
}

export interface BlogEditorValues extends CommonValues {
	patchNumber: string;
}

export interface PatchEditorValues extends CommonValues {
	blogId: string;
	number: string;
}

function Toggles({
	values,
	onChange,
}: {
	values: CommonValues;
	onChange: (patch: Partial<CommonValues>) => void;
}) {
	return (
		<div className="grid gap-3 sm:grid-cols-2">
			<Field orientation="horizontal">
				<Switch
					checked={values.visible}
					id="visible"
					onCheckedChange={(v) => onChange({ visible: Boolean(v) })}
				/>
				<FieldLabel htmlFor="visible">
					{values.visible ? "Public" : "Private (draft)"}
				</FieldLabel>
			</Field>
			<Field orientation="horizontal">
				<Switch
					checked={values.pinned}
					id="pinned"
					onCheckedChange={(v) => onChange({ pinned: Boolean(v) })}
				/>
				<FieldLabel htmlFor="pinned">
					{values.pinned ? "Pinned to home news" : "Not pinned"}
				</FieldLabel>
			</Field>
		</div>
	);
}

function Layout({ form, content }: { form: ReactNode; content: string }) {
	return (
		<div className="grid gap-6 lg:grid-cols-2">
			<div>{form}</div>
			<div className="hidden rounded-lg border p-4 lg:block">
				<p className="text-muted-foreground mb-2 text-xs font-medium uppercase">
					Preview
				</p>
				<MarkdownPreview content={content} />
			</div>
		</div>
	);
}

/** Blog create / edit form (legacy blog.php editor). */
export function BlogEditor({
	id,
	initial,
}: {
	id?: string;
	initial?: BlogEditorValues;
}) {
	const router = useRouter();
	const [values, setValues] = useState<BlogEditorValues>(
		initial ?? {
			banner: "",
			content: "",
			patchNumber: "",
			pinned: false,
			title: "",
			visible: false,
		}
	);
	const set = (patch: Partial<BlogEditorValues>) =>
		setValues((v) => ({ ...v, ...patch }));
	const save = useMutation({
		mutationFn: () =>
			id
				? api.patch<{ id: string }>(`/api/social/blog/${id}`, values)
				: api.post<{ id: string }>("/api/social/blog", values),
		onError: (error) => errorToast(error),
		onSuccess: ({ id: savedId }) => {
			toast.success(id ? "Blog post updated" : "Blog post created");
			router.push(blogHref(savedId));
			router.refresh();
		},
	});
	return (
		<Layout
			content={values.content}
			form={
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="title">Title</FieldLabel>
						<Input
							id="title"
							maxLength={200}
							onChange={(e) => set({ title: e.target.value })}
							value={values.title}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="content">Content</FieldLabel>
						<MarkdownEditor
							id="content"
							maxLength={CONTENT_MAX}
							onChange={(content) => set({ content })}
							rows={14}
							value={values.content}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="banner">Banner URL</FieldLabel>
						<Input
							id="banner"
							onChange={(e) => set({ banner: e.target.value })}
							placeholder="https://…"
							type="url"
							value={values.banner}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="patch">Linked patch number</FieldLabel>
						<Input
							id="patch"
							onChange={(e) => set({ patchNumber: e.target.value })}
							placeholder="e.g. 2.5 (optional)"
							value={values.patchNumber}
						/>
					</Field>
					<Toggles onChange={set} values={values} />
					<FieldDescription>
						Publishing (Private → Public) resets the date and announces the post
						in the activity feed.
					</FieldDescription>
					<div className="flex justify-end gap-2">
						<Button onClick={() => router.back()} type="button" variant="ghost">
							Cancel
						</Button>
						<Button
							disabled={
								!(values.title.trim() && values.content.trim()) ||
								save.isPending
							}
							onClick={() => save.mutate()}
						>
							{id ? "Update" : "Post"}
						</Button>
					</div>
				</FieldGroup>
			}
		/>
	);
}

/** Patch note create / edit form (legacy patch.php editor). */
export function PatchEditor({
	number,
	initial,
}: {
	number?: string;
	initial?: PatchEditorValues;
}) {
	const router = useRouter();
	const [values, setValues] = useState<PatchEditorValues>(
		initial ?? {
			banner: "",
			blogId: "",
			content: "",
			number: "",
			pinned: false,
			title: "",
			visible: false,
		}
	);
	const set = (patch: Partial<PatchEditorValues>) =>
		setValues((v) => ({ ...v, ...patch }));
	const save = useMutation({
		mutationFn: () =>
			number
				? api.patch<{ number: string }>(
						`/api/social/patches/${encodeURIComponent(number)}`,
						values
					)
				: api.post<{ number: string }>("/api/social/patches", values),
		onError: (error) => errorToast(error),
		onSuccess: ({ number: saved }) => {
			toast.success(number ? "Patch updated" : "Patch created");
			router.push(patchHref(saved));
			router.refresh();
		},
	});
	return (
		<Layout
			content={values.content}
			form={
				<FieldGroup>
					<div className="grid gap-3 sm:grid-cols-[120px_1fr]">
						<Field>
							<FieldLabel htmlFor="number">Number</FieldLabel>
							<Input
								id="number"
								maxLength={32}
								onChange={(e) => set({ number: e.target.value })}
								placeholder="2.5"
								value={values.number}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="title">Title (optional)</FieldLabel>
							<Input
								id="title"
								maxLength={200}
								onChange={(e) => set({ title: e.target.value })}
								value={values.title}
							/>
						</Field>
					</div>
					<Field>
						<FieldLabel htmlFor="content">Content</FieldLabel>
						<MarkdownEditor
							id="content"
							maxLength={CONTENT_MAX}
							onChange={(content) => set({ content })}
							rows={14}
							value={values.content}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="banner">Banner URL</FieldLabel>
						<Input
							id="banner"
							onChange={(e) => set({ banner: e.target.value })}
							placeholder="https://…"
							type="url"
							value={values.banner}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="blog">Linked blog post ID</FieldLabel>
						<Input
							id="blog"
							onChange={(e) => set({ blogId: e.target.value })}
							placeholder="optional"
							value={values.blogId}
						/>
					</Field>
					<Toggles onChange={set} values={values} />
					<FieldDescription>
						Publishing (Private → Public) resets the date and announces the
						patch in the activity feed.
					</FieldDescription>
					<div className="flex justify-end gap-2">
						<Button onClick={() => router.back()} type="button" variant="ghost">
							Cancel
						</Button>
						<Button
							disabled={
								!(values.number.trim() && values.content.trim()) ||
								save.isPending
							}
							onClick={() => save.mutate()}
						>
							{number ? "Update" : "Post"}
						</Button>
					</div>
				</FieldGroup>
			}
		/>
	);
}
