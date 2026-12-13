import { expect, test, type WebSocketRoute } from "@playwright/test";

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem(
			"oidc.user:http://localhost:8081/realms/react-api-template:react-api-template-front",
			JSON.stringify({
				access_token: "test-only",
				token_type: "Bearer",
				profile: { sub: "demo" },
				expires_at: Math.floor(Date.now() / 1000) + 3600,
			})
		);
	});
});

test("a server event refreshes only the subscribed board", async ({ page }) => {
	let socket: WebSocketRoute | undefined;
	let subscribed = "";
	let label = "Before";
	let privateReads = 0;
	await page.route("**/api/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path.endsWith("/negotiate"))
			return route.fulfill({
				json: {
					negotiateVersion: 1,
					connectionId: "connection",
					connectionToken: "token",
					availableTransports: [{ transport: "WebSockets", transferFormats: ["Text"] }],
				},
			});
		if (path.includes("/joke/")) return route.fulfill({ json: { id: 1, category: "Demo", text: "Hello", punchline: null } });
		const personal = path.endsWith("/user");
		if (personal) privateReads++;
		return route.fulfill({ json: [{ id: "1", user: "demo", label: personal ? "Personal" : label, checked: false }] });
	});
	await page.routeWebSocket("**/api/hubs/todos**", (ws) => {
		ws.onMessage((raw) => {
			for (const frame of String(raw).split("\x1e").filter(Boolean)) {
				const msg = JSON.parse(frame);
				if (msg.protocol) ws.send("{}\x1e");
				if (msg.target === "Subscribe") {
					socket = ws;
					subscribed = msg.invocationId;
				}
			}
		});
	});
	await page.goto("/");
	await expect.poll(() => !!socket).toBe(true);
	await expect(page.getByText("Before")).toBeVisible();
	await page.getByRole("button", { name: /My tasks/ }).click();
	await expect(page.getByText("Personal", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: /Shared/ }).click();
	socket!.send(JSON.stringify({ type: 3, invocationId: subscribed }) + "\x1e");
	await expect.poll(() => privateReads).toBeGreaterThanOrEqual(2);
	const initialReads = privateReads;
	label = "After";
	socket!.send(JSON.stringify({ type: 1, target: "BoardChanged", arguments: ["public"] }) + "\x1e");
	await expect(page.getByText("After", { exact: true })).toBeVisible();
	expect(privateReads).toBe(initialReads);
});

test("the public filter persists independently from the private board", async ({ page }) => {
	await page.route("**/api/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		return route.fulfill({
			json: path.includes("/joke/")
				? { id: 1, category: "Demo", text: "Hello", punchline: null }
				: [{ id: "1", user: "demo", label: path.endsWith("/user") ? "Private task" : "Shared task", checked: true }],
		});
	});
	await page.goto("/");
	await expect(page.getByText("Shared task", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Hide completed tasks" }).first().click();
	await expect(page.getByText("Every task is done.")).toBeVisible();
	await page.reload();
	await expect(page.getByText("Every task is done.")).toBeVisible();
	await page.getByRole("button", { name: /My tasks/ }).click();
	await expect(page.getByText("Private task")).toBeVisible();
	await expect(page.getByText("Shared task", { exact: true })).toHaveCount(0);
});
