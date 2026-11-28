import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";
import { ApiError, fetchHealth, fetchLogs, fetchMonitors } from "./api";
import { notify } from "./toast";
import type {
	LogRecord,
	MonitorSummary,
	StreamStatus,
	TelemetryEvent,
	ThemeMode,
	UptimeCheckRecord,
} from "./types";

const API_KEY_STORAGE = "kuzunoha.apiKey";
const THEME_STORAGE = "kuzunoha.theme";
const ERROR_TOAST_STORAGE = "kuzunoha.errorToasts";

interface TelemetryContextValue {
	monitors: MonitorSummary[];
	logs: LogRecord[];
	totalLogs: number;
	levelCounts: Record<string, number>;
	loading: boolean;
	backendVersion: string | null;
	sseState: StreamStatus;
	streamPaused: boolean;
	toggleStream: () => void;
	errorToastEnabled: boolean;
	toggleErrorToasts: () => void;
	theme: ThemeMode;
	setTheme: (theme: ThemeMode) => void;
	apiKey: string;
	setApiKey: (key: string) => void;
	apiKeyDialogOpen: boolean;
	setApiKeyDialogOpen: (open: boolean) => void;
	testLogDialogOpen: boolean;
	setTestLogDialogOpen: (open: boolean) => void;
	inspectedLog: LogRecord | null;
	setInspectedLog: (log: LogRecord | null) => void;
	refreshAll: () => Promise<void>;
	refreshMonitors: () => Promise<void>;
	handleApiError: (err: unknown, title?: string) => void;
}

const TelemetryContext = createContext<TelemetryContextValue | null>(null);

function readInitialTheme(): ThemeMode {
	if (typeof window === "undefined") {
		return "system";
	}
	const saved = window.localStorage.getItem(THEME_STORAGE);
	if (saved === "light" || saved === "dark" || saved === "system") {
		return saved;
	}
	return "system";
}

function applyThemeToDocument(theme: ThemeMode) {
	if (typeof document === "undefined") {
		return;
	}
	const root = document.documentElement;
	if (theme === "system") {
		delete root.dataset.theme;
	} else {
		root.dataset.theme = theme;
	}
}

