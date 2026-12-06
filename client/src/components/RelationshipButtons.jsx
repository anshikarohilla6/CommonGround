import React, { useEffect, useState } from 'react';
import { Ban, Clock3, LoaderCircle, MessageSquare, UserCheck, UserPlus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { request } from '../lib/api.js';
import { useAuth, useToast } from '../context/AppContext.jsx';

export function FollowButton({ person, compact = false, onChange }) {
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

export function MessageProfileButton({ person }) {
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

export function BlockButton({ person, onChange }) {
  const { token } = useAuth();
  const toast = useToast();
  const [blocked, setBlocked] = useState(Boolean(person.isBlocked));
  const [busy, setBusy] = useState(false);

  useEffect(() => setBlocked(Boolean(person.isBlocked)), [person._id, person.isBlocked]);

  async function toggleBlock() {
    setBusy(true);
    try {
      const result = await request(`/users/${person._id}/block`, {
        method: blocked ? 'DELETE' : 'POST'
      }, token);
      setBlocked(result.blocked);
      onChange?.(result);
      toast(result.blocked ? 'This member has been blocked.' : 'This member has been unblocked.', 'success');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return <button className={`secondary-button ${blocked ? 'danger-button' : ''}`}
    onClick={toggleBlock} disabled={busy}>
    {busy ? <LoaderCircle size={16} className="spin" /> : <Ban size={16} />}
    {blocked ? 'Unblock' : 'Block'}
  </button>;
}
