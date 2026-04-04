import clsx from "clsx";
import { GlassCard } from "./GlassCard";

interface Props {
  title: string;
  value: string;
  subtitle?: string;
  icon: React.ReactNode;
  gradient: string; // tailwind gradient classes e.g. "from-orange-500 to-red-500"
}

export function StatCard({ title, value, subtitle, icon, gradient }: Props) {
  return (
    <GlassCard className="flex-1">
      <div className="flex items-center gap-1.5 text-gray-400 text-[10px] uppercase tracking-wider mb-1">
        {icon}
        <span>{title}</span>
      </div>
      <div
        className={clsx(
          "text-2xl font-extrabold bg-gradient-to-r bg-clip-text text-transparent",
          gradient,
        )}
      >
        {value}
      </div>
      {subtitle && (
        <div className="text-xs text-gray-400 mt-0.5">{subtitle}</div>
      )}
    </GlassCard>
  );
}
