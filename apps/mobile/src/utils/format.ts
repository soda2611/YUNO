export function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) {
    return '--:--';
  }
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function isLikelyYouTubeInput(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return true;
  return /(?:youtube\.com|youtu\.be|youtube-nocookie\.com|music\.youtube\.com)/i.test(
    trimmed,
  );
}
