"use client";

import { MapPinIcon, XIcon } from "lucide-react";

import { RollingNumber } from "@/components/core/micro/rolling-number";
import { formatNumber } from "@/lib/format";

/**
 * The top left of the stage: how many people play right now and on how many
 * servers (the numbers roll when they change), your connection in a
 * sentence, and the place the lobby is narrowed to, removable.
 */
export function StageNumbers({
	players,
	servers,
	connection,
	place,
	onClearPlace,
}: {
	players: number;
	servers: number;
	/** `connectionSentence()`, null until a ping is timed. */
	connection: string | null;
	/** The picked place's name, null for every place. */
	place: string | null;
	onClearPlace: () => void;
}) {
	return (
		<div className="lobby-numbers">
			<p className="font-display text-3xl leading-none font-extrabold uppercase md:text-4xl">
				<RollingNumber format={formatNumber} value={players} />{" "}
				{players === 1 ? "player" : "players"}
				<span className="opacity-75"> on </span>
				<RollingNumber format={formatNumber} value={servers} />{" "}
				{servers === 1 ? "server" : "servers"}
			</p>
			{connection ? (
				<p className="mt-1.5 text-sm opacity-90">{connection}</p>
			) : null}
			{place ? (
				<button
					className="lobby-chip mt-2"
					onClick={onClearPlace}
					type="button"
				>
					<MapPinIcon aria-hidden="true" className="size-3.5" />
					{place}
					<XIcon aria-hidden="true" className="size-3.5" />
					<span className="sr-only">: show every place</span>
				</button>
			) : null}
		</div>
	);
}
