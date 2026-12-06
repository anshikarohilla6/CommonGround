import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight, Bell, Bookmark, Check, ChevronDown, Compass, House, LogOut,
  MessageSquare, Plus, Search, Settings, Shield, UserPlus, UsersRound
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { request } from '../lib/api.js';
import { useAuth } from '../context/AppContext.jsx';
import { Avatar, Brand, IconButton } from './common.jsx';
import { FollowButton } from './RelationshipButtons.jsx';

export function Shell({ children }) {
  const { token, user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [badgeError, setBadgeError] = useState('');

  useEffect(() => setMenuOpen(false), [location.pathname]);

  useEffect(() => {
    let active = true;
    async function refreshBadges() {
      try {
        const [notificationResult, messageResult] = await Promise.all([
          request('/notifications/unread-count', {}, token),
          request('/conversations/unread-count', {}, token)
        ]);
        if (active) {
          setUnreadNotifications(notificationResult.unreadCount);
          setUnreadMessages(messageResult.unreadCount);
          setBadgeError('');
        }
      } catch (loadError) {
        if (active) setBadgeError(loadError.message);
      }
    }
    refreshBadges();
    const timer = window.setInterval(refreshBadges, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [token, location.pathname]);

  function submitSearch(event) {
    event.preventDefault();
    navigate(`/discover?q=${encodeURIComponent(search.trim())}`);
  }

  const links = [
    { to: '/', label: 'Home', icon: House },
    { to: '/discover', label: 'Explore', icon: Compass },
    { to: '/communities', label: 'Communities', icon: UsersRound },
    { to: '/messages', label: 'Messages', icon: MessageSquare, count: unreadMessages },
    { to: '/saved', label: 'Saved', icon: Bookmark },
    { to: '/notifications', label: 'Notifications', icon: Bell, count: unreadNotifications }
  ];

  return <div className="app-shell">
    <header className="topbar">
      <Brand />
      {badgeError && <span className="sr-only" role="status">Unread indicators could not be refreshed: {badgeError}</span>}
      <form className="top-search" onSubmit={submitSearch}>
        <input
          aria-label="Search people and posts"
          placeholder="Search people, posts, communities"
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
        <button type="submit" className="top-search-submit" aria-label="Search">
          <Search size={17} aria-hidden="true" />
        </button>
      </form>
      <div className="top-actions">
        <IconButton label="Create a post" onClick={() => navigate('/?compose=1')}><Plus size={20} /></IconButton>
        <IconButton label={`Messages${unreadMessages ? `, ${unreadMessages} unread` : ''}`} className="badge-button" onClick={() => navigate('/messages')}>
          <MessageSquare size={20} />{unreadMessages > 0 && <span className="nav-badge">{unreadMessages > 99 ? '99+' : unreadMessages}</span>}
        </IconButton>
        <IconButton label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ''}`}
          className={`badge-button ${location.pathname.startsWith('/notifications') ? 'active' : ''}`}
          onClick={() => navigate('/notifications')}>
          <Bell size={20} />{unreadNotifications > 0 && <span className="nav-badge">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>}
        </IconButton>
        <button className="profile-menu-trigger" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}>
          <Avatar user={user} size="small" /><ChevronDown size={15} />
        </button>
        {menuOpen && <div className="profile-menu">
          <Link to={`/u/${user.username}`}><Avatar user={user} size="small" /><span><b>{user.name}</b><small>@{user.username}</small></span></Link>
          <Link to="/settings/profile"><Settings size={17} /> Profile settings</Link>
          <Link to="/follow-requests"><UserPlus size={17} /> Follow requests</Link>
          {user.role === 'moderator' && <Link to="/moderation"><Shield size={17} /> Moderation</Link>}
          <button onClick={logout}><LogOut size={17} /> Log out</button>
        </div>}
      </div>
    </header>

    <div className="app-frame">
      <aside className="sidebar">
        <div className="sidebar-label">Menu</div>
        <nav className="side-nav" aria-label="Main navigation">
          {links.map(({ to, label, icon: Icon, count = 0 }) => {
            const active = to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);
            return <Link key={to} to={to} className={active ? 'active' : ''}>
              <Icon size={20} strokeWidth={active ? 2.4 : 1.8} /><span>{label}</span>
              {count > 0 && <span className="side-nav-badge">{count > 99 ? '99+' : count}</span>}
            </Link>;
          })}
          {user.role === 'moderator' && <Link to="/moderation" className={location.pathname === '/moderation' ? 'active' : ''}>
            <Shield size={20} /><span>Moderation</span>
          </Link>}
        </nav>
        <div className="sidebar-bottom">
          <Link className="sidebar-user" to={`/u/${user.username}`}>
            <Avatar user={user} />
            <span><b>{user.name}</b><small>@{user.username}</small></span>
            <ArrowUpRight size={16} />
          </Link>
        </div>
      </aside>
      <main className="main-content">{children}</main>
    </div>
    <nav className="mobile-nav" aria-label="Mobile navigation">
      {links.filter(link => link.to !== '/saved' && link.to !== '/notifications').map(({ to, label, icon: Icon, count = 0 }) =>
        <Link key={to} to={to} aria-label={label} className={location.pathname === to ? 'active' : ''}>
          <span className="nav-icon-wrap"><Icon size={22} />{count > 0 && <span className="nav-badge">{count > 99 ? '99+' : count}</span>}</span>
        </Link>)}
      <Link to={`/u/${user.username}`} aria-label="Your profile" className={location.pathname.startsWith('/u/') ? 'active' : ''}>
        <Avatar user={user} size="tiny" />
      </Link>
    </nav>
  </div>;
}

export function SuggestedPeople() {
  const { token, user } = useAuth();
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    request('/users/search', {}, token)
      .then(result => {
        if (active) setPeople(result.users.filter(person => !person.isFollowing).slice(0, 4));
      })
      .catch(() => {
        if (active) setError('Suggestions are unavailable right now.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token, user.followingCount]);

  if (!loading && !error && !people.length) return null;

  return <section className="feed-suggestions" aria-label="Suggested people to follow">
    <div className="suggestion-heading"><div><p className="eyebrow">Grow your circle</p><h2>Suggested for you</h2></div><Link to="/discover">See all</Link></div>
    {error && <p className="muted">{error}</p>}
    {loading
      ? <div className="suggestion-skeletons" aria-label="Loading suggestions"><span /><span /><span /><span /></div>
      : <div className="suggestion-grid">{people.map(person => <div className="suggestion-card" key={person._id}>
        <Link to={`/u/${person.username}`}><Avatar user={person} size="small" /></Link>
        <Link to={`/u/${person.username}`} className="suggested-name">
          <b>{person.name}</b><small>@{person.username}</small>
        </Link>
        <FollowButton person={person} compact />
      </div>)}</div>}
  </section>;
}
