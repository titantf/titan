"use client";

import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import { useRouter } from "next/navigation";

export function BackButton({ label = "Go back" }: { label?: string }) {
	const router = useRouter();
	return (
		<Button onClick={() => router.back()} size="sm" variant="outline">
			<ArrowLeftIcon />
			{label}
		</Button>
	);
}
