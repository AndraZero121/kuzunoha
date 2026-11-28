import { TanStackDevtools } from "@tanstack/react-devtools";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { MotionConfig } from "motion/react";
import { AppShell } from "../components/AppShell";
import { TelemetryProvider } from "../lib/telemetry-context";
import "../styles.css";

export const Route = createRootRoute({
	component: RootComponent,
});

function RootComponent() {
	return (
		<MotionConfig reducedMotion="user">
			<TelemetryProvider>
				<AppShell>
					<Outlet />
				</AppShell>
				<TanStackDevtools
					config={{
						position: "bottom-left",
					}}
					plugins={[
						{
							name: "TanStack Router",
							render: <TanStackRouterDevtoolsPanel />,
						},
					]}
				/>
			</TelemetryProvider>
		</MotionConfig>
	);
}
