"use client";

import { useEffect } from "react";

import { useLook } from "@/hooks/use-look";
import { toast } from "@/lib/toast";
import { watchSpeed } from "@/lib/watch-speed";
import { deviceJudged, whenJudged } from "@/lib/when-judged";

const TOAST_MS = 12_000;

/**
 * The "Auto" of low performance mode: turns it on for a weak device, or when
 * the page stays slow for about a minute, and says so once, with an undo.
 * Browsers driven by a program (tests, crawlers) always get the full site.
 */
export function LiteWatch() {
	const { look, setLook } = useLook();
	const watching = look.lite === "auto" && !look.liteAuto;

	useEffect(() => {
		if (!watching || navigator.webdriver) {
			deviceJudged();
			return;
		}
		return watchSpeed(() => {
			setLook({ liteAuto: true });
			toast("Low performance mode is on, because this device looks slow.", {
				action: { label: "Undo", onClick: () => setLook({ lite: "off" }) },
				description: "You can change it in Settings, Customization.",
				duration: TOAST_MS,
				id: "lite-auto",
			});
		});
	}, [watching, setLook]);

	// What moves only on a device that keeps up starts now (judged.css).
	useEffect(
		() =>
			whenJudged(() => {
				document.documentElement.setAttribute("data-judged", "");
			}),
		[]
	);

	return null;
}
