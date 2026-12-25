/** Stops and starts a set of changing photos. */
export default function PhotoPauseButton({ playing, onClick }: { playing: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="home-photo-pause"
      onClick={onClick}
      aria-label={playing ? "Stop the photos changing" : "Start the photos changing"}
    >
      <svg width="22" height="22" viewBox="0 0 22 22" fill="currentColor" aria-hidden="true">
        {playing ? <path d="M5 3h4v16H5zM13 3h4v16h-4z" /> : <path d="M6 3l13 8-13 8z" />}
      </svg>
    </button>
  );
}
