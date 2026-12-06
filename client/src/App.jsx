import React, { useMemo, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { request } from './lib/api.js';
import { AuthContext, ToastContext } from './context/AppContext.jsx';
import { RealtimeProvider } from './context/RealtimeContext.jsx';
import { NotFoundPage, Protected } from './components/common.jsx';
import { Shell } from './components/Shell.jsx';
import { AuthPage, AccountRecoveryPage } from './pages/AuthPages.jsx';
import { CommunitiesPage, CommunityPage, NewCommunityPage } from './pages/CommunityPages.jsx';
import { FollowRequestsPage, ModerationPage, NotificationsPage, SavedPage } from './pages/ContentPages.jsx';
import { DiscoverPage } from './pages/DiscoveryPage.jsx';
import { FeedPage } from './pages/FeedPage.jsx';
import { MessagesPage } from './pages/MessagingPage.jsx';
import { PostDetailPage } from './pages/PostPages.jsx';
import { ProfilePage, ProfileSettingsPage, RelationshipPage } from './pages/ProfilePages.jsx';

export default function App() {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('cg_user') || 'null');
    } catch {
      localStorage.removeItem('cg_user');
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem('cg_token'));
  const [toast, setToast] = useState(null);
  const authValue = useMemo(() => ({
    user,
    token,
    setUser: nextUser => {
      setUser(nextUser);
      localStorage.setItem('cg_user', JSON.stringify(nextUser));
    },
    login: async (path, body) => {
      const result = await request(path, { method: 'POST', body });
      localStorage.setItem('cg_token', result.token);
      localStorage.setItem('cg_user', JSON.stringify(result.user));
      setToken(result.token);
      setUser(result.user);
    },
    logout: () => {
      localStorage.removeItem('cg_token');
      localStorage.removeItem('cg_user');
      setToken(null);
      setUser(null);
    }
  }), [user, token]);

  function showToast(message, type = 'info') {
    setToast({ message, type });
    window.setTimeout(() => setToast(null), 3600);
  }

  return <AuthContext.Provider value={authValue}><ToastContext.Provider value={showToast}><RealtimeProvider token={token}>
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthPage mode="login" />} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <AuthPage mode="register" />} />
      <Route path="/forgot-password" element={user ? <Navigate to="/" replace /> : <AccountRecoveryPage mode="forgot" />} />
      <Route path="/reset-password" element={user ? <Navigate to="/" replace /> : <AccountRecoveryPage mode="reset" />} />
      <Route path="/" element={<Protected><Shell><FeedPage /></Shell></Protected>} />
      <Route path="/posts/:id" element={<Protected><Shell><PostDetailPage /></Shell></Protected>} />
      <Route path="/discover" element={<Protected><Shell><DiscoverPage /></Shell></Protected>} />
      <Route path="/messages" element={<Protected><Shell><MessagesPage /></Shell></Protected>} />
      <Route path="/messages/:conversationId" element={<Protected><Shell><MessagesPage /></Shell></Protected>} />
      <Route path="/u/:username" element={<Protected><Shell><ProfilePage /></Shell></Protected>} />
      <Route path="/u/:username/:relationship" element={<Protected><Shell><RelationshipPage /></Shell></Protected>} />
      <Route path="/settings/profile" element={<Protected><Shell><ProfileSettingsPage /></Shell></Protected>} />
      <Route path="/follow-requests" element={<Protected><Shell><FollowRequestsPage /></Shell></Protected>} />
      <Route path="/communities" element={<Protected><Shell><CommunitiesPage /></Shell></Protected>} />
      <Route path="/communities/new" element={<Protected><Shell><NewCommunityPage /></Shell></Protected>} />
      <Route path="/communities/:id" element={<Protected><Shell><CommunityPage /></Shell></Protected>} />
      <Route path="/saved" element={<Protected><Shell><SavedPage /></Shell></Protected>} />
      <Route path="/notifications" element={<Protected><Shell><NotificationsPage /></Shell></Protected>} />
      <Route path="/moderation" element={<Protected moderatorOnly><Shell><ModerationPage /></Shell></Protected>} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    {toast && <div className={`toast toast-${toast.type}`} role="status">{toast.type === 'success' ? <Check size={17} /> : <Bell size={17} />}{toast.message}</div>}
  </RealtimeProvider></ToastContext.Provider></AuthContext.Provider>;
}
