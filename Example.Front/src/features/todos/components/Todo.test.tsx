// @vitest-environment jsdom
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { todoSchema } from "../todo.schema";

vi.mock("react-oidc-context", () => ({ useAuth: () => ({ isAuthenticated: true }) }));
const server = setupServer();
beforeAll(() => server.listen());
afterAll(() => {
	cleanup();
	server.close();
	vi.unstubAllEnvs();
});

it("validates the trimmed API label", () => {
	expect(todoSchema.safeParse({ label: "   " }).success).toBe(false);
	expect(todoSchema.safeParse({ label: "a".repeat(201) }).success).toBe(false);
	expect(todoSchema.parse({ label: " " + "x".repeat(200) }).label).toHaveLength(200);
});

it("keeps a rejected draft and refreshes the board after a successful retry", async () => {
	vi.stubEnv("VITE_API_BASE_URL", "http://localhost:4000");
	const { PublicBoard } = await import("./Todo");
	const user = userEvent.setup();
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const tasks: unknown[] = [];
	let attempts = 0;
	server.use(
		http.get("*/api/todo", () => HttpResponse.json(tasks)),
		http.post("*/api/todo", async ({ request }) => {
			if (++attempts === 1) return HttpResponse.json({}, { status: 400 });
			const task = { ...((await request.json()) as { label: string }), id: "1", user: "public", checked: false };
			tasks.push(task);
			return HttpResponse.json(task, { status: 201 });
		})
	);
	render(
		<QueryClientProvider client={client}>
			<PublicBoard />
		</QueryClientProvider>
	);
	const input = screen.getByRole("textbox", { name: "New task" });
	await user.type(input, "  Review  {Enter}");
	const submit = screen.getByRole("button", { name: "Add task" });
	await vi.waitFor(() => {
		expect(attempts).toBe(1);
		expect(submit.hasAttribute("disabled")).toBe(false);
	});
	expect((input as HTMLInputElement).value).toBe("  Review  ");
	await user.click(submit);
	expect(await screen.findByText("Review")).toBeTruthy();
	expect((input as HTMLInputElement).value).toBe("");
	expect(tasks).toHaveLength(1);
	client.clear();
}, 10000);
