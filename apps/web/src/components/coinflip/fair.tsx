"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { SearchIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

/** "Verify Hash" form — navigates to `<basePath>?hash=…` (legacy POST verify_hash redirect). */
export function VerifyHashForm({
	basePath,
	defaultHash,
}: {
	basePath: string;
	defaultHash?: string;
}) {
	const router = useRouter();
	const [hash, setHash] = useState(defaultHash ?? "");
	// Back and Forward keep this form and only change the hash of the page.
	const [checked, setChecked] = useState(defaultHash);
	if (checked !== defaultHash) {
		setChecked(defaultHash);
		setHash(defaultHash ?? "");
	}
	return (
		<form
			className="flex gap-2"
			onSubmit={(e) => {
				e.preventDefault();
				const value = hash.trim();
				if (value) {
					router.push(`${basePath}?hash=${encodeURIComponent(value)}` as Route);
				}
			}}
		>
			<Input
				aria-label="Round hash"
				className="font-mono text-xs"
				onChange={(e) => setHash(e.target.value)}
				placeholder="365dc18dee8214ecfcac7be24c96c4a6783366d27a14cc34cb12f14b45387f3c"
				value={hash}
			/>
			<Button type="submit">
				<SearchIcon />
				Verify
			</Button>
		</form>
	);
}

export function FairRow({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="grid gap-1 py-2 sm:grid-cols-[10rem_1fr]">
			<dt className="text-muted-foreground text-sm">{label}</dt>
			<dd className="min-w-0 break-all text-sm">{children}</dd>
		</div>
	);
}

export function Glossary({ items }: { items: [string, string][] }) {
	return (
		<dl className="divide-y rounded-md border">
			{items.map(([term, text]) => (
				<div className="px-3 py-2" key={term}>
					<dt className="font-mono text-sm">{term}</dt>
					<dd className="text-muted-foreground text-sm">{text}</dd>
				</div>
			))}
		</dl>
	);
}
