import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../lib/api.js';
import { useAuth } from '../context/AppContext.jsx';
import { ErrorState, FeedSkeleton } from '../components/common.jsx';
import { PostCard } from '../components/feed/PostCard.jsx';

export function PostDetailPage() {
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
