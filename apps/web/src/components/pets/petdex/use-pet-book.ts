"use client";

import type { PetBookResponse } from "@hype/contracts/pets/api";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { seenAt } from "@/lib/page-answer";

import { PETS_KEY } from "../pet-api";

/** The pet book of one player (#2592); "me" is whoever looks. */
export const usePetBook = (
	user: string,
	{
		enabled = true,
		initial,
	}: { enabled?: boolean; initial?: PetBookResponse } = {}
) =>
	useQuery({
		enabled,
		initialData: initial,
		initialDataUpdatedAt: initial && seenAt(initial),
		queryFn: () =>
			api.get<PetBookResponse>(`/api/pets/book/${encodeURIComponent(user)}`),
		queryKey: [...PETS_KEY, "book", user],
	});
