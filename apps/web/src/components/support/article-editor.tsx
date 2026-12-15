"use client";

import type { HelpCategory } from "@hype/contracts/support";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Field, FieldGroup, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import { AlertCircleIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { api } from "@/lib/api-client";
import { useSubmit } from "./use-submit";

export interface ArticleDraft {
	categoryId: string | null;
	content: string;
	featured: boolean;
	icon: string;
	title: string;
}

/** New / edit help article (legacy help_new.php, help_edit.php, help.php). */
export function ArticleEditor({
	categories,
	initial,
	number,
	isStaff,
}: {
	categories: HelpCategory[];
	initial?: ArticleDraft;
	number?: number;
	isStaff: boolean;
}) {
	const router = useRouter();
	const [draft, setDraft] = useState<ArticleDraft>(
		initial ?? {
			categoryId: categories[0]?.id ?? null,
			content: "",
			featured: false,
			icon: "",
			title: "",
		}
	);
	const set = <K extends keyof ArticleDraft>(k: K, v: ArticleDraft[K]) =>
		setDraft((d) => ({ ...d, [k]: v }));
	const save = useSubmit(
		() => {
			const body = {
				categoryId: draft.categoryId,
				content: draft.content,
				icon: draft.icon,
				title: draft.title,
				...(isStaff ? { featured: draft.featured } : {}),
			};
			return number
				? api.patch<{ number: number }>(
						`/api/support/help/articles/${number}`,
						body
					)
				: api.post<{ number: number; status: string }>(
						"/api/support/help/articles",
						body
					);
		},
		{
			onSuccess: (r) => {
				router.push(`/help/article/${r.number}` as Route);
				router.refresh();
			},
			success: number
				? "The article was successfully updated."
				: "Your article has been submitted.",
		}
	);
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate(undefined);
			}}
		>
			<FieldGroup>
				{isStaff || number ? null : (
					<Alert>
						<AlertCircleIcon />
						<AlertDescription>
							Articles submitted by players must go through a review process by
							the moderation team before they are visible to the public.
						</AlertDescription>
					</Alert>
				)}
				<div className="grid gap-4 sm:grid-cols-2">
					<Field>
						<FieldLabel htmlFor="a-category">Topic</FieldLabel>
						<NativeSelect
							id="a-category"
							onChange={(e) => set("categoryId", e.target.value || null)}
							value={draft.categoryId ?? ""}
						>
							{categories.map((c) => (
								<option key={c.id} value={c.id}>
									{c.name}
								</option>
							))}
							<option value="">General</option>
						</NativeSelect>
					</Field>
					<Field>
						<FieldLabel htmlFor="a-icon">Icon (optional)</FieldLabel>
						<Input
							id="a-icon"
							maxLength={64}
							onChange={(e) => set("icon", e.target.value)}
							placeholder="e.g. book-open"
							value={draft.icon}
						/>
					</Field>
				</div>
				<Field>
					<FieldLabel htmlFor="a-title">Title</FieldLabel>
					<Input
						id="a-title"
						maxLength={150}
						onChange={(e) => set("title", e.target.value)}
						required
						value={draft.title}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor="a-content">Content</FieldLabel>
					<MarkdownEditor
						id="a-content"
						maxLength={50_000}
						onChange={(v) => set("content", v)}
						rows={18}
						value={draft.content}
					/>
				</Field>
				{isStaff ? (
					<Field orientation="horizontal">
						<Checkbox
							checked={draft.featured}
							id="a-featured"
							onCheckedChange={(v) => set("featured", v === true)}
						/>
						<FieldLabel className="font-normal" htmlFor="a-featured">
							Feature in "Frequently Asked"
						</FieldLabel>
					</Field>
				) : null}
				<div className="flex justify-end gap-2">
					<Button onClick={() => router.back()} type="button" variant="ghost">
						Cancel
					</Button>
					<Button
						disabled={save.isPending || !draft.content.trim()}
						type="submit"
					>
						{number ? "Update" : "Submit"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}
