const dateFormatter = new Intl.DateTimeFormat("id-ID", {
	month: "short",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
});

const rtf = new Intl.RelativeTimeFormat("id-ID", { numeric: "auto" });

export function formatTimestamp(iso: string): string {
	const parsed = new Date(iso);
	if (Number.isNaN(parsed.getTime())) {
		return iso;
	}
	return dateFormatter.format(parsed);
}

export function formatRelativeTime(iso: string): string {
	const parsed = new Date(iso);
	if (Number.isNaN(parsed.getTime())) {
		return iso;
	}
	const diffSeconds = Math.round((parsed.getTime() - Date.now()) / 1000);
	const abs = Math.abs(diffSeconds);
	if (abs < 60) {
		return rtf.format(diffSeconds, "second");
	}
	const diffMinutes = Math.round(diffSeconds / 60);
	if (Math.abs(diffMinutes) < 60) {
		return rtf.format(diffMinutes, "minute");
	}
	const diffHours = Math.round(diffMinutes / 60);
	if (Math.abs(diffHours) < 24) {
		return rtf.format(diffHours, "hour");
	}
	return rtf.format(Math.round(diffHours / 24), "day");
}

export function formatSslStatus(days: number | null): {
	label: string;
	severity: "ok" | "warn" | "danger" | "neutral";
} {
	if (days === null) {
		return { label: "Tanpa SSL", severity: "neutral" };
	}
	if (days < 0) {
		return {
			label: `Kedaluwarsa ${Math.abs(days)}h lalu`,
			severity: "danger",
		};
	}
	if (days <= 14) {
		return { label: `Sisa ${days}h`, severity: "warn" };
	}
	return { label: `${days} hari`, severity: "ok" };
}

export function formatMetadataPretty(raw: string | null): string | null {
	if (!raw) {
		return null;
	}
	try {
		const parsed = JSON.parse(raw);
		return JSON.stringify(parsed, null, 2);
	} catch {
		return raw;
	}
}
