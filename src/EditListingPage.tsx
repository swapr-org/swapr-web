import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { isNotFound } from './api';
import ListingForm from './ListingForm';
import { uuid } from './listings';
import { useListingService } from './listingService';
import LoadFailed from './LoadFailed';
import { useLoadedProfile } from './profile';
import { useLoad } from './useLoad';
import { usePageTitle } from './usePageTitle';

const photosFailedNotice = "Your listing was created, but some photos weren't added. Add them again below.";

export default function EditListingPage() {
  const id = useParams().id!;
  return uuid.test(id) ? <Loader key={id} id={id} /> : <Unavailable />;
}

function Loader({ id }: { id: string }) {
  const listingService = useListingService();
  const { profile } = useLoadedProfile();
  const { state } = useLocation() as { state: { photosFailed?: boolean } | null };
  const navigate = useNavigate();
  const [notice, setNotice] = useState(state?.photosFailed ? photosFailedNotice : undefined);
  const listing = useLoad(() => listingService.getOwnListing(id));

  useEffect(() => {
    if (state !== null) {
      navigate('.', { replace: true, state: null });
    }
  }, [state, navigate]);

  if (listing.status === 'loading') {
    return (
      <Editing>
        <p>Loading…</p>
      </Editing>
    );
  }
  if (listing.status === 'failed') {
    return isNotFound(listing.error) ? (
      <Unavailable />
    ) : (
      <Editing>
        <LoadFailed message="Couldn't load this listing." retry={listing.retry} />
      </Editing>
    );
  }
  if (listing.data.ownerId !== profile.id || listing.data.status !== 'AVAILABLE') {
    return <Unavailable />;
  }
  return (
    <Editing>
      <ListingForm
        listing={listing.data}
        notice={notice}
        reload={() => {
          setNotice(undefined);
          listing.retry();
        }}
      />
    </Editing>
  );
}

function Editing({ children }: { children: ReactNode }) {
  usePageTitle('Edit listing');
  return (
    <div className="narrow">
      <h1 tabIndex={-1}>Edit listing</h1>
      {children}
    </div>
  );
}

function Unavailable() {
  usePageTitle("This listing can't be edited");
  return (
    <div className="narrow">
      <h1 tabIndex={-1}>This listing can&apos;t be edited</h1>
      <Link className="inline-link" to="/listings">
        My listings
      </Link>
    </div>
  );
}
