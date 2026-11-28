import type {
	HealthResponse,
	LogsResponse,
	MonitorsResponse,
	MonitorTarget,
	TelemetryEvent,
} from "./types";

export class ApiError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = "ApiError";
		this.status = status;
	}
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

export function fetchMonitors(): Promise<MonitorsResponse> {
	return requestJson<MonitorsResponse>("/api/v1/monitors");
}

export function fetchLogs(params?: {
	limit?: number;
	level?: string;
	service?: string;
	q?: string;
}): Promise<LogsResponse> {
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
	if (params?.q) {
		search.set("q", params.q);
	}
	const qs = search.toString();
	return requestJson<LogsResponse>(`/api/v1/logs${qs ? `?${qs}` : ""}`);
}

export function createMonitor(
	apiKey: string,
	payload: { name: string; url: string; active?: boolean },
): Promise<MonitorTarget> {
	return requestJson<MonitorTarget>("/api/v1/monitors", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"x-api-key": apiKey,
		},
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
		headers: {
			"Content-Type": "application/json",
			"x-api-key": apiKey,
		},
		body: JSON.stringify(payload),
	});
}

export async function deleteMonitor(apiKey: string, id: number): Promise<void> {
	const res = await fetch(`/api/v1/monitors/${id}`, {
		method: "DELETE",
		headers: { "x-api-key": apiKey },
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
		headers: { "x-api-key": apiKey },
	});
}

export async function sendIngestLog(
	apiKey: string,
	payload: {
		service: string;
		level: string;
		message: string;
		metadata?: unknown;
	},
): Promise<void> {
	const res = await fetch("/api/v1/ingest", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"x-api-key": apiKey,
		},
		body: JSON.stringify(payload),
	});
	if (!res.ok) {
		throw new ApiError(res.status, await parseErrorMessage(res));
	}
}
