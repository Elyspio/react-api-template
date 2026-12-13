import { HubConnectionBuilder, LogLevel } from "@microsoft/signalr";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { apiBaseUrl, getTodosQueryKey, getUserTodosQueryKey } from "@apis/backend";
import { getAccessToken } from "@/infrastructure/auth/token.store";
import { useLiveStatus } from "./connection.store";

export function useBoardEvents(subject?: string) {
	const client = useQueryClient();
	const setStatus = useLiveStatus((state) => state.set);

	useEffect(() => {
		if (!subject) return;
		const connection = new HubConnectionBuilder()
			.withUrl(apiBaseUrl.replace(/\/$/, "") + "/api/hubs/todos", { accessTokenFactory: () => getAccessToken() ?? "" })
			.configureLogging(LogLevel.Warning)
			.build();

		let disposed = false;
		let delay = 1000;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const refresh = (board: "public" | "user") => {
			if (!disposed) void client.invalidateQueries({ queryKey: board === "public" ? getTodosQueryKey() : getUserTodosQueryKey() });
		};
		connection.on("BoardChanged", refresh);

		// The same retry policy covers the first negotiation and subsequent disconnects.
		function retry() {
			if (disposed || timer !== undefined) return;
			setStatus("offline");
			timer = setTimeout(
				() => {
					timer = undefined;
					setStatus("connecting");
					void start();
				},
				delay + Math.random() * 500
			);
			delay = Math.min(delay * 2, 30000);
		}
		async function start() {
			try {
				await connection.start();
				await connection.invoke("Subscribe");
				delay = 1000;
				setStatus("live");
				// Changes between the initial HTTP snapshot and subscription may have been missed.
				refresh("public");
				refresh("user");
			} catch {
				await connection.stop();
				retry();
			}
		}

		connection.onclose(retry);
		void start();
		return () => {
			disposed = true;
			clearTimeout(timer);
			connection.off("BoardChanged", refresh);
			void connection.stop();
			client.removeQueries({ queryKey: getUserTodosQueryKey() });
		};
	}, [client, subject, setStatus]);
}
