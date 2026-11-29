import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	ApiError,
	fetchDashboardConfig,
	fetchHealth,
	fetchLogs,
	fetchMonitors,
} from "./api";
import { notify } from "./toast";
import type {
	ApiKeyMode,
	LogRecord,
	MonitorSummary,
	StreamStatus,
	TelemetryEvent,
	ThemeMode,
	UptimeCheckRecord,
} from "./types";

const API_KEY_STORAGE = "kuzunoha.apiKey";
const API_KEY_MODE_STORAGE = "kuzunoha.apiKeyMode";
const THEME_STORAGE = "kuzunoha.theme";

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
	theme: ThemeMode;
	setTheme: (theme: ThemeMode) => void;
	apiKey: string;
	apiKeyMode: ApiKeyMode;
	apiKeySource: string;
	apiKeyMasked: string;
	envSyncEnabled: boolean;
	envHasKey: boolean;
	setApiKey: (key: string) => void;
	syncEnvKey: () => Promise<boolean>;
	apiKeyDialogOpen: boolean;
	setApiKeyDialogOpen: (open: boolean) => void;
	testLogDialogOpen: boolean;
	setTestLogDialogOpen: (open: boolean) => void;
	inspectedLog: LogRecord | null;
	setInspectedLog: (log: LogRecord | null) => void;
	refreshAll: () => Promise<void>;
	refreshMonitors: () => Promise<void>;
	refreshLogs: () => Promise<void>;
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

