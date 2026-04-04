export function formatSize(bytes: number): string {
  const units: [string, number][] = [
    ["TB", 1_099_511_627_776],
    ["GB", 1_073_741_824],
    ["MB", 1_048_576],
    ["KB", 1_024],
  ];
  const abs = Math.abs(bytes);
  for (const [unit, threshold] of units) {
    if (abs >= threshold) {
      const val = abs / threshold;
      if (val >= 100) return `${val.toFixed(0)} ${unit}`;
      if (val >= 10) return `${val.toFixed(1)} ${unit}`;
      return `${val.toFixed(2)} ${unit}`;
    }
  }
  return `${bytes} B`;
}
