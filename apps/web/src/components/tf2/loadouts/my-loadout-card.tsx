"use client";

// One of the viewer's own loadouts: the dressed merc, its name (which can be
// changed in place), who can see it, and what can be done with it: copy its
// link, film it in Easy SFM, delete it.

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	CheckIcon,
	ClapperboardIcon,
	LinkIcon,
	PencilIcon,
	Trash2Icon,
	XIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { toast } from "@/lib/toast";

import { filmHref, MAX_LOADOUT_NAME } from "../loadout-link";
import { LoadoutFace } from "./loadout-face";
import { openHref, payloadLoadout } from "./loadout-payload";
import type { LoadoutSummary } from "./loadout-queries";
import { useChangeLoadout, useDeleteLoadout } from "./loadout-queries";
import { SaveCount } from "./save-toggle";
import { VisibilitySelect } from "./visibility-select";

async function copyLink(row: LoadoutSummary) {
	try {
		await navigator.clipboard.writeText(
			`${window.location.origin}${openHref(row.slug)}`
		);
		toast.success(
			row.visibility === "private"
				? "Link copied. It is set to only you, so nobody else can open it."
				: "Link copied."
		);
	} catch {
		toast.error("Your browser didn't let the page copy.");
	}
}

function RenameForm({
	name,
	onDone,
	onRename,
	pending,
}: {
	name: string;
	/** Closes the form without a change. */
	onDone: () => void;
	onRename: (name: string) => void;
	pending: boolean;
}) {
	const [draft, setDraft] = useState(name);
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
				disabled={pending}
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

export function MyLoadoutCard({ row }: { row: LoadoutSummary }) {
	const change = useChangeLoadout(row.slug);
	const remove = useDeleteLoadout(row.slug);
	const [renaming, setRenaming] = useState(false);
	const { name } = row;

	return (
		<article className="bg-card flex h-full min-w-0 flex-col gap-2 rounded-2xl p-2">
			<LoadoutFace
				name={name}
				payload={row.payload}
				showName={false}
				slug={row.slug}
			/>
			{renaming ? (
				<RenameForm
					name={name}
					onDone={() => setRenaming(false)}
					onRename={(next) =>
						change.mutate(
							{ name: next },
							{ onSuccess: () => setRenaming(false) }
						)
					}
					pending={change.isPending}
				/>
			) : (
				<div className="flex min-w-0 items-center gap-1 pl-1">
					<b className="min-w-0 flex-1 truncate text-[15px] font-semibold">
						{name}
					</b>
					<Button
						aria-label={`Rename ${name}`}
						onClick={() => setRenaming(true)}
						size="icon-sm"
						title="Rename"
						variant="ghost"
					>
						<PencilIcon aria-hidden />
					</Button>
				</div>
			)}
			<VisibilitySelect
				disabled={change.isPending}
				label={`Who can see ${name}`}
				onPick={(visibility) => change.mutate({ visibility })}
				value={row.visibility}
			/>
			<div className="mt-auto flex min-w-0 items-center gap-1">
				<Button
					aria-label={`Copy the link of ${name}`}
					onClick={() => copyLink(row)}
					size="icon-sm"
					title="Copy link"
					variant="outline"
				>
					<LinkIcon aria-hidden />
				</Button>
				<Button
					aria-label={`Film ${name} in Easy SFM`}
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
					className="ml-auto"
					confirmLabel="Delete"
					description="Its link stops opening for everyone who has it."
					destructive
					disabled={remove.isPending}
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
