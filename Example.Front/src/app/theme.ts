import { createTheme, type Components, type Theme } from "@mui/material/styles";

/** Display face for titles and counts, text face for everything else. Both loaded in index.scss. */
export const fonts = {
	display: "'Bricolage Grotesque', 'Segoe UI', sans-serif",
	text: "'Instrument Sans', 'Segoe UI', sans-serif",
} as const;

const typography = {
	fontFamily: fonts.text,
	h1: { fontFamily: fonts.display, fontWeight: 760, letterSpacing: "-0.035em" },
	h2: { fontFamily: fonts.display, fontWeight: 720, letterSpacing: "-0.03em" },
	h3: { fontFamily: fonts.display, fontWeight: 700, letterSpacing: "-0.02em" },
	button: { fontWeight: 600, textTransform: "none", letterSpacing: 0 },
} as const;

// Overrides read the palette through the CSS variables: they follow the active color scheme without re-rendering
const components: Components<Theme> = {
	MuiButton: {
		defaultProps: { disableElevation: true },
		styleOverrides: {
			root: { borderRadius: 8, paddingInline: "0.9rem" },
		},
	},
	MuiPaper: {
		styleOverrides: {
			root: { backgroundImage: "none" },
		},
	},
};

/**
 * One theme, two color schemes (MUI CSS variables): "lichen" by day, "pine" by night.
 * The board surfaces use the matching tokens of index.scss. The active scheme is chosen with useColorScheme() and persisted by MUI.
 */
export const theme = createTheme({
	cssVariables: { colorSchemeSelector: "class" },
	shape: { borderRadius: 8 },
	typography,
	colorSchemes: {
		light: {
			palette: {
				primary: { main: "#17332D", contrastText: "#F4F6F1" },
				secondary: { main: "#E8B21F", contrastText: "#17332D" },
				error: { main: "#B42343" },
				background: { default: "#E9ECE4", paper: "#F7F8F4" },
				text: { primary: "#17332D", secondary: "#56706A" },
				divider: "rgba(23, 51, 45, 0.14)",
			},
		},
		dark: {
			palette: {
				primary: { main: "#A9D3C2", contrastText: "#0F1A17" },
				secondary: { main: "#F0C24A", contrastText: "#0F1A17" },
				error: { main: "#F07A8E" },
				background: { default: "#0F1A17", paper: "#15241F" },
				text: { primary: "#E2EAE0", secondary: "#93A99F" },
				divider: "rgba(226, 234, 224, 0.14)",
			},
		},
	},
	components,
});

/** Color scheme forced by the URL (`?theme=light|dark`), applied once at startup. */
export const getUrlColorScheme = () => {
	const value = new URL(window.location.href).searchParams.get("theme");
	return value === "light" || value === "dark" ? value : undefined;
};
