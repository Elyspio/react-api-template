import { defineConfig } from "@playwright/test";

const baseURL = process.env.CI ? "http://127.0.0.1:4177" : "https://127.0.0.1:4177";
export default defineConfig({
	testDir: "./e2e",
	use: { baseURL, ignoreHTTPSErrors: true },
	webServer: {
		command: "pnpm exec vp preview --host 127.0.0.1 --port 4177 --strictPort",
		url: baseURL,
		ignoreHTTPSErrors: true,
	},
});
