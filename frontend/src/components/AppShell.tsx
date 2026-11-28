import { Link, useRouterState } from "@tanstack/react-router";
import {
	Activity,
	Bell,
	ExternalLink,
	GitBranch,
	KeyRound,
	Menu,
	Monitor,
	Moon,
	PanelLeftClose,
	PanelLeftOpen,
	Pause,
	Play,
	Radio,
	RefreshCw,
	ScrollText,
	Send,
	Sun,
	Terminal,
	X,
} from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useTelemetry } from "../lib/telemetry-context";
import type { ThemeMode } from "../lib/types";
import { ApiKeyDialog } from "./ApiKeyDialog";
import { LogInspectorDialog } from "./LogInspectorDialog";
import { TestLogDialog } from "./TestLogDialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Separator } from "./ui/separator";
import { Switch } from "./ui/switch";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "./ui/tooltip";

const THEME_OPTIONS: Array<{
	value: ThemeMode;
	label: string;
	icon: typeof Sun;
}> = [
	{ value: "system", label: "System", icon: Terminal },
	{ value: "light", label: "Light", icon: Sun },
	{ value: "dark", label: "Dark", icon: Moon },
];

const ROUTE_TITLES: Record<string, string> = {
	"/": "Overview",
	"/monitors": "Monitors",
	"/logs": "Log Explorer",
};

