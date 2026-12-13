import { Chip, Container, Stack, Typography } from "@mui/material";
import Grid from "@mui/material/Grid";
import "./Workspace.scss";
import { useAuth } from "react-oidc-context";
import { JokeOfTheDay } from "@/features/joke/JokeOfTheDay";
import { PublicBoard, UserBoard } from "@/features/todos/components/Todo";

export const Workspace = () => {
	const auth = useAuth();
	const logged = auth.isAuthenticated;
	const profile = auth.user?.profile;
	const userName = (typeof profile?.preferred_username === "string" && profile.preferred_username) || (typeof profile?.name === "string" && profile.name) || "you";

	return (
		<Container className={"Workspace"} maxWidth={"xl"}>
			<Stack className={"hero"} spacing={1.15}>
				<Typography variant={"overline"} className={"hero-kicker"}>
					Task board
				</Typography>
				<Typography variant={"h4"}>Keep priorities visible and moving</Typography>
				<Typography
					sx={{
						color: "text.secondary",
						maxWidth: 700,
					}}
				>
					Use the public board for shared items and your personal board for focused execution.
				</Typography>
				<Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
					<Chip label={"Public board enabled"} variant={"outlined"} />
					{logged && <Chip label={`Connected as ${userName}`} color={"primary"} variant={"outlined"} />}
				</Stack>
			</Stack>

			<JokeOfTheDay />

			<Grid
				container
				spacing={{ xs: 2, md: 2.5 }}
				sx={{
					alignItems: "stretch",
				}}
			>
				<Grid size={logged ? { xs: 12, xl: 6 } : 12}>
					<PublicBoard />
				</Grid>
				{logged && (
					<Grid size={{ xs: 12, xl: 6 }}>
						<UserBoard />
					</Grid>
				)}
			</Grid>
		</Container>
	);
};
