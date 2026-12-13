import { useState } from "react";
import People from "@mui/icons-material/PeopleAltOutlined";
import Lock from "@mui/icons-material/LockOutlined";
import { JokeOfTheDay } from "@/features/joke/JokeOfTheDay";
import { TodoBoard } from "@/features/todos/components/Todo";
import { type Board, usePublicBoard, useUserBoard } from "@/features/todos/queries/useBoard";
import "./Workspace.scss";

export function Workspace() {
	const [active, setActive] = useState<Board>("public");
	const boards = { public: usePublicBoard(), user: useUserBoard() };
	return (
		<main className="Workspace">
			<nav aria-label="Task lists">
				{(["public", "user"] as const).map((mode) => {
					const list = boards[mode].todos.data;
					return (
						<button key={mode} aria-pressed={active === mode} onClick={() => setActive(mode)}>
							{mode === "public" ? <People /> : <Lock />}
							{mode === "public" ? "Shared" : "My tasks"}
							{list && <span title="Open tasks">{list.filter((t) => !t.checked).length}</span>}
						</button>
					);
				})}
			</nav>
			<div className="Lists">
				{(["public", "user"] as const).map((mode) => (
					<div key={mode} hidden={mode !== active}>
						<TodoBoard mode={mode} board={boards[mode]} />
					</div>
				))}
			</div>
			<details>
				<summary>Joke of the day</summary>
				<JokeOfTheDay />
			</details>
		</main>
	);
}
