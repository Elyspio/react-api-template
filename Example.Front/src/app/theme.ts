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
 * One theme, two color schemes (MUI CSS variables): light and dark.
 * The board surfaces use the matching tokens of index.scss. The active scheme is chosen with useColorScheme() and persisted by MUI.
 */
export const theme = createTheme({
	cssVariables: { colorSchemeSelector: "class" },
	shape: { borderRadius: 8 },
	typography,
	colorSchemes: {
		light: {
			palette: {
				primary: { main: "#4942C6", contrastText: "#FFFFFF" },
				secondary: { main: "#BDBAFF", contrastText: "#202640" },
				error: { main: "#B42343" },
				background: { default: "#F3F5FB", paper: "#FFFFFF" },
				text: { primary: "#202640", secondary: "#59627A" },
				divider: "rgba(23, 51, 45, 0.14)",
			},
		},
		dark: {
			palette: {
				primary: { main: "#BDBAFF", contrastText: "#161929" },
				secondary: { main: "#F0C24A", contrastText: "#161929" },
				error: { main: "#F07A8E" },
				background: { default: "#161929", paper: "#202538" },
				text: { primary: "#F5F6FF", secondary: "#B7BFD6" },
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