function readInitialKeyMode(): ApiKeyMode {
	if (typeof window === "undefined") {
		return "env";
	}
	const saved = window.localStorage.getItem(API_KEY_MODE_STORAGE);
	return saved === "manual" ? "manual" : "env";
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
	const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);

	const [apiKeyMode, setApiKeyMode] = useState<ApiKeyMode>(readInitialKeyMode);
	const [apiKey, setApiKeyState] = useState(() => {
		if (typeof window === "undefined") {
			return "";
		}
		if (readInitialKeyMode() === "manual") {
			return window.localStorage.getItem(API_KEY_STORAGE) ?? "";
		}
		return "";
	});
	const [apiKeySource, setApiKeySource] = useState<string>(".env");
	const [apiKeyMasked, setApiKeyMasked] = useState<string>("");
	const [envSyncEnabled, setEnvSyncEnabled] = useState<boolean>(true);
	const [envKeyCache, setEnvKeyCache] = useState<string | null>(null);

	const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false);
	const [testLogDialogOpen, setTestLogDialogOpen] = useState(false);
	const [inspectedLog, setInspectedLog] = useState<LogRecord | null>(null);

	const prevUpMapRef = useRef<Map<number, boolean>>(new Map());
	const warnedSslRef = useRef<Set<number>>(new Set());
	const liveLogSeqRef = useRef(-1);
	const wasReconnectingRef = useRef(false);
	const apiKeyModeRef = useRef<ApiKeyMode>(apiKeyMode);

	useEffect(() => {
		apiKeyModeRef.current = apiKeyMode;
	}, [apiKeyMode]);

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
		setApiKeyMode("manual");
		apiKeyModeRef.current = "manual";
		if (typeof window !== "undefined") {
			window.localStorage.setItem(API_KEY_MODE_STORAGE, "manual");
			if (trimmed) {
				window.localStorage.setItem(API_KEY_STORAGE, trimmed);
			} else {
				window.localStorage.removeItem(API_KEY_STORAGE);
			}
		}
	}, []);

	const syncEnvKey = useCallback(async (): Promise<boolean> => {
		try {
			const cfg = await fetchDashboardConfig();
			setApiKeySource(cfg.api_key_source);
			setApiKeyMasked(cfg.api_key_masked);
			setEnvSyncEnabled(cfg.sync_enabled);
			setEnvKeyCache(cfg.ingest_api_key);

			if (cfg.sync_enabled && cfg.ingest_api_key) {
				setApiKeyState(cfg.ingest_api_key);
				setApiKeyMode("env");
				apiKeyModeRef.current = "env";
				if (typeof window !== "undefined") {
					window.localStorage.setItem(API_KEY_MODE_STORAGE, "env");
					window.localStorage.removeItem(API_KEY_STORAGE);
				}
				return true;
			}
			return false;
		} catch {
			return false;
		}
	}, []);

	const handleApiError = useCallback(
		(err: unknown, title = "Permintaan Gagal") => {
			if (err instanceof ApiError) {
				if (err.status === 401) {
					notify.error(
						"INGEST_API_KEY tidak cocok atau belum disetel. Hubungkan dari .env atau periksa API Key.",
						"Akses Ditolak (401)",
					);
					setApiKeyDialogOpen(true);
					return;
				}
				notify.error(err.message, title);
				return;
			}
			const msg =
				err instanceof Error
					? err.message
					: "Terjadi kesalahan jaringan tak terduga";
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

	const refreshLogs = useCallback(async () => {
		const logRes = await fetchLogs({ limit: 100 });
		setLogs(logRes.logs);
		setTotalLogs(logRes.total);
		setLevelCounts(logRes.level_counts);
	}, []);

	const refreshAll = useCallback(async () => {
		try {
			const [health, config, monitorRes, logRes] = await Promise.all([
				fetchHealth(),
				fetchDashboardConfig().catch(() => null),
				fetchMonitors(),
				fetchLogs({ limit: 100 }),
			]);
			setBackendVersion(health.version);

			if (config) {
				setApiKeySource(config.api_key_source);
				setApiKeyMasked(config.api_key_masked);
				setEnvSyncEnabled(config.sync_enabled);
				setEnvKeyCache(config.ingest_api_key);

				if (
					apiKeyModeRef.current === "env" &&
					config.sync_enabled &&
					config.ingest_api_key
				) {
					setApiKeyState(config.ingest_api_key);
				}
			}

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
			handleApiError(err, "Gagal Memuat Data Telemetri");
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
					"Koneksi stream telemetri real-time tersambung kembali",
					"Stream Terhubung",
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
						ticket_id: parsed.payload.ticket_id ?? null,
						trace_id: parsed.payload.trace_id ?? null,
						environment: parsed.payload.environment ?? null,
						host: parsed.payload.host ?? null,
						created_at: parsed.payload.timestamp,
					};
					setLogs((prev) => [record, ...prev].slice(0, 250));
					setTotalLogs((prev) => prev + 1);
					setLevelCounts((prev) => ({
						...prev,
						[record.level]: (prev[record.level] ?? 0) + 1,
					}));
					if (record.level === "ERROR" || record.level === "FATAL") {
						const ticketNote = record.ticket_id ? ` · ${record.ticket_id}` : "";
						notify.error(
							`[${record.service}] ${record.message}`,
							`${record.level} Log${ticketNote}`,
						);
					}
				} else if (parsed.type === "Uptime") {
					const payload = parsed.payload;
					const prevUp = prevUpMapRef.current.get(payload.monitor_id);
					if (prevUp === undefined && !payload.is_up) {
						notify.error(
							`${payload.name} tidak terjangkau (${payload.error ?? `HTTP ${payload.status}`})`,
							"Monitor Down",
						);
					} else if (prevUp === true && !payload.is_up) {
						notify.error(
							`${payload.name} mengalami DOWN (${payload.error ?? `HTTP ${payload.status}`})`,
							"Gangguan Terdeteksi",
						);
					} else if (prevUp === false && payload.is_up) {
						notify.success(
							`${payload.name} pulih (HTTP ${payload.status}, ${payload.latency_ms} ms)`,
							"Monitor Pulih",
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
							`${payload.name} sertifikat SSL ${
								payload.ssl_days_remaining < 0
									? `kedaluwarsa ${Math.abs(payload.ssl_days_remaining)} hari lalu`
									: `berakhir dalam ${payload.ssl_days_remaining} hari`
							}`,
							"Peringatan SSL",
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
					? "Live SSE stream dijeda sementara. Klik Lanjutkan untuk menyambung ulang."
					: "Menyambung ulang live SSE stream...",
				next ? "Stream Dijeda" : "Stream Aktif",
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
				theme,
				setTheme,
				apiKey,
				apiKeyMode,
				apiKeySource,
				apiKeyMasked,
				envSyncEnabled,
				envHasKey: Boolean(envSyncEnabled && envKeyCache),
				setApiKey,
				syncEnvKey,
				apiKeyDialogOpen,
				setApiKeyDialogOpen,
				testLogDialogOpen,
				setTestLogDialogOpen,
				inspectedLog,
				setInspectedLog,
				refreshAll,
				refreshMonitors,
				refreshLogs,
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
