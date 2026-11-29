import { Link, useRouterState } from "@tanstack/react-router";
import {
	BellRing,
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
	Sparkles,
	Sun,
	Terminal,
	X,
} from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useTelemetry } from "../lib/telemetry-context";
import type { ThemeMode } from "../lib/types";
import { ApiKeyDialog } from "./ApiKeyDialog";
import { InfoHint } from "./InfoHint";
import { LogInspectorDialog } from "./LogInspectorDialog";
import { TestLogDialog } from "./TestLogDialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Separator } from "./ui/separator";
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
	{ value: "system", label: "Sistem", icon: Terminal },
	{ value: "light", label: "Terang", icon: Sun },
	{ value: "dark", label: "Gelap", icon: Moon },
];

const ROUTE_META: Record<string, { title: string; subtitle: string }> = {
	"/": {
		title: "Overview",
		subtitle: "Ringkasan kesehatan endpoint & log real-time",
	},
	"/stream": {
		title: "Live Stream",
		subtitle: "Tail log real-time via Server-Sent Events",
	},
	"/monitors": {
		title: "Monitors",
		subtitle: "Kelola endpoint HTTP/HTTPS & inspeksi SSL",
	},
	"/logs": {
		title: "Logs & Tiket",
		subtitle: "Pencarian SQLite, korelasi Trace/Ticket ID & ekspor",
	},
	"/notifications": {
		title: "Notifications",
		subtitle: "Webhook Discord otomatis & pengumuman insiden manual",
	},
	"/digest": {
		title: "AI Resume",
		subtitle: "Ringkasan eksekutif AI & pengiriman email SMTP terjadwal",
	},
};

