"use client";

// What the merc wears, and where else a loadout can come from: the ones this
// browser has shared, filmed or opened, the ones kept on the player's account
// (Saved), a link someone pasted, or the class's stock kit. Picking one
// dresses the merc and moves the cast to its class. A browser with no recent
// loadouts opens on Saved when signed in and on the link field when not, never
// on an empty list.

import type { TfClass } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { PencilIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { FormEvent } from "react";
import { useState } from "react";

import { useMe } from "@/hooks/use-me";

import { Choice } from "../choice";
import type { LoadoutLink } from "../loadout-link";
import { readPastedLoadout } from "../loadout-link";
import {
	forgetLoadout,
	sameLoadout,
	useRecentLoadouts,
} from "../recent-loadouts";
import { LoadoutChoice, loadoutTitle } from "./sfm-loadout-choice";
import { SfmSaved } from "./sfm-saved";

type Source = "recent" | "saved" | "link";

const SOURCES: readonly { id: Source; name: string }[] = [
	{ id: "recent", name: "Recent" },
	{ id: "saved", name: "Saved" },
	{ id: "link", name: "Paste a link" },
];

function Recent({
	onWear,
	recent,
	worn,
}: {
	onWear: (link: LoadoutLink) => void;
	recent: readonly LoadoutLink[];
	worn: LoadoutLink | null;
}) {
	return (
		<ul className="grid max-h-64 gap-1.5 overflow-y-auto pr-1">
			{recent.map((link) => (
				<li className="relative" key={JSON.stringify(link)}>
					<LoadoutChoice
						link={link}
						on={sameLoadout(worn, link)}
						onWear={onWear}
						roomRight
					/>
					<button
						aria-label={`Forget ${loadoutTitle(link, link.cls)}`}
						className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
						onClick={() => forgetLoadout(link)}
						type="button"
					>
						<XIcon aria-hidden className="size-4" />
					</button>
				</li>
			))}
		</ul>
	);
}

function Paste({ onWear }: { onWear: (link: LoadoutLink) => void }) {
	const [text, setText] = useState("");
	const [wrong, setWrong] = useState(false);

	function submit(event: FormEvent) {
		event.preventDefault();
		const link = readPastedLoadout(text);
		setWrong(link === null);
		if (link) {
			onWear(link);
			setText("");
		}
	}

	return (
		<form className="space-y-1.5" onSubmit={submit}>
			<div className="flex gap-1.5">
				<Input
					aria-invalid={wrong}
					aria-label="Loadout link"
					className="min-w-0 flex-1"
					onChange={(event) => {
						setText(event.target.value);
						setWrong(false);
					}}
					placeholder="titan.tf/loadout?tab=tf2&c=soldier..."
					value={text}
				/>
				<Button disabled={!text.trim()} type="submit">
					Wear it
				</Button>
			</div>
			{wrong ? (
				<p className="text-destructive text-sm" role="alert">
					That link has no TF2 loadout in it.
				</p>
			) : null}
		</form>
	);
}

export function SfmWardrobe({
	builder,
	cls,
	onWear,
	worn,
}: {
	/** The TF2 builder, opened on what the merc wears. */
	builder: Route;
	cls: TfClass;
	/** Dresses the merc in a loadout, or in its class's stock kit. */
	onWear: (link: LoadoutLink | null) => void;
	/** The loadout on the merc, or null for the stock kit. */
	worn: LoadoutLink | null;
}) {
	const recent = useRecentLoadouts();
	const signedIn = Boolean(useMe().data);
	const [picked, setPicked] = useState<Source>("recent");
	// Recent with nothing in it is not offered.
	const empty: Source = signedIn ? "saved" : "link";
	const source: Source =
		picked === "recent" && recent.length === 0 ? empty : picked;
	const sources =
		recent.length === 0
			? SOURCES.filter((entry) => entry.id !== "recent")
			: SOURCES;
	return (
		<div className="space-y-2.5 rounded-xl bg-card/60 p-2.5">
			<div className="flex items-center gap-2">
				<span className="min-w-0 flex-1">
					<span className="block text-muted-foreground text-xs">Wearing</span>
					<span className="block truncate font-display font-extrabold text-base uppercase leading-tight">
						{loadoutTitle(worn, cls)}
					</span>
				</span>
				{worn?.kit || worn?.name ? (
					<Button onClick={() => onWear(null)} size="sm" variant="ghost">
						Stock
					</Button>
				) : null}
				<Button
					nativeButton={false}
					render={<Link href={builder} prefetch={false} />}
					size="sm"
					variant="secondary"
				>
					<PencilIcon aria-hidden />
					Edit
				</Button>
			</div>
			<fieldset aria-label="Loadouts from" className="flex flex-wrap gap-1.5">
				{sources.map((entry) => (
					<Choice
						className="h-8 rounded-full px-3 font-medium text-sm"
						key={entry.id}
						on={entry.id === source}
						onClick={() => setPicked(entry.id)}
					>
						{entry.name}
					</Choice>
				))}
			</fieldset>
			{source === "recent" ? (
				<Recent onWear={onWear} recent={recent} worn={worn} />
			) : null}
			{source === "saved" ? <SfmSaved onWear={onWear} worn={worn} /> : null}
			{source === "link" ? (
				<Paste
					onWear={(link) => {
						onWear(link);
						setPicked("recent");
					}}
				/>
			) : null}
		</div>
	);
}
