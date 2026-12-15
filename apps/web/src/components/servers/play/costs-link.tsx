"use client";

import dynamic from "next/dynamic";

import {
	preloadChunk,
	useLazyDialogState,
	useLazyDialogTrigger,
} from "@/components/core/lazy-dialog";

const loadCosts = () => import("../operating-costs");

/* The cost table opens in a dialog: a chunk of its own, loaded on first open. */
const OperatingCostsView = dynamic(
	() => loadCosts().then((m) => m.OperatingCostsView),
	{ ssr: false }
);

/** "What the servers cost" in the Play page links, and its dialog once opened. */
export function CostsLink({ className }: { className: string }) {
	const { isOpen, mounted, setOpen } = useLazyDialogState();
	const opener = useLazyDialogTrigger({
		children: "What the servers cost each month",
		isOpen,
		onOpen: () => setOpen(true),
		preload: preloadChunk(loadCosts),
		trigger: <button className={className} type="button" />,
	});
	return (
		<>
			{opener.node}
			{mounted ? (
				<OperatingCostsView
					finalFocus={opener.ref}
					onOpenChange={setOpen}
					open={isOpen}
				/>
			) : null}
		</>
	);
}