export function AppShell({ children }: { children: ReactNode }) {
	const {
		monitors,
		totalLogs,
		sseState,
		streamPaused,
		toggleStream,
		errorToastEnabled,
		toggleErrorToasts,
		theme,
		setTheme,
		apiKey,
		setApiKeyDialogOpen,
		setTestLogDialogOpen,
		refreshAll,
		backendVersion,
	} = useTelemetry();

	const pathname = useRouterState({
		select: (s) => s.location.pathname,
	});
	const pageTitle = ROUTE_TITLES[pathname] ?? "Telemetry";

	const [collapsed, setCollapsed] = useState(false);
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [refreshing, setRefreshing] = useState(false);

	const drawerRef = useRef<HTMLDialogElement>(null);
	const drawerId = useId();
	const errorSwitchId = useId();
	const pressedOutsideRef = useRef(false);

	const activeMonitors = monitors.filter((m) => m.active);
	const upMonitors = activeMonitors.filter(
		(m) => m.latest_check?.is_up === true,
	).length;
	const downMonitors = activeMonitors.filter(
		(m) => m.latest_check?.is_up === false,
	).length;

	useEffect(() => {
		const drawer = drawerRef.current;
		if (!drawer) {
			return;
		}
		if (drawerOpen && !drawer.open) {
			drawer.showModal();
		} else if (!drawerOpen && drawer.open) {
			drawer.close();
		}
	}, [drawerOpen]);

	useEffect(() => {
		const drawer = drawerRef.current;
		if (!drawer) {
			return;
		}
		const isOutside = (e: PointerEvent) => {
			const rect = drawer.getBoundingClientRect();
			return e.clientX > rect.right;
		};
		const onPointerDown = (e: PointerEvent) => {
			pressedOutsideRef.current = isOutside(e);
		};
		const onPointerUp = (e: PointerEvent) => {
			if (pressedOutsideRef.current && isOutside(e)) {
				setDrawerOpen(false);
			}
			pressedOutsideRef.current = false;
		};
		drawer.addEventListener("pointerdown", onPointerDown);
		drawer.addEventListener("pointerup", onPointerUp);
		return () => {
			drawer.removeEventListener("pointerdown", onPointerDown);
			drawer.removeEventListener("pointerup", onPointerUp);
		};
	}, []);

	const handleRefresh = async () => {
		setRefreshing(true);
		try {
			await refreshAll();
		} finally {
			setRefreshing(false);
		}
	};

	const streamBadgeVariant =
		sseState === "live"
			? "success"
			: sseState === "paused"
				? "outline"
				: "warning";

	const streamLabel =
		sseState === "live"
			? "Live SSE"
			: sseState === "paused"
				? "Paused"
				: sseState === "reconnecting"
					? "Reconnecting"
					: "Connecting";

	const navItems = [
		{
			to: "/",
			label: "Overview",
			icon: Radio,
			badge: undefined as string | undefined,
			alertDot: false,
		},
		{
			to: "/monitors",
			label: "Monitors",
			icon: Monitor,
			badge: String(monitors.length),
			alertDot: downMonitors > 0,
		},
		{
			to: "/logs",
			label: "Log Explorer",
			icon: ScrollText,
			badge: totalLogs > 999 ? "999+" : String(totalLogs),
			alertDot: false,
		},
	] as const;

	const renderSidebarContent = (
		isCompact: boolean,
		closeDrawer?: () => void,
	) => (
		<div className="flex h-full flex-col">
			<div
				className={`flex h-14 items-center border-b border-sidebar-border px-3 ${isCompact ? "justify-center" : "justify-between"}`}
			>
				<Link
					to="/"
					onClick={closeDrawer}
					className="flex items-center gap-2.5 text-sidebar-foreground no-underline"
				>
					<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
						<Activity className="size-4" aria-hidden="true" />
					</span>
					{!isCompact ? (
						<span className="min-w-0">
							<span className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
								Kuzunoha
								{backendVersion ? (
									<span className="rounded border border-border px-1 py-0.2 font-mono text-[10px] font-normal text-muted-foreground">
										v{backendVersion}
									</span>
								) : null}
							</span>
							<span className="block truncate text-[11px] text-muted-foreground">
								Telemetry Console
							</span>
						</span>
					) : null}
				</Link>

				{closeDrawer ? (
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						autoFocus
						onClick={closeDrawer}
						aria-label="Close navigation menu"
					>
						<X aria-hidden="true" />
					</Button>
				) : null}
			</div>

			<div className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
				<nav aria-label={closeDrawer ? "Mobile" : "Primary"}>
					{!isCompact ? (
						<div className="mb-2 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
							Observability
						</div>
					) : null}
					<ul className="m-0 list-none space-y-1 p-0">
						{navItems.map((item) => {
							const Icon = item.icon;
							const isActive =
								item.to === "/"
									? pathname === "/"
									: pathname.startsWith(item.to);

							const linkEl = (
								<Link
									to={item.to}
									activeOptions={{ exact: item.to === "/" }}
									onClick={closeDrawer}
									className={`relative flex h-9 items-center rounded-md px-2.5 text-sm font-medium no-underline transition-colors ${
										isCompact ? "justify-center" : "justify-between"
									} ${
										isActive
											? "bg-sidebar-accent text-sidebar-accent-foreground font-semibold"
											: "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
									}`}
								>
									<span className="flex items-center gap-2.5 leading-none">
										<Icon className="size-4 shrink-0" aria-hidden="true" />
										{!isCompact ? <span>{item.label}</span> : null}
									</span>
									{!isCompact && item.badge !== undefined ? (
										<span className="flex items-center gap-1.5">
											{item.alertDot ? (
												<>
													<span
														className="size-1.5 rounded-full bg-[var(--down)]"
														aria-hidden="true"
													/>
													<span className="sr-only">
														Down monitors detected
													</span>
												</>
											) : null}
											<span className="kz-count-pill bg-background/80 text-muted-foreground">
												{item.badge}
											</span>
										</span>
									) : null}
								</Link>
							);

							return (
								<li key={item.to}>
									{isCompact ? (
										<Tooltip>
											<TooltipTrigger asChild>{linkEl}</TooltipTrigger>
											<TooltipContent side="right">{item.label}</TooltipContent>
										</Tooltip>
									) : (
										linkEl
									)}
								</li>
							);
						})}
					</ul>
				</nav>

				<Separator />

				{!isCompact ? (
					<div className="space-y-3 px-2">
						<div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
							Telemetry Controls
						</div>

						<div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
							<label
								htmlFor={errorSwitchId}
								className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground"
							>
								<Bell
									className="size-3.5 text-muted-foreground"
									aria-hidden="true"
								/>
								<span>Error Toasts</span>
							</label>
							<Switch
								id={errorSwitchId}
								checked={errorToastEnabled}
								onCheckedChange={toggleErrorToasts}
							/>
						</div>

						<button
							type="button"
							onClick={() => {
								closeDrawer?.();
								setApiKeyDialogOpen(true);
							}}
							className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-left text-xs transition-colors hover:bg-accent"
						>
							<span className="flex items-center gap-2 font-medium">
								<KeyRound
									className={`size-3.5 ${apiKey ? "text-[var(--up)]" : "text-[var(--warn)]"}`}
									aria-hidden="true"
								/>
								<span>API Key</span>
							</span>
							<span className="font-mono text-[11px] text-muted-foreground">
								{apiKey ? "Configured" : "Not set"}
							</span>
						</button>
					</div>
				) : (
					<div className="flex flex-col items-center gap-2">
						<Tooltip>
							<TooltipTrigger asChild>
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									onClick={toggleErrorToasts}
									aria-label={
										errorToastEnabled
											? "Disable error toast alerts"
											: "Enable error toast alerts"
									}
								>
									<Bell
										className={
											errorToastEnabled
												? "text-foreground"
												: "text-muted-foreground opacity-50"
										}
										aria-hidden="true"
									/>
								</Button>
							</TooltipTrigger>
							<TooltipContent side="right">
								{errorToastEnabled ? "Error Toasts: On" : "Error Toasts: Off"}
							</TooltipContent>
						</Tooltip>

						<Tooltip>
							<TooltipTrigger asChild>
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									onClick={() => setApiKeyDialogOpen(true)}
									aria-label="Configure API Key"
								>
									<KeyRound
										className={
											apiKey ? "text-[var(--up)]" : "text-[var(--warn)]"
										}
										aria-hidden="true"
									/>
								</Button>
							</TooltipTrigger>
							<TooltipContent side="right">
								{apiKey ? "API Key Set" : "Set API Key"}
							</TooltipContent>
						</Tooltip>
					</div>
				)}
			</div>

			<div className="border-t border-sidebar-border p-2.5">
				{!isCompact ? (
					<fieldset className="m-0 grid grid-cols-3 gap-1 rounded-lg border border-border bg-background p-1">
						<legend className="sr-only">Theme mode</legend>
						{THEME_OPTIONS.map((opt) => {
							const Icon = opt.icon;
							const selected = theme === opt.value;
							return (
								<button
									key={opt.value}
									type="button"
									onClick={() => setTheme(opt.value)}
									aria-pressed={selected}
									className={`flex h-7 cursor-pointer items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors ${
										selected
											? "bg-primary text-primary-foreground shadow-xs"
											: "text-muted-foreground hover:text-foreground"
									}`}
								>
									<Icon className="size-3.5" aria-hidden="true" />
									<span>{opt.label}</span>
								</button>
							);
						})}
					</fieldset>
				) : (
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								className="w-full"
								onClick={() =>
									setTheme(
										theme === "system"
											? "dark"
											: theme === "dark"
												? "light"
												: "system",
									)
								}
								aria-label={`Switch theme (current: ${theme})`}
							>
								{theme === "dark" ? (
									<Moon aria-hidden="true" />
								) : theme === "light" ? (
									<Sun aria-hidden="true" />
								) : (
									<Terminal aria-hidden="true" />
								)}
							</Button>
						</TooltipTrigger>
						<TooltipContent side="right">Theme: {theme}</TooltipContent>
					</Tooltip>
				)}
			</div>
		</div>
	);

	return (
		<TooltipProvider>
			<div className="flex min-h-dvh bg-background text-foreground">
				<a href="#main-content" className="skip-link">
					Skip to main content
				</a>

				{/* Desktop Collapsible Sidebar */}
				<motion.aside
					initial={false}
					animate={{ width: collapsed ? 68 : 248 }}
					transition={{ duration: 0.18, ease: "easeOut" }}
					className="sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex"
				>
					{renderSidebarContent(collapsed)}
				</motion.aside>

				{/* Mobile Slide-Over Drawer using native <dialog> */}
				<dialog
					ref={drawerRef}
					id={drawerId}
					aria-label="Navigation drawer"
					onClose={() => setDrawerOpen(false)}
					className="kz-drawer lg:hidden"
				>
					{renderSidebarContent(false, () => setDrawerOpen(false))}
				</dialog>

				{/* Main Workspace Column */}
				<div className="flex min-w-0 flex-1 flex-col">
					<header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6">
						<div className="flex min-w-0 items-center gap-2.5">
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								className="lg:hidden"
								onClick={() => setDrawerOpen(true)}
								aria-label="Open navigation menu"
								aria-expanded={drawerOpen}
								aria-controls={drawerId}
							>
								<Menu aria-hidden="true" />
							</Button>

							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								className="hidden lg:inline-flex"
								onClick={() => setCollapsed((prev) => !prev)}
								aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
							>
								{collapsed ? (
									<PanelLeftOpen aria-hidden="true" />
								) : (
									<PanelLeftClose aria-hidden="true" />
								)}
							</Button>

							<Separator
								orientation="vertical"
								className="hidden h-4 sm:block"
							/>

							<div className="flex min-w-0 items-center gap-2">
								<span className="truncate text-sm font-semibold text-foreground">
									{pageTitle}
								</span>
								<output aria-live="polite" className="inline-flex shrink-0">
									<Badge variant={streamBadgeVariant} className="gap-1.5">
										<span
											className={`kz-live-dot ${sseState === "live" ? "kz-live-dot--active" : ""}`}
											aria-hidden="true"
										/>
										<span className="sm:hidden">
											{sseState === "live" ? "Live" : streamLabel}
										</span>
										<span className="hidden sm:inline">{streamLabel}</span>
									</Badge>
								</output>
							</div>
						</div>

						<div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={toggleStream}
								aria-label={streamPaused ? "Resume stream" : "Pause stream"}
							>
								{streamPaused ? (
									<>
										<Play aria-hidden="true" />
										<span className="hidden md:inline">Resume</span>
									</>
								) : (
									<>
										<Pause aria-hidden="true" />
										<span className="hidden md:inline">Pause</span>
									</>
								)}
							</Button>

							<Button
								type="button"
								variant="outline"
								size="icon-sm"
								onClick={() => void handleRefresh()}
								disabled={refreshing}
								aria-label="Refresh telemetry data"
							>
								<RefreshCw
									className={refreshing ? "animate-spin" : ""}
									aria-hidden="true"
								/>
							</Button>

							<Button
								type="button"
								size="sm"
								onClick={() => setTestLogDialogOpen(true)}
							>
								<Send aria-hidden="true" />
								<span>Test Log</span>
							</Button>
						</div>
					</header>

					<main
						id="main-content"
						tabIndex={-1}
						className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 lg:px-8"
					>
						{children}
					</main>

					<footer className="mt-auto border-t border-border bg-card/40">
						<div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-8">
							<div className="space-y-2 lg:col-span-5">
								<div className="flex items-center gap-2">
									<span className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
										<Activity className="size-3.5" aria-hidden="true" />
									</span>
									<span className="text-sm font-semibold text-foreground">
										Kuzunoha
									</span>
									{backendVersion ? (
										<Badge variant="outline" className="font-mono text-[10px]">
											v{backendVersion}
										</Badge>
									) : null}
								</div>
								<p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
									Self-hosted real-time uptime &amp; log telemetry dashboard.
								</p>
							</div>

							<div className="grid grid-cols-2 gap-6 text-xs sm:grid-cols-3 lg:col-span-7">
								<div className="space-y-2">
									<div className="font-semibold text-foreground">Console</div>
									<ul className="m-0 list-none space-y-1.5 p-0 text-muted-foreground">
										<li>
											<Link to="/" className="hover:text-foreground">
												Overview
											</Link>
										</li>
										<li>
											<Link to="/monitors" className="hover:text-foreground">
												Monitors
											</Link>
										</li>
										<li>
											<Link to="/logs" className="hover:text-foreground">
												Log Explorer
											</Link>
										</li>
									</ul>
								</div>

								<div className="space-y-2">
									<div className="font-semibold text-foreground">
										Live Pipeline
									</div>
									<ul className="m-0 list-none space-y-1.5 p-0 font-mono text-[11px] text-muted-foreground kz-tabular">
										<li>
											SSE:{" "}
											<span className="text-foreground">{streamLabel}</span>
										</li>
										<li>
											Monitors:{" "}
											<span className="text-foreground">
												{upMonitors}/{activeMonitors.length} UP
											</span>
										</li>
										<li>
											Logs:{" "}
											<span className="text-foreground">
												{totalLogs.toLocaleString()}
											</span>
										</li>
									</ul>
								</div>

								<div className="col-span-2 space-y-2 sm:col-span-1">
									<div className="font-semibold text-foreground">Resources</div>
									<ul className="m-0 list-none space-y-1.5 p-0 text-muted-foreground">
										<li>
											<a
												href="/api/v1/health"
												target="_blank"
												rel="noreferrer"
												className="inline-flex items-center gap-1 hover:text-foreground"
											>
												API Health
												<ExternalLink className="size-3" aria-hidden="true" />
											</a>
										</li>
										<li>
											<a
												href="https://github.com/AndraZero121/kuzunoha"
												target="_blank"
												rel="noreferrer"
												className="inline-flex items-center gap-1 hover:text-foreground"
											>
												<GitBranch className="size-3" aria-hidden="true" />
												GitHub Repository
											</a>
										</li>
										<li>
											<button
												type="button"
												onClick={() => setApiKeyDialogOpen(true)}
												className="cursor-pointer hover:text-foreground"
											>
												{apiKey ? "Manage API Key" : "Configure API Key"}
											</button>
										</li>
									</ul>
								</div>
							</div>
						</div>

						<div className="border-t border-border/70">
							<div className="mx-auto flex max-w-7xl items-center justify-center px-4 py-3 text-center text-xs text-muted-foreground sm:px-6 lg:px-8">
								<span>
									Made with ❤️ from{" "}
									<a
										href="https://github.com/AndraZero121"
										target="_blank"
										rel="noreferrer"
										className="font-medium text-foreground underline-offset-4 hover:underline"
									>
										AndraZero121
									</a>
								</span>
							</div>
						</div>
					</footer>
				</div>

				<ApiKeyDialog />
				<TestLogDialog />
				<LogInspectorDialog />
			</div>
		</TooltipProvider>
	);
}
