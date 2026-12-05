import React, { useEffect, useState } from 'react';
import { LoaderCircle, Send, X } from 'lucide-react';
import { Avatar, IconButton } from '../common.jsx';
import { request, timeAgo } from '../../lib/api.js';
import { useAuth, useToast } from '../../context/AppContext.jsx';

export function Comments({ post, onCountChange }) {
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

export function ReportDialog({ targetType, targetId, onClose }) {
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
