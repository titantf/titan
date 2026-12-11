"use client";

import { CheckIcon, CloudOffIcon, LoaderIcon, LogInIcon } from "lucide-react";

import { steamSignInUrl } from "@/lib/steam-sign-in";
import type { SaveStatus } from "./use-climb-save";

const NOTE =
	"flex w-fit max-w-full items-start gap-2 rounded-xl bg-black/40 px-3 py-2 text-sm leading-snug";

/** What became of the climb on the server, under the Over panel's floor. */
export function SaveNote({
	floor,
	status,
}: {
	/** The floor the page counted. */
	floor: number;
	status: SaveStatus | null;
}) {
	if (!status) {
		return null;
	}
	if (status.kind === "signed-out") {
		return (
			<p className={NOTE}>
				<LogInIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
				<span>
					<a
						className="font-semibold underline underline-offset-2"
						href={steamSignInUrl("/arcade/climb")}
					>
						Sign in with Steam
					</a>{" "}
					to save your climbs and get on the leaderboard.
				</span>
			</p>
		);
	}
	if (status.kind === "saving") {
		return (
			<p className={NOTE} role="status">
				<LoaderIcon
					aria-hidden
					className="mt-0.5 size-4 shrink-0 motion-safe:animate-spin"
				/>
				Saving this run.
			</p>
		);
	}
	if (status.kind === "unsaved") {
		return (
			<p className={NOTE} role="status">
				<CloudOffIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
				<span>
					This run was not saved. {status.why} Your floor still counts as a best
					in this browser.
				</span>
			</p>
		);
	}
	const { result } = status;
	return (
		<p className={NOTE} role="status">
			<CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
			<span>
				Saved
				{result.floor === floor
					? "."
					: `: the server's replay counts floor ${result.floor}.`}
				{result.newBest ? " A new best on the leaderboard." : ""}
			</span>
		</p>
	);
}
