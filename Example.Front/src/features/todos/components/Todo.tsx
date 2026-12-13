import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { type Board, type BoardState, usePublicBoard } from "@/features/todos/queries/useBoard";
import { usePreferences } from "@/features/todos/preferences.store";
import { todoSchema } from "../todo.schema";
import { TodoItem } from "./TodoItem";
import "./Todo.scss";

/** Shared backlog, visible to everyone. */
export function PublicBoard() {
	return <TodoBoard mode={"public"} board={usePublicBoard()} />;
}

const copy: Record<Board, { title: string; description: string }> = {
	public: { title: "Shared tasks", description: "Everyone signed in sees and edits these tasks." },
	user: { title: "My tasks", description: "Only you can see these." },
};

/** Above this count the progress is a plain bar, below it one segment per task. */
const maxSegments = 24;

type TodoBoardProps = {
	mode: Board;
	board: BoardState;
};

export function TodoBoard({ mode, board }: TodoBoardProps) {
	const todos = board.todos.data ?? [];
	const hideCompleted = usePreferences((state) => state.hideCompleted[mode]);
	const toggleHideCompleted = usePreferences((state) => state.toggleHideCompleted);
	const visibleTodos = hideCompleted ? todos.filter((todo) => !todo.checked) : todos;
	const doneCount = todos.filter((todo) => todo.checked).length;
	const { title, description } = copy[mode];
	const inputId = `new-task-${mode}`;

	const {
		register,
		handleSubmit,
		resetField,
		formState: { errors, isSubmitting },
	} = useForm({
		resolver: zodResolver(todoSchema),
		defaultValues: { label: "" },
	});

	const add = handleSubmit(async ({ label }) => {
		if (board.isAdding) return;
		try {
			await board.add(label);
			resetField("label");
		} catch {
			// The query client displays the API error. Keep the draft for correction.
		}
	});
	const busy = isSubmitting || board.isAdding;

	return (
		<section className={`Board Board--${mode}`} aria-labelledby={`${inputId}-title`} aria-busy={board.todos.isFetching}>
			<header className="Board-header">
				<div>
					<h2 id={`${inputId}-title`}>{title}</h2>
					<p>{description}</p>
				</div>
				<p className="Board-count">
					{todos.length === 0 ? null : (
						<>
							<strong>{doneCount}</strong> of {todos.length} done
						</>
					)}
				</p>
			</header>

			{todos.length > 0 && (
				<div className={`Progress${todos.length > maxSegments ? " Progress--bar" : ""}`} aria-hidden="true">
					{todos.length > maxSegments ? (
						<span className="Progress-fill" style={{ width: `${(doneCount / todos.length) * 100}%` }} />
					) : (
						todos.map((todo, index) => <span key={todo.id} className={index < doneCount ? "is-done" : undefined} />)
					)}
				</div>
			)}

			<form className="Board-add" onSubmit={add} noValidate>
				<label className="visually-hidden" htmlFor={inputId}>
					New task
				</label>
				<input
					id={inputId}
					readOnly={busy}
					placeholder={mode === "public" ? "Add a shared task" : "Add a private task"}
					autoComplete="off"
					aria-invalid={!!errors.label}
					aria-describedby={errors.label ? `${inputId}-error` : undefined}
					{...register("label")}
				/>
				<button type="submit" disabled={busy}>
					Add task
				</button>
				{errors.label && (
					<p className="Board-error" id={`${inputId}-error`}>
						{errors.label.message}
					</p>
				)}
			</form>

			<ul className="Board-list">
				{visibleTodos.map((row) => (
					<TodoItem key={row.id} mode={mode} data={row} onToggle={board.toggle} onRemove={board.remove} />
				))}
			</ul>

			{board.todos.isPending && <output>Loading tasks…</output>}
			{board.todos.isError && (
				<p role="alert">
					Couldn’t refresh tasks. <button onClick={() => void board.todos.refetch()}>Try again</button>
				</p>
			)}
			{visibleTodos.length === 0 && board.todos.isSuccess && (
				<div className="Board-empty">
					<p>{todos.length === 0 ? "No tasks yet." : "Every task is done."}</p>
					<p>{todos.length === 0 ? "Type a task above and press Enter." : "Show completed tasks to reopen one."}</p>
				</div>
			)}

			{doneCount > 0 && (
				<footer className="Board-footer">
					<button type="button" aria-pressed={hideCompleted} aria-label="Hide completed tasks" onClick={() => toggleHideCompleted(mode)}>
						{hideCompleted ? `Show ${doneCount} done` : "Hide completed tasks"}
					</button>
				</footer>
			)}
		</section>
	);
}
