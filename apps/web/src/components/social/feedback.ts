"use client";

import { createElement } from "react";
import { RewardIcon } from "@/components/core/micro/confetti-burst";
import { ApiError } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { DailyReward } from "./types";

const REWARD_TEXT: Record<DailyReward["task"], string> = {
	comment: "for making a comment",
	like: "for liking a post",
	post: "for making a post",
};

/** Daily task toast (legacy: "3 gems for making a comment"). */
export function rewardToast(reward: DailyReward | null | undefined) {
	if (!reward || reward.gems <= 0) {
		return;
	}
	toast.success(
		`Daily task: +${reward.gems} gem${reward.gems === 1 ? "" : "s"} ${REWARD_TEXT[reward.task]}`,
		{
			description: reward.streak
				? `Activity streak: day ${reward.streak}`
				: undefined,
			// The tick throws a small burst of confetti as the toast lands.
			icon: createElement(RewardIcon),
		}
	);
}

export function errorToast(error: unknown, fallback = "Something went wrong") {
	if (error instanceof ApiError) {
		toast.error(
			error.status === 401 ? "Sign in with Steam first." : error.message
		);
		return;
	}
	toast.error(fallback);
}
