"use client";

import { LinkIcon, RefreshCwIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { gradientInk } from "@/lib/gradients/gradient-ink";
import type { Gradient } from "@/lib/gradients/gradients";
import {
	findGradient,
	GRADIENT_PARAM,
	GRADIENTS,
	gradientCss,
	gradientDeclaration,
	gradientPath,
	gradientStops,
	randomGradient,
} from "@/lib/gradients/gradients";
import { toast } from "@/lib/toast";
import type { ManualCopyText } from "./manual-copy";
import { ManualCopy } from "./manual-copy";

const BUTTON =
	"inline-flex h-10 items-center gap-2 rounded-full px-4 font-medium text-sm outline-(--ink) transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 [&_svg]:size-4 [&_svg]:shrink-0";
const OUTLINE = `${BUTTON} border border-(--ink) hover:bg-(--ink) hover:text-(--paper) [&_.copy-check-tick]:text-current`;
const FILLED = `${BUTTON} bg-(--ink) text-(--paper) hover:opacity-90`;

const MAX_NOTICE = 60;

/**
 * The gradient page: one named gradient over the whole window, its name and
 * colours and its CSS in black or white (whichever reads on it, with a veil
 * where neither does, see lib/gradients/gradient-ink.ts), "Copy CSS", "New
 * gradient" and "Copy link". The server picks the first gradient
 * (`initialSlug`), so the first paint is the same on the server and in the
 * browser. "New
 * gradient" swaps it in place and writes `?g=<slug>` into the address bar,
 * so the address is always the link to what is on screen.
 */
export function GradientView({
	initialSlug,
	missing,
}: {
	initialSlug: string;
	/** A `?g=` value that names no gradient; a random one is shown instead. */
	missing?: string;
}) {
	const [slug, setSlug] = useState(initialSlug);
	const [notice, setNotice] = useState(missing);
	const [turns, setTurns] = useState(0);
	const [manual, setManual] = useState<ManualCopyText | null>(null);
	const css = useCopied();
	const link = useCopied();
	const gradient: Gradient = findGradient(slug) ?? (GRADIENTS[0] as Gradient);
	const look = gradientInk(gradient.colors);
	const background = gradientCss(gradient);
	const declaration = gradientDeclaration(gradient);

	// Back/forward can restore this page with a `?g=` written by "New
	// gradient" after the server's pick: the address wins.
	useEffect(() => {
		const fromUrl = findGradient(
			new URLSearchParams(window.location.search).get(GRADIENT_PARAM)
		);
		if (fromUrl && fromUrl.slug !== initialSlug) {
			setSlug(fromUrl.slug);
		}
	}, [initialSlug]);

	const next = () => {
		const picked = randomGradient(Math.random, gradient.slug);
		setSlug(picked.slug);
		setNotice(undefined);
		setManual(null);
		setTurns((n) => n + 1);
		const url = new URL(window.location.href);
		url.searchParams.set(GRADIENT_PARAM, picked.slug);
		window.history.replaceState(null, "", url);
	};

	const copy = async (
		what: ReturnType<typeof useCopied>,
		value: ManualCopyText,
		done: string
	) => {
		if (await what.copy(value.text)) {
			setManual(null);
			toast.success(done, { description: value.text });
		} else {
			setManual(value);
		}
	};

	const vars = {
		"--ink": look.ink,
		"--paper": look.paper,
	} as CSSProperties;

	return (
		<div
			// The backdrop is fixed to the window, so the layout's page top shows
			// it too: the card is centred in the space under that page top.
			className="relative flex min-h-[calc(100svh-var(--shell-chrome)-var(--page-top))] items-center justify-center px-4 pb-10 md:px-8"
			data-shell-wide=""
			style={vars}
		>
			<div
				aria-hidden
				className="pointer-events-none fixed inset-0 -z-10"
				style={{
					backgroundColor: gradient.colors[0],
					backgroundImage: background,
				}}
			/>
			<section
				aria-labelledby="gradient-name"
				className="flex w-full max-w-3xl flex-col items-center gap-6 rounded-3xl px-5 py-8 text-center text-(--ink) sm:px-10"
				style={{ backgroundColor: look.veilColor }}
			>
				<p className="font-mono text-xs uppercase tracking-[0.2em]">
					Gradient {gradient.index + 1} of {GRADIENTS.length}
				</p>
				<h1
					className="text-balance font-semibold text-5xl tracking-tight sm:text-7xl"
					id="gradient-name"
				>
					{gradient.name}
				</h1>
				<ul
					aria-label="Colours"
					className="flex flex-wrap justify-center gap-2"
				>
					{gradientStops(gradient).map((stop) => (
						<li
							className="flex items-center gap-2 rounded-full border border-(--ink) px-3 py-1 font-mono text-sm"
							key={stop.position}
						>
							<span
								aria-hidden
								className="size-3 rounded-full ring-(--ink) ring-1"
								style={{ backgroundColor: stop.color }}
							/>
							{stop.color}
						</li>
					))}
				</ul>
				<code className="max-w-full break-words font-mono text-sm">
					{declaration}
				</code>
				{notice ? (
					<p className="text-sm">
						No gradient is called “{notice.slice(0, MAX_NOTICE)}”. Here is a
						random one.
					</p>
				) : null}
				<div className="flex flex-wrap justify-center gap-2">
					<ActionButton
						className={OUTLINE}
						label={css.copied ? "Copied" : "Copy CSS"}
						onClick={() =>
							copy(css, { label: "CSS", text: declaration }, "CSS copied")
						}
					>
						<CopyCheckIcon copied={css.copied} />
					</ActionButton>
					<ActionButton className={FILLED} label="New gradient" onClick={next}>
						<RefreshCwIcon
							className="transition-transform duration-500 motion-reduce:transition-none"
							style={{ rotate: `${turns * 180}deg` }}
						/>
					</ActionButton>
					<ActionButton
						className={OUTLINE}
						label={link.copied ? "Link copied" : "Copy link"}
						onClick={() =>
							copy(
								link,
								{
									label: "link",
									text: `${window.location.origin}${gradientPath(gradient)}`,
								},
								"Link copied"
							)
						}
					>
						<LinkIcon />
					</ActionButton>
				</div>
				{manual ? (
					<ManualCopy
						key={manual.text}
						onClose={() => setManual(null)}
						value={manual}
					/>
				) : null}
				<p aria-live="polite" className="sr-only" role="status">
					{turns > 0 ? `Showing ${gradient.name}` : ""}
				</p>
			</section>
		</div>
	);
}

function ActionButton({
	children,
	className,
	label,
	onClick,
}: {
	children: ReactNode;
	className: string;
	label: string;
	onClick: () => void;
}) {
	return (
		<button className={className} onClick={onClick} type="button">
			{children}
			{label}
		</button>
	);
}
