"use client";

import {
	TEST_SERVER_NAME_MAX,
	TEST_SERVER_NAME_MIN,
	TEST_SERVER_REGIONS,
	type TestServerCreated,
	type TestServerRegion,
} from "@hype/contracts/staff-test-servers";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { TEST_SERVERS_API, useRefreshTestServers } from "./test-server-queries";

const REGIONS = TEST_SERVER_REGIONS.map(({ id, label }) => ({
	label,
	value: id,
}));

/** Makes a new test server: a name and where it runs. */
export function TestServerCreate() {
	const refresh = useRefreshTestServers();
	const [name, setName] = useState("");
	const [region, setRegion] = useState<TestServerRegion>(
		TEST_SERVER_REGIONS[0].id
	);
	const clean = name.trim();
	const create = useMutation({
		mutationFn: () =>
			api.post<TestServerCreated>(TEST_SERVERS_API, { name: clean, region }),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not make the server")),
		onSettled: () => refresh(),
		onSuccess: () => {
			toast.success("Test server started. It is ready in about 20 minutes.");
			setName("");
		},
	});
	const short = clean.length < TEST_SERVER_NAME_MIN;
	return (
		<form
			className="flex flex-wrap gap-2"
			onSubmit={(e) => {
				e.preventDefault();
				if (!(short || create.isPending)) {
					create.mutate();
				}
			}}
		>
			<Input
				aria-label="Name of the test server"
				autoComplete="off"
				className="min-w-0 flex-1 basis-48"
				maxLength={TEST_SERVER_NAME_MAX}
				onChange={(e) => setName(e.target.value)}
				placeholder="Name, like hats plugin"
				value={name}
			/>
			<Select
				items={REGIONS}
				onValueChange={(value) => setRegion(value as TestServerRegion)}
				value={region}
			>
				<SelectTrigger aria-label="Where it runs" className="max-w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{REGIONS.map((item) => (
						<SelectItem key={item.value} value={item.value}>
							{item.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<Button busy={create.isPending} disabled={short} type="submit">
				{create.isPending ? <Spinner /> : null}
				Make test server
			</Button>
		</form>
	);
}
