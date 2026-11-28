import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FileText, Printer } from 'lucide-react';
import {
  buildBalanceDashboardData,
  buildMedicationFrequency,
  buildVisitHistorySeries,
  extractRecentPrescriptions,
} from '../lib/patientDashboard';
import type { PatientFinancialSummary } from '../lib/patientReceipt';
import { money } from '../lib/format';
import type { Row } from '../lib/types';

type TimeRange = 6 | 12;

interface TooltipPayloadEntry {
  name?: string;
  value?: number;
  color?: string;
}

function VisitTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const total = payload.reduce((acc, item) => acc + Number(item.value || 0), 0);
  return (
    <div className="rounded-lg border border-gold/40 bg-ink/95 px-3 py-2 text-xs text-cream shadow-xl">
      <p className="mb-1 font-semibold text-gold">{label}</p>
      <div className="space-y-0.5 tabular-nums">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted">
              <span
                className="inline-block h-2 w-2 rounded-xs"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="font-medium text-cream">{entry.value ?? 0}</span>
          </div>
        ))}
        <div className="mt-1 flex items-center justify-between gap-4 border-t border-line pt-1 font-semibold">
          <span className="text-muted">Total</span>
          <span className="text-gold">{total}</span>
        </div>
      </div>
    </div>
  );
}

function BalanceTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  if (!item || item.name === 'No balance') return null;
  return (
    <div className="rounded-lg border border-gold/40 bg-ink/95 px-3 py-2 text-xs text-cream shadow-xl tabular-nums">
      <p className="font-semibold text-gold">{item.name}</p>
      <p className="mt-0.5 font-mono text-cream">{money(item.value ?? 0)}</p>
    </div>
  );
}

function MedicationTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0];
  return (
    <div className="rounded-lg border border-gold/40 bg-ink/95 px-3 py-2 text-xs text-cream shadow-xl tabular-nums">
      <p className="font-medium text-cream">{entry.name}</p>
      <p className="mt-0.5 text-gold">
        {entry.value} {entry.value === 1 ? 'entry' : 'entries'}
      </p>
    </div>
  );
}

