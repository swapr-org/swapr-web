import { useState } from 'react';
import type { Condition } from './listingService';

export const conditionLabels: Record<Condition, string> = {
  NEW: 'New',
  LIKE_NEW: 'Like new',
  GOOD: 'Good',
  FAIR: 'Fair',
  POOR: 'Poor',
};

export function distanceText(distanceKm: number): string {
  return `~${distanceKm} km away`;
}

export function ListingPhoto({ url, alt }: { url: string | undefined; alt: string }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  if (url === undefined || url === failedUrl) {
    return <span className="photo photo-missing">No photo</span>;
  }
  return <img className="photo" src={url} alt={alt} onError={() => setFailedUrl(url)} />;
}
