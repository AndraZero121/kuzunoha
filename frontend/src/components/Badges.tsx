import {
	AlertCircle,
	AlertTriangle,
	Bug,
	CheckCircle2,
	Clock3,
	Info,
	PauseCircle,
	ShieldAlert,
	ShieldCheck,
	ShieldOff,
	XCircle,
} from "lucide-react";
import { formatSslStatus } from "../lib/format";
import { Badge } from "./ui/badge";

export function MonitorStatusBadge({
	active,
	isUp,
}: {
	active: boolean;
	isUp: boolean | null;
}) {
	if (!active) {
		return (
			<Badge variant="outline" className="text-muted-foreground">
				<PauseCircle aria-hidden="true" />
				Dijeda
			</Badge>
		);
	}
	if (isUp === null) {
		return (
			<Badge variant="secondary" className="text-muted-foreground">
				<Clock3 aria-hidden="true" />
				Menunggu Probe
			</Badge>
		);
	}
	if (isUp) {
		return (
			<Badge variant="success" className="font-semibold">
				<CheckCircle2 aria-hidden="true" />
				UP
			</Badge>
		);
	}
	return (
		<Badge variant="destructive" className="font-semibold">
			<XCircle aria-hidden="true" />
			DOWN
		</Badge>
	);
}

export function SslBadge({ days }: { days: number | null }) {
	const { label, severity } = formatSslStatus(days);
	if (severity === "ok") {
		return (
			<Badge variant="success" className="kz-tabular">
				<ShieldCheck aria-hidden="true" />
				SSL {label}
			</Badge>
		);
	}
	if (severity === "warn") {
		return (
			<Badge variant="warning" className="font-semibold kz-tabular">
				<ShieldAlert aria-hidden="true" />
				SSL {label}
			</Badge>
		);
	}
	if (severity === "danger") {
		return (
			<Badge variant="destructive" className="font-semibold kz-tabular">
				<ShieldAlert aria-hidden="true" />
				SSL {label}
			</Badge>
		);
	}
	return (
		<Badge variant="outline" className="text-muted-foreground">
			<ShieldOff aria-hidden="true" />
			{label}
		</Badge>
	);
}

export function LogLevelBadge({ level }: { level: string }) {
	const normalized = level.toUpperCase();
	if (normalized === "ERROR" || normalized === "FATAL") {
		return (
			<Badge variant="destructive" className="font-mono font-semibold">
				<AlertCircle aria-hidden="true" />
				{normalized}
			</Badge>
		);
	}
	if (normalized === "WARN" || normalized === "WARNING") {
		return (
			<Badge variant="warning" className="font-mono font-semibold">
				<AlertTriangle aria-hidden="true" />
				{normalized}
			</Badge>
		);
	}
	if (normalized === "DEBUG" || normalized === "TRACE") {
		return (
			<Badge variant="outline" className="font-mono text-muted-foreground">
				<Bug aria-hidden="true" />
				{normalized}
			</Badge>
		);
	}
	return (
		<Badge
			variant="outline"
			className="border-[color-mix(in_oklab,var(--chart-1)_40%,var(--border))] bg-[color-mix(in_oklab,var(--chart-1)_10%,transparent)] font-mono text-[var(--chart-1)]"
		>
			<Info aria-hidden="true" />
			{normalized}
		</Badge>
	);
}

export function TicketStatusBadge({ status }: { status: string }) {
	const norm = status.toUpperCase();
	if (norm === "RESOLVED") {
		return (
			<Badge variant="success" className="font-mono font-semibold">
				<CheckCircle2 aria-hidden="true" />
				RESOLVED
			</Badge>
		);
	}
	if (norm === "ACKNOWLEDGED") {
		return (
			<Badge variant="warning" className="font-mono font-semibold">
				<Clock3 aria-hidden="true" />
				ACK
			</Badge>
		);
	}
	return (
		<Badge variant="destructive" className="font-mono font-semibold">
			<AlertCircle aria-hidden="true" />
			OPEN
		</Badge>
	);
}
