import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getJokeOfTheDayOptions } from "@apis/backend";
import "./JokeOfTheDay.scss";

/**
 * Joke of the day: a read-only query. The API caches it until midnight, so the front keeps it for an hour.
 * Its failures (502 when the provider is down) are shown here instead of a toast.
 */
export function JokeOfTheDay() {
	const joke = useQuery({ ...getJokeOfTheDayOptions(), staleTime: 60 * 60 * 1000, retry: false, meta: { silent: true } });
	const [revealed, setRevealed] = useState(false);

	return (
		<aside className="Joke" aria-label="Joke of the day" aria-busy={joke.isPending}>
			{joke.isPending && <p className="Joke-muted">Fetching today's joke</p>}
			{joke.isError && <p className="Joke-muted">No joke today. The joke provider isn't responding.</p>}
			{joke.data && (
				<>
					<p className="Joke-text">{joke.data.text}</p>
					{joke.data.punchline &&
						(revealed ? (
							<p className="Joke-punchline">{joke.data.punchline}</p>
						) : (
							<button type="button" onClick={() => setRevealed(true)}>
								Show punchline
							</button>
						))}
				</>
			)}
		</aside>
	);
}