export function AppShell({ children }: { children: ReactNode }) {
	const {
		monitors,
		totalLogs,
		sseState,
		streamPaused,
		toggleStream,
		theme,
		setTheme,
		apiKey,
		apiKeyMode,
		apiKeySource,
		apiKeyMasked,
		setApiKeyDialogOpen,
		setTestLogDialogOpen,
		refreshAll,
		backendVersion,
	} = useTelemetry();

	const pathname = useRouterState({
		select: (s) => s.location.pathname,
	});
	const routeMeta = ROUTE_META[pathname] ?? {
		title: "Telemetri",
		subtitle: "Konsol observabilitas Kuzunoha",
	};

	const [collapsed, setCollapsed] = useState(false);
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [refreshing, setRefreshing] = useState(false);

	const drawerRef = useRef<HTMLDialogElement>(null);
	const drawerId = useId();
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
				? "Dijeda"
				: sseState === "reconnecting"
					? "Menyambung..."
					: "Menghubungkan";

	const navGroups = [
		{
			heading: "Observability",
			items: [
				{
					to: "/",
					label: "Overview",
					icon: Radio,
					badge: undefined as string | undefined,
					alertDot: false,
				},
				{
					to: "/stream",
					label: "Live Stream",
					icon: Terminal,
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
					label: "Logs & Tiket",
					icon: ScrollText,
					badge: totalLogs > 999 ? "999+" : String(totalLogs),
					alertDot: false,
				},
			],
		},
		{
			heading: "Otomasi & AI",
			items: [
				{
					to: "/notifications",
					label: "Notifications",
					icon: BellRing,
					badge: undefined as string | undefined,
					alertDot: false,
				},
				{
					to: "/digest",
					label: "AI Resume",
					icon: Sparkles,
					badge: undefined as string | undefined,
					alertDot: false,
				},
			],
		},
	] as const;

	const keyStatusLabel = apiKey
		? apiKeyMode === "env"
			? `Terhubung (${apiKeySource})`
			: "Manual Key"
		: "Belum Diatur";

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
					<img
						src="/kuzunoha.webp"
						alt={isCompact ? "Kuzunoha" : ""}
						width={32}
						height={32}
						decoding="async"
						className="size-8 shrink-0 rounded-lg border border-border/70 bg-white object-cover shadow-xs"
					/>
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
								Observability Console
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
						aria-label="Tutup menu navigasi"
					>
						<X aria-hidden="true" />
					</Button>
				) : null}
			</div>

			<div className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
				<nav
					aria-label={closeDrawer ? "Menu Mobile" : "Navigasi Utama"}
					className="space-y-4"
				>
					{navGroups.map((group) => (
						<div key={group.heading}>
							{!isCompact ? (
								<div className="mb-2 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
									{group.heading}
								</div>
							) : null}
							<ul className="m-0 list-none space-y-1 p-0">
								{group.items.map((item) => {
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
																Ada monitor yang sedang down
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
													<TooltipContent side="right">
														{item.label}
													</TooltipContent>
												</Tooltip>
											) : (
												linkEl
											)}
										</li>
									);
								})}
							</ul>
						</div>
					))}
				</nav>

				<Separator />

				{!isCompact ? (
					<div className="space-y-2.5 px-2">
						<div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
							<span>Koneksi API</span>
							<InfoHint
								label="Penjelasan koneksi INGEST_API_KEY"
								title="Koneksi .env INGEST_API_KEY"
								description="Secara default UI menyinkronkan kunci otentikasi dari file .env di root project agar Test Log dan perubahan monitor/tiket langsung bekerja."
							/>
						</div>

						<button
							type="button"
							onClick={() => {
								closeDrawer?.();
								setApiKeyDialogOpen(true);
							}}
							className="flex w-full cursor-pointer flex-col gap-1 rounded-lg border border-border bg-card px-3 py-2 text-left text-xs transition-colors hover:bg-accent"
						>
							<div className="flex w-full items-center justify-between gap-2">
								<span className="flex items-center gap-1.5 font-medium">
									<KeyRound
										className={`size-3.5 ${apiKey ? "text-[var(--up)]" : "text-[var(--warn)]"}`}
										aria-hidden="true"
									/>
									<span>INGEST_API_KEY</span>
								</span>
								<span
									className={`size-2 rounded-full ${apiKey ? "bg-[var(--up)]" : "bg-[var(--warn)]"}`}
									aria-hidden="true"
								/>
							</div>
							<div className="flex w-full items-center justify-between font-mono text-[11px] text-muted-foreground">
								<span>{keyStatusLabel}</span>
								{apiKeyMasked ? <span>{apiKeyMasked}</span> : null}
							</div>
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
									onClick={() => setApiKeyDialogOpen(true)}
									aria-label="Konfigurasi INGEST_API_KEY"
								>
									<KeyRound
										className={
											apiKey ? "text-[var(--up)]" : "text-[var(--warn)]"
										}
										aria-hidden="true"
									/>
								</Button>
							</TooltipTrigger>
							<TooltipContent side="right">{keyStatusLabel}</TooltipContent>
						</Tooltip>
					</div>
				)}
			</div>

			<div className="border-t border-sidebar-border p-2.5">
				{!isCompact ? (
					<fieldset className="m-0 grid grid-cols-3 gap-1 rounded-lg border border-border bg-background p-1">
						<legend className="sr-only">Mode tema tampilan</legend>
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
								aria-label={`Ubah tema (saat ini: ${theme})`}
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
						<TooltipContent side="right">Tema: {theme}</TooltipContent>
					</Tooltip>
				)}
			</div>
		</div>
	);

	return (
		<TooltipProvider>
			<div className="flex min-h-dvh bg-background text-foreground">
				<a href="#main-content" className="skip-link">
					Lewati ke konten utama
				</a>

				{/* Desktop Collapsible Sidebar */}
				<motion.aside
					initial={false}
					animate={{ width: collapsed ? 68 : 252 }}
					transition={{ duration: 0.18, ease: "easeOut" }}
					className="sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex"
				>
					{renderSidebarContent(collapsed)}
				</motion.aside>

				{/* Mobile Slide-Over Drawer using native <dialog> */}
				<dialog
					ref={drawerRef}
					id={drawerId}
					aria-label="Drawer navigasi"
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
								aria-label="Buka menu navigasi"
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
								aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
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
									{routeMeta.title}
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
								<span className="hidden md:inline-flex">
									<InfoHint
										label="Status koneksi live stream SSE"
										title="Aliran Telemetri SSE Real-Time"
										description="Menunjukkan status koneksi Server-Sent Events (/api/v1/stream). Saat hijau (Live SSE), log masuk dan status monitor diperbarui instan tanpa reload halaman."
									/>
								</span>
							</div>
						</div>

						<div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={toggleStream}
								aria-label={streamPaused ? "Lanjutkan stream" : "Jeda stream"}
							>
								{streamPaused ? (
									<>
										<Play aria-hidden="true" />
										<span className="hidden md:inline">Lanjutkan</span>
									</>
								) : (
									<>
										<Pause aria-hidden="true" />
										<span className="hidden md:inline">Jeda</span>
									</>
								)}
							</Button>

							<Button
								type="button"
								variant="outline"
								size="icon-sm"
								onClick={() => void handleRefresh()}
								disabled={refreshing}
								aria-label="Muat ulang data telemetri"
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
								aria-label="Send test log"
							>
								<Send aria-hidden="true" />
								<span className="hidden sm:inline">Test Log</span>
							</Button>
						</div>
					</header>

					<main
						id="main-content"
						tabIndex={-1}
						className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8"
					>
						{children}
					</main>

					<footer className="mt-auto border-t border-border bg-card/40">
						<div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-8">
							<div className="space-y-2 lg:col-span-5">
								<div className="flex items-center gap-2">
									<img
										src="/kuzunoha.webp"
										alt=""
										width={24}
										height={24}
										loading="lazy"
										decoding="async"
										className="size-6 shrink-0 rounded-md border border-border/70 bg-white object-cover"
									/>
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
									Konsol observabilitas self-hosted untuk pemantauan uptime,
									sertifikat SSL, tiket insiden log, dan ringkasan AI.
								</p>
							</div>

							<div className="grid grid-cols-2 gap-6 text-xs sm:grid-cols-3 lg:col-span-7">
								<div className="space-y-2">
									<div className="font-semibold text-foreground">Navigasi</div>
									<ul className="m-0 list-none space-y-1.5 p-0 text-muted-foreground">
										<li>
											<Link to="/" className="hover:text-foreground">
												Overview
											</Link>
										</li>
										<li>
											<Link to="/stream" className="hover:text-foreground">
												Live Stream
											</Link>
										</li>
										<li>
											<Link to="/monitors" className="hover:text-foreground">
												Monitors
											</Link>
										</li>
										<li>
											<Link to="/logs" className="hover:text-foreground">
												Logs &amp; Tiket
											</Link>
										</li>
										<li>
											<Link
												to="/notifications"
												className="hover:text-foreground"
											>
												Notifications
											</Link>
										</li>
										<li>
											<Link to="/digest" className="hover:text-foreground">
												AI Resume
											</Link>
										</li>
									</ul>
								</div>

								<div className="space-y-2">
									<div className="font-semibold text-foreground">
										Status Pipeline
									</div>
									<ul className="m-0 list-none space-y-1.5 p-0 font-mono text-[11px] text-muted-foreground kz-tabular">
										<li>
											SSE:{" "}
											<span className="text-foreground">{streamLabel}</span>
										</li>
										<li>
											Monitor:{" "}
											<span className="text-foreground">
												{upMonitors}/{activeMonitors.length} UP
											</span>
										</li>
										<li>
											Log Tersimpan:{" "}
											<span className="text-foreground">
												{totalLogs.toLocaleString()}
											</span>
										</li>
										<li>
											API Key:{" "}
											<span className="text-foreground">{keyStatusLabel}</span>
										</li>
									</ul>
								</div>

								<div className="col-span-2 space-y-2 sm:col-span-1">
									<div className="font-semibold text-foreground">Tautan</div>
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
												Repositori GitHub
											</a>
										</li>
										<li>
											<button
												type="button"
												onClick={() => setApiKeyDialogOpen(true)}
												className="cursor-pointer hover:text-foreground"
											>
												Kelola INGEST_API_KEY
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
