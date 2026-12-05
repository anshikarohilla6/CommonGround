import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft, ArrowUpRight, Bell, Bookmark, Camera, Check, CheckCheck, ChevronDown,
  ChevronLeft, ChevronRight, Clock3, Compass, Eye, Flag, Heart, House,
  Image as ImageIcon, LoaderCircle, LockKeyhole, LogOut, MessageCircle, MessageSquare,
  MoreHorizontal, Pencil, Plus, Reply, Search, Send, Settings, Shield, Trash2,
  UserCheck, UserPlus, UsersRound, Video, X
} from 'lucide-react';
import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import {
  BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate,
  useParams, useSearchParams
} from 'react-router-dom';
import './styles.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const API_ORIGIN = new URL(API).origin;
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const POST_INTENTS = [
  { value: 'question', label: 'Question' },
  { value: 'celebration', label: 'Celebration' },
  { value: 'support', label: 'Looking for support' },
  { value: 'sharing', label: 'Just sharing' }
];
const POST_INTENT_LABELS = Object.fromEntries(POST_INTENTS.map(intent => [intent.value, intent.label]));
const CONVERSATION_PROMPTS = [
  'What is something good from your week?',
  'What are you curious about lately?',
  'Anything you would like a hand with?'
];
const AuthContext = createContext(null);
const ToastContext = createContext(() => {});

async function request(path, options = {}, token) {
  const headers = { ...options.headers };
  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body !== 'string') {
    body = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  } else if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API}${path}`, { ...options, body, headers });
  const payload = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(payload?.message || 'Something went wrong. Please try again.');
  return payload;
}

function useAuth() {
  return useContext(AuthContext);
}

function useToast() {
  return useContext(ToastContext);
}

function mediaUrl(url) {
  return url?.startsWith('/') ? `${API_ORIGIN}${url}` : url;
}

function postMediaItems(post) {
  if (Array.isArray(post?.media) && post.media.length) return post.media;
  return post?.mediaUrl ? [{ url: post.mediaUrl, mediaType: post.mediaType }] : [];
}

function PostMediaImage({ src, alt }) {
  const [unavailable, setUnavailable] = useState(false);
  if (unavailable) {
    return <span className="media-fallback" role="img" aria-label="Image unavailable">
      <ImageIcon size={28} /><small>Image unavailable</small>
    </span>;
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setUnavailable(true)} />;
}

function Avatar({ user, size = 'normal', className = '' }) {
  const name = user?.name || user?.username || 'Common Ground member';
  return <span className={`avatar avatar-${size} ${className}`}>
    {user?.avatarUrl
      ? <img src={mediaUrl(user.avatarUrl)} alt={`${name}'s profile`} />
      : <span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
  </span>;
}

function IconButton({ label, className = '', children, ...props }) {
  return <button aria-label={label} title={label} className={`icon-button ${className}`} {...props}>
    {children}
  </button>;
}

function Brand({ className = '' }) {
  return <Link to="/" className={`brand ${className}`} aria-label="Common Ground home">
    <span className="brand-mark" aria-hidden="true"><UsersRound size={19} strokeWidth={2.2} /></span>
    <span className="brand-name">Common Ground</span>
  </Link>;
}

function Shell({ children }) {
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
        <Search size={17} aria-hidden="true" />
        <input
          aria-label="Search people and posts"
          placeholder="Search people, posts, communities"
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
        <button type="submit" className="sr-only">Search</button>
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
      <aside className="right-rail">
        <SuggestedPeople />
      </aside>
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

function SuggestedPeople() {
  const { token, user } = useAuth();
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    request('/users/search', {}, token)
      .then(result => setPeople(result.users.filter(person => !person.isFollowing).slice(0, 4)))
      .catch(() => setError('Suggestions are unavailable right now.'));
  }, [token, user.followingCount]);

  return <section className="rail-card">
    <div className="rail-heading"><h3>People to know</h3><Link to="/discover">See all</Link></div>
    {error && <p className="muted">{error}</p>}
    {people.map(person => <div className="suggested-person" key={person._id}>
      <Link to={`/u/${person.username}`}><Avatar user={person} size="small" /></Link>
      <Link to={`/u/${person.username}`} className="suggested-name">
        <b>{person.name}</b><small>@{person.username}</small>
      </Link>
      <FollowButton person={person} compact />
    </div>)}
    {!people.length && !error && <p className="muted small-copy">Find new voices in Explore.</p>}
  </section>;
}

