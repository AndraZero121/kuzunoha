import * as React from "react";
import * as RechartsPrimitive from "recharts";
import { cn } from "../../lib/utils";

export type ChartConfig = Record<
	string,
	{
		label?: React.ReactNode;
		color?: string;
	}
>;

interface ChartContextValue {
	config: ChartConfig;
}

const ChartContext = React.createContext<ChartContextValue | null>(null);

function useChart() {
	const context = React.useContext(ChartContext);
	if (!context) {
		throw new Error("useChart must be used within a <ChartContainer />");
	}
	return context;
}

function ChartContainer({
	id,
	className,
	children,
	config,
	...props
}: React.ComponentProps<"div"> & {
	config: ChartConfig;
	children: React.ComponentProps<
		typeof RechartsPrimitive.ResponsiveContainer
	>["children"];
}) {
	const uniqueId = React.useId();
	const chartId = `chart-${id || uniqueId.replace(/:/g, "")}`;

	const colorVars = Object.entries(config).reduce<Record<string, string>>(
		(acc, [key, value]) => {
			if (value.color) {
				acc[`--color-${key}`] = value.color;
			}
			return acc;
		},
		{},
	);

	return (
		<ChartContext.Provider value={{ config }}>
			<div
				data-slot="chart"
				data-chart={chartId}
				style={colorVars as React.CSSProperties}
				className={cn(
					"flex aspect-video justify-center text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line]:stroke-border/60 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-surface]:outline-none",
					className,
				)}
				{...props}
			>
				<RechartsPrimitive.ResponsiveContainer width="100%" height="100%">
					{children}
				</RechartsPrimitive.ResponsiveContainer>
			</div>
		</ChartContext.Provider>
	);
}

const ChartTooltip = RechartsPrimitive.Tooltip;

interface ChartPayloadItem {
	dataKey?: string | number;
	name?: string | number;
	value?: number | string | Array<number | string>;
	color?: string;
	payload?: Record<string, unknown>;
}

function ChartTooltipContent({
	active,
	payload,
	label,
	className,
	hideLabel = false,
	indicator = "dot",
	valueFormatter,
	labelFormatter,
}: {
	active?: boolean;
	payload?: ReadonlyArray<ChartPayloadItem>;
	label?: string | number;
	className?: string;
	hideLabel?: boolean;
	indicator?: "dot" | "line";
	valueFormatter?: (value: unknown, item: ChartPayloadItem) => React.ReactNode;
	labelFormatter?: (
		label: string | number | undefined,
		payload: ReadonlyArray<ChartPayloadItem>,
	) => React.ReactNode;
}) {
	const { config } = useChart();

	if (!active || !payload?.length) {
		return null;
	}

	const resolvedLabel = labelFormatter ? labelFormatter(label, payload) : label;

	return (
		<div
			className={cn(
				"grid min-w-40 gap-1.5 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg",
				className,
			)}
		>
			{!hideLabel && resolvedLabel !== undefined ? (
				<div className="font-medium text-foreground">{resolvedLabel}</div>
			) : null}
			<div className="grid gap-1">
				{payload.map((item) => {
					const key = String(item.dataKey ?? item.name ?? "series");
					const itemCfg = config[key];
					const color = item.color ?? itemCfg?.color ?? "var(--color-chart-1)";
					const displayName = itemCfg?.label ?? item.name ?? key;
					const displayVal = valueFormatter
						? valueFormatter(item.value, item)
						: item.value;

					return (
						<div key={key} className="flex items-center justify-between gap-4">
							<div className="flex items-center gap-1.5 text-muted-foreground">
								<span
									className={cn(
										"shrink-0 rounded-xs",
										indicator === "dot" ? "size-2 rounded-full" : "h-2.5 w-1",
									)}
									style={{ backgroundColor: color }}
									aria-hidden="true"
								/>
								<span>{displayName}</span>
							</div>
							<span className="font-mono font-semibold text-foreground kz-tabular">
								{displayVal}
							</span>
						</div>
					);
				})}
			</div>
		</div>
	);
}

export { ChartContainer, ChartTooltip, ChartTooltipContent };
