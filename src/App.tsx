import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AuthProvider } from './auth';
import { ConfigProvider, loadConfig, type AppConfig } from './config';
import { CompleteProfileOnly, OnboardedOnly, ProfileLoaded, SignedInOnly, SignedOutOnly } from './guards';
import { SignInPage, SignUpPage } from './authPages';
import { ConfigError, HomePage, NotFoundPage } from './pages';
import Questionnaire from './Questionnaire';
import ProfilePage from './ProfilePage';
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
                </Route>
                <Route element={<SignedInOnly />}>
                  <Route element={<ProfileLoaded />}>
                    <Route path="onboarding" element={<Questionnaire />} />
                    <Route element={<OnboardedOnly />}>
                      <Route path="profile" element={<ProfilePage />} />
                      <Route element={<CompleteProfileOnly />}>
                        <Route index element={<HomePage />} />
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
