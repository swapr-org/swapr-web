import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AuthProvider } from './auth';
import { ConfigProvider, loadConfig, type AppConfig } from './config';
import { CompleteProfileOnly, OnboardedOnly, ProfileLoaded, SignedInOnly, SignedOutOnly } from './guards';
import { ForgotPasswordPage, ResetPasswordPage, SignInPage, SignUpPage } from './authPages';
import { ConfigError, NotFoundPage } from './pages';
import HomePage from './HomePage';
import Questionnaire from './Questionnaire';
import ProfilePage from './ProfilePage';
import BrowsePage from './BrowsePage';
import ListingPage from './ListingPage';
import OfferPage from './OfferPage';
import OffersPage from './OffersPage';
import MyListingsPage from './MyListingsPage';
import NewListingPage from './NewListingPage';
import EditListingPage from './EditListingPage';
import InboxPage from './InboxPage';
import ConversationPage from './ConversationPage';
import { ProfileProvider } from './profile';
import Shell from './Shell';

export default function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    loadConfig().then(setConfig, () => setFailed(true));
  }, []);

  if (failed) {
    return <ConfigError />;
  }

  if (config === null) {
    return null;
  }

  return (
    <ConfigProvider config={config}>
      <AuthProvider>
        <ProfileProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<Shell />}>
                <Route element={<SignedOutOnly />}>
                  <Route path="sign-in" element={<SignInPage />} />
                  <Route path="sign-up" element={<SignUpPage />} />
                  <Route path="forgot-password" element={<ForgotPasswordPage />} />
                </Route>
                <Route path="reset-password" element={<ResetPasswordPage />} />
                <Route element={<SignedInOnly />}>
                  <Route element={<ProfileLoaded />}>
                    <Route path="onboarding" element={<Questionnaire />} />
                    <Route element={<OnboardedOnly />}>
                      <Route path="profile" element={<ProfilePage />} />
                      <Route element={<CompleteProfileOnly />}>
                        <Route index element={<HomePage />} />
                        <Route path="browse" element={<BrowsePage />} />
                        <Route path="listings" element={<MyListingsPage />} />
                        <Route path="listings/new" element={<NewListingPage />} />
                        <Route path="listings/:id/edit" element={<EditListingPage />} />
                        <Route path="listings/:id" element={<ListingPage />} />
                        <Route path="listings/:id/offer" element={<OfferPage />} />
                        <Route path="offers" element={<OffersPage key="sent" side="sent" />} />
                        <Route path="offers/received" element={<OffersPage key="received" side="received" />} />
                        <Route path="inbox" element={<InboxPage />} />
                        <Route path="inbox/:id" element={<ConversationPage />} />
                        <Route path="*" element={<NotFoundPage />} />
                      </Route>
                    </Route>
                  </Route>
                </Route>
              </Route>
            </Routes>
          </BrowserRouter>
        </ProfileProvider>
      </AuthProvider>
    </ConfigProvider>
  );
}
