"use client";

import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, CopyIcon, DownloadIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import type { Asset, ColourKey } from "./data";
import { COLOURS, rgb } from "./data";

/* -------------------------------------------------------------------------- */

export function SectionTitle({
	id,
	kicker,
	title,
	children,
}: {
	id: string;
	kicker: string;
	title: string;
	children?: ReactNode;
}) {
	return (
		<div className="mb-6 max-w-2xl space-y-2" id={id}>
			<p className="text-brand-text text-xs font-semibold tracking-[0.18em] uppercase">
				{kicker}
			</p>
			<h2 className="font-display text-[clamp(1.6rem,5vw,2.25rem)] leading-[0.95] font-extrabold text-balance uppercase">
				{title}
			</h2>
			{children ? (
				<p className="text-muted-foreground text-[15px]">{children}</p>
			) : null}
		</div>
	);
}

/** A small download pill: "SVG", "PNG". */
export function FileLink({ href, label }: { href: string; label: string }) {
	return (
		<a
			className="bg-tint hover:bg-tint-strong focus-visible:ring-ring inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors focus-visible:ring-3 focus-visible:outline-none"
			download
			href={href}
		>
			<DownloadIcon aria-hidden="true" className="size-3.5" />
			{label}
		</a>
	);
}

export function AssetTile({ asset }: { asset: Asset }) {
	return (
		<figure
			className={cn(
				"bg-card flex flex-col overflow-hidden rounded-2xl p-1.5",
				asset.wide && "sm:col-span-2"
			)}
		>
			<div
				className="flex aspect-[4/3] items-center justify-center rounded-xl p-8"
				style={{ backgroundColor: asset.bg, color: asset.fg }}
			>
				{asset.preview}
			</div>
			<figcaption className="flex flex-1 flex-col gap-3 p-4">
				<div>
					<p className="font-semibold">{asset.name}</p>
					<p className="text-muted-foreground text-sm">{asset.note}</p>
				</div>
				<div className="mt-auto flex flex-wrap gap-1.5">
					{asset.files.map(([label, href]) => (
						<FileLink href={href} key={href} label={label} />
					))}
				</div>
			</figcaption>
		</figure>
	);
}

/* --------------------------------- colours -------------------------------- */

export function Swatch({ k, big = false }: { k: ColourKey; big?: boolean }) {
	const c = COLOURS[k];
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) {
			return;
		}
		const t = window.setTimeout(() => setCopied(false), 1400);
		return () => window.clearTimeout(t);
	}, [copied]);

	return (
		<button
			aria-label={`Copy ${c.name} ${c.hex}`}
			className={cn(
				"group focus-visible:ring-ring relative flex flex-col justify-between overflow-hidden rounded-[1.125rem] p-4 text-left transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:outline-none",
				big ? "min-h-56 sm:col-span-2 sm:row-span-2 md:p-6" : "min-h-32"
			)}
			onClick={() => {
				navigator.clipboard?.writeText(c.hex).then(
					() => setCopied(true),
					() => undefined
				);
			}}
			style={{ backgroundColor: c.hex, color: c.ink }}
			type="button"
		>
			<span
				className={cn(
					"font-display leading-none font-extrabold uppercase",
					big ? "text-[clamp(1.75rem,5vw,3rem)]" : "text-lg"
				)}
			>
				{c.name}
			</span>
			<span className="mt-6 space-y-0.5 text-[13px] tabular-nums opacity-85">
				<span className="block text-[15px] font-semibold opacity-100">
					{c.hex}
				</span>
				<span className="block">RGB {rgb(c.hex)}</span>
				<span className="block">OKLCH {c.oklch}</span>
			</span>
			<span
				aria-hidden="true"
				className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-current/10 px-2 py-1 text-[11px] font-medium opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 data-[copied=true]:opacity-100"
				data-copied={copied}
			>
				{copied ? (
					<CheckIcon className="size-3" />
				) : (
					<CopyIcon className="size-3" />
				)}
				<span style={{ color: c.ink }}>{copied ? "Copied" : "Copy"}</span>
			</span>
			<span aria-live="polite" className="sr-only" role="status">
				{copied ? `${c.hex} copied` : ""}
			</span>
		</button>
	);
}

/* ---------------------------------- usage --------------------------------- */

export function Rule({
	ok,
	label,
	children,
	bg,
	fg,
}: {
	ok: boolean;
	label: string;
	children: ReactNode;
	bg: string;
	fg?: string;
}) {
	return (
		<figure className="bg-card overflow-hidden rounded-2xl p-1.5">
			<div
				className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl"
				style={{ background: bg, color: fg }}
			>
				{children}
			</div>
			<figcaption className="flex items-start gap-2 p-4 text-sm">
				<span
					className={cn(
						"mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
						ok
							? "bg-success/15 text-success"
							: "bg-destructive/15 text-destructive"
					)}
				>
					{ok ? (
						<CheckIcon aria-hidden="true" className="size-3.5" />
					) : (
						<XIcon aria-hidden="true" className="size-3.5" />
					)}
				</span>
				<span>
					<span className="sr-only">{ok ? "Do: " : "Don't: "}</span>
					{label}
				</span>
			</figcaption>
		</figure>
	);
}
