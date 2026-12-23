import type { Metadata } from "next";
import Link from "next/link";
import PhotoGallery from "@/components/PhotoGallery";

export const metadata: Metadata = { title: "Bus photos" };

export default function PhotosPage() {
  return (
    <div className="home photos">
      <div className="d-wrap">
        <h1>Photos of the bus</h1>
        <p className="home-lede">Press a photo to see it larger.</p>
        <PhotoGallery />
        <div className="photos-book">
          <Link href="/book" className="d-btn">Check dates and book</Link>
        </div>
      </div>
    </div>
  );
}
