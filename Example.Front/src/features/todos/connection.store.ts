import { create } from "zustand";

/** State of the realtime channel (SignalR) that refreshes the boards. */
export type LiveStatus = "connecting" | "live" | "offline";

export const useLiveStatus = create<{ status: LiveStatus; set: (status: LiveStatus) => void }>()((set) => ({
	status: "connecting",
	set: (status) => set({ status }),
}));
