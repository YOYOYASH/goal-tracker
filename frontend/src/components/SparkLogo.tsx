export function SparkLogo({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="28" height="28" rx="6" className="fill-spark-ink" />
      <rect x="6" y="7" width="11" height="3" rx="1" className="fill-spark-canvas" />
      <rect x="6" y="12.5" width="16" height="3" rx="1" className="fill-spark-accent" />
      <rect x="10" y="18" width="12" height="3" rx="1" className="fill-spark-canvas" />
    </svg>
  );
}
