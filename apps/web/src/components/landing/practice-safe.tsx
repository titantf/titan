"use client";

import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { useRef, useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { formatNumber } from "@/lib/format";

/*
 * A practice copy of Break the Safe, with the rules from the docs: a 4-digit
 * PIN, each code works once per safe, the pot starts at $1,000, every failed
 * try adds $3 and the safe explodes at $50,000. Nothing here touches an
 * account; the PIN lives in this tab only.
 */
const START_POT = 1000;
const PER_MISS = 3;
const EXPLODES_AT = 50_000;
const WHEELS = [0, 1, 2, 3] as const;

type Outcome = "idle" | "miss" | "repeat" | "open";

const MESSAGE: Record<Outcome, string> = {
	idle: "Set four digits and try the code.",
	miss: "Wrong code. The pot grows by $3 and that code is gone for good.",
	open: "It opens. The whole pot goes to whoever enters the right code.",
	repeat: "Already tried. Each code works once per safe.",
};

export function PracticeSafe() {
	const secret = useRef<string | null>(null);
	const [digits, setDigits] = useState<readonly number[]>([0, 0, 0, 0]);
	const [tried, setTried] = useState<readonly string[]>([]);
	const [outcome, setOutcome] = useState<Outcome>("idle");

	const pot = START_POT + tried.length * PER_MISS;
	const code = digits.join("");

	const turn = (wheel: number, by: number) => {
		setDigits((current) =>
			current.map((digit, index) =>
				index === wheel ? (digit + by + 10) % 10 : digit
			)
		);
	};

	const attempt = () => {
		secret.current ??= String(Math.floor(Math.random() * 10_000)).padStart(
			4,
			"0"
		);
		if (code === secret.current) {
			setOutcome("open");
			return;
		}
		if (tried.includes(code)) {
			setOutcome("repeat");
			return;
		}
		setTried((current) => [...current, code]);
		setOutcome("miss");
	};

	const reset = () => {
		secret.current = null;
		setTried([]);
		setOutcome("idle");
	};

	return (
		<div>
			<div className="flex items-end justify-between gap-4">
				<div>
					<p className="text-muted-foreground text-xs uppercase tracking-wider">
						Pot
					</p>
					<p className="mt-1.5 font-black font-display text-5xl leading-none">
						${formatNumber(pot)}
					</p>
				</div>
				<p className="text-right text-muted-foreground text-xs leading-relaxed">
					<Num value={tried.length} /> of 10,000 codes tried
					<br />
					explodes at ${formatNumber(EXPLODES_AT)}
				</p>
			</div>

			<div className="mt-4 flex items-center justify-center gap-2.5">
				{WHEELS.map((wheel) => (
					<div
						className="flex w-[4.25rem] min-w-0 shrink flex-col items-center rounded-2xl bg-muted"
						key={wheel}
					>
						<button
							aria-label={`Digit ${wheel + 1} up`}
							className="flex h-[44px] w-full items-center justify-center rounded-t-2xl outline-none transition-colors hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
							onClick={() => turn(wheel, 1)}
							type="button"
						>
							<ChevronUpIcon aria-hidden="true" className="size-5" />
						</button>
						<span
							className="tl-digit pointer-events-none font-black font-display text-5xl leading-none"
							key={digits[wheel]}
						>
							{digits[wheel]}
						</span>
						<button
							aria-label={`Digit ${wheel + 1} down`}
							className="flex h-[44px] w-full items-center justify-center rounded-b-2xl outline-none transition-colors hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
							onClick={() => turn(wheel, -1)}
							type="button"
						>
							<ChevronDownIcon aria-hidden="true" className="size-5" />
						</button>
					</div>
				))}
			</div>

			<div className="mt-4 flex flex-wrap items-center gap-3">
				{outcome === "open" ? (
					<button
						className="h-11 rounded-full bg-foreground px-5 font-bold text-background text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
						onClick={reset}
						type="button"
					>
						Spawn a new safe
					</button>
				) : (
					<button
						className="h-11 rounded-full bg-[var(--tl-red)] px-5 font-bold text-sm text-white outline-none transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-95"
						onClick={attempt}
						type="button"
					>
						Try {code}
					</button>
				)}
				<output className="block min-w-0 flex-1 text-sm leading-snug">
					{MESSAGE[outcome]}
				</output>
			</div>
			<p className="mt-3 text-muted-foreground text-xs leading-relaxed">
				Practice safe: nothing is staked. On the real one a try costs{" "}
				<CurrencyAmount amount={5} currency="luckycoins" />.
			</p>
		</div>
	);
}
