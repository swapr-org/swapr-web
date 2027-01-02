import { useState } from 'react';
import { Link } from 'react-router';
import type { Condition, ListingCity, ListingStatus, ValueBand } from './listingService';

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const conditionLabels: Record<Condition, string> = {
  NEW: 'New',
  LIKE_NEW: 'Like new',
  GOOD: 'Good',
  FAIR: 'Fair',
  POOR: 'Poor',
};

export const valueBandLabels: Record<ValueBand, string> = {
  UNDER_25: 'Under $25',
  FROM_25_TO_75: '$25–75',
  FROM_75_TO_200: '$75–200',
  FROM_200_TO_500: '$200–500',
  OVER_500: '$500+',
};

export const statusLabels: Record<ListingStatus, string> = {
  AVAILABLE: 'Available',
  TRADED: 'Traded',
  WITHDRAWN: 'Withdrawn',
};

export function cityLabel(city: ListingCity): string {
  return [city.name, city.region, city.countryCode].filter((part) => part !== null).join(', ');
}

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

export function ListingCard({
  listing,
  photo,
  distanceKm,
}: {
  listing: { id: string; title: string; condition: Condition; city: { name: string } };
  photo: string | undefined;
  distanceKm: number;
}) {
  return (
    <Link className="card" to={`/listings/${listing.id}`}>
      <ListingPhoto url={photo} alt={listing.title} />
      <span className="card-title">{listing.title}</span>
      <span>{conditionLabels[listing.condition]}</span>
      <span className="hint">{listing.city.name}</span>
      <span className="hint">{distanceText(distanceKm)}</span>
    </Link>
  );
}
