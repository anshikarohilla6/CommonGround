import React, { useCallback, useEffect, useState } from 'react';
import { Search, UsersRound } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { request } from '../lib/api.js';
import { useAuth } from '../context/AppContext.jsx';
import { Avatar } from '../components/common.jsx';
import { FollowButton } from '../components/RelationshipButtons.jsx';
import { PostGrid } from '../components/feed/PostGrid.jsx';

export function DiscoverPage() {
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

  useEffect(() => {
    const nextQuery = searchParams.get('q') || '';
    setQuery(current => current === nextQuery ? current : nextQuery);
  }, [searchParams]);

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
