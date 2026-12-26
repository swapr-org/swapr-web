import ListingForm from './ListingForm';
import { usePageTitle } from './usePageTitle';

export default function NewListingPage() {
  usePageTitle('List an item');
  return (
    <div className="narrow">
      <h1 tabIndex={-1}>List an item</h1>
      <ListingForm />
    </div>
  );
}
