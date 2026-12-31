"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { hexColor } from "@/components/forum/author-chip";
import type { Category } from "@/components/forum/types";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { cleanColor, colorError } from "./category-form";

const KEY = ["forum", "categories"] as const;

interface Draft {
	color: string;
	description: string;
	name: string;
	/** As typed: a number would put a 0 in an emptied field, and eat a minus. */
	priority: string;
}

const toDraft = (c?: Category): Draft => ({
	color: c?.color ?? "",
	description: c && c.description !== "No description." ? c.description : "",
	name: c?.name ?? "",
	priority: String(c?.priority ?? 0),
});

/**
 * From 640px on the tags are a table: every row and the names above it. The
 * name has room for "General Discussion" on a tablet too.
 */
const COLUMNS =
	"sm:grid-cols-[0.75rem_minmax(10rem,1fr)_2fr_5rem_4.5rem_5.5rem]";

const Dot = ({ className, color }: { className?: string; color: string }) => (
	<span
		aria-hidden="true"
		className={cn("size-3 rounded-full bg-muted-foreground", className)}
		style={{ backgroundColor: hexColor(color) }}
	/>
);

/** One field. A phone has no row of names above, so the name is on the field. */
const Cell = ({
	children,
	className,
	name,
}: {
	children: ReactNode;
	className?: string;
	name: ReactNode;
}) => (
	<div className={cn("min-w-0 space-y-1", className)}>
		<span
			aria-hidden="true"
			className="flex items-center gap-1.5 text-muted-foreground text-xs sm:hidden"
		>
			{name}
		</span>
		{children}
	</div>
);

function Row({
	deleting = false,
	initial,
	onSave,
	onDelete,
	saving,
}: {
	deleting?: boolean;
	initial?: Category;
	/** `onSaved` once it is stored: a refused tag keeps its text. */
	onSave: (draft: Draft, onSaved: () => void) => void;
	onDelete?: () => void;
	saving: boolean;
}) {
	const id = useId();
	const field = { color: `${id}-color`, priority: `${id}-priority` };
	const form = useFormErrors();
	const [draft, setDraft] = useState<Draft>(toDraft(initial));
	const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
		setDraft((d) => ({ ...d, [key]: value }));
	// Every row has the same fields: their names say which tag they are for.
	const tag = initial?.name ?? "the new tag";
	const onSaved = () => {
		if (!initial) {
			// What was typed during the save stays.
			setDraft((now) => (now === draft ? toDraft() : now));
		}
	};
	return (
		<form
			className={cn(
				"grid grid-cols-2 items-center gap-2 max-sm:rounded-xl max-sm:bg-tint max-sm:p-3 sm:px-3 sm:py-1",
				COLUMNS
			)}
			noValidate
			onSubmit={form.onSubmit(
				() => onSave(draft, onSaved),
				() => ({ [field.color]: colorError(draft.color) })
			)}
		>
			<Dot className="max-sm:hidden" color={draft.color} />
			<Cell className="max-sm:col-span-2" name="Name">
				<Input
					aria-label={`Name of ${tag}`}
					onChange={(e) => set("name", e.target.value)}
					placeholder={initial ? undefined : "New tag"}
					value={draft.name}
				/>
			</Cell>
			<Cell className="max-sm:col-span-2" name="Description">
				<Input
					aria-label={`Description of ${tag}`}
					onChange={(e) => set("description", e.target.value)}
					placeholder="None"
					value={draft.description}
				/>
			</Cell>
			<Cell
				name={
					<>
						Colour
						<Dot color={draft.color} />
					</>
				}
			>
				<Input
					aria-label={`Colour of ${tag} (hex, no #)`}
					id={field.color}
					onChange={(e) => {
						set("color", e.target.value.replace("#", ""));
						form.clear(field.color);
					}}
					placeholder="None"
					value={draft.color}
					{...form.invalid(field.color)}
				/>
			</Cell>
			<Cell name="Priority">
				<Input
					aria-label={`Priority of ${tag}`}
					id={field.priority}
					onChange={(e) => {
						set("priority", e.target.value);
						form.clear(field.priority);
					}}
					type="number"
					value={draft.priority}
					{...form.invalid(field.priority)}
				/>
			</Cell>
			{/* The columns are narrow: a line of its own, from the colour on. */}
			<div className="col-span-2 empty:hidden sm:order-last sm:col-span-3 sm:col-start-4">
				{form.error(field.color)}
				{form.error(field.priority)}
			</div>
			<div className="flex gap-1 max-sm:col-span-2">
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
		color: cleanColor(d.color),
		description: d.description,
		name: d.name,
		priority: Number(d.priority) || 0,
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
		<div className="max-sm:space-y-2 sm:rounded-xl sm:bg-tint sm:py-2">
			<div
				aria-hidden="true"
				className={cn(
					"hidden gap-2 px-3 pb-1 text-muted-foreground text-xs sm:grid",
					COLUMNS
				)}
			>
				<span className="col-start-2 px-2.5">Name</span>
				<span className="px-2.5">Description</span>
				<span className="px-2.5">Colour</span>
				<span className="px-2.5">Priority</span>
			</div>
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
			<Row
				onSave={(draft, onSaved) =>
					save.mutate({ draft }, { onSuccess: onSaved })
				}
				saving={save.isPending}
			/>
		</div>
	);
}