function FollowButton({ person, compact = false, onChange }) {
  const { token, user, setUser } = useAuth();
  const [following, setFollowing] = useState(Boolean(person.isFollowing));
  const [requested, setRequested] = useState(Boolean(person.followRequested));
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    setFollowing(Boolean(person.isFollowing));
    setRequested(Boolean(person.followRequested));
  }, [person._id, person.isFollowing, person.followRequested]);
  if (person._id === user.id) return null;

  async function toggleFollow() {
    setBusy(true);
    try {
      const result = await request(`/users/${person._id}/follow`, { method: 'POST' }, token);
      setFollowing(result.following);
      setRequested(result.requested);
      if (onChange) onChange(result);
      setUser({ ...user, followingCount: result.followingCount });
      toast(result.requested ? 'Follow request sent.' : following ? 'You unfollowed this member.' :
        person.isPrivate && !result.following ? 'Follow request canceled.' : 'You are now following this member.', 'success');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return <button className={`follow-button ${following || requested ? 'following' : ''} ${compact ? 'compact' : ''}`}
    onClick={toggleFollow} disabled={busy}>
    {busy ? <LoaderCircle size={15} className="spin" /> : following ? <><UserCheck size={15} /> Following</> :
      requested ? <><Clock3 size={15} /> Requested</> : <><UserPlus size={15} /> {person.isPrivate ? 'Request' : 'Follow'}</>}
  </button>;
}

function MessageProfileButton({ person }) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function openConversation() {
    setBusy(true);
    try {
      const result = await request('/conversations', {
        method: 'POST',
        body: { userId: person._id }
      }, token);
      navigate(`/messages/${result.conversation._id}`);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return <button className="secondary-button" onClick={openConversation} disabled={busy}>
    {busy ? <LoaderCircle size={16} className="spin" /> : <MessageSquare size={16} />} Message
  </button>;
}

function FeedPage() {
  const { token } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [feed, setFeed] = useState('for-you');
  const [composerOpen, setComposerOpen] = useState(searchParams.get('compose') === '1');

  async function loadPosts(nextPage = 0, selectedFeed = feed) {
    setLoading(true);
    setError('');
    try {
      const feedParam = selectedFeed === 'following' ? '?feed=following' : '';
      const result = await request(`/posts${feedParam}${feedParam ? '&' : '?'}page=${nextPage}`, {}, token);
      setPosts(current => nextPage === 0 ? result.posts : [...current, ...result.posts]);
      setHasMore(result.hasMore);
      setPage(nextPage);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadPosts(0, feed); }, [feed, token]);

  useEffect(() => {
    if (searchParams.get('compose') === '1') {
      setComposerOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  function updatePost(updated, deletedId) {
    if (deletedId) {
      setPosts(current => current.filter(post => post._id !== deletedId));
      return;
    }
    if (!updated) return;
    setPosts(current => current.map(post => post._id === updated._id ? { ...post, ...updated } : post));
  }

  return <div className="feed-column">
    <StoryTray />
    <div className="feed-tabs" role="tablist" aria-label="Choose feed">
      <button role="tab" aria-selected={feed === 'for-you'} className={feed === 'for-you' ? 'selected' : ''}
        onClick={() => setFeed('for-you')}>For you</button>
      <button role="tab" aria-selected={feed === 'following'} className={feed === 'following' ? 'selected' : ''}
        onClick={() => setFeed('following')}>Following</button>
    </div>
    {error && <div className="error-card"><p>{error}</p><button className="secondary-button" onClick={() => loadPosts(0)}>Try again</button></div>}
    {loading && !posts.length && <FeedSkeleton />}
    {!loading && !error && posts.length === 0 && <div className="empty-card">
      <span className="empty-icon"><MessageCircle size={25} /></span>
      <h2>{feed === 'following' ? 'Your circle is quiet for now' : 'A fresh start'}</h2>
      <p>{feed === 'following' ? 'Follow a few people and their posts will show up here.' : 'Be the first to share something with your community.'}</p>
      <Link to="/discover" className="secondary-button"><Compass size={17} /> Find people</Link>
    </div>}
    {posts.map(post => <PostCard key={post._id} post={post} onChanged={updatePost} />)}
    {loading && posts.length > 0 && <p className="loading-more">Loading more posts…</p>}
    {!loading && hasMore && <button className="load-more" onClick={() => loadPosts(page + 1)}>Show more posts</button>}
    {composerOpen && <PostComposer onClose={() => setComposerOpen(false)} onCreated={post => {
      setPosts(current => [post, ...current]);
      setComposerOpen(false);
    }} />}
  </div>;
}

function FeedSkeleton() {
  return <div className="skeleton-list" aria-label="Loading posts">
    {[0, 1, 2].map(item => <div className="skeleton-post" key={item}><span /><div><i /><i /><b /></div></div>)}
  </div>;
}

function StoryTray() {
  const { token, user } = useAuth();
  const [stories, setStories] = useState([]);
  const [composerOpen, setComposerOpen] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadStories() {
      try {
        const result = await request('/stories', {}, token);
        if (active) {
          setStories(result.stories);
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      }
    }
    loadStories();
    const timer = window.setInterval(loadStories, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [token]);

  const groups = useMemo(() => {
    const grouped = new Map();
    stories.forEach(story => {
      const authorId = story.authorId?._id;
      if (!authorId) return;
      if (!grouped.has(authorId)) grouped.set(authorId, { author: story.authorId, stories: [] });
      grouped.get(authorId).stories.push(story);
    });
    return [...grouped.values()].sort((first, second) =>
      String(first.author._id) === user.id ? -1 : String(second.author._id) === user.id ? 1 : 0);
  }, [stories, user.id]);

  const ownGroup = groups.find(group => String(group.author._id) === user.id);
  const markSeen = useCallback(id => setStories(current => current.map(story =>
    story._id === id ? { ...story, viewedByMe: true } : story)), []);

  function removeStory(id) {
    setStories(current => current.filter(story => story._id !== id));
  }

  return <section className="story-tray" aria-label="Statuses">
    <div className="story-own-wrap">
      <button className={`story-entry add-story ${ownGroup?.stories.some(story => !story.viewedByMe) ? 'has-unseen' : ''}`}
        onClick={() => ownGroup ? setViewing(ownGroup) : setComposerOpen(true)}>
        <span className="story-avatar-wrap">
          <Avatar user={user} size="large" />
          {!ownGroup && <span className="story-add-icon"><Plus size={14} /></span>}
        </span>
        <small>{ownGroup ? 'Your status' : 'Add status'}</small>
      </button>
      {ownGroup && <button className="story-add-more" onClick={() => setComposerOpen(true)} aria-label="Add another status"><Plus size={14} /></button>}
    </div>
    {groups.filter(group => group.author._id !== user.id).map(group => <button key={group.author._id}
      className={`story-entry ${group.stories.some(story => !story.viewedByMe) ? 'has-unseen' : ''}`}
      onClick={() => setViewing(group)}>
      <span className="story-avatar-wrap"><Avatar user={group.author} size="large" /></span>
      <small>{group.author.name?.split(' ')[0] || 'Member'}</small>
    </button>)}
    {error && <span className="story-load-error" role="status">{error}</span>}
    {composerOpen && <StoryComposer token={token} onClose={() => setComposerOpen(false)} onCreated={story => {
      setStories(current => [...current.filter(item => item.authorId?._id !== user.id), story]);
      setComposerOpen(false);
    }} />}
    {viewing && <StoryViewer key={viewing.author._id} group={viewing} token={token} user={user} onClose={() => setViewing(null)}
      onDeleted={removeStory} onSeen={markSeen} />}
  </section>;
}

function StoryComposer({ token, onClose, onCreated }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function selectFile(event) {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;
    const image = selected.type.startsWith('image/');
    const video = selected.type.startsWith('video/');
    if ((!image && !video) || (image && selected.size > 12 * 1024 * 1024) ||
      (video && selected.size > 50 * 1024 * 1024)) {
      setError(image ? 'Photos must be 12 MB or smaller.' :
        video ? 'Videos must be 50 MB or smaller.' : 'Choose a supported image or video.');
      return;
    }
    setError('');
    setFile(selected);
  }

  async function submit(event) {
    event.preventDefault();
    if (!text.trim() && !file) {
      setError('Write a status or add a photo/video.');
      return;
    }
    const body = new FormData();
    body.append('text', text.trim());
    if (file) body.append('media', file);
    setBusy(true);
    setError('');
    try {
      const result = await request('/stories', { method: 'POST', body }, token);
      onCreated(result.story);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal-card story-composer" role="dialog" aria-modal="true" aria-labelledby="story-title">
      <div className="modal-header"><h2 id="story-title">Share a status</h2><IconButton label="Close" onClick={onClose}><X size={20} /></IconButton></div>
      <form onSubmit={submit}>
        <textarea className="caption-input story-caption-input" value={text} onChange={event => setText(event.target.value)}
          placeholder="A little moment from your day…" maxLength={300} autoFocus />
        {previewUrl && <div className="story-upload-preview">
          {file.type.startsWith('video/') ? <video src={previewUrl} controls /> : <img src={previewUrl} alt="Status preview" />}
          <IconButton label="Remove selected media" className="remove-preview" type="button" onClick={() => setFile(null)}><X size={18} /></IconButton>
        </div>}
        <div className="composer-tools">
          <label className="media-picker-button"><ImageIcon size={18} /><span>Photo/video</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" onChange={selectFile} />
          </label>
          <span className="character-count">{text.length}/300</span>
        </div>
        {error && <p className="form-error">{error}</p>}
        <button className="primary-button composer-submit" disabled={busy || (!text.trim() && !file)}>
          {busy ? <><LoaderCircle size={17} className="spin" /> Sharing…</> : <><Send size={17} /> Share for 24 hours</>}
        </button>
      </form>
    </section>
  </div>;
}

function StoryViewer({ group, token, user, onClose, onDeleted, onSeen }) {
  const [index, setIndex] = useState(() => Math.max(0, group.stories.findIndex(story => !story.viewedByMe)));
  const [error, setError] = useState('');
  const story = group.stories[index];
  const ownStory = String(group.author._id) === user.id;

  useEffect(() => {
    if (!story || ownStory) return;
    request(`/stories/${story._id}/view`, { method: 'POST' }, token)
      .then(() => onSeen(story._id))
      .catch(viewError => setError(viewError.message));
  }, [story?._id, ownStory, onSeen, token]);

  if (!story) return null;

  function move(direction) {
    const nextIndex = index + direction;
    if (nextIndex < 0) return;
    if (nextIndex >= group.stories.length) {
      onClose();
      return;
    }
    setIndex(nextIndex);
    setError('');
  }

  async function deleteCurrent() {
    try {
      await request(`/stories/${story._id}`, { method: 'DELETE' }, token);
      onDeleted(story._id);
      if (group.stories.length === 1) onClose();
      else move(1);
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  return <div className="modal-backdrop story-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="story-viewer" role="dialog" aria-modal="true" aria-label={`${group.author.name}'s status`}>
      <div className="story-progress">{group.stories.map((item, itemIndex) =>
        <span key={item._id} className={itemIndex <= index ? 'complete' : ''} />)}</div>
      <header className="story-viewer-header">
        <Avatar user={group.author} size="small" /><span><b>{group.author.name}</b><small>{timeAgo(story.createdAt)}</small></span>
        {ownStory && <small className="story-view-count"><Eye size={14} /> {story.viewerCount || 0}</small>}
        {ownStory && <IconButton label="Delete status" onClick={deleteCurrent}><Trash2 size={17} /></IconButton>}
        <IconButton label="Close status" onClick={onClose}><X size={19} /></IconButton>
      </header>
      <div className={`story-viewer-content ${story.mediaType === 'video' ? 'is-video' : ''}`}>
        {story.mediaUrl && (story.mediaType === 'video'
          ? <video src={mediaUrl(story.mediaUrl)} controls autoPlay />
          : <img src={mediaUrl(story.mediaUrl)} alt={`${group.author.name}'s status`} />)}
        {story.text && <p>{story.text}</p>}
      </div>
      <button className="story-nav story-nav-prev" onClick={() => move(-1)} aria-label="Previous status"><ChevronLeft size={24} /></button>
      <button className="story-nav story-nav-next" onClick={() => move(1)} aria-label="Next status"><ChevronRight size={24} /></button>
      {error && <p className="form-error story-viewer-error">{error}</p>}
    </section>
  </div>;
}

function PostComposer({ onClose, onCreated, communityId = null, initialPost = null }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [caption, setCaption] = useState(initialPost?.text || '');
  const [intent, setIntent] = useState(initialPost?.intent || '');
  const [existingMedia, setExistingMedia] = useState(() => postMediaItems(initialPost));
  const [files, setFiles] = useState([]);
  const [previewUrls, setPreviewUrls] = useState([]);
  const [mediaAspect, setMediaAspect] = useState(initialPost?.mediaAspect || 'original');
  const [mediaFilter, setMediaFilter] = useState(initialPost?.mediaFilter || 'none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const urls = files.map(file => URL.createObjectURL(file));
    setPreviewUrls(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [files]);

  function chooseFiles(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selected.length) return;
    if (existingMedia.length + files.length + selected.length > 10) {
      setError('A post can contain up to 10 photos or videos.');
      return;
    }
    const invalidFile = selected.find(file => {
      const isImage = file.type.startsWith('image/');
      const isVideo = file.type.startsWith('video/');
      return (!isImage && !isVideo) ||
        (isImage && file.size > 12 * 1024 * 1024) ||
        (isVideo && file.size > 50 * 1024 * 1024);
    });
    if (invalidFile) {
      setError(invalidFile.type.startsWith('image/') ? 'Photos must be 12 MB or smaller.' :
        invalidFile.type.startsWith('video/') ? 'Videos must be 50 MB or smaller.' :
          'Choose supported image or video files.');
      return;
    }
    setError('');
    setFiles(current => [...current, ...selected]);
  }

  async function submit(event) {
    event.preventDefault();
    if (!caption.trim() && !existingMedia.length && !files.length) {
      setError('Add a caption or choose a photo/video to share.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      body.append('text', caption.trim());
      body.append('intent', intent);
      body.append('mediaAspect', mediaAspect);
      body.append('mediaFilter', mediaFilter);
      if (communityId) body.append('communityId', communityId);
      if (initialPost) body.append('mediaKeep', JSON.stringify(existingMedia));
      files.forEach(file => body.append('media', file));
      const result = await request(initialPost ? `/posts/${initialPost._id}` : '/posts', {
        method: initialPost ? 'PUT' : 'POST',
        body
      }, token);
      toast(initialPost ? 'Your post has been updated.' : 'Your post is live.', 'success');
      onCreated(result.post);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal-card composer-modal" role="dialog" aria-modal="true" aria-labelledby="composer-title">
      <div className="modal-header"><h2 id="composer-title">{initialPost ? 'Edit your post' : 'Create a post'}</h2><IconButton label="Close" onClick={onClose}><X size={20} /></IconButton></div>
      <form onSubmit={submit}>
        <div className="composer-author"><Avatar user={user} /><div><b>{user.name}</b><span>{communityId ? 'Posting to this community' : 'Sharing with everyone'}</span></div></div>
        <textarea className="caption-input" value={caption} onChange={event => setCaption(event.target.value)}
          placeholder="What would you like to share?" maxLength={2200} autoFocus />
        <div className="post-intent-picker" role="group" aria-label="Add context to your post">
          <span>Post context</span>
          {POST_INTENTS.map(option => <button key={option.value} type="button"
            className={intent === option.value ? 'selected' : ''}
            aria-pressed={intent === option.value}
            onClick={() => setIntent(current => current === option.value ? '' : option.value)}>
            {option.label}
          </button>)}
        </div>
        {(existingMedia.length > 0 || files.length > 0) && <div className="upload-preview-grid">
          {existingMedia.map((item, index) => <div className={`upload-preview-item media-filter-${mediaFilter}`} key={`existing-${item.url}`}
            style={{ aspectRatio: mediaAspect === 'square' ? '1' : mediaAspect === 'portrait' ? '4 / 5' : undefined }}>
            {item.mediaType === 'video' ? <video src={mediaUrl(item.url)} controls /> : <img src={mediaUrl(item.url)} alt="Selected post preview" />}
            <IconButton label={`Remove media ${index + 1}`} className="remove-preview" type="button"
              onClick={() => setExistingMedia(current => current.filter((_, itemIndex) => itemIndex !== index))}><X size={17} /></IconButton>
          </div>)}
          {files.map((file, index) => <div className={`upload-preview-item media-filter-${mediaFilter}`} key={`${file.name}-${index}`}
            style={{ aspectRatio: mediaAspect === 'square' ? '1' : mediaAspect === 'portrait' ? '4 / 5' : undefined }}>
            {file.type.startsWith('video/')
              ? <video src={previewUrls[index]} controls />
              : <img src={previewUrls[index]} alt="Selected post preview" />}
            <IconButton label={`Remove new media ${index + 1}`} className="remove-preview" type="button"
              onClick={() => setFiles(current => current.filter((_, fileIndex) => fileIndex !== index))}><X size={17} /></IconButton>
          </div>)}
        </div>}
        {(existingMedia.length > 0 || files.length > 0) && <div className="media-adjustments">
          <div><b>Crop</b>{[
            ['original', 'Original'], ['square', 'Square'], ['portrait', 'Portrait']
          ].map(([value, label]) => <button key={value} type="button" className={mediaAspect === value ? 'selected' : ''}
            aria-pressed={mediaAspect === value} onClick={() => setMediaAspect(value)}>{label}</button>)}</div>
          <div><b>Look</b>{[
            ['none', 'Natural'], ['warm', 'Warm'], ['mono', 'Mono'], ['bright', 'Bright']
          ].map(([value, label]) => <button key={value} type="button" className={mediaFilter === value ? 'selected' : ''}
            aria-pressed={mediaFilter === value} onClick={() => setMediaFilter(value)}>{label}</button>)}</div>
        </div>}
        <div className="composer-tools">
          <div className="media-picker">
            <label className="media-picker-button"><ImageIcon size={19} /><span>Photos</span>
              <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" onChange={chooseFiles} />
            </label>
            <label className="media-picker-button video-tool"><Video size={19} /><span>Videos</span>
              <input type="file" multiple accept="video/mp4,video/webm,video/quicktime" onChange={chooseFiles} />
            </label>
          </div>
          <span className="character-count">{caption.length}/2200</span>
        </div>
        {(existingMedia.length > 0 || files.length > 0) && <p className="attached-file">
          <ImageIcon size={15} />{existingMedia.length + files.length} of 10 media items selected
        </p>}
        {error && <p className="form-error">{error}</p>}
        <button className="primary-button composer-submit" disabled={busy || (!caption.trim() && !existingMedia.length && !files.length)}>
          {busy ? <><LoaderCircle size={17} className="spin" /> {initialPost ? 'Saving…' : 'Sharing…'}</> :
            <><Send size={17} /> {initialPost ? 'Save changes' : 'Share post'}</>}
        </button>
      </form>
    </section>
  </div>;
}

function PostCard({ post: initialPost, onChanged, showCommunity = true }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [post, setPost] = useState(initialPost);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doubleTapHeartIndex, setDoubleTapHeartIndex] = useState(-1);
  const [mediaIndex, setMediaIndex] = useState(0);
  const mediaGalleryRef = React.useRef(null);
  const doubleTapTimer = React.useRef(null);
  const lastTouchTapAt = React.useRef(0);
  const lastTouchTapIndex = React.useRef(-1);
  const lastTouchLikeAt = React.useRef(0);
  const lastTouchStart = React.useRef(null);
  const mine = post.authorId?._id === user.id || post.authorId?.id === user.id;
  const liked = post.likedByMe ?? post.likes?.some(id => String(id) === user.id);
  const saved = post.savedByMe ?? post.bookmarkedBy?.some(id => String(id) === user.id);
  const intentLabel = POST_INTENT_LABELS[post.intent];
  const mediaItems = postMediaItems(post);

  useEffect(() => setPost(initialPost), [initialPost]);
  useEffect(() => () => window.clearTimeout(doubleTapTimer.current), []);
  useEffect(() => {
    setMediaIndex(current => Math.min(current, Math.max(mediaItems.length - 1, 0)));
  }, [mediaItems.length]);

  async function toggleAction(action) {
    setBusy(true);
    try {
      const result = await request(`/posts/${post._id}/${action}`, { method: 'POST' }, token);
      setPost(result.post);
      if (onChanged) onChanged(result.post);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function likeFromDoubleTap(event, index) {
    if (!liked && !busy) toggleAction('like');
    setDoubleTapHeartIndex(index);
    window.clearTimeout(doubleTapTimer.current);
    doubleTapTimer.current = window.setTimeout(() => setDoubleTapHeartIndex(-1), 700);
  }

  function handleMediaPointerDown(event, index) {
    if (event.pointerType === 'touch') {
      lastTouchStart.current = { x: event.clientX, y: event.clientY, index };
    }
  }

  function isVideoControlTap(event) {
    if (!(event.target instanceof HTMLVideoElement) || !event.target.controls) return false;
    const bounds = event.target.getBoundingClientRect();
    return event.clientY >= bounds.bottom - 48;
  }

  function handleMediaPointerUp(event, index) {
    if (event.pointerType !== 'touch' || isVideoControlTap(event)) return;
    const touchStart = lastTouchStart.current;
    lastTouchStart.current = null;
    if (!touchStart || touchStart.index !== index ||
      Math.abs(event.clientX - touchStart.x) > 12 || Math.abs(event.clientY - touchStart.y) > 12) return;
    const now = Date.now();
    if (lastTouchTapIndex.current === index && now - lastTouchTapAt.current < 350) {
      lastTouchTapAt.current = 0;
      lastTouchTapIndex.current = -1;
      lastTouchLikeAt.current = now;
      likeFromDoubleTap(event, index);
    } else {
      lastTouchTapAt.current = now;
      lastTouchTapIndex.current = index;
    }
  }

  function handleMediaDoubleClick(event, index) {
    if (isVideoControlTap(event) || Date.now() - lastTouchLikeAt.current < 500) return;
    likeFromDoubleTap(event, index);
  }

  function handleMediaScroll() {
    const gallery = mediaGalleryRef.current;
    if (!gallery || !gallery.clientWidth) return;
    const nextIndex = Math.min(mediaItems.length - 1, Math.round(gallery.scrollLeft / gallery.clientWidth));
    setMediaIndex(current => current === nextIndex ? current : nextIndex);
  }

  function goToMedia(index) {
    const nextIndex = Math.max(0, Math.min(index, mediaItems.length - 1));
    const gallery = mediaGalleryRef.current;
    if (gallery) gallery.scrollTo({ left: nextIndex * gallery.clientWidth, behavior: 'smooth' });
    setMediaIndex(nextIndex);
  }

  async function deletePost() {
    if (!window.confirm('Delete this post? This cannot be undone.')) return;
    try {
      await request(`/posts/${post._id}`, { method: 'DELETE' }, token);
      toast('Post deleted.', 'success');
      if (onChanged) onChanged(null, post._id);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function sharePost() {
    const link = `${window.location.origin}/posts/${post._id}`;
    try {
      await navigator.clipboard.writeText(link);
      toast('Post link copied.', 'success');
    } catch {
      toast(link, 'info');
    }
  }

  return <article className="post-card">
    <div className="post-card-head">
      <Link to={`/u/${post.authorId?.username}`} className="post-author">
        <Avatar user={post.authorId} />
        <span><b>{post.authorId?.name || 'Common Ground member'}</b><small>@{post.authorId?.username} · {timeAgo(post.createdAt)}</small></span>
      </Link>
      {showCommunity && post.communityId && <Link to={`/communities/${post.communityId._id}`} className="post-community">c/{post.communityId.slug}</Link>}
      <div className="post-menu-wrap">
        <IconButton label="Post options" onClick={() => setMenuOpen(!menuOpen)}><MoreHorizontal size={21} /></IconButton>
        {menuOpen && <div className="post-menu">
          {(mine || user.role === 'moderator') && <button onClick={() => { setEditing(true); setMenuOpen(false); }}><Pencil size={15} /> Edit post</button>}
          {(mine || user.role === 'moderator') && <button className="danger-option" onClick={deletePost}><Trash2 size={15} /> Delete post</button>}
          {!mine && <button onClick={() => { setReportOpen(true); setMenuOpen(false); }}><Flag size={15} /> Report post</button>}
        </div>}
      </div>
    </div>
    {intentLabel && <span className={`post-intent post-intent-${post.intent}`}>{intentLabel}</span>}
    {post.text && <p className="post-caption">{post.text}</p>}
    {!!mediaItems.length && <div className="post-media-carousel" role="group" aria-roledescription="carousel" aria-label="Post media">
      <div
        ref={mediaGalleryRef}
        className={`post-media-gallery media-count-${mediaItems.length === 1 ? 1 : 'multiple'} media-aspect-${post.mediaAspect || 'original'}`}
        onScroll={handleMediaScroll}
      >
        {mediaItems.map((item, index) => <div
          key={`${item.url}-${index}`}
          className={`post-media-item media-filter-${post.mediaFilter || 'none'}`}
          role="group"
          aria-roledescription="slide"
          aria-label={`${index + 1} of ${mediaItems.length}`}
          onPointerDown={event => handleMediaPointerDown(event, index)}
          onPointerUp={event => handleMediaPointerUp(event, index)}
          onPointerCancel={() => { lastTouchStart.current = null; }}
          onDoubleClick={event => handleMediaDoubleClick(event, index)}
        >
          {item.mediaType === 'video'
            ? <video src={mediaUrl(item.url)} controls preload="metadata" />
            : <PostMediaImage src={mediaUrl(item.url)} alt={post.text ? `Post by ${post.authorId?.name}` : 'Shared photo'} />}
          {doubleTapHeartIndex === index && <span className="double-tap-heart" aria-hidden="true"><Heart size={68} fill="currentColor" /></span>}
        </div>)}
      </div>
      {mediaItems.length > 1 && <>
        <span className="post-media-count" aria-live="polite">{mediaIndex + 1} / {mediaItems.length}</span>
        <IconButton
          label="Previous photo"
          className="post-media-arrow post-media-arrow-prev"
          onClick={() => goToMedia(mediaIndex - 1)}
          disabled={mediaIndex === 0}
        ><ChevronLeft size={20} /></IconButton>
        <IconButton
          label="Next photo"
          className="post-media-arrow post-media-arrow-next"
          onClick={() => goToMedia(mediaIndex + 1)}
          disabled={mediaIndex === mediaItems.length - 1}
        ><ChevronRight size={20} /></IconButton>
        <div className="post-media-dots" role="group" aria-label="Choose a photo">
          {mediaItems.map((item, index) => <button
            key={`${item.url}-indicator`}
            type="button"
            className={index === mediaIndex ? 'active' : ''}
            aria-label={`Show photo ${index + 1}`}
            aria-current={index === mediaIndex ? 'true' : undefined}
            onClick={() => goToMedia(index)}
          />)}
        </div>
      </>}
    </div>}
    <div className="post-actions">
      <button className={liked ? 'is-liked' : ''} onClick={() => toggleAction('like')} disabled={busy}>
        <Heart size={20} fill={liked ? 'currentColor' : 'none'} /><span>{post.likes?.length || 0}</span><span className="action-word">Like</span>
      </button>
      <button className={commentsOpen ? 'is-active' : ''} onClick={() => setCommentsOpen(!commentsOpen)}>
        <MessageCircle size={20} /><span>{post.commentCount || 0}</span><span className="action-word">Comment</span>
      </button>
      <button className={saved ? 'is-saved' : ''} onClick={() => toggleAction('bookmark')} disabled={busy}>
        <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} /><span className="action-word">{saved ? 'Saved' : 'Save'}</span>
      </button>
      <button className="share-action" onClick={sharePost}><Send size={19} /><span className="action-word">Share</span></button>
    </div>
    {commentsOpen && <Comments post={post} onCountChange={count => setPost(current => ({ ...current, commentCount: count }))} />}
    {reportOpen && <ReportDialog targetType="post" targetId={post._id} onClose={() => setReportOpen(false)} />}
    {editing && <PostComposer initialPost={post} onClose={() => setEditing(false)} onCreated={updated => {
      setPost(updated);
      setEditing(false);
      if (onChanged) onChanged(updated);
    }} />}
  </article>;
}

function PostGrid({ posts }) {
  return <div className="post-grid">
    {posts.map(post => {
      const media = postMediaItems(post);
      const cover = media[0];
      return <Link
        key={post._id}
        to={`/posts/${post._id}`}
        className="post-grid-item"
        aria-label={`Open post by ${post.authorId?.name || 'Common Ground member'}`}
      >
        {cover?.mediaType === 'video'
          ? <video src={mediaUrl(cover.url)} muted playsInline preload="metadata" />
          : cover
            ? <PostMediaImage src={mediaUrl(cover.url)} alt="" />
            : <span className="post-grid-text">{post.text || 'Shared a post'}</span>}
        {media.length > 1 && <span className="post-grid-media-count"><ImageIcon size={16} /><span>{media.length}</span></span>}
        {cover?.mediaType === 'video' && <span className="post-grid-video-icon"><Video size={18} fill="currentColor" /></span>}
        <span className="post-grid-overlay">
          <span><Heart size={17} fill="currentColor" />{post.likes?.length || 0}</span>
          <span><MessageCircle size={17} fill="currentColor" />{post.commentCount || 0}</span>
        </span>
      </Link>;
    })}
  </div>;
}

function timeAgo(value) {
  const date = new Date(value);
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function Comments({ post, onCountChange }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [comments, setComments] = useState([]);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    request(`/posts/${post._id}/comments`, {}, token)
      .then(result => { if (active) setComments(result.comments); })
      .catch(loadError => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [post._id, token]);

  async function submit(event) {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await request(`/posts/${post._id}/comments`, {
        method: 'POST',
        body: { body: text.trim(), parentCommentId: replyTo?._id || null }
      }, token);
      setComments(current => [...current, result.comment]);
      setText('');
      setReplyTo(null);
      onCountChange(comments.length + 1);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteComment(comment) {
    if (!window.confirm('Delete this comment and its replies?')) return;
    try {
      await request(`/comments/${comment._id}`, { method: 'DELETE' }, token);
      const deletedIds = new Set([String(comment._id)]);
      let foundReply = true;
      while (foundReply) {
        foundReply = false;
        for (const item of comments) {
          if (item.parentCommentId && deletedIds.has(String(item.parentCommentId)) && !deletedIds.has(String(item._id))) {
            deletedIds.add(String(item._id));
            foundReply = true;
          }
        }
      }
      setComments(current => current.filter(item => !deletedIds.has(String(item._id))));
      onCountChange(Math.max(0, comments.length - deletedIds.size));
      toast('Comment deleted.', 'success');
    } catch (deleteError) {
      toast(deleteError.message, 'error');
    }
  }

  function renderComment(comment, depth = 0) {
    const replies = comments.filter(item => String(item.parentCommentId || '') === String(comment._id));
    const canDelete = comment.authorId?._id === user.id || user.role === 'moderator';
    return <div className={`comment-row ${depth ? 'comment-reply' : ''}`} key={comment._id}>
      <Avatar user={comment.authorId} size="tiny" />
      <div className="comment-body">
        <div className="comment-bubble"><b>{comment.authorId?.name || `@${comment.authorId?.username}`}</b><p>{comment.body}</p></div>
        <div className="comment-tools"><span>{timeAgo(comment.createdAt)}</span>
          <button onClick={() => { setReplyTo(comment); setText(`@${comment.authorId?.username} `); }}>Reply</button>
          {canDelete && <button onClick={() => deleteComment(comment)}>Delete</button>}
        </div>
        {replies.map(reply => renderComment(reply, depth + 1))}
      </div>
    </div>;
  }

  const roots = comments.filter(comment => !comment.parentCommentId);
  return <section className="comments-panel" aria-label="Comments">
    {loading && <p className="muted small-copy">Loading comments…</p>}
    {!loading && !error && roots.length === 0 && <p className="muted small-copy">No comments yet. Start a kind conversation.</p>}
    {error && <p className="form-error">{error}</p>}
    <div className="comment-list">{roots.map(comment => renderComment(comment))}</div>
    {replyTo && <div className="replying-to">Replying to @{replyTo.authorId?.username}<button onClick={() => { setReplyTo(null); setText(''); }} aria-label="Cancel reply"><X size={14} /></button></div>}
    <form className="comment-form" onSubmit={submit}>
      <Avatar user={user} size="small" />
      <input value={text} onChange={event => setText(event.target.value)} placeholder="Write a comment…" maxLength={1000} aria-label="Write a comment" />
      <button type="submit" disabled={busy || !text.trim()} aria-label="Send comment">
        {busy ? <LoaderCircle size={18} className="spin" /> : <Send size={18} />}
      </button>
    </form>
  </section>;
}

function ReportDialog({ targetType, targetId, onClose }) {
  const { token } = useAuth();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await request('/reports', { method: 'POST', body: { targetType, targetId, reason } }, token);
      toast('Thanks. Your report was sent to the moderators.', 'success');
      onClose();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <div className="modal-header"><h2 id="report-title">Report this {targetType}</h2><IconButton label="Close" onClick={onClose}><X size={20} /></IconButton></div>
      <form onSubmit={submit}>
        <p className="muted">Let the moderation team know what is wrong. Reports are private.</p>
        <label className="field-label">What should we know?
          <textarea value={reason} onChange={event => setReason(event.target.value)} required maxLength={500} minLength={5} />
        </label>
        {error && <p className="form-error">{error}</p>}
        <button className="primary-button full-width" disabled={busy}>{busy ? 'Sending…' : 'Submit report'}</button>
      </form>
    </section>
  </div>;
}

function DiscoverPage() {
  const { token, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [users, setUsers] = useState([]);
  const [posts, setPosts] = useState([]);
  const [communities, setCommunities] = useState([]);
  const [tab, setTab] = useState('people');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const searchSequence = React.useRef(0);

  const search = useCallback(async term => {
    const sequence = ++searchSequence.current;
    const normalized = term.trim();
    setLoading(true);
    setError('');
    setSearchParams(normalized ? { q: normalized } : {}, { replace: true });
    try {
      if (!normalized) {
        const result = await request('/users/search', {}, token);
        if (sequence === searchSequence.current) {
          setUsers(result.users);
          setPosts([]);
          setCommunities([]);
        }
        return;
      }
      const [peopleResult, postResult, communityResult] = await Promise.all([
        request(`/users/search?q=${encodeURIComponent(normalized)}`, {}, token),
        request(`/posts?q=${encodeURIComponent(normalized)}`, {}, token),
        request(`/communities?q=${encodeURIComponent(normalized)}`, {}, token)
      ]);
      if (sequence === searchSequence.current) {
        setUsers(peopleResult.users);
        setPosts(postResult.posts);
        setCommunities(communityResult.communities);
      }
    } catch (searchError) {
      if (sequence === searchSequence.current) setError(searchError.message);
    } finally {
      if (sequence === searchSequence.current) setLoading(false);
    }
  }, [setSearchParams, token]);

  useEffect(() => {
    const timer = window.setTimeout(() => search(query), 300);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  return <div className="content-page">
    <div className="page-intro"><div><p className="eyebrow">FIND YOUR PEOPLE</p><h1>Explore</h1><p>Discover conversations and communities that feel like you.</p></div></div>
    <form className="discover-search" onSubmit={event => { event.preventDefault(); search(query); }}>
      <Search size={20} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search people, posts or communities…" aria-label="Search people, posts or communities" />
      <button className="primary-button">Search</button>
    </form>
    <div className="feed-tabs discover-tabs">
      <button className={tab === 'people' ? 'selected' : ''} onClick={() => setTab('people')}>People <span>{users.length}</span></button>
      <button className={tab === 'posts' ? 'selected' : ''} onClick={() => setTab('posts')}>Posts <span>{posts.length}</span></button>
      <button className={tab === 'communities' ? 'selected' : ''} onClick={() => setTab('communities')}>Communities <span>{communities.length}</span></button>
    </div>
    {error && <div className="error-card"><p>{error}</p><button className="secondary-button" onClick={() => search(query)}>Try again</button></div>}
    {loading && <p className="loading-more">Looking around…</p>}
    {!loading && tab === 'people' && <div className="people-list">
      {users.filter(person => person._id !== user.id).map(person => <div className="person-card" key={person._id}>
        <Link to={`/u/${person.username}`}><Avatar user={person} size="large" /></Link>
        <div className="person-info"><Link to={`/u/${person.username}`}><b>{person.name}</b></Link><small>@{person.username}</small><p>{person.bio || 'Finding their corner of Common Ground.'}</p></div>
        <FollowButton person={person} />
      </div>)}
      {!users.length && <div className="empty-card"><h2>No people found</h2><p>Try a different name or username.</p></div>}
    </div>}
    {!loading && tab === 'posts' && <div className="feed-column">
      {posts.length > 0 && <PostGrid posts={posts} />}
      {!posts.length && <div className="empty-card"><h2>No posts found</h2><p>Try another search to find a conversation.</p></div>}
    </div>}
    {!loading && tab === 'communities' && <div className="community-grid search-community-grid">
      {communities.map(community => <Link key={community._id} to={`/communities/${community._id}`} className="community-card-new">
        <div className="community-cover"><span>{community.name.slice(0, 1).toUpperCase()}</span><small>{community.isMember ? 'MEMBER' : 'OPEN'}</small></div>
        <div className="community-card-content"><h2>{community.name}</h2><p>{community.description}</p><div><UsersRound size={15} /> {community.memberCount} members</div></div>
      </Link>)}
      {!communities.length && <div className="empty-card"><h2>No communities found</h2><p>Try a different search.</p></div>}
    </div>}
    {!loading && !query && <p className="muted small-copy discovery-hint">Search a name, username, post caption, or community.</p>}
  </div>;
}

function ProfilePage() {
  const { username } = useParams();
  const { token, user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('posts');
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    setProfile(null);
    request(`/users/${username}`, {}, token)
      .then(result => { setProfile(result.user); setPosts(result.posts); })
      .catch(loadError => setError(loadError.message));
  }, [username, token]);

  if (error) return <ErrorState message={error} />;
  if (!profile) return <FeedSkeleton />;

  return <div className="profile-page">
    <section className="profile-cover">
      <div className="cover-art"><span>MAKE ROOM FOR GOOD THINGS</span></div>
      <div className="profile-main">
        <Avatar user={profile} size="profile" />
        <div className="profile-heading">
          <div><h1>{profile.name}</h1><span>@{profile.username}{profile.isPrivate && <LockKeyhole size={13} aria-label="Private account" />}</span></div>
          <div className="profile-actions">
            {profile.isSelf
              ? <Link className="secondary-button" to="/settings/profile"><Pencil size={16} /> Edit profile</Link>
              : <><MessageProfileButton person={profile} /><FollowButton person={profile} onChange={result => setProfile(current => ({
                ...current, isFollowing: result.following, followRequested: result.requested,
                isContentVisible: !current.isPrivate || result.following,
                followersCount: result.followersCount
              }))} /></>}
            {!profile.isSelf && <IconButton label="Report user" onClick={() => setReportOpen(true)}><Flag size={19} /></IconButton>}
          </div>
        </div>
        <p className="profile-bio">{profile.bio || 'A new voice on Common Ground.'}</p>
        {!!profile.interests?.length && <div className="interest-tags">{profile.interests.map(interest => <span key={interest}>{interest}</span>)}</div>}
        <div className="profile-stats">
          <span><b>{posts.length}</b> posts</span>
          <Link to={`/u/${username}/followers`}><b>{profile.followersCount}</b> followers</Link>
          <Link to={`/u/${username}/following`}><b>{profile.followingCount}</b> following</Link>
        </div>
      </div>
    </section>
    <div className="profile-tabs"><button className={tab === 'posts' ? 'selected' : ''} onClick={() => setTab('posts')}>Posts</button><button className={tab === 'about' ? 'selected' : ''} onClick={() => setTab('about')}>About</button></div>
    {tab === 'posts' && <div className="profile-feed">
      {profile.isPrivate && !profile.isContentVisible && <div className="empty-card private-profile-card">
        <span className="empty-icon"><LockKeyhole size={23} /></span><h2>This account is private</h2>
        <p>Follow this member to see their posts and statuses.</p>
      </div>}
      {profile.isContentVisible !== false && !posts.length && <div className="empty-card"><h2>No posts yet</h2><p>When {profile.isSelf ? 'you share something' : `${profile.name} shares something`}, it will show up here.</p></div>}
      {profile.isContentVisible !== false && posts.length > 0 && <PostGrid posts={posts} />}
    </div>}
    {tab === 'about' && <div className="about-card"><p className="eyebrow">ABOUT {profile.name.split(' ')[0].toUpperCase()}</p><h2>A little more about this person</h2><p>{profile.bio || 'No bio added yet.'}</p><div className="interest-tags">{(profile.interests || []).map(interest => <span key={interest}>{interest}</span>)}</div></div>}
    {reportOpen && <ReportDialog targetType="user" targetId={profile._id} onClose={() => setReportOpen(false)} />}
  </div>;
}

function PostDetailPage() {
  const { id } = useParams();
  const { token } = useAuth();
  const [post, setPost] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setPost(null);
    setError('');
    request(`/posts/${id}`, {}, token)
      .then(result => setPost(result.post))
      .catch(loadError => setError(loadError.message));
  }, [id, token]);

  return <div className="content-page">
    <div className="page-intro"><div><p className="eyebrow">A COMMON GROUND POST</p><h1>Conversation</h1></div><Link to="/" className="secondary-button">Back to feed</Link></div>
    {error && <ErrorState message={error} />}
    {!error && !post && <FeedSkeleton />}
    {post && <div className="feed-column"><PostCard post={post} /></div>}
  </div>;
}

function MessagesPage() {
  const { conversationId } = useParams();
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newMessageOpen, setNewMessageOpen] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadConversations() {
      try {
        const result = await request('/conversations', {}, token);
        if (active) {
          setConversations(result.conversations);
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadConversations();
    const timer = window.setInterval(loadConversations, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [token]);

  async function startConversation(person) {
    try {
      const result = await request('/conversations', {
        method: 'POST',
        body: { userId: person._id }
      }, token);
      setNewMessageOpen(false);
      navigate(`/messages/${result.conversation._id}`);
    } catch (startError) {
      setError(startError.message);
    }
  }

  return <div className={`messages-page ${conversationId ? 'has-selected' : ''}`}>
    <aside className="conversation-sidebar">
      <div className="conversation-sidebar-heading">
        <div><h1>Messages</h1></div>
        <IconButton label="Start a new message" onClick={() => setNewMessageOpen(!newMessageOpen)}><Plus size={19} /></IconButton>
      </div>
      {newMessageOpen && <NewConversationPicker onSelect={startConversation} onClose={() => setNewMessageOpen(false)} />}
      {error && <p className="form-error conversation-error">{error}</p>}
      {loading && !conversations.length && <p className="muted small-copy">Loading conversations…</p>}
      {!loading && !conversations.length && <div className="conversation-empty-list"><MessageSquare size={22} /><p>Your conversations will show up here.</p><button onClick={() => setNewMessageOpen(true)}>Start a message</button></div>}
      <div className="conversation-list">
        {conversations.map(conversation => {
          const other = conversation.participants.find(participant => participant._id !== user.id);
          return <Link key={conversation._id} to={`/messages/${conversation._id}`}
            className={`conversation-list-item ${conversationId === conversation._id ? 'selected' : ''}`}>
            <Avatar user={other} />
            <span className="conversation-summary">
              <span className="conversation-name-row"><b>{other?.name || 'Common Ground member'}</b><small>{timeAgo(conversation.lastMessageAt)}</small></span>
              <span className="conversation-preview">{conversation.lastMessageText || `Message @${other?.username || 'member'}`}</span>
            </span>
            {!!conversation.unreadCount && <span className="unread-dot" aria-label={`${conversation.unreadCount} unread messages`}>{conversation.unreadCount}</span>}
          </Link>;
        })}
      </div>
    </aside>
    <section className="conversation-stage">
      {conversationId
        ? <ChatPanel key={conversationId} conversationId={conversationId} onBack={() => navigate('/messages')} />
        : <div className="messages-welcome"><span><MessageSquare size={27} /></span><h2>Select a conversation</h2><p>Choose a conversation or start a new message.</p><button className="primary-button" onClick={() => setNewMessageOpen(true)}><Plus size={17} /> New message</button></div>}
    </section>
  </div>;
}

function NewConversationPicker({ onSelect, onClose }) {
  const { token } = useAuth();
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [startingId, setStartingId] = useState('');

  async function search(event) {
    event.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError('');
    try {
      const result = await request(`/users/search?q=${encodeURIComponent(query.trim())}`, {}, token);
      setPeople(result.users);
    } catch (searchError) {
      setError(searchError.message);
    } finally {
      setLoading(false);
    }
  }

  async function choose(person) {
    setStartingId(person._id);
    await onSelect(person);
    setStartingId('');
  }

  return <div className="new-conversation-picker">
    <div className="new-conversation-title"><b>New message</b><IconButton label="Close" onClick={onClose}><X size={17} /></IconButton></div>
    <form onSubmit={search}><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find someone by name or username" aria-label="Find someone to message" /><button className="sr-only">Search</button></form>
    {error && <p className="form-error">{error}</p>}
    {loading && <p className="muted small-copy">Searching…</p>}
    <div className="new-message-results">{people.map(person =>
      <button key={person._id} onClick={() => choose(person)} disabled={Boolean(startingId)}>
        <Avatar user={person} size="small" /><span><b>{person.name}</b><small>@{person.username}</small></span>
        {startingId === person._id ? <LoaderCircle size={16} className="spin" /> : <MessageSquare size={16} />}
      </button>)}</div>
    {!loading && query && !people.length && !error && <p className="muted small-copy">No members found. Try another name.</p>}
  </div>;
}

function ChatPanel({ conversationId, onBack }) {
  const { token, user } = useAuth();
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const messageEnd = React.useRef(null);
  const composerRef = React.useRef(null);
  const typingTimer = React.useRef(null);
  const typingActive = React.useRef(false);
  const lastTypingSent = React.useRef(0);

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    let active = true;
    async function loadMessages() {
      try {
        const result = await request(`/conversations/${conversationId}/messages`, {}, token);
        if (active) {
          setConversation(result.conversation);
          setMessages(result.messages);
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadMessages();
    const timer = window.setInterval(loadMessages, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [conversationId, token]);

  useEffect(() => {
    messageEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages[messages.length - 1]?._id]);

  function setTypingState(typing) {
    request(`/conversations/${conversationId}/typing`, {
      method: 'PUT',
      body: { typing }
    }, token).catch(typingError => setError(typingError.message));
  }

  function stopTyping() {
    window.clearTimeout(typingTimer.current);
    if (typingActive.current) {
      typingActive.current = false;
      setTypingState(false);
    }
  }

  function updateText(value) {
    setText(value);
    if (!value.trim()) {
      stopTyping();
      return;
    }
    const now = Date.now();
    if (!typingActive.current || now - lastTypingSent.current > 2000) {
      typingActive.current = true;
      lastTypingSent.current = now;
      setTypingState(true);
    }
    window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(stopTyping, 1800);
  }

  function chooseFile(event) {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;
    const image = selected.type.startsWith('image/');
    const video = selected.type.startsWith('video/');
    if ((!image && !video) || (image && selected.size > 12 * 1024 * 1024) ||
      (video && selected.size > 50 * 1024 * 1024)) {
      setError(image ? 'Photos must be 12 MB or smaller.' :
        video ? 'Videos must be 50 MB or smaller.' : 'Choose a supported image or video.');
      return;
    }
    setError('');
    setFile(selected);
  }

  async function send(event) {
    event.preventDefault();
    const value = text.trim();
    if ((!value && !file) || busy) return;
    setBusy(true);
    setError('');
    stopTyping();
    try {
      const body = new FormData();
      body.append('text', value);
      if (replyTo) body.append('replyToId', replyTo._id);
      if (file) body.append('media', file);
      const result = await request(`/conversations/${conversationId}/messages`, {
        method: 'POST',
        body
      }, token);
      setMessages(current => [...current, result.message]);
      setText('');
      setFile(null);
      setReplyTo(null);
    } catch (sendError) {
      setError(sendError.message);
    } finally {
      setBusy(false);
    }
  }

  const other = conversation?.participants.find(participant => participant._id !== user.id);
  const otherTyping = conversation?.typingUsers?.some(item =>
    String(item.userId?._id || item.userId) !== user.id &&
    new Date(item.expiresAt).getTime() > Date.now());
  const lastOwnMessageId = messages.slice().reverse()
    .find(message => message.senderId?._id === user.id)?._id;
  return <div className="chat-panel">
    <header className="chat-header">
      <button className="chat-back" onClick={onBack} aria-label="Back to messages"><ArrowLeft size={19} /></button>
      <Avatar user={other} size="small" />
      <span><b>{other?.name || 'Conversation'}</b><small>{otherTyping ? <span className="typing-indicator">Typing<span>…</span></span> :
        other ? `@${other.username}` : 'Private conversation'}</small></span>
      {other && <Link className="chat-profile-link" to={`/u/${other.username}`}>View profile</Link>}
    </header>
    <div className="chat-messages" aria-live="polite">
      {loading && !messages.length && <p className="muted small-copy">Loading messages…</p>}
      {!loading && !messages.length && <div className="chat-empty">
        <span><MessageCircle size={24} /></span>
        <b>Start a conversation</b>
        <p>Pick a prompt or write your own message.</p>
        <div className="conversation-prompts">
          {CONVERSATION_PROMPTS.map(prompt => <button key={prompt} type="button" onClick={() => {
            setText(prompt);
            composerRef.current?.focus();
          }}>{prompt}</button>)}
        </div>
      </div>}
      {messages.map(message => {
        const mine = message.senderId?._id === user.id;
        const seen = mine && message._id === lastOwnMessageId &&
          message.readBy?.some(readerId => String(readerId?._id || readerId) !== user.id);
        return <div id={`message-${message._id}`} key={message._id} className={`message-row ${mine ? 'mine' : ''}`}>
          {!mine && <Avatar user={message.senderId} size="tiny" />}
          <div className="message-bubble">
            {message.replyTo && <button className="message-reply-preview" onClick={() =>
              document.getElementById(`message-${message.replyTo._id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
              <b>Replying to {message.replyTo.senderId?.name || 'a message'}</b>
              <span>{message.replyTo.text || (message.replyTo.mediaType === 'video' ? 'Video' : 'Photo')}</span>
            </button>}
            {message.mediaUrl && <div className="message-media">
              {message.mediaType === 'video'
                ? <video src={mediaUrl(message.mediaUrl)} controls preload="metadata" />
                : <img src={mediaUrl(message.mediaUrl)} alt="Message attachment" loading="lazy" />}
            </div>}
            {message.text && <p>{message.text}</p>}
            <div className="message-meta"><small>{timeAgo(message.createdAt)}</small>
              {mine && message._id === lastOwnMessageId && <span className={`message-read-state ${seen ? 'seen' : ''}`}>
                {seen ? <CheckCheck size={13} /> : <Check size={13} />}{seen ? 'Seen' : 'Sent'}
              </span>}
              <button onClick={() => { setReplyTo(message); composerRef.current?.focus(); }}
              aria-label="Reply to message"><Reply size={14} /></button></div>
          </div>
        </div>;
      })}
      <div ref={messageEnd} />
    </div>
    {error && <p className="form-error chat-error">{error}</p>}
    {replyTo && <div className="chat-replying-to">
      <span><b>Replying to {replyTo.senderId?.name || 'message'}</b><small>{replyTo.text || (replyTo.mediaType === 'video' ? 'Video' : 'Photo')}</small></span>
      <IconButton label="Cancel reply" onClick={() => setReplyTo(null)}><X size={16} /></IconButton>
    </div>}
    {previewUrl && <div className="chat-attachment-preview">
      {file.type.startsWith('video/') ? <video src={previewUrl} controls /> : <img src={previewUrl} alt="Message attachment preview" />}
      <IconButton label="Remove attachment" onClick={() => setFile(null)}><X size={16} /></IconButton>
    </div>}
    <form className="chat-compose" onSubmit={send}>
      <label className="chat-attach-button" aria-label="Attach a photo or video" title="Attach a photo or video">
        <ImageIcon size={19} /><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" onChange={chooseFile} />
      </label>
      <textarea ref={composerRef} value={text} onChange={event => updateText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder="Write a message…" aria-label="Write a message" rows={1} maxLength={2000} />
      <button className="primary-button" type="submit" disabled={busy || (!text.trim() && !file)} aria-label="Send message">
        {busy ? <LoaderCircle size={17} className="spin" /> : <Send size={17} />}
      </button>
    </form>
  </div>;
}

function RelationshipPage() {
  const { username, relationship } = useParams();
  const { token } = useAuth();
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    request(`/users/${username}/${relationship}`, {}, token).then(result => setUsers(result.users)).catch(loadError => setError(loadError.message));
  }, [username, relationship, token]);
  const title = relationship === 'followers' ? 'Followers' : 'Following';
  return <div className="content-page"><div className="page-intro"><div><p className="eyebrow">@{username}</p><h1>{title}</h1></div></div>
    {error && <ErrorState message={error} />}
    <div className="people-list">{users.map(person => <div className="person-card" key={person._id}>
      <Link to={`/u/${person.username}`}><Avatar user={person} size="large" /></Link>
      <div className="person-info"><Link to={`/u/${person.username}`}><b>{person.name}</b></Link><small>@{person.username}</small><p>{person.bio}</p></div>
      <FollowButton person={person} />
    </div>)}</div>
    {!users.length && !error && <div className="empty-card"><p>No {title.toLowerCase()} to show yet.</p></div>}
  </div>;
}

function ProfileSettingsPage() {
  const { token, user, setUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [bio, setBio] = useState(user.bio || '');
  const [interests, setInterests] = useState((user.interests || []).join(', '));
  const [isPrivate, setIsPrivate] = useState(Boolean(user.isPrivate));
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await request('/users/me', {
        method: 'PUT',
        body: {
          name,
          bio,
          isPrivate,
          interests: interests.split(',').map(value => value.trim()).filter(Boolean)
        }
      }, token);
      setUser(result.user);
      toast('Your profile has been updated.', 'success');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadAvatar(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose an image for your profile photo.');
      return;
    }
    const data = new FormData();
    data.append('media', file);
    setPhotoBusy(true);
    setError('');
    try {
      const result = await request('/users/me/avatar', { method: 'POST', body: data }, token);
      setUser(result.user);
      toast('Profile photo updated.', 'success');
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setPhotoBusy(false);
      event.target.value = '';
    }
  }

  return <div className="content-page settings-page">
    <div className="page-intro"><div><p className="eyebrow">MAKE IT YOURS</p><h1>Profile settings</h1><p>Tell your circle a little about who you are.</p></div></div>
    <form className="settings-card" onSubmit={save}>
      <div className="settings-avatar">
        <Avatar user={user} size="profile" />
        <div><h2>Profile photo</h2><p>JPG, PNG, GIF or WEBP · up to 12 MB</p>
          <label className="secondary-button upload-avatar-button">{photoBusy ? <LoaderCircle size={16} className="spin" /> : <Camera size={16} />} Change photo
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={uploadAvatar} />
          </label>
        </div>
      </div>
      <label className="field-label">Display name<input value={name} onChange={event => setName(event.target.value)} maxLength={80} required /></label>
      <label className="field-label">Username<input value={`@${user.username}`} readOnly /></label>
      <label className="field-label">Bio<textarea value={bio} onChange={event => setBio(event.target.value)} maxLength={300} placeholder="What should people know about you?" /><small>{bio.length}/300</small></label>
      <label className="field-label">Interests <span className="label-hint">Separate with commas</span>
        <input value={interests} onChange={event => setInterests(event.target.value)} placeholder="Photography, books, gardening" />
      </label>
      <label className="privacy-setting">
        <input type="checkbox" checked={isPrivate} onChange={event => setIsPrivate(event.target.checked)} />
        <span><b><LockKeyhole size={16} /> Private account</b><small>New followers need your approval before they can see your posts and statuses.</small></span>
      </label>
      {error && <p className="form-error">{error}</p>}
      <div className="settings-footer"><span className="muted">@{user.username}</span><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
    </form>
  </div>;
}

function FollowRequestsPage() {
  const { token } = useAuth();
  const toast = useToast();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  useEffect(() => {
    let active = true;
    async function loadRequests() {
      try {
        const result = await request('/follow-requests', {}, token);
        if (active) {
          setRequests(result.requests);
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadRequests();
    const timer = window.setInterval(loadRequests, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [token]);

  async function respond(item, status) {
    setBusyId(item._id);
    setError('');
    try {
      await request(`/follow-requests/${item._id}`, { method: 'PATCH', body: { status } }, token);
      setRequests(current => current.filter(requestItem => requestItem._id !== item._id));
      toast(status === 'accepted' ? 'Follow request accepted.' : 'Follow request declined.', 'success');
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusyId('');
    }
  }

  return <div className="content-page">
    <div className="page-intro"><div><p className="eyebrow">YOUR CIRCLE, YOUR CHOICE</p><h1>Follow requests</h1><p>Approve the people who can see your private posts and statuses.</p></div></div>
    {error && <ErrorState message={error} />}
    {loading && <FeedSkeleton />}
    {!loading && !requests.length && <div className="empty-card"><span className="empty-icon"><UserPlus size={23} /></span><h2>No requests waiting</h2><p>New requests will appear here when someone wants to follow you.</p></div>}
    <div className="people-list">{requests.map(item => {
      const person = item.fromUserId;
      return <div className="person-card follow-request-card" key={item._id}>
        {person ? <Link to={`/u/${person.username}`}><Avatar user={person} size="large" /></Link> : <Avatar user={{ name: 'Member' }} size="large" />}
        <div className="person-info">{person ? <Link to={`/u/${person.username}`}><b>{person.name}</b></Link> : <b>Common Ground member</b>}
          <small>{person ? `@${person.username} · ${timeAgo(item.createdAt)}` : timeAgo(item.createdAt)}</small>
          <p>{person?.bio || 'Would like to follow your profile.'}</p></div>
        <button className="secondary-button" disabled={Boolean(busyId)} onClick={() => respond(item, 'declined')}>Decline</button>
        <button className="primary-button" disabled={Boolean(busyId)} onClick={() => respond(item, 'accepted')}>
          {busyId === item._id ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />} Accept
        </button>
      </div>;
    })}</div>
  </div>;
}

function CommunitiesPage() {
  const { token } = useAuth();
  const [communities, setCommunities] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    request('/communities', {}, token).then(result => setCommunities(result.communities))
      .catch(loadError => setError(loadError.message)).finally(() => setLoading(false));
  }, [token]);
  return <div className="content-page">
    <div className="page-intro"><div><p className="eyebrow">GATHER AROUND WHAT YOU LOVE</p><h1>Communities</h1><p>Find your people around shared interests.</p></div><Link to="/communities/new" className="primary-button"><Plus size={17} /> Create</Link></div>
    {error && <ErrorState message={error} />}
    {loading && <FeedSkeleton />}
    {!loading && !communities.length && <div className="empty-card"><h2>No communities yet</h2><p>Start a space for people who care about the same things.</p><Link className="primary-button" to="/communities/new">Create a community</Link></div>}
    <div className="community-grid">{communities.map(community => <Link key={community._id} to={`/communities/${community._id}`} className="community-card-new">
      <div className="community-cover"><span>{community.name.slice(0, 1).toUpperCase()}</span><small>{community.isMember ? 'MEMBER' : 'OPEN'}</small></div>
      <div className="community-card-content"><h2>{community.name}</h2><p>{community.description}</p><div><UsersRound size={15} /> {community.memberCount} members</div></div>
    </Link>)}</div>
  </div>;
}

function CommunityPage() {
  const { id } = useParams();
  const { token, user } = useAuth();
  const toast = useToast();
  const [community, setCommunity] = useState(null);
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);

  async function load() {
    try {
      const result = await request(`/communities/${id}`, {}, token);
      setCommunity(result.community);
      setPosts(result.posts);
    } catch (loadError) {
      setError(loadError.message);
    }
  }
  useEffect(() => { setCommunity(null); load(); }, [id, token]);

  async function join() {
    try {
      const result = await request(`/communities/${id}/join`, { method: 'POST' }, token);
      setCommunity(result.community);
      if (!result.community.isMember) setPosts([]);
    } catch (joinError) {
      toast(joinError.message, 'error');
    }
  }

  if (error) return <ErrorState message={error} />;
  if (!community) return <FeedSkeleton />;
  return <div className="content-page community-detail">
    <section className="community-banner"><div className="community-emblem">{community.name.slice(0, 1).toUpperCase()}</div>
      <div className="community-banner-copy"><p className="eyebrow">COMMON GROUND COMMUNITY</p><h1>{community.name}</h1><p>{community.description}</p><span><UsersRound size={15} /> {community.memberCount} members · c/{community.slug}</span></div>
      <button className={community.isMember ? 'secondary-button' : 'primary-button'} onClick={join}>{community.isMember ? <><Check size={16} /> Joined</> : <><UserPlus size={16} /> Join community</>}</button>
    </section>
    {community.rules && <div className="community-rules"><b>Community guidelines</b><p>{community.rules}</p></div>}
    {community.isMember ? <><div className="community-composer" onClick={() => setComposerOpen(true)}><Avatar user={user} /><button>Share with this community…</button><ImageIcon size={19} /></div>
      <div className="feed-column">{posts.map(post => <PostCard key={post._id} post={post} />)}
        {!posts.length && <div className="empty-card"><h2>Start the conversation</h2><p>This space is ready for its first post.</p><button className="primary-button" onClick={() => setComposerOpen(true)}>Write a post</button></div>}
      </div></> : <div className="empty-card join-prompt"><h2>Join the conversation</h2><p>Become a member to read and share posts in {community.name}.</p><button className="primary-button" onClick={join}><UserPlus size={16} /> Join community</button></div>}
    {composerOpen && <PostComposer communityId={community._id} onClose={() => setComposerOpen(false)} onCreated={post => { setPosts(current => [post, ...current]); setComposerOpen(false); }} />}
  </div>;
}

function NewCommunityPage() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await request('/communities', { method: 'POST', body: { name, description, rules } }, token);
      navigate(`/communities/${result.community._id}`);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }
  return <div className="content-page"><div className="page-intro"><div><p className="eyebrow">CREATE A SPACE</p><h1>Start a community</h1><p>Bring together people who care about the same things.</p></div></div>
    <form className="settings-card form-card" onSubmit={submit}>
      <label className="field-label">Community name<input value={name} onChange={event => setName(event.target.value)} maxLength={60} required placeholder="e.g. Slow living" /></label>
      <label className="field-label">Description<textarea value={description} onChange={event => setDescription(event.target.value)} maxLength={500} required placeholder="What is this community about?" /></label>
      <label className="field-label">Guidelines <span className="label-hint">Optional</span><textarea value={rules} onChange={event => setRules(event.target.value)} maxLength={2000} placeholder="Set a few expectations for members." /></label>
      {error && <p className="form-error">{error}</p>}
      <div className="settings-footer"><Link to="/communities" className="secondary-button">Cancel</Link><button className="primary-button" disabled={busy}>{busy ? 'Creating…' : 'Create community'}</button></div>
    </form>
  </div>;
}

function SavedPage() {
  const { token, user } = useAuth();
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    request('/posts/saved', {}, token).then(result => setPosts(result.posts))
      .catch(loadError => setError(loadError.message)).finally(() => setLoading(false));
  }, [token]);
  function updatePost(updated, deletedId) {
    if (deletedId || (updated && !updated.bookmarkedBy?.some(id => String(id) === user.id))) {
      setPosts(current => current.filter(post => post._id !== deletedId && post._id !== updated?._id));
    } else if (updated) {
      setPosts(current => current.map(post => post._id === updated._id ? updated : post));
    }
  }
  return <div className="content-page"><div className="page-intro"><div><p className="eyebrow">KEEP THE GOOD ONES</p><h1>Saved posts</h1><p>Your little collection of things to come back to.</p></div></div>
    {error && <ErrorState message={error} />}{loading && <FeedSkeleton />}
    {!loading && !posts.length && <div className="empty-card"><span className="empty-icon"><Bookmark size={24} /></span><h2>Nothing saved yet</h2><p>Save a post and it will be waiting here when you need it.</p><Link to="/" className="secondary-button">Back to your feed</Link></div>}
    <div className="feed-column">{posts.map(post => <PostCard key={post._id} post={post} onChanged={updatePost} />)}</div>
  </div>;
}

function NotificationsPage() {
  const { token } = useAuth();
  const toast = useToast();
  const [notifications, setNotifications] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  async function load() {
    try {
      const result = await request('/notifications', {}, token);
      setNotifications(result.notifications);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, [token]);
  async function markAllRead() {
    try {
      await request('/notifications/read', { method: 'POST' }, token);
      setNotifications(current => current.map(item => ({ ...item, readAt: new Date().toISOString() })));
      toast('Notifications marked as read.', 'success');
    } catch (markError) {
      toast(markError.message, 'error');
    }
  }
  async function markRead(item) {
    if (item.readAt) return;
    try {
      await request(`/notifications/${item._id}/read`, { method: 'POST' }, token);
      setNotifications(current => current.map(notification =>
        notification._id === item._id ? { ...notification, readAt: new Date().toISOString() } : notification));
    } catch (markError) {
      toast(markError.message, 'error');
    }
  }
  const unread = notifications.some(item => !item.readAt);
  return <div className="content-page"><div className="page-intro"><div><p className="eyebrow">YOUR COMMUNITY</p><h1>Notifications</h1><p>See what’s happening around you.</p></div>{unread && <button className="secondary-button" onClick={markAllRead}><Check size={16} /> Mark all read</button>}</div>
    {error && <ErrorState message={error} />}{loading && <FeedSkeleton />}
    {!loading && !notifications.length && <div className="empty-card"><span className="empty-icon"><Bell size={23} /></span><h2>All quiet here</h2><p>Likes, replies and new followers will show up here.</p></div>}
    <div className="notification-list">{notifications.map(item => <NotificationItem key={item._id} item={item} onRead={markRead} />)}</div>
  </div>;
}

function NotificationItem({ item, onRead }) {
  const actor = item.actorId || {};
  const labels = {
    like: 'liked your post',
    comment: 'commented on your post',
    follow: 'started following you',
    follow_request: 'asked to follow your private account',
    follow_accepted: 'accepted your follow request',
    message: 'sent you a message',
    community: 'shared a community update'
  };
  const icons = {
    like: <Heart size={18} />,
    comment: <MessageCircle size={18} />,
    follow: <UserPlus size={18} />,
    follow_request: <Clock3 size={18} />,
    follow_accepted: <UserCheck size={18} />,
    message: <MessageSquare size={18} />,
    community: <UsersRound size={18} />
  };
  const to = item.type === 'follow' || item.type === 'follow_accepted'
    ? `/u/${actor.username}`
    : item.type === 'follow_request'
      ? '/follow-requests'
      : item.type === 'message'
        ? `/messages/${item.entityId}`
        : item.type === 'community'
          ? '/communities'
          : `/posts/${item.entityId}`;
  return <Link to={to} onClick={() => onRead(item)} className={`notification-item ${item.readAt ? '' : 'unread'}`}>
    <Avatar user={actor} size="small" /><span className="notification-icon">{icons[item.type] || <Bell size={18} />}</span>
    <span className="notification-copy"><b>{actor.name || 'Someone'}</b> {labels[item.type] || 'shared an update'}<small>{timeAgo(item.createdAt)}</small></span>
  </Link>;
}

function ModerationPage() {
  const { token } = useAuth();
  const toast = useToast();
  const [reports, setReports] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  async function load() {
    try {
      const result = await request('/moderation/reports', {}, token);
      setReports(result.reports);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, [token]);
  async function resolve(report, action = 'keep') {
    try {
      await request(`/moderation/reports/${report._id}`, {
        method: 'PATCH',
        body: { status: 'resolved', action }
      }, token);
      setReports(current => current.filter(item => item._id !== report._id));
      toast(action === 'remove' ? 'Post removed and report resolved.' : 'Report resolved.', 'success');
    } catch (resolveError) {
      toast(resolveError.message, 'error');
    }
  }
  return <div className="content-page"><div className="page-intro"><div><p className="eyebrow">KEEP THIS SPACE KIND</p><h1>Moderation</h1><p>Review reports submitted by the community.</p></div></div>
    {error && <ErrorState message={error} />}{loading && <FeedSkeleton />}
    {!loading && !reports.length && <div className="empty-card"><span className="empty-icon"><Shield size={24} /></span><h2>Nothing to review</h2><p>New reports will appear here.</p></div>}
    <div className="report-list">{reports.map(report => <article className="report-card" key={report._id}>
      <div className="report-heading"><span className="report-label"><Flag size={15} /> {report.targetType} report</span><small>{timeAgo(report.createdAt)}</small></div>
      <p className="report-reason">“{report.reason}”</p>
      <p className="muted small-copy">Reported by @{report.reporterId?.username || 'member'} · target: {report.target?.text || report.target?.username || 'unavailable'}</p>
      <div className="report-actions"><button className="secondary-button" onClick={() => resolve(report)}>Dismiss report</button>{report.targetType === 'post' && <button className="danger-button" onClick={() => resolve(report, 'remove')}><Trash2 size={15} /> Remove post</button>}</div>
    </article>)}</div>
  </div>;
}

function ErrorState({ message }) {
  return <div className="error-card"><h2>We couldn’t load this</h2><p>{message}</p><button className="secondary-button" onClick={() => window.location.reload()}>Reload page</button></div>;
}

function AuthPage({ mode }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submitGoogleCredential(credential) {
    if (!credential) {
      setError('Google did not return a sign-in credential. Please try again.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await login('/auth/google', { credential });
      navigate('/');
    } catch (googleError) {
      setError(googleError.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(mode === 'register' ? '/auth/register' : '/auth/login',
        mode === 'register' ? { name, username, email, password } : { email, password });
      navigate('/');
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth-page">
    <div className="auth-brand-panel"><Brand className="auth-brand" /></div>
    <main className="auth-form-side">
      <Brand className="mobile-auth-brand" />
      <form className="auth-form" onSubmit={submit}>
        <h2>{mode === 'register' ? 'Create an account' : 'Welcome back'}</h2>
        <div className="auth-google">
          {GOOGLE_CLIENT_ID
            ? <GoogleLogin
              onSuccess={response => submitGoogleCredential(response.credential)}
              onError={() => setError('Google sign-in could not be completed. Please try again.')}
              theme="outline"
              shape="rect"
              size="large"
              text="continue_with"
              width={Math.min(390, window.innerWidth - 44)}
            />
            : <button type="button" className="google-sign-in" disabled title="Configure Google OAuth to enable this option">
              <span className="google-mark">G</span>Continue with Google
            </button>}
        </div>
        {!GOOGLE_CLIENT_ID && <p className="google-setup-note">Google sign-in is not configured.</p>}
        <div className="auth-divider"><span>or continue with email</span></div>
        {mode === 'register' && <>
          <label className="field-label">Your name<input value={name} onChange={event => setName(event.target.value)} required autoComplete="name" placeholder="How should we call you?" /></label>
          <label className="field-label">Username<input value={username} onChange={event => setUsername(event.target.value.toLowerCase())} required autoComplete="username" minLength={3} maxLength={24} pattern="[a-z0-9_]+" placeholder="Choose a username" /><small>3–24 lowercase letters, numbers, or underscores</small></label>
        </>}
        <label className="field-label">Email address<input type="email" value={email} onChange={event => setEmail(event.target.value)} required autoComplete="email" placeholder="you@example.com" /></label>
        <label className="field-label">Password<input type="password" value={password} onChange={event => setPassword(event.target.value)} required autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={8} placeholder="At least 8 characters" /></label>
        {mode === 'login' && <div className="auth-forgot"><Link to="/forgot-password">Forgot password?</Link></div>}
        {error && <p className="form-error">{error}</p>}
        <button className="primary-button auth-submit" disabled={busy}>{busy ? <><LoaderCircle size={17} className="spin" /> Please wait…</> : mode === 'register' ? 'Create account' : 'Log in'}</button>
        <p className="auth-switch">{mode === 'register' ? 'Already part of the community?' : 'New to Common Ground?'} <Link to={mode === 'register' ? '/login' : '/register'}>{mode === 'register' ? 'Log in' : 'Create an account'}</Link></p>
      </form>
    </main>
  </div>;
}

function AccountRecoveryPage({ mode }) {
  const [searchParams] = useSearchParams();
  const resetToken = searchParams.get('token') || '';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isReset = mode === 'reset';

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (isReset) {
        if (password !== confirmPassword) throw new Error('Passwords do not match.');
        await request('/auth/reset-password', {
          method: 'POST',
          body: { token: resetToken, password }
        });
      } else {
        await request('/auth/forgot-password', {
          method: 'POST',
          body: { email }
        });
      }
      setComplete(true);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth-page">
    <div className="auth-brand-panel"><Brand className="auth-brand" /></div>
    <main className="auth-form-side">
      <Brand className="mobile-auth-brand" />
      {complete
        ? <section className="auth-form recovery-result">
          <h2>{isReset ? 'Password updated' : 'Check your email'}</h2>
          <p>{isReset ? 'You can now sign in with your new password.' : 'If an account matches that email, a reset link is on its way.'}</p>
          <Link className="primary-button auth-submit" to="/login">Back to login</Link>
        </section>
        : <form className="auth-form" onSubmit={submit}>
          <h2>{isReset ? 'Set a new password' : 'Reset your password'}</h2>
          {isReset
            ? !/^[a-f0-9]{64}$/i.test(resetToken)
              ? <div className="recovery-result"><p className="form-error">This reset link is invalid or expired.</p><Link to="/forgot-password">Request another link</Link></div>
              : <>
                <label className="field-label">New password<input type="password" value={password} onChange={event => setPassword(event.target.value)} required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" /></label>
                <label className="field-label">Confirm password<input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} required minLength={8} autoComplete="new-password" placeholder="Enter your new password again" /></label>
                {error && <p className="form-error">{error}</p>}
                <button className="primary-button auth-submit" disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button>
              </>
            : <>
              <label className="field-label">Email address<input type="email" value={email} onChange={event => setEmail(event.target.value)} required autoComplete="email" placeholder="you@example.com" /></label>
              {error && <p className="form-error">{error}</p>}
              <button className="primary-button auth-submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
            </>}
          <p className="auth-switch"><Link to="/login">Back to login</Link></p>
        </form>}
    </main>
  </div>;
}

function Protected({ children, moderatorOnly = false }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (moderatorOnly && user.role !== 'moderator') return <Navigate to="/" replace />;
  return children;
}

function App() {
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

  return <AuthContext.Provider value={authValue}><ToastContext.Provider value={showToast}>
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
  </ToastContext.Provider></AuthContext.Provider>;
}

function NotFoundPage() {
  return <div className="not-found"><Brand /><h1>Page not found</h1><Link className="primary-button" to="/">Go to your feed</Link></div>;
}

const app = <BrowserRouter><App /></BrowserRouter>;
createRoot(document.getElementById('root')).render(
  GOOGLE_CLIENT_ID ? <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>{app}</GoogleOAuthProvider> : app
);
