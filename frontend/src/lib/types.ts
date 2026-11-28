export interface HealthResponse {
	status: string;
	version: string;
}

export interface LogRecord {
	id: number;
	service: string;
	level: string;
	message: string;
	metadata: string | null;
	created_at: string;
}

export interface LogsResponse {
	logs: LogRecord[];
	total: number;
	level_counts: Record<string, number>;
}

export interface UptimeCheckRecord {
	id: number;
	monitor_id: number;
	is_up: boolean;
	status_code: number;
	latency_ms: number;
	ssl_days_remaining: number | null;
	error_message: string | null;
	checked_at: string;
}

export interface MonitorTarget {
	id: number;
	name: string;
	url: string;
	active: boolean;
}

export interface MonitorSummary extends MonitorTarget {
	uptime_pct: number | null;
	avg_latency_ms: number | null;
	latest_check: UptimeCheckRecord | null;
	recent_checks: UptimeCheckRecord[];
}

export interface MonitorsResponse {
	monitors: MonitorSummary[];
}

export interface StoredLogPayload {
	service: string;
	level: string;
	message: string;
	metadata: string | null;
	timestamp: string;
}

export interface UptimeEventPayload {
	monitor_id: number;
	name: string;
	target: string;
	is_up: boolean;
	status: number;
	latency_ms: number;
	ssl_days_remaining: number | null;
	error: string | null;
	checked_at: string;
}

export type TelemetryEvent =
	| { type: "Log"; payload: StoredLogPayload }
	| { type: "Uptime"; payload: UptimeEventPayload };

export type ThemeMode = "system" | "light" | "dark";
export type StreamStatus = "connecting" | "live" | "paused" | "reconnecting";