export function PatientDashboardWidget({
  visits,
  consults,
  sales,
  summary,
  onOpenReceipt,
  onOpenConsultation,
}: {
  visits: Row[];
  consults: Row[];
  sales: Row[];
  summary: PatientFinancialSummary;
  onOpenReceipt?: () => void;
  onOpenConsultation?: (consultation: Row) => void;
}) {
  const [range, setRange] = useState<TimeRange>(6);

  const visitSeries = useMemo(
    () => buildVisitHistorySeries(visits, consults, sales, range),
    [visits, consults, sales, range],
  );

  const periodTotal = useMemo(
    () => visitSeries.reduce((acc, pt) => acc + pt.total, 0),
    [visitSeries],
  );

  const balanceData = useMemo(() => buildBalanceDashboardData(summary), [summary]);

  const allPrescriptions = useMemo(
    () => extractRecentPrescriptions(consults, sales, 20),
    [consults, sales],
  );

  const recentPrescriptions = useMemo(() => allPrescriptions.slice(0, 4), [allPrescriptions]);

  const medFrequency = useMemo(
    () => buildMedicationFrequency(allPrescriptions, 4),
    [allPrescriptions],
  );

  return (
    <section
      aria-label="Patient dashboard"
      className="mb-6 overflow-hidden rounded-xl border border-line bg-forest/80"
    >
      {/* Widget Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-ink/40 px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold text-gold">Dashboard</h2>
          <p className="text-xs text-muted">
            Visit history, recent prescriptions, and outstanding balance overview
          </p>
        </div>

        <div
          role="group"
          aria-label="Visit history timeframe"
          className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-ink/60 p-0.5"
        >
          {([6, 12] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setRange(m)}
              aria-pressed={range === m}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                range === m
                  ? 'bg-linear-to-b from-gold-2 to-gold text-ink'
                  : 'text-muted hover:text-cream'
              }`}
            >
              {m}M
            </button>
          ))}
        </div>
      </div>

      {/* Three-column graphical summary separated by clean hairline dividers */}
      <div className="grid grid-cols-1 divide-y divide-line lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Panel 1: Visit History Stacked Bar Chart */}
        <div className="p-5 lg:col-span-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-cream">
                Visit history
              </h3>
              <p className="mt-0.5 text-xs text-muted tabular-nums">
                {periodTotal} {periodTotal === 1 ? 'encounter' : 'encounters'} in last {range} months
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-muted tabular-nums">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-gold" /> Appts ({visits.length})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-ok" /> Consults ({consults.length})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-[#76b5a0]" /> Pharmacy ({sales.length})
              </span>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={visitSeries}
                margin={{ top: 8, right: 6, left: -24, bottom: 0 }}
              >
                <CartesianGrid stroke="#1f4536" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#9db5a8', fontSize: 11 }}
                  axisLine={{ stroke: '#1f4536' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#9db5a8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<VisitTooltip />} cursor={{ fill: 'rgba(212, 175, 55, 0.08)' }} />
                <Bar
                  dataKey="appointments"
                  name="Appointments"
                  stackId="visits"
                  fill="#d4af37"
                  maxBarSize={28}
                  animationDuration={180}
                />
                <Bar
                  dataKey="consultations"
                  name="Consultations"
                  stackId="visits"
                  fill="#6fcf97"
                  maxBarSize={28}
                  animationDuration={180}
                />
                <Bar
                  dataKey="dispensing"
                  name="Dispensing"
                  stackId="visits"
                  fill="#76b5a0"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                  animationDuration={180}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Panel 2: Outstanding Balance Donut Chart */}
        <div className="flex flex-col justify-between p-5 lg:col-span-3">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-cream">
                Outstanding balance
              </h3>
              <p className="mt-0.5 text-xs text-muted tabular-nums">
                {balanceData.hasCharges
                  ? `${balanceData.settledPct}% settled of ${money(balanceData.totalBilled)}`
                  : 'No billable charges yet'}
              </p>
            </div>
            {onOpenReceipt && (
              <button
                type="button"
                onClick={onOpenReceipt}
                className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted transition hover:text-gold"
              >
                <Printer size={12} /> Receipt
              </button>
            )}
          </div>

          <div className="relative my-2 h-40 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie
                  data={balanceData.slices}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  startAngle={90}
                  endAngle={-270}
                  innerRadius={48}
                  outerRadius={68}
                  paddingAngle={balanceData.slices.length > 1 ? 3 : 0}
                  stroke="none"
                  isAnimationActive={false}
                >
                  {balanceData.slices.map((slice) => (
                    <Cell key={slice.name} fill={slice.color} />
                  ))}
                </Pie>
                <Tooltip content={<BalanceTooltip />} />
              </PieChart>
            </ResponsiveContainer>

            {/* Centered Metric Readout */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center tabular-nums">
              <span className="text-[10px] uppercase tracking-wider text-muted">
                {balanceData.outstanding > 0 ? 'Owed' : 'Balance'}
              </span>
              <span
                className={`mt-0.5 font-mono text-sm font-bold ${
                  balanceData.outstanding > 0 ? 'text-danger' : 'text-ok'
                }`}
              >
                {money(balanceData.outstanding)}
              </span>
            </div>
          </div>

          <dl className="space-y-1.5 border-t border-line/70 pt-3 text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <dt className="flex items-center gap-1.5 text-muted">
                <span className="h-2 w-2 rounded-xs bg-ok" /> Settled
              </dt>
              <dd className="font-mono font-medium text-cream">{money(balanceData.totalSettled)}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="flex items-center gap-1.5 text-muted">
                <span className="h-2 w-2 rounded-xs bg-danger" /> Outstanding
              </dt>
              <dd
                className={`font-mono font-semibold ${
                  balanceData.outstanding > 0 ? 'text-danger' : 'text-cream'
                }`}
              >
                {money(balanceData.outstanding)}
              </dd>
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted">
              <dt>Appointments · Pharmacy</dt>
              <dd className="font-mono">
                {money(summary.appointmentsTotal)} · {money(summary.dispensingTotal)}
              </dd>
            </div>
          </dl>
        </div>

        {/* Panel 3: Recent Prescriptions & Medication Frequency Chart */}
        <div className="flex flex-col p-5 lg:col-span-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-cream">
                Recent prescriptions
              </h3>
              <p className="mt-0.5 text-xs text-muted tabular-nums">
                {allPrescriptions.length}{' '}
                {allPrescriptions.length === 1 ? 'medication entry' : 'medication entries'} on record
              </p>
            </div>
          </div>

          {medFrequency.length > 0 ? (
            <>
              <div className="mb-3 h-24 w-full">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={medFrequency}
                    layout="vertical"
                    margin={{ top: 2, right: 12, left: 0, bottom: 2 }}
                  >
                    <XAxis type="number" hide allowDecimals={false} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={148}
                      tick={{ fill: '#f4f0e6', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      content={<MedicationTooltip />}
                      cursor={{ fill: 'rgba(212, 175, 55, 0.08)' }}
                    />
                    <Bar
                      dataKey="count"
                      name="Entries"
                      fill="#d4af37"
                      radius={[0, 4, 4, 0]}
                      barSize={12}
                      animationDuration={180}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <ul className="divide-y divide-line/60 border-t border-line/70 text-xs">
                {recentPrescriptions.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-cream" title={item.medication}>
                        {item.medication}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-muted tabular-nums">
                        {item.date || '—'} ·{' '}
                        <span className={item.source === 'Rx Consultation' ? 'text-ok' : 'text-gold'}>
                          {item.source}
                        </span>
                        {item.context ? ` · ${item.context}` : ''}
                      </p>
                    </div>
                    {item.consultationRow && onOpenConsultation && (
                      <button
                        type="button"
                        onClick={() => onOpenConsultation(item.consultationRow!)}
                        className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11px] text-muted transition hover:text-gold"
                        title="Open printable visit summary"
                      >
                        <FileText size={12} /> Rx
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center py-8 text-center text-xs text-muted">
              No consultation prescriptions or dispensed medicines recorded for this patient yet.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
