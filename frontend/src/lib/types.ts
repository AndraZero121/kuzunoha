export interface HealthResponse {
	status: string;
	version: string;
}

export interface DashboardConfigResponse {
	version: string;
	api_key_configured: boolean;
	api_key_source: ".env" | "env" | "default" | string;
	api_key_masked: string;
	sync_enabled: boolean;
	ingest_api_key: string | null;
}

export type ApiKeyMode = "env" | "manual";

export interface LogRecord {
	id: number;
	service: string;
	level: string;
	message: string;
	metadata: string | null;
	ticket_id: string | null;
	trace_id: string | null;
	environment: string | null;
	host: string | null;
	created_at: string;
}

export interface LogsResponse {
	logs: LogRecord[];
	total: number;
	level_counts: Record<string, number>;
}

export interface TicketRecord {
	ticket_id: string;
	title: string;
	service: string;
	severity: string;
	status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED" | string;
	environment: string | null;
	hit_count: number;
	notes: string | null;
	created_at: string;
	updated_at: string;
	resolved_at: string | null;
}

export interface TicketsResponse {
	tickets: TicketRecord[];
	total: number;
	status_counts: Record<string, number>;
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
	ticket_id: string | null;
	trace_id: string | null;
	environment: string | null;
	host: string | null;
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

export interface NotificationChannelView {
	id: number;
	name: string;
	kind: string;
	webhook_masked: string;
	enabled: boolean;
	notify_down: boolean;
	notify_recovery: boolean;
	notify_ssl: boolean;
	notify_error_logs: boolean;
	cooldown_secs: number;
	created_at: string;
}

export interface NotificationDeliveryRecord {
	id: number;
	channel_id: number | null;
	channel_name: string;
	event_type: string;
	summary: string;
	status: string;
	response_code: number | null;
	error_message: string | null;
	delivered_at: string;
}

export interface NotificationsResponse {
	channels: NotificationChannelView[];
	deliveries: NotificationDeliveryRecord[];
	has_env_webhook: boolean;
}

export interface DigestRecord {
	id: number;
	window_hours: number;
	provider: string;
	model: string;
	title: string;
	summary_markdown: string;
	summary_html: string;
	emailed_to: string | null;
	status: string;
	error_message: string | null;
	created_at: string;
}

export interface DigestSettingsView {
	ai_provider: string;
	ai_base_url: string;
	ai_model: string;
	ai_language: string;
	has_ai_key: boolean;
	ai_key_masked: string | null;
	smtp_host: string;
	smtp_port: number;
	smtp_username: string;
	has_smtp_password: boolean;
	smtp_from: string;
	mailer_to: string;
	schedule_hours: number;
}

export interface DigestOverviewResponse {
	settings: DigestSettingsView;
	smtp_configured: boolean;
	digests: DigestRecord[];
}

export type ThemeMode = "system" | "light" | "dark";
export type StreamStatus = "connecting" | "live" | "paused" | "reconnecting";