export function TelemetryProvider({ children }: { children: ReactNode }) {
	const [monitors, setMonitors] = useState<MonitorSummary[]>([]);
	const [logs, setLogs] = useState<LogRecord[]>([]);
	const [totalLogs, setTotalLogs] = useState(0);
	const [levelCounts, setLevelCounts] = useState<Record<string, number>>({});
	const [loading, setLoading] = useState(true);
	const [backendVersion, setBackendVersion] = useState<string | null>(null);

	const [streamPaused, setStreamPaused] = useState(false);
	const [sseState, setSseState] = useState<StreamStatus>("connecting");
	const [errorToastEnabled, setErrorToastEnabled] = useState(() => {
		if (typeof window === "undefined") {
			return true;
		}
		return window.localStorage.getItem(ERROR_TOAST_STORAGE) !== "false";
	});
	const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
	const [apiKey, setApiKeyState] = useState(() => {
		if (typeof window === "undefined") {
			return "";
		}
		return window.localStorage.getItem(API_KEY_STORAGE) ?? "";
	});

	const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false);
	const [testLogDialogOpen, setTestLogDialogOpen] = useState(false);
	const [inspectedLog, setInspectedLog] = useState<LogRecord | null>(null);

	const prevUpMapRef = useRef<Map<number, boolean>>(new Map());
	const warnedSslRef = useRef<Set<number>>(new Set());
	const liveLogSeqRef = useRef(-1);
	const errorToastRef = useRef(errorToastEnabled);
	const wasReconnectingRef = useRef(false);

	useEffect(() => {
		errorToastRef.current = errorToastEnabled;
	}, [errorToastEnabled]);

	useEffect(() => {
		applyThemeToDocument(theme);
		if (typeof window === "undefined") {
			return;
		}
		window.localStorage.setItem(THEME_STORAGE, theme);

		if (theme !== "system") {
			return;
		}
		const media = window.matchMedia("(prefers-color-scheme: dark)");
		const handleChange = () => {
			applyThemeToDocument("system");
		};
		media.addEventListener("change", handleChange);
		return () => media.removeEventListener("change", handleChange);
	}, [theme]);

	const setTheme = useCallback((next: ThemeMode) => {
		setThemeState(next);
	}, []);

	const setApiKey = useCallback((key: string) => {
		const trimmed = key.trim();
		setApiKeyState(trimmed);
		if (typeof window !== "undefined") {
			if (trimmed) {
				window.localStorage.setItem(API_KEY_STORAGE, trimmed);
			} else {
				window.localStorage.removeItem(API_KEY_STORAGE);
			}
		}
	}, []);

	const toggleErrorToasts = useCallback(() => {
		setErrorToastEnabled((prev) => {
			const next = !prev;
			if (typeof window !== "undefined") {
				window.localStorage.setItem(ERROR_TOAST_STORAGE, String(next));
			}
			notify.info(
				next
					? "ERROR/FATAL log toast notifications enabled"
					: "ERROR/FATAL log toast notifications muted",
				"Alert Preferences",
			);
			return next;
		});
	}, []);

	const handleApiError = useCallback(
		(err: unknown, title = "Request Error") => {
			if (err instanceof ApiError) {
				if (err.status === 401) {
					notify.error(
						"API key missing or invalid. Enter your INGEST_API_KEY to continue.",
						"Unauthorized (401)",
					);
					setApiKeyDialogOpen(true);
					return;
				}
				notify.error(err.message, title);
				return;
			}
			const msg =
				err instanceof Error ? err.message : "Unexpected network error";
			notify.error(msg, title);
		},
		[],
	);

	const refreshMonitors = useCallback(async () => {
		const data = await fetchMonitors();
		for (const m of data.monitors) {
			if (m.latest_check) {
				prevUpMapRef.current.set(m.id, m.latest_check.is_up);
			}
		}
		setMonitors(data.monitors);
	}, []);

	const refreshAll = useCallback(async () => {
		try {
			const [health, monitorRes, logRes] = await Promise.all([
				fetchHealth(),
				fetchMonitors(),
				fetchLogs({ limit: 100 }),
			]);
			setBackendVersion(health.version);
			for (const m of monitorRes.monitors) {
				if (m.latest_check) {
					prevUpMapRef.current.set(m.id, m.latest_check.is_up);
				}
			}
			setMonitors(monitorRes.monitors);
			setLogs(logRes.logs);
			setTotalLogs(logRes.total);
			setLevelCounts(logRes.level_counts);
		} catch (err) {
			handleApiError(err, "Failed to Load Telemetry");
		} finally {
			setLoading(false);
		}
	}, [handleApiError]);

	useEffect(() => {
		void refreshAll();
	}, [refreshAll]);

	useEffect(() => {
		if (streamPaused) {
			setSseState("paused");
			return;
		}

		setSseState("connecting");
		const source = new EventSource("/api/v1/stream");

		source.onopen = () => {
			setSseState("live");
			if (wasReconnectingRef.current) {
				wasReconnectingRef.current = false;
				notify.success(
					"Real-time telemetry stream restored",
					"Stream Connected",
				);
			}
		};

		source.onerror = () => {
			wasReconnectingRef.current = true;
			setSseState("reconnecting");
		};

		source.onmessage = (event) => {
			try {
				const parsed = JSON.parse(event.data) as TelemetryEvent;
				if (parsed.type === "Log") {
					const seq = liveLogSeqRef.current;
					liveLogSeqRef.current -= 1;
					const record: LogRecord = {
						id: seq,
						service: parsed.payload.service,
						level: parsed.payload.level,
						message: parsed.payload.message,
						metadata: parsed.payload.metadata,
						created_at: parsed.payload.timestamp,
					};
					setLogs((prev) => [record, ...prev].slice(0, 250));
					setTotalLogs((prev) => prev + 1);
					setLevelCounts((prev) => ({
						...prev,
						[record.level]: (prev[record.level] ?? 0) + 1,
					}));
					if (
						errorToastRef.current &&
						(record.level === "ERROR" || record.level === "FATAL")
					) {
						notify.error(
							`[${record.service}] ${record.message}`,
							`${record.level} Log`,
						);
					}
				} else if (parsed.type === "Uptime") {
					const payload = parsed.payload;
					const prevUp = prevUpMapRef.current.get(payload.monitor_id);
					if (prevUp === undefined && !payload.is_up) {
						notify.error(
							`${payload.name} is unreachable (${payload.error ?? `HTTP ${payload.status}`})`,
							"Monitor Down",
						);
					} else if (prevUp === true && !payload.is_up) {
						notify.error(
							`${payload.name} went DOWN (${payload.error ?? `HTTP ${payload.status}`})`,
							"Outage Detected",
						);
					} else if (prevUp === false && payload.is_up) {
						notify.success(
							`${payload.name} recovered (HTTP ${payload.status}, ${payload.latency_ms} ms)`,
							"Monitor Recovered",
						);
					}
					prevUpMapRef.current.set(payload.monitor_id, payload.is_up);

					if (
						payload.ssl_days_remaining !== null &&
						payload.ssl_days_remaining <= 14 &&
						!warnedSslRef.current.has(payload.monitor_id)
					) {
						warnedSslRef.current.add(payload.monitor_id);
						notify.warning(
							`${payload.name} SSL certificate ${
								payload.ssl_days_remaining < 0
									? `expired ${Math.abs(payload.ssl_days_remaining)}d ago`
									: `expires in ${payload.ssl_days_remaining}d`
							}`,
							"SSL Expiry Warning",
						);
					} else if (
						payload.ssl_days_remaining !== null &&
						payload.ssl_days_remaining > 14
					) {
						warnedSslRef.current.delete(payload.monitor_id);
					}

					const newCheck: UptimeCheckRecord = {
						id: Date.now(),
						monitor_id: payload.monitor_id,
						is_up: payload.is_up,
						status_code: payload.status,
						latency_ms: payload.latency_ms,
						ssl_days_remaining: payload.ssl_days_remaining,
						error_message: payload.error,
						checked_at: payload.checked_at,
					};

					setMonitors((prev) => {
						const idx = prev.findIndex((m) => m.id === payload.monitor_id);
						if (idx === -1) {
							void refreshMonitors();
							return prev;
						}
						return prev.map((monitor) => {
							if (monitor.id !== payload.monitor_id) {
								return monitor;
							}
							const recent = [...monitor.recent_checks, newCheck].slice(-24);
							const upCount = recent.filter((c) => c.is_up).length;
							const uptimePct =
								Math.round((upCount / recent.length) * 10000) / 100;
							const avgLatency = Math.round(
								recent.reduce((sum, c) => sum + c.latency_ms, 0) /
									recent.length,
							);
							return {
								...monitor,
								latest_check: newCheck,
								recent_checks: recent,
								uptime_pct: uptimePct,
								avg_latency_ms: avgLatency,
							};
						});
					});
				}
			} catch {
				// Abaikan event non-JSON
			}
		};

		return () => {
			source.close();
		};
	}, [streamPaused, refreshMonitors]);

	const toggleStream = useCallback(() => {
		setStreamPaused((prev) => {
			const next = !prev;
			notify.info(
				next
					? "Live SSE stream paused. Click Resume Stream to reconnect."
					: "Resuming live SSE telemetry stream...",
				next ? "Stream Paused" : "Stream Resumed",
			);
			return next;
		});
	}, []);

	return (
		<TelemetryContext.Provider
			value={{
				monitors,
				logs,
				totalLogs,
				levelCounts,
				loading,
				backendVersion,
				sseState,
				streamPaused,
				toggleStream,
				errorToastEnabled,
				toggleErrorToasts,
				theme,
				setTheme,
				apiKey,
				setApiKey,
				apiKeyDialogOpen,
				setApiKeyDialogOpen,
				testLogDialogOpen,
				setTestLogDialogOpen,
				inspectedLog,
				setInspectedLog,
				refreshAll,
				refreshMonitors,
				handleApiError,
			}}
		>
			{children}
		</TelemetryContext.Provider>
	);
}

export function useTelemetry(): TelemetryContextValue {
	const ctx = useContext(TelemetryContext);
	if (!ctx) {
		throw new Error("useTelemetry must be used within TelemetryProvider");
	}
	return ctx;
}
