"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import { useEffect, useState } from "react";

import { useDebouncedValue } from "@/hooks/use-debounced-value";

export { LoadError } from "@/components/admin/kit/load-error";

/** Placeholder blocks while a list loads; `layout` lays them out (rows by default). */
export function SkeletonRows({
	count,
	className,
	layout = "space-y-2",
}: {
	count: number;
	className: string;
	layout?: string;
}) {
	const keys = Array.from({ length: count }, (_, n) => `row-${n}`);
	return (
		<div aria-busy="true" className={layout}>
			<span className="sr-only">Loading</span>
			{keys.map((key) => (
				<Skeleton className={className} key={key} />
			))}
		</div>
	);
}

/**
 * A search box whose text lives in the address bar: typing is instant, the
 * address is updated 300 ms after the last key. Returns the text and its setter.
 */
export function useUrlSearch(
	committed: string,
	commit: (value: string) => void
): [string, (value: string) => void] {
	const [text, setText] = useState(committed);
	const settled = useDebouncedValue(text, 300);
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a settled keystroke writes the address; `commit` and `committed` change with every navigation and must not re-run this.
	useEffect(() => {
		if (settled.trim() !== committed) {
			commit(settled.trim());
		}
	}, [settled]);
	return [text, setText];
}

/**
 * The record a dialog is about. The dialog stays mounted while it closes (so
 * focus returns to the button that opened it); `id` changes on every `show`,
 * use it as the dialog's `key` so its form starts fresh.
 */
export function useDialogTarget<T>() {
	const [state, setState] = useState<{
		id: number;
		open: boolean;
		target: T;
	} | null>(null);
	return {
		close: () => setState((s) => (s ? { ...s, open: false } : s)),
		id: state?.id ?? 0,
		open: state?.open ?? false,
		setOpen: (open: boolean) => setState((s) => (s ? { ...s, open } : s)),
		show: (target: T) =>
			setState((s) => ({ id: (s?.id ?? 0) + 1, open: true, target })),
		target: state?.target ?? null,
	};
}
