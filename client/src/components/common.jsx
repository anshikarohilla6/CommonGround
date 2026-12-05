import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, UsersRound } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { mediaUrl } from '../lib/api.js';
import { useAuth } from '../context/AppContext.jsx';

export function PostMediaImage({ src, alt }) {
  const [unavailable, setUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setUnavailable(false);
    setLoading(Boolean(src));
  }, [src]);
  if (!src || unavailable) {
    return <span className="media-fallback" role="img" aria-label="Image unavailable">
      <ImageIcon size={28} /><small>Image unavailable</small>
    </span>;
  }
  return <span className={`media-image-wrap ${loading ? 'is-loading' : ''}`}>
    {loading && <span className="media-shimmer" aria-hidden="true" />}
    <img src={src} alt={alt} loading="lazy" onLoad={() => setLoading(false)}
      onError={() => setUnavailable(true)} />
  </span>;
}

export function Avatar({ user, size = 'normal', className = '' }) {
  const name = user?.name || user?.username || 'Common Ground member';
  const imageUrl = mediaUrl(user?.avatarUrl);
  const [failedImageUrl, setFailedImageUrl] = useState('');
  return <span className={`avatar avatar-${size} ${className}`}>
    {imageUrl && failedImageUrl !== imageUrl
      ? <img src={imageUrl} alt={`${name}'s profile`} onError={() => setFailedImageUrl(imageUrl)} />
      : <span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
  </span>;
}

export function IconButton({ label, className = '', children, ...props }) {
  return <button aria-label={label} title={label} className={`icon-button ${className}`} {...props}>
    {children}
  </button>;
}

export function Brand({ className = '' }) {
  return <Link to="/" className={`brand ${className}`} aria-label="Common Ground home">
    <span className="brand-mark" aria-hidden="true"><UsersRound size={19} strokeWidth={2.2} /></span>
    <span className="brand-name">Common Ground</span>
  </Link>;
}

export function FeedSkeleton() {
  return <div className="skeleton-list" aria-label="Loading posts">
    {[0, 1, 2].map(item => <div className="skeleton-post" key={item}><span /><div><i /><i /><b /></div></div>)}
  </div>;
}

export function ErrorState({ message }) {
  return <div className="error-card"><h2>We couldn’t load this</h2><p>{message}</p><button className="secondary-button" onClick={() => window.location.reload()}>Reload page</button></div>;
}

export function Protected({ children, moderatorOnly = false }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (moderatorOnly && user.role !== 'moderator') return <Navigate to="/" replace />;
  return children;
}

export function NotFoundPage() {
  return <div className="not-found"><Brand /><h1>Page not found</h1><Link className="primary-button" to="/">Go to your feed</Link></div>;
}
