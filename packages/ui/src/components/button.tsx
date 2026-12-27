import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

import { BusyButton } from "./busy-button";

const buttonClasses = cva(
	"group/button inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-lg border border-transparent bg-clip-padding font-medium text-sm outline-none transition-all focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
	{
		// Text so large that the window is under 19rem (200% on a phone; a phone
		// at the usual size never is): the words wrap and the button grows, where
		// it ran out of the window before.
		compoundVariants: [
			{
				className:
					"max-[19rem]:h-auto max-[19rem]:min-h-8 max-[19rem]:max-w-full max-[19rem]:shrink max-[19rem]:whitespace-normal",
				size: ["default", "lg", "sm", "xs"],
			},
		],
		defaultVariants: {
			size: "default",
			variant: "default",
		},
		variants: {
			size: {
				default:
					"h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
				icon: "size-8",
				"icon-lg": "size-9",
				"icon-sm":
					"size-7 in-data-[slot=button-group]:rounded-lg rounded-[min(var(--radius-md),12px)]",
				"icon-xs":
					"size-6 in-data-[slot=button-group]:rounded-lg rounded-[min(var(--radius-md),10px)] [&_svg:not([class*='size-'])]:size-3",
				lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
				sm: "h-7 gap-1 in-data-[slot=button-group]:rounded-lg rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
				xs: "h-6 gap-1 in-data-[slot=button-group]:rounded-lg rounded-[min(var(--radius-md),10px)] px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
			},
			variant: {
				default: "bg-primary text-primary-foreground hover:bg-primary/80",
				destructive:
					"bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive dark:focus-visible:ring-destructive",
				ghost:
					"hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
				link: "text-primary underline-offset-4 hover:underline",
				outline:
					"bg-tint hover:bg-tint-strong hover:text-foreground aria-expanded:bg-tint-strong aria-expanded:text-foreground",
				/** Titan+: the accent gradient (titan-accent.css, #1159). */
				plus: "titan-accent-drift text-(--titan-accent-ink) hover:brightness-95",
				secondary:
					"bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
			},
		},
	}
);

/**
 * The button's classes for something that is not a `Button` (a link, a card
 * that is one big button). `className` wins over the button's own classes, as
 * it does on `Button`: without the merge both stay, and which one counts is
 * up to the stylesheet's order (#1620).
 */
const buttonVariants = (props?: Parameters<typeof buttonClasses>[0]): string =>
	cn(buttonClasses(props));

/**
 * `focusableWhenDisabled` defaults to true: a button that turns disabled
 * while focused (a pending mutation, an emptied composer) keeps keyboard focus
 * instead of dropping it to <body> (WCAG 2.4.3). It is announced as
 * `aria-disabled` and Base UI swallows its clicks / key presses.
 *
 * `busy` (the save it starts is running) locks it too and shows a turning
 * circle on the button that was pressed. Give it `mutation.isPending`; keep
 * `disabled` for the other reasons.
 */
function Button({
	busy,
	className,
	variant = "default",
	size = "default",
	focusableWhenDisabled = true,
	...props
}: ButtonPrimitive.Props &
	VariantProps<typeof buttonClasses> & { busy?: boolean }) {
	const shared = {
		className: buttonVariants({ className, size, variant }),
		"data-slot": "button",
		focusableWhenDisabled,
		...props,
	};
	return busy === undefined ? (
		<ButtonPrimitive {...shared} />
	) : (
		<BusyButton {...shared} busy={busy} />
	);
}

export { Button, buttonVariants };
