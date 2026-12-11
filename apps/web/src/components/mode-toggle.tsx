"use client";

import { Button } from "@hype/ui/components/button";
import { useTheme } from "next-themes";
import { useState } from "react";

import { ThemeIcon } from "@/components/core/micro/theme-icon";

/** Light/dark toggle (icon button): the sun morphs into the moon. */
export function ModeToggle() {
	const { resolvedTheme, setTheme } = useTheme();
	// The morph plays only after a tap, never on the first paint.
	const [touched, setTouched] = useState(false);
	return (
		<Button
			aria-label="Toggle theme"
			onClick={() => {
				setTouched(true);
				setTheme(resolvedTheme === "dark" ? "light" : "dark");
			}}
			size="icon-sm"
			variant="ghost"
		>
			<ThemeIcon morph={touched} />
		</Button>
	);
}
