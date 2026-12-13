import { z } from "zod";

export const todoSchema = z.object({
	label: z.string().trim().min(1, "Enter a task label.").max(200, "Use at most 200 characters."),
});
