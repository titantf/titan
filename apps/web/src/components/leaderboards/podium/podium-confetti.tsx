"use client";

import { useEffect, useState } from "react";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { prefersReducedMotion } from "@/lib/a11y";
import "@/podium.css";

/** When the winner has landed on the plinth (podium.css: the entry timeline). */
const LANDED_MS = 1150;

/**
 * A small burst over the winner, once, after the plinths have risen and the
 * figure has dropped in. Nothing with reduced motion or the Quiet look.
 */
export function PodiumConfetti() {
	const [show, setShow] = useState(false);
	useEffect(() => {
		const quiet = document.documentElement.hasAttribute("data-quiet");
		const still = prefersReducedMotion();
		if (quiet || still) {
			return;
		}
		const timer = window.setTimeout(() => setShow(true), LANDED_MS);
		return () => window.clearTimeout(timer);
	}, []);
	return show ? (
		<span aria-hidden="true" className="podium-confetti">
			<ConfettiBurst count={26} spread={110} />
		</span>
	) : null;
}
