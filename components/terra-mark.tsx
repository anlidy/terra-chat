export function TerraMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 40 40"
    >
      <path
        d="M3 12.5 18.9 4a2.4 2.4 0 0 1 2.2 0L37 12.5 20 21.6Z"
        fill="currentColor"
        opacity=".64"
      />
      <path
        d="m3 19.9 4.5-2.4L20 24.2l12.5-6.7 4.5 2.4L20 29Z"
        fill="currentColor"
        opacity=".82"
      />
      <path
        d="m3 27.3 4.5-2.4L20 31.6l12.5-6.7 4.5 2.4-15.9 8.5a2.4 2.4 0 0 1-2.2 0Z"
        fill="currentColor"
      />
    </svg>
  );
}
