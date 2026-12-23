"use client";

// The builder's "Fetch my loadout" button and what came of it: whose items
// these are, or what went wrong with a Retry. Signed out, the button leads to
// Steam sign-in and back to this loadout.

import type { TfClass } from "@hype/tf-stage";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { useMe } from "@/hooks/use-me";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { classTitle } from "../classes";
import { PROBLEMS, type Trouble } from "./equipped-loadout";
import type { SteamLoadout } from "./use-steam-loadout";

/** As wide as the phone, so nothing beside it squeezes it. */
const BUTTON = "w-full sm:w-auto";

export function FetchLoadout({
	backTo,
	cls,
	steam,
}: {
	/** This loadout's address, for the way back from Steam sign-in. */
	backTo: string;
	/** The class on screen. */
	cls: TfClass;
	steam: SteamLoadout;
}) {
	const { data: me } = useMe();
	if (!me) {
		return (
			<Button
				className={BUTTON}
				nativeButton={false}
				render={<a href={steamSignInUrl(backTo)} />}
				variant="secondary"
			>
				<SteamIcon className="size-4" />
				Sign in to fetch my loadout
			</Button>
		);
	}
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
			<Button
				className={BUTTON}
				disabled={steam.fetching}
				onClick={steam.fetch}
				variant="secondary"
			>
				{steam.fetching ? <Spinner /> : <SteamIcon className="size-4" />}
				Fetch my loadout
			</Button>
			<Outcome cls={cls} steam={steam} />
		</div>
	);
}

function Outcome({ cls, steam }: { cls: TfClass; steam: SteamLoadout }) {
	const { equipped, trouble } = steam;
	if (trouble) {
		const { link, text, title }: Trouble = PROBLEMS[trouble];
		return (
			<Notice link={link} role="alert" steam={steam} title={title}>
				{text}
			</Notice>
		);
	}
	if (!equipped) {
		return null;
	}
	if (equipped.stale) {
		return (
			<Notice steam={steam} title="Steam isn't answering">
				This is what you had equipped <RelativeTime date={equipped.fetchedAt} />
				.
			</Notice>
		);
	}
	return (
		<p
			className="min-w-0 flex-1 basis-60 text-pretty text-muted-foreground text-sm"
			role="status"
		>
			{equipped.classes[cls].length > 0
				? "Pick another class to see what you have equipped on it."
				: `You have nothing equipped on ${classTitle(cls)}, so it wears stock.`}
		</p>
	);
}

function Notice({
	children,
	link,
	role,
	steam,
	title,
}: {
	children: ReactNode;
	link?: Trouble["link"];
	role?: "alert";
	steam: SteamLoadout;
	title: string;
}) {
	return (
		<Alert className="basis-full" role={role}>
			<AlertTitle>{title}</AlertTitle>
			<AlertDescription>{children}</AlertDescription>
			<div className="mt-2 flex flex-wrap gap-2">
				<Button disabled={steam.fetching} onClick={steam.fetch}>
					{steam.fetching ? <Spinner /> : null}
					Retry
				</Button>
				{link ? <FixLink {...link} /> : null}
			</div>
		</Alert>
	);
}

/** Steam's own pages open beside the builder; ours in its place. */
function FixLink({ href, label }: NonNullable<Trouble["link"]>) {
	const away = href.startsWith("https://");
	return (
		<Button
			nativeButton={false}
			render={
				away ? (
					<a href={href} rel="noopener noreferrer" target="_blank">
						{label}
					</a>
				) : (
					<Link href={href as Route} prefetch={false}>
						{label}
					</Link>
				)
			}
			variant="secondary"
		/>
	);
}
