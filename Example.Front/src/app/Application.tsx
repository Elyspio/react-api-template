import DarkModeOutlined from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlined from "@mui/icons-material/LightModeOutlined";
import { Button, IconButton, Tooltip, useColorScheme } from "@mui/material";
import { useAuth } from "react-oidc-context";
import { useLiveStatus, type LiveStatus } from "@/features/todos/connection.store";
import "./Application.scss";
import { Workspace } from "./Workspace";

const liveText: Record<LiveStatus, string> = {
	connecting: "Connecting to live updates",
	live: "Live",
	offline: "Live updates paused, retrying",
};

function Application() {
	const auth = useAuth();
	const { version } = window.example.config;
	const { mode, systemMode, setMode } = useColorScheme();
	const scheme = mode === "system" ? systemMode : mode;
	const next = scheme === "dark" ? "light" : "dark";
	const live = useLiveStatus((state) => state.status);

	const profile = auth.user?.profile;
	const userName = [profile?.preferred_username, profile?.name, profile?.sub].find((value) => typeof value === "string" && value.length > 0);

	return (
		<div className="Application">
			<header className="Masthead">
				<div className="Masthead-title">
					<h1>
						<svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
							<rect width="32" height="32" rx="10" fill="var(--accent)" />
							<path d="m7 16 6 6 12-13" stroke="var(--sheet)" fill="none" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
						</svg>
						Tasks
					</h1>
					{userName && <p>{userName}</p>}
				</div>

				<div className="Masthead-status">
					<output className={`Live Live--${live}`}>{liveText[live]}</output>
				</div>

				<div className="Masthead-actions">
					<Tooltip title={`Switch to ${next} theme`}>
						<IconButton aria-label={`Switch to ${next} theme`} onClick={() => setMode(next)}>
							{scheme === "dark" ? <LightModeOutlined /> : <DarkModeOutlined />}
						</IconButton>
					</Tooltip>
					<Button variant="outlined" color="inherit" onClick={() => void auth.signoutRedirect()}>
						Sign out
					</Button>
				</div>
			</header>

			<Workspace />
			{version && <footer className="Version">Build {version}</footer>}
		</div>
	);
}

export default Application;
