import React, { useEffect, useState } from 'react';
import {
  Bell, Bookmark, Check, Clock3, Flag, Heart, MessageCircle, MessageSquare,
  Shield, Trash2, UserCheck, UserPlus, UsersRound
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { request, timeAgo } from '../lib/api.js';
import { useAuth, useToast } from '../context/AppContext.jsx';
import { Avatar, ErrorState, FeedSkeleton } from '../components/common.jsx';
import { PostCard } from '../components/feed/PostCard.jsx';

export function FollowRequestsPage() {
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

export function SavedPage() {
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

export function NotificationsPage() {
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

export function NotificationItem({ item, onRead }) {
  const actor = item.actorId || {};
  const labels = {
    like: 'liked your post',
    comment: 'commented on your post',
    follow: 'started following you',
    follow_request: 'asked to follow your private account',
    follow_accepted: 'accepted your follow request',
    message: 'sent you a message',
    community: 'shared a community update',
    story_like: 'liked your status',
    story_comment: 'commented on your status'
  };
  const icons = {
    like: <Heart size={18} />,
    comment: <MessageCircle size={18} />,
    follow: <UserPlus size={18} />,
    follow_request: <Clock3 size={18} />,
    follow_accepted: <UserCheck size={18} />,
    message: <MessageSquare size={18} />,
    community: <UsersRound size={18} />,
    story_like: <Heart size={18} />,
    story_comment: <MessageCircle size={18} />
  };
  const to = item.type === 'follow' || item.type === 'follow_accepted'
    ? `/u/${actor.username}`
    : item.type === 'follow_request'
      ? '/follow-requests'
      : item.type === 'message'
        ? `/messages/${item.entityId}`
        : item.type === 'community'
          ? '/communities'
          : item.type === 'story_like' || item.type === 'story_comment'
            ? `/u/${actor.username}`
          : `/posts/${item.entityId}`;
  return <Link to={to} onClick={() => onRead(item)} className={`notification-item ${item.readAt ? '' : 'unread'}`}>
    <Avatar user={actor} size="small" /><span className="notification-icon">{icons[item.type] || <Bell size={18} />}</span>
    <span className="notification-copy"><b>{actor.name || 'Someone'}</b> {labels[item.type] || 'shared an update'}<small>{timeAgo(item.createdAt)}</small></span>
  </Link>;
}

export function ModerationPage() {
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
