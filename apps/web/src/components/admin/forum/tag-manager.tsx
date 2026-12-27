"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { hexColor } from "@/components/forum/author-chip";
import type { Category } from "@/components/forum/types";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

const KEY = ["forum", "categories"] as const;

interface Draft {
	color: string;
	description: string;
	name: string;
	priority: number;
}

const toDraft = (c?: Category): Draft => ({
	color: c?.color ?? "",
	description: c && c.description !== "No description." ? c.description : "",
	name: c?.name ?? "",
	priority: c?.priority ?? 0,
});

function Row({
	deleting = false,
	initial,
	onSave,
	onDelete,
	saving,
}: {
	deleting?: boolean;
	initial?: Category;
	onSave: (draft: Draft) => void;
	onDelete?: () => void;
	saving: boolean;
}) {
	const [draft, setDraft] = useState<Draft>(toDraft(initial));
	const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
		setDraft((d) => ({ ...d, [key]: value }));
	// Every row has the same fields: their names say which tag they are for.
	const tag = initial?.name ?? "the new tag";
	return (
		<form
			className="grid items-center gap-2 border-b px-3 py-2 last:border-b-0 sm:grid-cols-[16px_1fr_2fr_96px_72px_auto]"
			onSubmit={(e) => {
				e.preventDefault();
				onSave(draft);
				if (!initial) {
					setDraft(toDraft());
				}
			}}
		>
			<span
				aria-hidden
				className="size-3 rounded-full bg-muted-foreground"
				style={{ backgroundColor: hexColor(draft.color) }}
			/>
			<Input
				aria-label={`Name of ${tag}`}
				onChange={(e) => set("name", e.target.value)}
				placeholder="Name"
				value={draft.name}
			/>
			<Input
				aria-label={`Description of ${tag}`}
				onChange={(e) => set("description", e.target.value)}
				placeholder="Description"
				value={draft.description}
			/>
			<Input
				aria-label={`Colour of ${tag} (hex, no #)`}
				className="font-mono"
				onChange={(e) => set("color", e.target.value.replace("#", ""))}
				placeholder="hex"
				value={draft.color}
			/>
			<Input
				aria-label={`Priority of ${tag}`}
				onChange={(e) => set("priority", Number(e.target.value) || 0)}
				type="number"
				value={draft.priority}
			/>
			<div className="flex gap-1">
				<Button
					aria-label={`${initial ? "Save" : "Add"} ${tag}`}
					busy={saving}
					disabled={!draft.name.trim()}
					size="sm"
					type="submit"
				>
					{initial ? "Save" : "Add"}
				</Button>
				{onDelete ? (
					<ConfirmDialog
						confirmLabel="Delete"
						description="Threads keep existing but lose this tag."
						destructive
						onConfirm={onDelete}
						title={`Delete the tag ${tag}?`}
						trigger={
							<Button
								aria-label={`Delete the tag ${tag}`}
								busy={deleting}
								size="icon-sm"
								type="button"
								variant="ghost"
							/>
						}
					>
						<Trash2Icon />
					</ConfirmDialog>
				) : null}
			</div>
		</form>
	);
}

/** Admin-only management of forum tags (forum_category). */
export function TagManager({ initial }: { initial: Category[] }) {
	const queryClient = useQueryClient();
	const { data } = useQuery({
		initialData: { items: initial },
		queryFn: () => api.get<{ items: Category[] }>("/api/forum/categories"),
		queryKey: KEY,
	});
	const done = (message: string) => {
		toast.success(message);
		queryClient.invalidateQueries({ queryKey: KEY });
	};
	const payload = (d: Draft) => ({
		...(d.color ? { color: d.color } : {}),
		description: d.description,
		name: d.name,
		priority: d.priority,
	});
	const save = useMutation({
		mutationFn: ({ id, draft }: { id?: string; draft: Draft }) =>
			id
				? api.patch(`/api/forum/categories/${id}`, payload(draft))
				: api.post("/api/forum/categories", payload(draft)),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: () => done("Tag saved."),
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete(`/api/forum/categories/${id}`),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (_answer, id) => {
			changeLists<Category>(
				queryClient,
				KEY,
				(row) => row.id === id,
				() => null
			);
			done("Tag deleted.");
		},
	});
	return (
		<div className="overflow-hidden rounded-xl bg-tint">
			{data.items.map((c) => (
				<Row
					deleting={remove.isPending && remove.variables === c.id}
					initial={c}
					key={c.id}
					onDelete={() => remove.mutate(c.id)}
					onSave={(draft) => save.mutate({ draft, id: c.id })}
					saving={save.isPending}
				/>
			))}
			<Row onSave={(draft) => save.mutate({ draft })} saving={save.isPending} />
		</div>
	);
}
