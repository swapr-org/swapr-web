import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { countText } from './loadMore';

export default function Announcement({ region, children }: { region: HTMLElement | null; children: ReactNode }) {
  return region && createPortal(children, region);
}

export function LoadedAnnouncement({
  region,
  first,
  added,
}: {
  region: HTMLElement | null;
  first: number;
  added: number | undefined;
}) {
  return (
    <Announcement region={region}>
      <p className="visually-hidden">
        {added === undefined ? countText(first, false, 'listing') : countText(added, true, 'listing')}
      </p>
    </Announcement>
  );
}
