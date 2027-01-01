"use client";

// One of the viewer's own loadouts: the dressed merc, its name (which can be
// changed in place), the button that wears it, who can see it, and what can be
// done with it: share its link, film it in Easy SFM, delete it.

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	CheckIcon,
	ClapperboardIcon,
	PencilIcon,
	Share2Icon,
	Trash2Icon,
	XIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { filmHref, MAX_LOADOUT_NAME } from "../loadout-link";
import { LoadoutFace } from "./loadout-face";
import { openHref, payloadLoadout } from "./loadout-payload";
import {
	type LoadoutSummary,
	useChangeLoadout,
	useDeleteLoadout,
} from "./loadout-queries";
import { SaveCount } from "./save-toggle";
import { giveLink } from "./share-link";
import { VisibilitySelect } from "./visibility-select";

/** Copies the link. A loadout only its maker can open asks first, because the
 * link would open for nobody else. */
function ShareButton({
	change,
	row: { name, slug, visibility },
}: {
	change: ReturnType<typeof useChangeLoadout>;
	row: LoadoutSummary;
}) {
	const give = () => giveLink({ path: openHref(slug), title: name });
	const label = `Share ${name}`;
	if (visibility === "private") {
		return (
			<ConfirmButton
				busy={change.isPending}
				confirmLabel="Share"
				description="Only you can open it now. Once shared, anyone with the link can."
				label={label}
				onConfirm={() =>
					change.mutate({ visibility: "unlisted" }, { onSuccess: give })
				}
				size="icon-sm"
				title={`Share ${name}?`}
			>
				<Share2Icon aria-hidden />
			</ConfirmButton>
		);
	}
	return (
		<Button
			aria-label={label}
			onClick={give}
			size="icon-sm"
			title="Share"
			variant="outline"
		>
			<Share2Icon aria-hidden />
		</Button>
	);
}

function RenameForm({
	name,
	onDone,
	onRename,
	start,
}: {
	name: string;
	/** Closes the form without a change. */
	onDone: () => void;
	onRename: (name: string) => void;
	/** What the field holds first: the name, or one that was not saved. */
	start: string;
}) {
	const [draft, setDraft] = useState(start);
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => {
		field.current?.select();
	}, []);
	return (
		<form
			className="flex min-w-0 items-center gap-1"
			onSubmit={(event) => {
				event.preventDefault();
				const next = draft.trim();
				if (next && next !== name) {
					onRename(next);
				} else {
					onDone();
				}
			}}
		>
			<Input
				aria-label="Loadout name"
				className="h-7 min-w-0 flex-1"
				maxLength={MAX_LOADOUT_NAME}
				onChange={(event) => setDraft(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Escape") {
						onDone();
					}
				}}
				ref={field}
				value={draft}
			/>
			<Button
				aria-label="Save the name"
				size="icon-sm"
				title="Save the name"
				type="submit"
			>
				<CheckIcon aria-hidden />
			</Button>
			<Button
				aria-label="Keep the old name"
				onClick={onDone}
				size="icon-sm"
				title="Keep the old name"
				type="button"
				variant="ghost"
			>
				<XIcon aria-hidden />
			</Button>
		</form>
	);
}

export function MyLoadoutCard({
	row,
	wear,
}: {
	row: LoadoutSummary;
	/** The button that puts it on. */
	wear: ReactNode;
}) {
	const change = useChangeLoadout(row.slug);
	const remove = useDeleteLoadout(row.slug);
	/** The text the rename form opens with; null while it is closed. */
	const [renaming, setRenaming] = useState<string | null>(null);
	const { name } = row;

	return (
		<article className="flex h-full min-w-0 flex-col gap-2 rounded-2xl bg-card p-2">
			<LoadoutFace
				name={name}
				payload={row.payload}
				showName={false}
				slug={row.slug}
			/>
			{renaming === null ? (
				<div className="flex min-w-0 items-center gap-1 pl-1">
					<b className="min-w-0 flex-1 truncate font-semibold text-[15px]">
						{name}
					</b>
					<Button
						aria-label={`Rename ${name}`}
						onClick={() => setRenaming(name)}
						size="icon-sm"
						title="Rename"
						variant="ghost"
					>
						<PencilIcon aria-hidden />
					</Button>
				</div>
			) : (
				<RenameForm
					name={name}
					onDone={() => setRenaming(null)}
					onRename={(next) => {
						// A refused name comes back in the form, to change it there.
						change.mutate({ name: next }, { onError: () => setRenaming(next) });
						setRenaming(null);
					}}
					start={renaming}
				/>
			)}
			{wear}
			<VisibilitySelect
				label={`Who can see ${name}`}
				onPick={(visibility) => change.mutate({ visibility })}
				value={row.visibility}
			/>
			<div className="mt-auto flex min-w-0 items-center gap-1">
				<ShareButton change={change} row={row} />
				<Button
					aria-label={`Film ${name} in Studio`}
					nativeButton={false}
					render={
						<Link
							href={filmHref(payloadLoadout(row.payload, name)) as Route}
							prefetch={false}
						/>
					}
					size="icon-sm"
					title="Film it"
					variant="outline"
				>
					<ClapperboardIcon aria-hidden />
				</Button>
				<SaveCount count={row.saveCount} />
				<ConfirmButton
					busy={remove.isPending}
					className="ml-auto"
					confirmLabel="Delete"
					description="Its link stops opening for everyone who has it."
					destructive
					label={`Delete ${name}`}
					onConfirm={() => remove.mutate()}
					size="icon-sm"
					title={`Delete ${name}?`}
					variant="ghost"
				>
					<Trash2Icon aria-hidden />
				</ConfirmButton>
			</div>
		</article>
	);
}
