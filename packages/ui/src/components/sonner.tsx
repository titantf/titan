"use client";

import {
	CheckIcon,
	InfoIcon,
	Loader2Icon,
	TriangleAlertIcon,
	XIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";

/*
 * Toasts look like the site's floating announcement pill: an inverted
 * capsule (ink on light, white on dark), bold text, a soft drop shadow and
 * no outline. The type shows as a filled round badge in its state colour,
 * and the fuse along the bottom (micro.css) takes the same colour. They sit
 * at the top centre, clear of the announcement pill and the phone tab bar.
 * Styles: `.cn-toast` in styles/toast.css.
 */
const badge = (icon: React.ReactNode) => (
	<span className="cn-toast-badge">{icon}</span>
);

const Toaster = ({ ...props }: ToasterProps) => {
	const { theme = "system" } = useTheme();

	return (
		<Sonner
			className="toaster group"
			gap={10}
			icons={{
				error: badge(<XIcon strokeWidth={3} />),
				info: badge(<InfoIcon strokeWidth={2.75} />),
				loading: badge(
					<Loader2Icon className="animate-spin" strokeWidth={2.75} />
				),
				success: badge(<CheckIcon strokeWidth={3} />),
				warning: badge(<TriangleAlertIcon strokeWidth={2.75} />),
			}}
			position="top-center"
			style={
				{
					"--border-radius": "1.375rem",
					"--normal-bg": "var(--foreground)",
					"--normal-border": "transparent",
					"--normal-text": "var(--background)",
					"--width": "min(24rem, calc(100vw - 2rem))",
				} as React.CSSProperties
			}
			theme={theme as ToasterProps["theme"]}
			toastOptions={{
				classNames: {
					description: "cn-toast-description",
					icon: "cn-toast-icon",
					title: "cn-toast-title",
					toast: "cn-toast",
				},
			}}
			{...props}
		/>
	);
};

export { Toaster };
