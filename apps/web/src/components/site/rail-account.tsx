"use client";

import type { CSSProperties } from "react";

import type { Me } from "@/lib/types";

import { Balances } from "./balances";
import { RailPlay } from "./rail-play";
import { UserMenu } from "./user-menu";

/** These labels fade in with the last rows of the menu. */
const LATE = { "--i": 6 } as CSSProperties;

/**
 * Bottom of the desktop rail for a signed-in viewer: wallet, Play, account.
 * The closed rail shows the Play button and the avatar; the wallet sits above
 * them and only shows in the open rail, so neither button moves.
 * The phone drawer shows the same block with its labels always on.
 * Loaded with next/dynamic from the rail (see app-sidebar.tsx).
 */
export function RailAccount({
	me,
	onNavigate,
}: {
	me: Me;
	/** The phone drawer closes itself when Play is tapped. */
	onNavigate?: () => void;
}) {
	return (
		<div className="flex flex-col gap-2">
			<div className="rail-label w-64" data-quiet-balances="" style={LATE}>
				<Balances
					balances={me.balances}
					className="flex w-full [&>button:not(:first-child)]:shrink-0 [&>button]:flex-auto [&>button]:gap-1 [&>button]:px-2"
				/>
			</div>
			<RailPlay onNavigate={onNavigate} />
			<UserMenu me={me} variant="row" />
		</div>
	);
}
