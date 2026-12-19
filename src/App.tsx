import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { AdminPage } from './pages/AdminPage';
import { CreateRoomPage } from './pages/CreateRoomPage';
import { HomePage } from './pages/HomePage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { LobbyPage } from './pages/LobbyPage';
import { PlayPage } from './pages/PlayPage';
import { ProfilePage } from './pages/ProfilePage';
import { RoomQrPage } from './pages/RoomQrPage';
import {
  ContactPage,
  GuidePage,
  PrivacyPage,
  RulesPage,
  TermsPage,
} from './pages/StaticPages';
import { AppProvider } from './store/AppContext';

export function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <HashRouter>
          <Routes>
            <Route path="/rooms/:code/qr" element={<RoomQrPage />} />
          <Route
            path="*"
            element={
              <Layout>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/rooms/new" element={<CreateRoomPage />} />
                  <Route path="/rooms/:code" element={<LobbyPage />} />
                  <Route path="/rooms/:code/play" element={<PlayPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                  <Route path="/leaderboard" element={<LeaderboardPage />} />
                  <Route path="/admin" element={<AdminPage />} />
                  <Route path="/guide" element={<GuidePage />} />
                  <Route path="/rules" element={<RulesPage />} />
                  <Route path="/terms" element={<TermsPage />} />
                  <Route path="/privacy" element={<PrivacyPage />} />
                  <Route path="/contact" element={<ContactPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Layout>
            }
          />
        </Routes>
      </HashRouter>
    </AppProvider>
    </ErrorBoundary>
  );
}

export default App;
