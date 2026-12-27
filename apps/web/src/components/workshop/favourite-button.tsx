"use client";

import type { SetFavouriteResult } from "@hype/contracts/workshop-social";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { StarIcon } from "lucide-react";

import { PopIcon } from "@/components/core/micro/pop-icon";
import { Num } from "@/components/core/num";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toastSignedOut } from "@/lib/signed-out";
import { useSharedChoice } from "./shared-choice";
import { socialErrorToast } from "./social-feedback";

/**
 * Favourite toggle for a submission or a collection: an idempotent
 * PUT { favourited }, shown at once and rolled back if the server refuses. The
 * stars of one target share their state, so a list behind a dialog, or one the
 * viewer goes Back to, shows the change too.
 * On: the star is filled in the player's accent and the button is
 * `aria-pressed` (never colour alone). `compact` is the icon-only card form.
 */
export function FavouriteButton({
	endpoint,
	initialFavourited,
	initialCount,
	what,
	compact = false,
	className,
	onChanged,
}: {
	/** `/api/workshop/submissions/<id>/favourite` or `…/collections/<id>/favourite`. */
	endpoint: string;
	initialFavourited: boolean;
	initialCount: number;
	/** Names the target in the accessible label, e.g. the title. */
	what: string;
	compact?: boolean;
	className?: string;
	onChanged?: (favourited: boolean) => void;
}) {
	const { data: me } = useMe();
	const initial = { count: initialCount, on: initialFavourited };
	const [state, setState] = useSharedChoice({
		initial,
		mark: `${initial.on}:${initial.count}`,
		queryKey: ["favourite", endpoint],
	});
	const mutation = useMutation({
		mutationFn: (favourited: boolean) =>
			api.put<SetFavouriteResult>(endpoint, { favourited }),
		onError: (error, _favourited, previous) => {
			if (previous) {
				setState(previous as typeof state);
			}
			socialErrorToast(error);
		},
		onMutate: (favourited) => {
			const previous = state;
			setState({
				count: Math.max(0, state.count + (favourited ? 1 : -1)),
				on: favourited,
			});
			return previous;
		},
		onSuccess: (data) => {
			setState({ count: data.favouriteCount, on: data.favourited });
			onChanged?.(data.favourited);
		},
	});
	const toggle = () => {
		if (!me) {
			toastSignedOut();
			return;
		}
		// Not disabled while saving (the button keeps focus): one at a time.
		if (!mutation.isPending) {
			mutation.mutate(!state.on);
		}
	};
	const label = state.on
		? `Remove ${what} from your favourites`
		: `Add ${what} to your favourites`;
	const star = (
		<PopIcon fill on={state.on}>
			<StarIcon />
		</PopIcon>
	);
	if (compact) {
		return (
			<Button
				aria-label={label}
				aria-pressed={state.on}
				className={cn("aria-pressed:text-brand-text", className)}
				onClick={toggle}
				size="icon-sm"
				title={state.on ? "In your favourites" : "Add to favourites"}
				variant="ghost"
			>
				{star}
			</Button>
		);
	}
	return (
		<Button
			aria-pressed={state.on}
			className={cn(
				"relative aria-pressed:bg-brand/15 aria-pressed:text-brand-text",
				className
			)}
			onClick={toggle}
			title={label}
			variant="outline"
		>
			{star}
			{state.on ? "Favourited" : "Favourite"}
			<span className="sr-only"> {what} </span>
			{state.count > 0 ? (
				<span className="text-muted-foreground tabular-nums">
					<Num value={state.count} />
				</span>
			) : null}
		</Button>
	);
}
