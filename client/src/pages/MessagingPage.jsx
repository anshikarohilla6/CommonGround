import React, { useEffect, useState } from 'react';
import {
  ArrowLeft, Check, CheckCheck, Image as ImageIcon, LoaderCircle,
  MessageCircle, MessageSquare, Plus, Reply, Search, Send, Video, X
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CONVERSATION_PROMPTS, mediaUrl, request, timeAgo } from '../lib/api.js';
import { useAuth } from '../context/AppContext.jsx';
import { Avatar, IconButton } from '../components/common.jsx';

export function MessagesPage() {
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
    const refreshVisible = () => {
      if (!document.hidden) loadConversations();
    };
    const timer = window.setInterval(refreshVisible, 15000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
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
      {loading && !conversations.length && <div className="conversation-skeleton" aria-label="Loading conversations">
        <span /><span /><span />
      </div>}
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

export function NewConversationPicker({ onSelect, onClose }) {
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

export function ChatPanel({ conversationId, onBack }) {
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
  const messagesRef = React.useRef([]);
  const composerRef = React.useRef(null);
  const typingTimer = React.useRef(null);
  const typingActive = React.useRef(false);
  const lastTypingSent = React.useRef(0);
  messagesRef.current = messages;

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
        const latest = messagesRef.current[messagesRef.current.length - 1];
        const cursor = latest ? `?after=${encodeURIComponent(latest._id)}` : '';
        const result = await request(`/conversations/${conversationId}/messages${cursor}`, {}, token);
        if (active) {
          setConversation(result.conversation);
          setMessages(current => {
            const merged = new Map(current.map(message => [message._id, message]));
            result.messages.forEach(message => merged.set(message._id, message));
            if (result.lastOwnMessageId && merged.has(result.lastOwnMessageId)) {
              const ownMessage = merged.get(result.lastOwnMessageId);
              merged.set(result.lastOwnMessageId, {
                ...ownMessage,
                readBy: result.lastOwnMessageReadBy
              });
            }
            return [...merged.values()].sort((first, second) =>
              new Date(first.createdAt) - new Date(second.createdAt) ||
              String(first._id).localeCompare(String(second._id)));
          });
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadMessages();
    const refreshVisible = () => {
      if (!document.hidden) loadMessages();
    };
    const timer = window.setInterval(refreshVisible, 5000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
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
      {loading && !messages.length && <div className="chat-skeleton" aria-label="Loading messages">
        <span /><span /><span /><span />
      </div>}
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
