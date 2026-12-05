import React, { useEffect, useState } from 'react';
import { Check, Image as ImageIcon, Plus, UserPlus, UsersRound } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { request } from '../lib/api.js';
import { useAuth, useToast } from '../context/AppContext.jsx';
import { Avatar, ErrorState, FeedSkeleton } from '../components/common.jsx';
import { PostCard } from '../components/feed/PostCard.jsx';
import { PostComposer } from '../components/feed/PostComposer.jsx';

export function CommunitiesPage() {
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

export function CommunityPage() {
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

export function NewCommunityPage() {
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
