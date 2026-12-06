import React, { useEffect, useState } from 'react';
import { Compass, MessageCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { request } from '../lib/api.js';
import { useAuth } from '../context/AppContext.jsx';
import { FeedSkeleton } from '../components/common.jsx';
import { PostCard } from '../components/feed/PostCard.jsx';
import { PostComposer } from '../components/feed/PostComposer.jsx';
import { StoryTray } from '../components/feed/Stories.jsx';
import { SuggestedPeople } from '../components/Shell.jsx';

export function FeedPage() {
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
    {feed === 'for-you' && <SuggestedPeople />}
    {error && <div className="error-card"><p>{error}</p><button className="secondary-button" onClick={() => loadPosts(0)}>Try again</button></div>}
    {loading && !posts.length && <FeedSkeleton />}
    {!loading && !error && posts.length === 0 && <div className="empty-card">
      <span className="empty-icon"><MessageCircle size={25} /></span>
      <h2>{feed === 'following' ? 'Your circle is quiet for now' : 'A fresh start'}</h2>
      <p>{feed === 'following' ? 'Follow a few people and their posts will show up here.' : 'Be the first to share something with your community.'}</p>
      <Link to="/discover" className="secondary-button"><Compass size={17} /> Find people</Link>
    </div>}
    {posts.map(post => <PostCard key={post._id} post={post} onChanged={updatePost} />)}
    {loading && posts.length > 0 && <FeedSkeleton />}
    {!loading && hasMore && <button className="load-more" onClick={() => loadPosts(page + 1)}>Show more posts</button>}
    {composerOpen && <PostComposer onClose={() => setComposerOpen(false)} onCreated={post => {
      setPosts(current => [post, ...current]);
      setComposerOpen(false);
    }} />}
  </div>;
}
