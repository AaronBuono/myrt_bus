"use client";

import { useEffect, useRef, useState } from "react";
import { GALLERY } from "@/lib/photos";

/** The bus photos in a grid. Pressing one opens it large in a <dialog>, with Previous / Next buttons, arrow keys and Escape. */
export default function PhotoGallery() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const photo = open === null ? null : GALLERY[open];

  useEffect(() => {
    if (open !== null && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);

  const step = (by: number) => setOpen((i) => (i === null ? i : (i + by + GALLERY.length) % GALLERY.length));

  return (
    <>
      <ul className="photos-grid">
        {GALLERY.map((p, i) => (
          <li key={p.src}>
            <button type="button" onClick={() => setOpen(i)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.small} alt={p.alt} width={900} height={600} loading={i < 3 ? "eager" : "lazy"} />
              <span>{p.title}</span>
            </button>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialog}
        className="photos-dialog"
        aria-label="Photo of the bus"
        onClose={() => setOpen(null)}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
      >
        {photo && open !== null && (
          <div className="photos-dialog-in">
            <div className="photos-dialog-top">
              <p aria-live="polite">
                <b>{photo.title}</b>
                <span>Photo {open + 1} of {GALLERY.length}</span>
              </p>
              <button type="button" className="d-btn d-btn-sm" onClick={() => dialog.current?.close()}>Close</button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={photo.src} src={photo.src} alt={photo.alt} width={1500} height={1000} />
            <div className="photos-dialog-nav">
              <button type="button" className="d-btn d-btn-sm" onClick={() => step(-1)}>Previous</button>
              <button type="button" className="d-btn d-btn-sm" onClick={() => step(1)}>Next</button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
