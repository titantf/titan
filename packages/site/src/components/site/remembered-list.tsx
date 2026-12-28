"use client";

import { ListReset } from "@hype/ui/components/list-reset";
import { LIST_MEMORY_ATTRIBUTE } from "@hype/ui/lib/list-memory";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useMemo } from "react";

import { addressList, useAddressMemory } from "./address-memory";

const Memory = createContext<{ changed: boolean; reset: () => void } | null>(
	null
);

/** True inside a RememberedList: its Reset does the work of a clear button. */
export const useIsRemembered = () => useContext(Memory) !== null;

/**
 * Around a list whose sort and filters live in the address: they are as the
 * viewer left them when the page opens without any (#1623). A shared link
 * wins for that visit. Works for lists the server renders; the list stays
 * unseen for the moment the saved view takes to load.
 *
 * `ListToolbar` shows the Reset button by itself; a toolbar of its own puts
 * `RememberedReset` next to its filters.
 */
export function RememberedList({
	name,
	choices,
	linkedBy = "q",
	notKept = "",
	at,
	go,
	className = "contents",
	children,
}: {
	/** Unique on the site, a-z and dashes: the name it is saved under. */
	name: string;
	/** The params to remember, with spaces between: "sort status". */
	choices: string;
	/** Params that are not kept but make an address a link to one view. */
	linkedBy?: string;
	/** Those of `choices` that Reset clears too but no visit starts with. */
	notKept?: string;
	/** The list's path, when the page shows other sections under other paths. */
	at?: string;
	/** For a list that keeps its view itself: shows the view of an address. */
	go?: (href: string) => void;
	/** Needed where the parent puts space between its children. */
	className?: string;
	children: ReactNode;
}) {
	const router = useRouter();
	const list = useMemo(
		() =>
			addressList(
				name,
				Object.fromEntries(choices.split(" ").map((key) => [key, ""])),
				linkedBy.split(" "),
				notKept.split(" ")
			),
		[name, choices, linkedBy, notKept]
	);
	const { changed, reset, state } = useAddressMemory(
		list,
		go ?? ((href) => router.replace(href as Route, { scroll: false })),
		at
	);
	return (
		<Memory.Provider value={{ changed, reset }}>
			<div
				className={className}
				style={state === "restoring" ? { visibility: "hidden" } : undefined}
				{...(state === "arriving" ? { [LIST_MEMORY_ATTRIBUTE]: name } : null)}
			>
				{children}
			</div>
		</Memory.Provider>
	);
}

/** Back to the default sort and filters; nothing while they are the default. */
export function RememberedReset({ className }: { className?: string }) {
	const memory = useContext(Memory);
	return memory ? (
		<ListReset
			changed={memory.changed}
			className={className}
			onReset={memory.reset}
		/>
	) : null;
}
