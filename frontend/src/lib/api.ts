import type {
	DashboardConfigResponse,
	DigestOverviewResponse,
	DigestRecord,
	DigestSettingsView,
	HealthResponse,
	LogsResponse,
	MonitorsResponse,
	MonitorTarget,
	NotificationChannelView,
	NotificationsResponse,
	TelemetryEvent,
	TicketRecord,
	TicketsResponse,
} from "./types";

export class ApiError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = "ApiError";
		this.status = status;
	}
}

function authHeaders(apiKey: string, json = true): Record<string, string> {
	return json
		? { "Content-Type": "application/json", "x-api-key": apiKey }
		: { "x-api-key": apiKey };
}

async function parseErrorMessage(res: Response): Promise<string> {
	const text = await res.text();
	if (!text) {
		return `Request failed with status ${res.status}`;
	}
	try {
		const json = JSON.parse(text) as { error?: string };
		return json.error || text;
	} catch {
		return text;
	}
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
	const res = await fetch(url, init);
	if (!res.ok) {
		const message = await parseErrorMessage(res);
		throw new ApiError(res.status, message);
	}
	return (await res.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
	return requestJson<HealthResponse>("/api/v1/health");
}

export function fetchDashboardConfig(): Promise<DashboardConfigResponse> {
	return requestJson<DashboardConfigResponse>("/api/v1/config");
}

export function fetchMonitors(): Promise<MonitorsResponse> {
	return requestJson<MonitorsResponse>("/api/v1/monitors");
}

export function buildLogQueryString(params?: {
	limit?: number;
	level?: string;
	service?: string;
	ticket_id?: string;
	trace_id?: string;
	environment?: string;
	q?: string;
	format?: "ndjson" | "csv";
}): string {
	const search = new URLSearchParams();
	if (params?.limit) {
		search.set("limit", String(params.limit));
	}
	if (params?.level && params.level !== "ALL") {
		search.set("level", params.level);
	}
	if (params?.service) {
		search.set("service", params.service);
	}
	if (params?.ticket_id) {
		search.set("ticket_id", params.ticket_id);
	}
	if (params?.trace_id) {
		search.set("trace_id", params.trace_id);
	}
	if (params?.environment) {
		search.set("environment", params.environment);
	}
	if (params?.q) {
		search.set("q", params.q);
	}
	if (params?.format) {
		search.set("format", params.format);
	}
	return search.toString();
}

export function fetchLogs(params?: {
	limit?: number;
	level?: string;
	service?: string;
	ticket_id?: string;
	trace_id?: string;
	environment?: string;
	q?: string;
}): Promise<LogsResponse> {
	const qs = buildLogQueryString(params);
	return requestJson<LogsResponse>(`/api/v1/logs${qs ? `?${qs}` : ""}`);
}

export function fetchTickets(params?: {
	limit?: number;
	status?: string;
	service?: string;
	q?: string;
}): Promise<TicketsResponse> {
	const search = new URLSearchParams();
	if (params?.limit) {
		search.set("limit", String(params.limit));
	}
	if (params?.status && params.status !== "ALL") {
		search.set("status", params.status);
	}
	if (params?.service) {
		search.set("service", params.service);
	}
	if (params?.q) {
		search.set("q", params.q);
	}
	const qs = search.toString();
	return requestJson<TicketsResponse>(`/api/v1/tickets${qs ? `?${qs}` : ""}`);
}

export function updateTicket(
	apiKey: string,
	ticketId: string,
	payload: { status?: string; notes?: string },
): Promise<TicketRecord> {
	return requestJson<TicketRecord>(
		`/api/v1/tickets/${encodeURIComponent(ticketId)}`,
		{
			method: "PATCH",
			headers: authHeaders(apiKey),
			body: JSON.stringify(payload),
		},
	);
}

export function createMonitor(
	apiKey: string,
	payload: { name: string; url: string; active?: boolean },
): Promise<MonitorTarget> {
	return requestJson<MonitorTarget>("/api/v1/monitors", {
		method: "POST",
		headers: authHeaders(apiKey),
		body: JSON.stringify(payload),
	});
}

export function updateMonitor(
	apiKey: string,
	id: number,
	payload: { name?: string; url?: string; active?: boolean },
): Promise<MonitorTarget> {
	return requestJson<MonitorTarget>(`/api/v1/monitors/${id}`, {
		method: "PATCH",
		headers: authHeaders(apiKey),
		body: JSON.stringify(payload),
	});
}

export async function deleteMonitor(apiKey: string, id: number): Promise<void> {
	const res = await fetch(`/api/v1/monitors/${id}`, {
		method: "DELETE",
		headers: authHeaders(apiKey, false),
	});
	if (!res.ok) {
		throw new ApiError(res.status, await parseErrorMessage(res));
	}
}

export function triggerMonitorCheck(
	apiKey: string,
	id: number,
): Promise<TelemetryEvent> {
	return requestJson<TelemetryEvent>(`/api/v1/monitors/${id}/check`, {
		method: "POST",
		headers: authHeaders(apiKey, false),
	});
}

export function sendIngestLog(
	apiKey: string,
	payload: {
		service: string;
		level: string;
		message: string;
		metadata?: unknown;
		ticket_id?: string;
		trace_id?: string;
		environment?: string;
		host?: string;
	},
): Promise<{ accepted: boolean; ticket_id: string | null; timestamp: string }> {
	return requestJson("/api/v1/ingest", {
		method: "POST",
		headers: authHeaders(apiKey),
		body: JSON.stringify(payload),
	});
}

export function fetchNotifications(): Promise<NotificationsResponse> {
	return requestJson<NotificationsResponse>("/api/v1/notifications");
}

export function createNotificationChannel(
	apiKey: string,
	payload: {
		name: string;
		webhook_url: string;
		enabled?: boolean;
		notify_down?: boolean;
		notify_recovery?: boolean;
		notify_ssl?: boolean;
		notify_error_logs?: boolean;
		cooldown_secs?: number;
	},
): Promise<NotificationChannelView> {
	return requestJson<NotificationChannelView>(
		"/api/v1/notifications/channels",
		{
			method: "POST",
			headers: authHeaders(apiKey),
			body: JSON.stringify(payload),
		},
	);
}

export function updateNotificationChannel(
	apiKey: string,
	id: number,
	payload: {
		name?: string;
		webhook_url?: string;
		enabled?: boolean;
		notify_down?: boolean;
		notify_recovery?: boolean;
		notify_ssl?: boolean;
		notify_error_logs?: boolean;
		cooldown_secs?: number;
	},
): Promise<NotificationChannelView> {
	return requestJson<NotificationChannelView>(
		`/api/v1/notifications/channels/${id}`,
		{
			method: "PATCH",
			headers: authHeaders(apiKey),
			body: JSON.stringify(payload),
		},
	);
}

export async function deleteNotificationChannel(
	apiKey: string,
	id: number,
): Promise<void> {
	const res = await fetch(`/api/v1/notifications/channels/${id}`, {
		method: "DELETE",
		headers: authHeaders(apiKey, false),
	});
	if (!res.ok) {
		throw new ApiError(res.status, await parseErrorMessage(res));
	}
}

export function testNotificationChannel(
	apiKey: string,
	id: number,
): Promise<{ ok: boolean }> {
	return requestJson<{ ok: boolean }>(
		`/api/v1/notifications/channels/${id}/test`,
		{
			method: "POST",
			headers: authHeaders(apiKey, false),
		},
	);
}

export function sendManualNotification(
	apiKey: string,
	payload: {
		title: string;
		message: string;
		severity?: string;
		channel_id?: number;
		ticket_id?: string;
	},
): Promise<{ sent: number; errors: string[] }> {
	return requestJson<{ sent: number; errors: string[] }>(
		"/api/v1/notifications/send",
		{
			method: "POST",
			headers: authHeaders(apiKey),
			body: JSON.stringify(payload),
		},
	);
}

export function fetchDigestOverview(): Promise<DigestOverviewResponse> {
	return requestJson<DigestOverviewResponse>("/api/v1/digest");
}

export function saveDigestSettings(
	apiKey: string,
	payload: {
		ai_provider?: string;
		ai_base_url?: string;
		ai_model?: string;
		ai_language?: string;
		ai_api_key?: string;
		clear_ai_key?: boolean;
		smtp_host?: string;
		smtp_port?: number;
		smtp_username?: string;
		smtp_password?: string;
		clear_smtp_password?: boolean;
		smtp_from?: string;
		mailer_to?: string;
		schedule_hours?: number;
	},
): Promise<{ settings: DigestSettingsView; smtp_configured: boolean }> {
	return requestJson("/api/v1/digest/settings", {
		method: "PUT",
		headers: authHeaders(apiKey),
		body: JSON.stringify(payload),
	});
}

export function generateDigest(
	apiKey: string,
	payload: {
		window_hours?: number;
		send_email?: boolean;
		send_discord?: boolean;
	},
): Promise<{ digest: DigestRecord; note: string | null }> {
	return requestJson("/api/v1/digest/generate", {
		method: "POST",
		headers: authHeaders(apiKey),
		body: JSON.stringify(payload),
	});
}

export function emailSavedDigest(
	apiKey: string,
	id: number,
	to?: string,
): Promise<DigestRecord> {
	return requestJson<DigestRecord>(`/api/v1/digest/${id}/email`, {
		method: "POST",
		headers: authHeaders(apiKey),
		body: JSON.stringify({ to: to?.trim() || undefined }),
	});
}

export function discordSavedDigest(
	apiKey: string,
	id: number,
): Promise<{ sent: number }> {
	return requestJson<{ sent: number }>(`/api/v1/digest/${id}/discord`, {
		method: "POST",
		headers: authHeaders(apiKey, false),
	});
}
