"use client";

import dynamic from "next/dynamic";

import { LoadingPart, SKULLET_BLOCK } from "./skullet";

const ROWS = ["a", "b", "c", "d", "e"];

/**
 * The notifications popover's frame while its chunk downloads (title, view
 * switch, rows, footer link), drawn by Skullet at the panel's real sizes.
 */
function OpeningPanel() {
	return (
		<LoadingPart label="Loading notifications" loading>
			<div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-2">
				<p className="font-bold font-display text-base">Notifications</p>
				<div className="h-6 w-24 rounded-md" {...SKULLET_BLOCK} />
			</div>
			<div className="mx-3.5 mb-2 h-8 rounded-full" {...SKULLET_BLOCK} />
			<div className="divide-y border-t">
				{ROWS.map((key) => (
					<div className="flex gap-3 px-3.5 py-3" key={key}>
						<div
							className="mt-0.5 size-9 shrink-0 rounded-lg"
							{...SKULLET_BLOCK}
						/>
						<div className="min-w-0 flex-1 text-sm">
							<p className="truncate font-semibold">A notification title</p>
							<p className="mt-0.5 text-xs leading-snug">
								The message of a notification, about this long.
							</p>
						</div>
					</div>
				))}
			</div>
			<p className="border-t px-3 py-2.5 text-center font-medium text-sm">
				View all notifications
			</p>
		</LoadingPart>
	);
}

/**
 * The notifications list of the rail row and the phone bell. It loads on
 * first open, so the shell does not carry it.
 */
export const NotificationsPanel = dynamic(
	() => import("./notifications-panel").then((m) => m.NotificationsPanel),
	{ loading: OpeningPanel }
);
