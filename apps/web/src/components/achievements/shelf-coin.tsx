"use client";

import type { ReactNode } from "react";

import {
	openBadgeWindow,
	preloadBadgeWindow,
} from "@/components/badges/badge-window-store";

/** Loaded when a coin is pointed at: most visitors never open one. */
const loadSheet = () => import("./coin-sheet");

/** A coin of the header's badge row: a press opens the badge window on it. */
export function ShelfCoin({
	children,
	id,
	title,
	value,
	who,
}: {
	/** The coin, drawn on the server. */
	children: ReactNode;
	/** The achievement's id. */
	id: string;
	title: string;
	/** The player's number for it. */
	value: number;
	/** "You", or the player's name. */
	who: string;
}) {
	const prepare = () => {
		preloadBadgeWindow();
		loadSheet().catch(() => undefined);
	};
	return (
		<button
			aria-haspopup="dialog"
			className="ach-shelf-item"
			onClick={async () => {
				const { coinRequest } = await loadSheet();
				const request = coinRequest(id, value, who);
				if (request) {
					openBadgeWindow(request);
				}
			}}
			onFocus={prepare}
			onPointerEnter={prepare}
			title={title}
			type="button"
		>
			{children}
			<span className="sr-only">, show its four coins</span>
		</button>
	);
}
