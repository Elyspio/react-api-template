import { JokeOfTheDay } from "@/features/joke/JokeOfTheDay";
import { PublicBoard, UserBoard } from "@/features/todos/components/Todo";
import "./Workspace.scss";

/** The shared board takes the wide column, the personal notebook the narrow one. */
export const Workspace = () => (
	<main className="Workspace">
		<PublicBoard />
		<UserBoard />
		<JokeOfTheDay />
	</main>
);
