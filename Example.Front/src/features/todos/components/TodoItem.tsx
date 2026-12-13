import type { Todo } from "@apis/backend";
import type { Board } from "@/features/todos/queries/useBoard";

interface TodoItemProps {
	data: Todo;
	mode: Board;
	onToggle: (id: Todo["id"]) => void;
	onRemove: (id: Todo["id"]) => void;
}

/** Author shown on the shared board. Anonymous tasks of older versions are stored as "public". */
const authorOf = (todo: Todo) => (todo.user && todo.user !== "public" ? todo.user : undefined);

export function TodoItem({ data, mode, onToggle, onRemove }: TodoItemProps) {
	const author = mode === "public" ? authorOf(data) : undefined;

	return (
		<li className={`Task${data.checked ? " is-done" : ""}`}>
			<label className="Task-check">
				<input type="checkbox" checked={data.checked} aria-label={data.label} onChange={() => onToggle(data.id)} />
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d="M5 12.5l4.5 4.5L19 7" />
				</svg>
			</label>

			<div className="Task-text">
				<span className="Task-label">{data.label}</span>
				{author && <span className="Task-meta">Added by {author}</span>}
			</div>

			<button type="button" className="Task-delete" aria-label={`Delete ${data.label}`} title="Delete" onClick={() => onRemove(data.id)}>
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d="M6 6l12 12M18 6L6 18" />
				</svg>
			</button>
		</li>
	);
}
