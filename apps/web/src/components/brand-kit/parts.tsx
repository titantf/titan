"use client";

import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, CopyIcon, DownloadIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { DownloadStatus, fileClick } from "@/components/core/file-download";

import { type Asset, COLOURS, type ColourKey, rgb } from "./data";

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
			<p className="font-semibold text-brand-text text-xs uppercase tracking-[0.18em]">
				{kicker}
			</p>
			<h2 className="text-balance font-display font-extrabold text-[clamp(1.6rem,5vw,2.25rem)] uppercase leading-[0.95]">
				{title}
			</h2>
			{children ? (
				<p className="text-[15px] text-muted-foreground">{children}</p>
			) : null}
		</div>
	);
}

/** A small download pill: "SVG", "PNG". */
export function FileLink({ href, label }: { href: string; label: string }) {
	return (
		<a
			className="inline-flex h-7 items-center gap-1 rounded-md bg-tint px-2 font-medium text-xs transition-colors hover:bg-tint-strong focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
			download
			href={href}
			onClick={fileClick({ href })}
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
				"flex flex-col overflow-hidden rounded-2xl bg-card p-1.5",
				asset.wide && "sm:col-span-2"
			)}
		>
			<div
				className={cn(
					"flex aspect-[4/3] items-center justify-center rounded-xl p-8",
					// Over two columns: as high as the tiles of one.
					asset.wide && "sm:aspect-[8/3]"
				)}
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
					{asset.files.map(([, href]) => (
						<DownloadStatus file={{ href }} key={href} />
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
			className={cn(
				"group relative flex flex-col justify-between overflow-hidden rounded-[1.125rem] p-4 text-left transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring",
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
			<span className="sr-only">Copy </span>
			<span
				className={cn(
					"font-display font-extrabold uppercase leading-none",
					big ? "text-[clamp(1.75rem,5vw,3rem)]" : "text-lg"
				)}
			>
				{c.name}
			</span>{" "}
			<span className="mt-6 space-y-0.5 text-[13px] tabular-nums opacity-85">
				<span className="block font-semibold text-[15px] opacity-100">
					{c.hex}
				</span>{" "}
				<span className="block">RGB {rgb(c.hex)}</span>{" "}
				<span className="block">OKLCH {c.oklch}</span>
			</span>
			<span
				aria-hidden="true"
				className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-current/10 px-2 py-1 font-medium text-[11px] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 data-[copied=true]:opacity-100"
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
		<figure className="overflow-hidden rounded-2xl bg-card p-1.5">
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
