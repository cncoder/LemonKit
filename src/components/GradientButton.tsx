import clsx from "clsx";

interface Props {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "purple" | "blue" | "green" | "red" | "orange";
  size?: "sm" | "md";
}

const gradients = {
  purple: "from-purple-400 to-pink-400 shadow-purple-400/30",
  blue: "from-blue-400 to-cyan-400 shadow-blue-400/30",
  green: "from-green-400 to-emerald-400 shadow-green-400/30",
  red: "from-red-400 to-orange-400 shadow-red-400/30",
  orange: "from-orange-400 to-yellow-400 shadow-orange-400/30",
};

export function GradientButton({
  children,
  onClick,
  disabled,
  variant = "purple",
  size = "md",
}: Props) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        "bg-gradient-to-br text-white font-semibold rounded-full shadow-lg",
        "transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]",
        "disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100",
        gradients[variant],
        size === "sm" ? "px-4 py-1.5 text-xs" : "px-5 py-2.5 text-sm",
      )}
    >
      {children}
    </button>
  );
}
