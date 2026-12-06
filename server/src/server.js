import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express from 'express';
import nodemailer from 'nodemailer';
import { OAuth2Client } from 'google-auth-library';
import jsonwebtoken from 'jsonwebtoken';
import mongoose from 'mongoose';
import morgan from 'morgan';
import multer from 'multer';
import { Server as SocketServer } from 'socket.io';
import {
  Comment, Community, Conversation, FollowRequest, Message, Notification, Post, Report, Story,
  StoryComment, User
} from './models.js';

const app = express();
const httpServer = createServer(app);
const PORT = process.env.PORT || 5000;
const secret = process.env.JWT_SECRET || 'development-only-change-me';
const clientOrigin = process.env.CLIENT_URL || 'http://localhost:5173';
const io = new SocketServer(httpServer, {
  cors: { origin: clientOrigin, methods: ['GET', 'POST'] }
});
const activeSockets = new Map();
const disconnectTimers = new Map();
const userRoom = id => `user:${id}`;
const conversationRoom = id => `conversation:${id}`;
const googleClient = process.env.GOOGLE_CLIENT_ID
  ? new OAuth2Client(process.env.GOOGLE_CLIENT_ID)
  : null;
const smtpPort = Number(process.env.SMTP_PORT);
const mailTransport = process.env.SMTP_HOST && smtpPort && process.env.SMTP_USER && process.env.SMTP_PASS
  ? nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  })
  : null;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.resolve(currentDir, '../uploads');
const imageTypes = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif']
]);
const videoTypes = new Map([
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
  ['video/quicktime', '.mov']
]);
const audioTypes = new Map([
  ['audio/mpeg', '.mp3'],
  ['audio/mp4', '.m4a'],
  ['audio/aac', '.aac'],
  ['audio/wav', '.wav'],
  ['audio/x-wav', '.wav'],
  ['audio/ogg', '.ogg'],
  ['audio/webm', '.webm'],
  ['audio/webm;codecs=opus', '.webm'],
  ['audio/ogg;codecs=opus', '.ogg']
]);
const mediaTypes = new Map([...imageTypes, ...videoTypes]);
const fileTypes = new Map([...mediaTypes, ...audioTypes]);
let mediaBucket;

fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: uploadsDir,
  filename: (req, file, callback) => {
    callback(null, `${crypto.randomUUID()}${fileTypes.get(file.mimetype)}`);
  }
});
const createUpload = (types, maxSize, message = 'Choose a supported file.') => multer({
  storage,
  limits: { fileSize: maxSize },
  fileFilter: (req, file, callback) => {
    if (!types.has(file.mimetype)) {
      const error = new Error(message);
      error.statusCode = 415;
      callback(error);
      return;
    }
    callback(null, true);
  }
});
const uploadMedia = createUpload(mediaTypes, 50 * 1024 * 1024, 'Choose a supported image or video file.').single('media');
const uploadAvatar = createUpload(imageTypes, 12 * 1024 * 1024, 'Choose a supported image file.').single('media');
const uploadPostMedia = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const types = file.fieldname === 'music' ? audioTypes : file.fieldname === 'media' ? mediaTypes : null;
    if (!types?.has(file.mimetype)) {
      const error = new Error(file.fieldname === 'music'
        ? 'Choose a supported audio file.'
        : 'Choose a supported image or video file.');
      error.statusCode = 415;
      callback(error);
      return;
    }
    callback(null, true);
  }
}).fields([{ name: 'media', maxCount: 10 }, { name: 'music', maxCount: 1 }]);
const uploadStoryMedia = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const types = file.fieldname === 'music' ? audioTypes : file.fieldname === 'media' ? mediaTypes : null;
    if (!types?.has(file.mimetype)) {
      const error = new Error(file.fieldname === 'music'
        ? 'Choose a supported audio file.'
        : 'Choose a supported image or video file.');
      error.statusCode = 415;
      callback(error);
      return;
    }
    callback(null, true);
  }
}).fields([{ name: 'media', maxCount: 1 }, { name: 'music', maxCount: 1 }]);
const uploadMessageMedia = createUpload(fileTypes, 50 * 1024 * 1024, 'Choose a supported image, video or audio file.').single('media');

app.use(cors({ origin: clientOrigin }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan('dev'));
app.use('/uploads', express.static(uploadsDir, { index: false, maxAge: '1d' }));

app.get('/api/media/:id', async (req, res, next) => {
  if (!/^[a-f0-9]{24}$/i.test(req.params.id)) {
    return res.status(400).json({ message: 'Invalid media identifier.' });
  }
  try {
    const id = new mongoose.Types.ObjectId(req.params.id);
    const file = await mediaBucket.find({ _id: id }).next();
    if (!file) return res.status(404).json({ message: 'Media file not found.' });
    const length = file.length;
    const range = req.headers.range;
    res.set({
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Type': file.metadata?.contentType || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff'
    });
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2])) {
        res.set('Content-Range', `bytes */${length}`);
        return res.status(416).end();
      }
      const suffixLength = Number(match[2]);
      const start = match[1] ? Number(match[1]) : Math.max(length - suffixLength, 0);
      const end = match[1]
        ? match[2] ? Math.min(Number(match[2]), length - 1) : length - 1
        : length - 1;
      if (start >= length || start > end) {
        res.set('Content-Range', `bytes */${length}`);
        return res.status(416).end();
      }
      res.status(206).set({
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${length}`
      });
      return mediaBucket.openDownloadStream(id, { start, end: end + 1 }).on('error', next).pipe(res);
    }
    res.set('Content-Length', String(length));
    return mediaBucket.openDownloadStream(id).on('error', next).pipe(res);
  } catch (error) {
    return next(error);
  }
});

const createToken = user => jsonwebtoken.sign(
  { id: user._id, role: user.role },
  secret,
  { expiresIn: '7d' }
);

function addUserPresence(user) {
  if (!user) return null;
  const value = typeof user.toObject === 'function' ? user.toObject() : user;
  return {
    ...value,
    isOnline: activeSockets.has(String(value._id)),
    lastActiveAt: value.lastActiveAt || null
  };
}

function addConversationPresence(conversation) {
  const value = typeof conversation.toObject === 'function' ? conversation.toObject() : conversation;
  return {
    ...value,
    participants: value.participants.map(addUserPresence)
  };
}

const cleanUser = user => ({
  _id: user._id,
  id: String(user._id),
  name: user.name,
  username: user.username,
  role: user.role,
  bio: user.bio,
  interests: user.interests || [],
  avatarUrl: user.avatarUrl || '',
  lastActiveAt: user.lastActiveAt || null,
  isOnline: activeSockets.has(String(user._id)),
  isPrivate: Boolean(user.isPrivate),
  followersCount: user.followers?.length || 0,
  followingCount: user.following?.length || 0
});

const populatePost = async post => {
  await post.populate([
    { path: 'authorId', select: 'name username avatarUrl isPrivate' },
    { path: 'communityId', select: 'slug name' }
  ]);
  return post;
};

async function authenticate(req, res, next) {
  try {
    const rawToken = req.headers.authorization?.split(' ')[1];
    if (!rawToken) {
      return res.status(401).json({ message: 'Authentication required' });
    }
    const payload = jsonwebtoken.verify(rawToken, secret);
    req.user = await User.findById(payload.id);
    if (!req.user) {
      return res.status(401).json({ message: 'Invalid or expired session' });
    }
    if (req.user.passwordChangedAt && payload.iat < Math.ceil(req.user.passwordChangedAt.getTime() / 1000)) {
      return res.status(401).json({ message: 'Your password changed. Please sign in again.' });
    }
    return next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired session' });
  }
}

async function conversationPeers(userId) {
  const viewer = await User.findById(userId).select('blocked');
  if (!viewer) return [];
  const hiddenIds = await hiddenUserIds(viewer);
  const participantIds = await Conversation.distinct('participants', {
    participants: { $all: [userId], $nin: hiddenIds },
    hiddenFor: { $ne: userId }
  });
  return participantIds.map(String).filter(participantId => participantId !== userId);
}

async function publishPresence(userId, isOnline, lastActiveAt = null) {
  const presence = { userId, isOnline, lastActiveAt };
  const peers = await conversationPeers(userId);
  peers.forEach(peerId => io.to(userRoom(peerId)).emit('presence:update', presence));
}

io.use(async (socket, next) => {
  try {
    const rawToken = socket.handshake.auth?.token;
    if (!rawToken) return next(new Error('Authentication required.'));
    const payload = jsonwebtoken.verify(rawToken, secret);
    const user = await User.findById(payload.id).select('passwordChangedAt');
    if (!user || (user.passwordChangedAt &&
      payload.iat < Math.ceil(user.passwordChangedAt.getTime() / 1000))) {
      return next(new Error('Invalid or expired session.'));
    }
    socket.data.userId = String(user._id);
    return next();
  } catch {
    return next(new Error('Invalid or expired session.'));
  }
});

io.on('connection', socket => {
  const userId = socket.data.userId;
  const pendingDisconnect = disconnectTimers.get(userId);
  if (pendingDisconnect) {
    clearTimeout(pendingDisconnect);
    disconnectTimers.delete(userId);
  }
  const sockets = activeSockets.get(userId) || new Set();
  const wasOnline = sockets.size > 0;
  sockets.add(socket.id);
  activeSockets.set(userId, sockets);
  socket.join(userRoom(userId));

  async function loadPresence() {
    const viewer = await User.findById(userId).select('blocked');
    const hiddenIds = viewer ? await hiddenUserIds(viewer) : [];
    const conversationIds = await Conversation.find({
      participants: { $all: [userId], $nin: hiddenIds },
      hiddenFor: { $ne: userId }
    }).distinct('_id');
    await Promise.all(conversationIds.map(id => socket.join(conversationRoom(id))));
    const peers = await conversationPeers(userId);
    const users = await User.find({ _id: { $in: peers } }).select('lastActiveAt').lean();
    users.forEach(person => socket.emit('presence:update', {
      userId: String(person._id),
      isOnline: activeSockets.has(String(person._id)),
      lastActiveAt: person.lastActiveAt || null
    }));
    if (!wasOnline) await publishPresence(userId, true);
  }
  loadPresence().catch(error => console.error('Realtime presence setup failed:', error));

  socket.on('conversation:join', async (conversationId, acknowledge) => {
    if (!mongoose.isValidObjectId(conversationId)) return;
    try {
      const conversation = await Conversation.findOne({
        _id: conversationId,
        participants: userId,
        hiddenFor: { $ne: userId }
      }).select('participants');
      const peerId = conversation?.participants.find(id => String(id) !== userId);
      const [viewer, peer] = peerId ? await Promise.all([
        User.findById(userId).select('blocked'),
        User.findById(peerId).select('blocked')
      ]) : [null, null];
      const blocked = !viewer || !peer ||
        viewer.blocked.some(id => String(id) === String(peerId)) ||
        peer.blocked.some(id => String(id) === userId);
      if (conversation && !blocked) {
        await socket.join(conversationRoom(conversationId));
        if (typeof acknowledge === 'function') acknowledge();
      }
    } catch (error) {
      console.error('Realtime conversation join failed:', error);
    }
  });

  socket.on('typing:update', payload => {
    const conversationId = String(payload?.conversationId || '');
    const room = conversationRoom(conversationId);
    if (!mongoose.isValidObjectId(conversationId) || typeof payload?.typing !== 'boolean' ||
      !socket.rooms.has(room)) return;
    socket.to(room).emit('typing:update', { conversationId, userId, typing: payload.typing });
  });

  socket.on('messages:read', async conversationId => {
    const id = String(conversationId || '');
    const room = conversationRoom(id);
    if (!mongoose.isValidObjectId(id) || !socket.rooms.has(room)) return;
    try {
      const result = await Message.updateMany({
        conversationId: id,
        senderId: { $ne: userId },
        readBy: { $ne: userId }
      }, { $addToSet: { readBy: userId } });
      await Notification.updateMany({
        recipientId: userId,
        type: 'message',
        entityId: id,
        readAt: { $exists: false }
      }, { $set: { readAt: new Date() } });
      if (result.modifiedCount) {
        io.to(room).emit('messages:read', { conversationId: id, readerId: userId });
      }
    } catch (error) {
      console.error('Realtime read receipt failed:', error);
    }
  });

  socket.on('disconnect', () => {
    const connectedSockets = activeSockets.get(userId);
    connectedSockets?.delete(socket.id);
    if (connectedSockets?.size) return;

    const timer = setTimeout(async () => {
      if (activeSockets.get(userId)?.size) return;
      activeSockets.delete(userId);
      disconnectTimers.delete(userId);
      const lastActiveAt = new Date();
      try {
        const conversationIds = await Conversation.find({
          participants: userId,
          hiddenFor: { $ne: userId }
        }).distinct('_id');
        await Promise.all([
          User.updateOne({ _id: userId }, { $set: { lastActiveAt } }),
          Conversation.updateMany(
            { participants: userId },
            { $pull: { typingUsers: { userId } } }
          )
        ]);
        conversationIds.forEach(conversationId => {
          io.to(conversationRoom(conversationId)).emit('typing:update', {
            conversationId: String(conversationId),
            userId,
            typing: false
          });
        });
        await publishPresence(userId, false, lastActiveAt);
      } catch (error) {
        console.error('Realtime disconnect update failed:', error);
      }
    }, 10000);
    disconnectTimers.set(userId, timer);
  });
});

function requireModerator(req, res, next) {
  if (req.user.role !== 'moderator') {
    return res.status(403).json({ message: 'Moderator access required' });
  }
  return next();
}

function notify(recipientId, actorId, type, entityId) {
  if (String(recipientId) === String(actorId)) return Promise.resolve(null);
  return Notification.create({ recipientId, actorId, type, entityId });
}

function validMediaUrl(url) {
  return typeof url === 'string' &&
    (/^\/uploads\/[a-f0-9-]+\.(jpg|png|webp|gif|mp4|webm|mov|mp3|m4a|aac|wav|ogg)$/i.test(url) ||
      /^\/api\/media\/[a-f0-9]{24}$/i.test(url));
}

function canViewUserContent(viewer, author) {
  const sameUser = String(viewer._id) === String(author._id);
  const viewerBlockedAuthor = viewer.blocked?.some(id => String(id) === String(author._id));
  const authorBlockedViewer = author.blocked?.some(id => String(id) === String(viewer._id));
  return sameUser || (!viewerBlockedAuthor && !authorBlockedViewer && (!author.isPrivate ||
    viewer.following.some(id => String(id) === String(author._id))));
}

async function hiddenUserIds(viewer) {
  const blockingViewer = await User.find({ blocked: viewer._id }).distinct('_id');
  return [...viewer.blocked, ...blockingViewer];
}

function canViewStory(viewer, story) {
  return String(viewer._id) === String(story.authorId) ||
    viewer.following.some(id => String(id) === String(story.authorId));
}

function removeUploadedFiles(files = []) {
  for (const file of files) {
    if (file?.path && fs.existsSync(file.path)) fs.unlinkSync(file.path);
  }
}

function uploadedFiles(req) {
  if (Array.isArray(req.files)) return req.files;
  return Object.values(req.files || {}).flat();
}

function uploadedMediaFiles(req) {
  return Array.isArray(req.files) ? req.files : req.files?.media || [];
}

function uploadedMusicFile(req) {
  return Array.isArray(req.files) ? null : req.files?.music?.[0] || null;
}

function parseMediaList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function storeUploadedFile(file, expiresAt = null) {
  const uploadStream = mediaBucket.openUploadStream(file.filename, {
    metadata: {
      contentType: file.mimetype,
      ...(expiresAt ? { expiresAt } : {})
    }
  });
  await pipeline(fs.createReadStream(file.path), uploadStream);
  await fs.promises.unlink(file.path);
  return `/api/media/${uploadStream.id.toString()}`;
}

async function deleteStoredMedia(url) {
  const match = typeof url === 'string' && /^\/api\/media\/([a-f0-9]{24})$/i.exec(url);
  if (!match) return;
  const id = new mongoose.Types.ObjectId(match[1]);
  if (await mediaBucket.find({ _id: id }).hasNext()) {
    await mediaBucket.delete(id);
  }
}

async function removeUnusedStoredMedia(url) {
  if (!validMediaUrl(url)) return;
  const [postReference, storyReference, messageReference, userReference] = await Promise.all([
    Post.exists({ $or: [{ mediaUrl: url }, { 'media.url': url }, { musicUrl: url }] }),
    Story.exists({ $or: [{ mediaUrl: url }, { musicUrl: url }] }),
    Message.exists({ mediaUrl: url }),
    User.exists({ avatarUrl: url })
  ]);
  if (postReference || storyReference || messageReference || userReference) return;
  if (url.startsWith('/api/media/')) {
    await deleteStoredMedia(url);
    return;
  }
  const filePath = path.join(uploadsDir, path.basename(url));
  if (fs.existsSync(filePath)) await fs.promises.unlink(filePath);
}

async function toMediaItem(file) {
  return {
    url: await storeUploadedFile(file),
    mediaType: imageTypes.has(file.mimetype) ? 'image' : 'video'
  };
}

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.post('/api/auth/register', async (req, res, next) => {
  try {
    let { name, username, email, password } = req.body;
    name = typeof name === 'string' ? name.trim() : '';
    username = typeof username === 'string' ? username.trim().toLowerCase() : '';
    email = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!name || !username || !email || typeof password !== 'string') {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (!/^[a-z0-9_]{3,24}$/.test(username)) {
      return res.status(400).json({ message: 'Usernames must be 3–24 lowercase letters, numbers, or underscores.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ message: 'Password needs at least 8 characters' });
    }
    if (await User.exists({ email })) return res.status(409).json({ message: 'That email is already in use.' });
    if (await User.exists({ username })) return res.status(409).json({ message: 'That username is taken. Choose another.' });
    const user = await User.create({
      name,
      username,
      email,
      passwordHash: await bcrypt.hash(password, 12)
    });
    return res.status(201).json({ token: createToken(user), user: cleanUser(user) });
  } catch (error) {
    if (error?.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0];
      return res.status(409).json({
        message: field === 'username' ? 'That username is taken. Choose another.' : 'That email is already in use.'
      });
    }
    return next(error);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const user = await User.findOne({ email });
    if (!user || !user.passwordHash || !await bcrypt.compare(req.body.password || '', user.passwordHash)) {
      return res.status(401).json({ message: 'Email or password is incorrect' });
    }
    return res.json({ token: createToken(user), user: cleanUser(user) });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/auth/forgot-password', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }
    if (!mailTransport) {
      return res.status(503).json({ message: 'Password reset email is not configured on this server.' });
    }

    const user = await User.findOne({ email, passwordHash: { $ne: '' } });
    if (!user) {
      return res.status(202).json({ message: 'If an account matches that email, a reset link is on its way.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    user.passwordResetTokenHash = tokenHash;
    user.passwordResetExpires = new Date(Date.now() + 30 * 60 * 1000);
    await user.save();

    const resetUrl = new URL('/reset-password', process.env.CLIENT_URL || 'http://localhost:5173');
    resetUrl.searchParams.set('token', token);
    try {
      await mailTransport.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: user.email,
        subject: 'Reset your Common Ground password',
        text: `Use this link to reset your password. It expires in 30 minutes:\n\n${resetUrl}`,
        html: `<p>Use the link below to reset your Common Ground password. It expires in 30 minutes.</p><p><a href="${resetUrl}">Reset password</a></p>`
      });
    } catch (mailError) {
      await User.updateOne(
        { _id: user._id, passwordResetTokenHash: tokenHash },
        { $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1 } }
      );
      console.error('Password reset email could not be sent:', mailError.message);
      return res.status(503).json({ message: 'Could not send a reset email. Please try again later.' });
    }
    return res.status(202).json({ message: 'If an account matches that email, a reset link is on its way.' });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/auth/reset-password', async (req, res, next) => {
  try {
    const token = typeof req.body.token === 'string' ? req.body.token : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (password.length < 8) {
      return res.status(400).json({ message: 'Password needs at least 8 characters.' });
    }
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return res.status(400).json({ message: 'This reset link is invalid or expired.' });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const newPasswordHash = await bcrypt.hash(password, 12);
    const user = await User.findOneAndUpdate(
      { passwordResetTokenHash: tokenHash, passwordResetExpires: { $gt: new Date() } },
      {
        $set: {
          passwordHash: newPasswordHash,
          passwordChangedAt: new Date(),
          passwordResetTokenHash: null,
          passwordResetExpires: null
        }
      },
      { new: true }
    );
    if (!user) return res.status(400).json({ message: 'This reset link is invalid or expired.' });
    return res.json({ message: 'Password updated. You can now sign in.' });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/auth/google', async (req, res, next) => {
  if (!googleClient) {
    return res.status(503).json({ message: 'Google sign-in is not configured on this server.' });
  }
  if (typeof req.body.credential !== 'string' || req.body.credential.length > 10000) {
    return res.status(400).json({ message: 'A valid Google credential is required.' });
  }
  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: req.body.credential,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    payload = ticket.getPayload();
  } catch {
    return res.status(401).json({ message: 'Google could not verify this sign-in. Please try again.' });
  }
  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    return res.status(401).json({ message: 'Google must provide a verified email address.' });
  }

  try {
    const email = payload.email.toLowerCase();
    let user = await User.findOne({ googleId: payload.sub });
    if (!user) {
      user = await User.findOne({ email });
      if (user && user.googleId && user.googleId !== payload.sub) {
        return res.status(409).json({ message: 'This email is already linked to a different Google account.' });
      }
      if (!user) {
        const base = (email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').slice(0, 16) || 'member').padEnd(3, '_');
        let username = base;
        while (await User.exists({ username })) {
          username = `${base.slice(0, 14)}_${crypto.randomInt(1000, 10000)}`;
        }
        user = new User({
          name: (payload.name || base).trim().slice(0, 80),
          username,
          email,
          googleId: payload.sub,
          passwordHash: ''
        });
      } else {
        user.googleId = payload.sub;
      }
      await user.save();
    }
    return res.json({ token: createToken(user), user: cleanUser(user) });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/uploads', authenticate, (req, res, next) => {
  uploadMedia(req, res, async error => {
    if (error) return next(error);
    if (!req.file) return res.status(400).json({ message: 'Choose a photo or video to upload.' });
    if (imageTypes.has(req.file.mimetype) && req.file.size > 12 * 1024 * 1024) {
      fs.unlinkSync(req.file.path);
      return res.status(413).json({ message: 'Photos must be 12 MB or smaller.' });
    }
    try {
      const url = await storeUploadedFile(req.file);
      const mediaType = imageTypes.has(req.file.mimetype) ? 'image' : 'video';
      return res.status(201).json({ url, mediaType });
    } catch (storeError) {
      removeUploadedFiles([req.file]);
      return next(storeError);
    }
  });
});

app.post('/api/users/me/avatar', authenticate, (req, res, next) => {
  uploadAvatar(req, res, async error => {
    if (error) return next(error);
    if (!req.file) return res.status(400).json({ message: 'Choose a profile photo to upload.' });
    let avatarUrl = '';
    let userSaved = false;
    const previousAvatarUrl = req.user.avatarUrl;
    try {
      avatarUrl = await storeUploadedFile(req.file);
      req.user.avatarUrl = avatarUrl;
      await req.user.save();
      userSaved = true;
      if (previousAvatarUrl && previousAvatarUrl !== avatarUrl) {
        await removeUnusedStoredMedia(previousAvatarUrl);
      }
      return res.json({ user: cleanUser(req.user) });
    } catch (saveError) {
      removeUploadedFiles([req.file]);
      if (avatarUrl && !userSaved) await deleteStoredMedia(avatarUrl);
      return next(saveError);
    }
  });
});

app.put('/api/users/me', authenticate, async (req, res, next) => {
  try {
    const { name, bio, interests, isPrivate } = req.body;
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ message: 'Name is required.' });
    }
    if (name.trim().length > 80 || (typeof bio === 'string' && bio.length > 300)) {
      return res.status(400).json({ message: 'Name or bio is too long.' });
    }
    const becamePublic = req.user.isPrivate && isPrivate === false;
    req.user.name = name.trim();
    req.user.bio = typeof bio === 'string' ? bio.trim() : '';
    if (typeof isPrivate === 'boolean') req.user.isPrivate = isPrivate;
    req.user.interests = Array.isArray(interests)
      ? [...new Set(interests.map(item => String(item).trim()).filter(Boolean))].slice(0, 12)
      : [];
    await req.user.save();
    if (becamePublic) {
      const pendingRequests = await FollowRequest.find({ toUserId: req.user._id, status: 'pending' });
      if (pendingRequests.length) {
        const requesterIds = pendingRequests.map(item => item.fromUserId);
        await Promise.all([
          User.updateOne({ _id: req.user._id }, { $addToSet: { followers: { $each: requesterIds } } }),
          User.updateMany({ _id: { $in: requesterIds } }, { $addToSet: { following: req.user._id } }),
          FollowRequest.updateMany(
            { toUserId: req.user._id, status: 'pending' },
            { $set: { status: 'accepted' } }
          )
        ]);
        await Promise.all(pendingRequests.map(item =>
          notify(item.fromUserId, req.user._id, 'follow_accepted', req.user._id)));
      }
    }
    const savedUser = await User.findById(req.user._id);
    return res.json({ user: cleanUser(savedUser) });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/posts', authenticate, async (req, res, next) => {
  try {
    const page = Math.max(0, Number.parseInt(req.query.page, 10) || 0);
    const memberships = await Community.find({ 'members.userId': req.user._id }).select('_id').lean();
    const hiddenIds = await hiddenUserIds(req.user);
    const visibleAuthors = await User.find({
      _id: { $nin: hiddenIds },
      $or: [
        { isPrivate: false },
        { _id: req.user._id },
        { _id: { $in: req.user.following } }
      ]
    }).distinct('_id');
    const visible = [
      { visibility: 'public' },
      { visibility: 'community', communityId: { $in: memberships.map(item => item._id) } }
    ];
    const query = { $or: visible };
    query.authorId = { $in: visibleAuthors };
    if (req.query.feed === 'following') {
      query.authorId = { $in: req.user.following, $nin: hiddenIds };
    }
    if (req.query.authorId && mongoose.isValidObjectId(req.query.authorId)) {
      const authorIsVisible = visibleAuthors.some(id => String(id) === String(req.query.authorId));
      query.authorId = authorIsVisible ? req.query.authorId : null;
    }
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      query.$text = { $search: req.query.q.trim() };
    }
    const postQuery = Post.find(query);
    if (query.$text) postQuery.sort({ score: { $meta: 'textScore' }, createdAt: -1 });
    else postQuery.sort({ createdAt: -1 });
    const posts = await postQuery
      .skip(page * 20)
      .limit(21)
      .populate('authorId', 'name username avatarUrl blocked')
      .populate('communityId', 'slug name')
      .lean();
    const hasMore = posts.length > 20;
    const visiblePosts = posts.slice(0, 20);
    const postIds = visiblePosts.map(post => post._id);
    const counts = await Comment.aggregate([
      { $match: { postId: { $in: postIds } } },
      { $group: { _id: '$postId', count: { $sum: 1 } } }
    ]);
    const countByPost = Object.fromEntries(counts.map(item => [String(item._id), item.count]));
    return res.json({
      posts: visiblePosts.map(post => ({
        ...post,
        commentCount: countByPost[String(post._id)] || 0,
        likedByMe: post.likes.some(id => String(id) === String(req.user._id)),
        savedByMe: post.bookmarkedBy.some(id => String(id) === String(req.user._id))
      })),
      hasMore
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/posts/saved', authenticate, async (req, res, next) => {
  try {
    const hiddenIds = await hiddenUserIds(req.user);
    const visibleAuthors = await User.find({
      _id: { $nin: hiddenIds },
      $or: [
        { isPrivate: false },
        { _id: req.user._id },
        { _id: { $in: req.user.following } }
      ]
    }).distinct('_id');
    const posts = await Post.find({ bookmarkedBy: req.user._id, authorId: { $in: visibleAuthors } })
      .sort({ createdAt: -1 })
      .populate('authorId', 'name username avatarUrl')
      .populate('communityId', 'slug name');
    return res.json({ posts });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/posts/:id', authenticate, async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id)
      .populate('authorId', 'name username avatarUrl isPrivate blocked')
      .populate('communityId', 'slug name');
    if (!post) return res.status(404).json({ message: 'Post not found.' });
    if (!canViewUserContent(req.user, post.authorId)) {
      return res.status(403).json({ message: 'Follow this private account to view the post.' });
    }
    if (post.visibility === 'community' && !await Community.exists({
      _id: post.communityId,
      'members.userId': req.user._id
    })) {
      return res.status(403).json({ message: 'Join this community to view this post.' });
    }
    return res.json({
      post: {
        ...post.toObject(),
        commentCount: await Comment.countDocuments({ postId: post._id }),
        likedByMe: post.likes.some(id => String(id) === String(req.user._id)),
        savedByMe: post.bookmarkedBy.some(id => String(id) === String(req.user._id))
      }
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/posts', authenticate, (req, res, next) => {
  uploadPostMedia(req, res, async uploadError => {
    if (uploadError) {
      removeUploadedFiles(uploadedFiles(req));
      return next(uploadError);
    }
    const files = uploadedFiles(req);
    const mediaFiles = uploadedMediaFiles(req);
    const musicFile = uploadedMusicFile(req);
    const storedUrls = [];
    let postSaved = false;
    try {
      const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
      const intent = typeof req.body.intent === 'string' ? req.body.intent : '';
      const communityId = req.body.communityId || null;
      const submittedMedia = parseMediaList(req.body.media);
      if (submittedMedia === null) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Post media must be a valid list of uploaded files.' });
      }
      const media = [...submittedMedia];
      if (!media.length && req.body.mediaUrl) {
        media.push({ url: req.body.mediaUrl, mediaType: req.body.mediaType });
      }
      if (!text && !media.length && !mediaFiles.length && !musicFile) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Add a caption, photo/video, or audio.' });
      }
      if (text.length > 2200) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Captions are limited to 2,200 characters.' });
      }
      if (media.length + mediaFiles.length > 10 || media.some(item =>
        !validMediaUrl(item.url) || !['image', 'video'].includes(item.mediaType))) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Posts can contain up to 10 supported photos or videos.' });
      }
      const oversizedImage = files.find(file => imageTypes.has(file.mimetype) && file.size > 12 * 1024 * 1024);
      if (oversizedImage) {
        removeUploadedFiles(files);
        return res.status(413).json({ message: 'Photos must be 12 MB or smaller.' });
      }
      if (musicFile && musicFile.size > 20 * 1024 * 1024) {
        removeUploadedFiles(files);
        return res.status(413).json({ message: 'Audio must be 20 MB or smaller.' });
      }
      if (intent && !['question', 'celebration', 'support', 'sharing'].includes(intent)) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Choose a valid post context.' });
      }
      const mediaAspect = req.body.mediaAspect || 'original';
      const mediaFilter = req.body.mediaFilter || 'none';
      if (!['original', 'square', 'portrait'].includes(mediaAspect) ||
        !['none', 'warm', 'mono', 'bright'].includes(mediaFilter)) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Choose a valid media adjustment.' });
      }
      if (communityId && !await Community.exists({ _id: communityId, 'members.userId': req.user._id })) {
        removeUploadedFiles(files);
        return res.status(403).json({ message: 'Join this community before posting.' });
      }
      for (const file of mediaFiles) {
        const item = await toMediaItem(file);
        media.push(item);
        storedUrls.push(item.url);
      }
      const musicUrl = musicFile ? await storeUploadedFile(musicFile) : '';
      if (musicUrl) storedUrls.push(musicUrl);
      const post = await Post.create({
        authorId: req.user._id,
        text,
        intent,
        media,
        mediaUrl: media[0]?.url || '',
        mediaType: media[0]?.mediaType || '',
        musicUrl,
        musicTitle: musicFile && typeof req.body.musicTitle === 'string'
          ? req.body.musicTitle.trim().slice(0, 120)
          : '',
        mediaAspect,
        mediaFilter,
        communityId,
        visibility: communityId ? 'community' : 'public'
      });
      postSaved = true;
      await populatePost(post);
      return res.status(201).json({ post: { ...post.toObject(), commentCount: 0 } });
    } catch (error) {
      removeUploadedFiles(files);
      if (!postSaved) await Promise.all(storedUrls.map(deleteStoredMedia));
      return next(error);
    }
  });
});

app.put('/api/posts/:id', authenticate, (req, res, next) => {
  uploadPostMedia(req, res, async uploadError => {
    if (uploadError) {
      removeUploadedFiles(uploadedFiles(req));
      return next(uploadError);
    }
    const files = uploadedFiles(req);
    const mediaFiles = uploadedMediaFiles(req);
    const musicFile = uploadedMusicFile(req);
    const storedUrls = [];
    let postSaved = false;
    try {
      const post = await Post.findById(req.params.id);
      if (!post) {
        removeUploadedFiles(files);
        return res.status(404).json({ message: 'Post not found.' });
      }
      if (String(post.authorId) !== String(req.user._id) && req.user.role !== 'moderator') {
        removeUploadedFiles(files);
        return res.status(403).json({ message: 'You cannot edit this post.' });
      }
      const currentMedia = post.media?.length
        ? post.media.map(item => ({ url: item.url, mediaType: item.mediaType }))
        : post.mediaUrl ? [{ url: post.mediaUrl, mediaType: post.mediaType }] : [];
      const keepMedia = parseMediaList(req.body.mediaKeep);
      if (keepMedia === null) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'The selected post media is invalid.' });
      }
      const mediaToKeep = req.body.mediaKeep === undefined
        ? currentMedia
        : keepMedia;
      if (mediaToKeep.some(item => !currentMedia.some(existing =>
        existing.url === item.url && existing.mediaType === item.mediaType))) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'You can only keep media already attached to this post.' });
      }
      const media = [...mediaToKeep];
      const text = typeof req.body.text === 'string' ? req.body.text.trim() : post.text;
      const intent = typeof req.body.intent === 'string' ? req.body.intent : post.intent;
      if (!text && !media.length && !mediaFiles.length && !musicFile &&
        (req.body.musicRemove === 'true' || !post.musicUrl)) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Add a caption, media, or audio.' });
      }
      if (text.length > 2200 || media.length + mediaFiles.length > 10 ||
        media.some(item => !validMediaUrl(item.url) || !['image', 'video'].includes(item.mediaType))) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Check the caption and choose up to 10 supported media files.' });
      }
      const oversizedImage = files.find(file => imageTypes.has(file.mimetype) && file.size > 12 * 1024 * 1024);
      if (oversizedImage) {
        removeUploadedFiles(files);
        return res.status(413).json({ message: 'Photos must be 12 MB or smaller.' });
      }
      if (musicFile && musicFile.size > 20 * 1024 * 1024) {
        removeUploadedFiles(files);
        return res.status(413).json({ message: 'Audio must be 20 MB or smaller.' });
      }
      if (intent && !['question', 'celebration', 'support', 'sharing'].includes(intent)) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Choose a valid post context.' });
      }
      const mediaAspect = req.body.mediaAspect || post.mediaAspect || 'original';
      const mediaFilter = req.body.mediaFilter || post.mediaFilter || 'none';
      if (!['original', 'square', 'portrait'].includes(mediaAspect) ||
        !['none', 'warm', 'mono', 'bright'].includes(mediaFilter)) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Choose a valid media adjustment.' });
      }
      for (const file of mediaFiles) {
        const item = await toMediaItem(file);
        media.push(item);
        storedUrls.push(item.url);
      }
      post.text = text;
      post.intent = intent;
      post.media = media;
      post.mediaUrl = media[0]?.url || '';
      post.mediaType = media[0]?.mediaType || '';
      if (req.body.musicRemove === 'true') {
        post.musicUrl = '';
        post.musicTitle = '';
      }
      if (musicFile) {
        post.musicUrl = await storeUploadedFile(musicFile);
        storedUrls.push(post.musicUrl);
        post.musicTitle = typeof req.body.musicTitle === 'string'
          ? req.body.musicTitle.trim().slice(0, 120)
          : '';
      } else if (post.musicUrl && typeof req.body.musicTitle === 'string') {
        post.musicTitle = req.body.musicTitle.trim().slice(0, 120);
      }
      post.mediaAspect = mediaAspect;
      post.mediaFilter = mediaFilter;
      await post.save();
      postSaved = true;
      await populatePost(post);
      return res.json({ post });
    } catch (error) {
      removeUploadedFiles(files);
      if (!postSaved) await Promise.all(storedUrls.map(deleteStoredMedia));
      return next(error);
    }
  });
});

app.delete('/api/posts/:id', authenticate, async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ message: 'Post not found.' });
    if (String(post.authorId) !== String(req.user._id) && req.user.role !== 'moderator') {
      return res.status(403).json({ message: 'You cannot delete this post.' });
    }
    const mediaUrls = new Set([
      post.mediaUrl,
      ...(post.media || []).map(item => item.url),
      post.musicUrl
    ].filter(Boolean));
    await Promise.all([
      Comment.deleteMany({ postId: post._id }),
      Report.deleteMany({ targetType: 'post', targetId: post._id })
    ]);
    await post.deleteOne();
    await Promise.all([...mediaUrls].map(removeUnusedStoredMedia));
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

app.get('/api/posts/:id/comments', authenticate, async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id).select('_id visibility communityId authorId');
    if (!post) return res.status(404).json({ message: 'Post not found.' });
    const author = await User.findById(post.authorId).select('_id isPrivate blocked');
    if (!author || !canViewUserContent(req.user, author)) {
      return res.status(403).json({ message: 'Follow this private account to view its comments.' });
    }
    if (post.visibility === 'community' && !await Community.exists({
      _id: post.communityId,
      'members.userId': req.user._id
    })) {
      return res.status(403).json({ message: 'Join this community to view its comments.' });
    }
    const comments = await Comment.find({ postId: post._id })
      .sort({ createdAt: 1 })
      .populate('authorId', 'username name avatarUrl');
    return res.json({ comments });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/posts/:id/comments', authenticate, async (req, res, next) => {
  try {
    const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
    if (!body) return res.status(400).json({ message: 'Comment cannot be empty.' });
    if (body.length > 1000) return res.status(400).json({ message: 'Comments are limited to 1,000 characters.' });
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ message: 'Post not found.' });
    const author = await User.findById(post.authorId).select('_id isPrivate blocked');
    if (!author || !canViewUserContent(req.user, author)) {
      return res.status(403).json({ message: 'Follow this private account to comment.' });
    }
    const parentCommentId = req.body.parentCommentId || null;
    if (parentCommentId) {
      const parent = await Comment.findOne({ _id: parentCommentId, postId: post._id });
      if (!parent) return res.status(400).json({ message: 'Reply target is not part of this post.' });
    }
    const comment = await Comment.create({
      postId: post._id,
      authorId: req.user._id,
      body,
      parentCommentId
    });
    await comment.populate('authorId', 'username name avatarUrl');
    await notify(post.authorId, req.user._id, 'comment', post._id);
    return res.status(201).json({ comment });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/posts/:id/:action', authenticate, async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ message: 'Post not found.' });
    const author = await User.findById(post.authorId).select('_id isPrivate blocked');
    if (!author || !canViewUserContent(req.user, author)) {
      return res.status(403).json({ message: 'Follow this private account to interact with the post.' });
    }
    const field = req.params.action === 'like'
      ? 'likes'
      : req.params.action === 'bookmark'
        ? 'bookmarkedBy'
        : null;
    if (!field) return res.status(404).json({ message: 'Action not found.' });
    const alreadySet = post[field].some(id => String(id) === String(req.user._id));
    post[field] = alreadySet
      ? post[field].filter(id => String(id) !== String(req.user._id))
      : [...post[field], req.user._id];
    await post.save();
    if (field === 'likes' && !alreadySet) {
      await notify(post.authorId, req.user._id, 'like', post._id);
    }
    await populatePost(post);
    return res.json({ post });
  } catch (error) {
    return next(error);
  }
});

app.delete('/api/comments/:id', authenticate, async (req, res, next) => {
  try {
    const comment = await Comment.findById(req.params.id);
    if (!comment) return res.status(404).json({ message: 'Comment not found.' });
    if (String(comment.authorId) !== String(req.user._id) && req.user.role !== 'moderator') {
      return res.status(403).json({ message: 'You cannot delete this comment.' });
    }
    const postComments = await Comment.find({ postId: comment.postId })
      .select('_id parentCommentId')
      .lean();
    const idsToDelete = new Set([String(comment._id)]);
    let foundReply = true;
    while (foundReply) {
      foundReply = false;
      for (const item of postComments) {
        if (item.parentCommentId && idsToDelete.has(String(item.parentCommentId)) && !idsToDelete.has(String(item._id))) {
          idsToDelete.add(String(item._id));
          foundReply = true;
        }
      }
    }
    await Comment.deleteMany({ _id: { $in: [...idsToDelete] } });
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

app.get('/api/users/search', authenticate, async (req, res, next) => {
  try {
    const term = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hiddenIds = await hiddenUserIds(req.user);
    const users = await User.find(term ? {
      $or: [
        { nameLower: { $regex: `^${escaped}` } },
        { username: { $regex: `^${escaped}` } }
      ],
      _id: { $nin: [req.user._id, ...hiddenIds] }
    } : { _id: { $nin: [req.user._id, ...hiddenIds] } })
      .sort(term ? { nameLower: 1, username: 1 } : { createdAt: -1 })
      .limit(24)
      .lean();
    const requestTargets = users.length
      ? await FollowRequest.find({
        fromUserId: req.user._id,
        toUserId: { $in: users.map(user => user._id) },
        status: 'pending'
      }).distinct('toUserId')
      : [];
    return res.json({
      users: users.map(user => ({
        ...cleanUser(user),
        isFollowing: req.user.following.some(id => String(id) === String(user._id)),
        followRequested: requestTargets.some(id => String(id) === String(user._id))
      }))
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/users/blocked', authenticate, (req, res) => {
  return res.json({
    users: req.user.blocked.map(_id => ({ _id, isBlocked: true }))
  });
});

app.get('/api/users/:username', authenticate, async (req, res, next) => {
  try {
    const user = await User.findOne({ username: req.params.username.toLowerCase() });
    if (!user) return res.status(404).json({ message: 'User not found.' });
    const blockedByViewer = req.user.blocked.some(id => String(id) === String(user._id));
    if (blockedByViewer) {
      return res.json({ user: { _id: user._id, isBlocked: true, isSelf: false }, posts: [] });
    }
    if (user.blocked.some(id => String(id) === String(req.user._id))) {
      return res.status(404).json({ message: 'User not found.' });
    }
    const canView = canViewUserContent(req.user, user);
    const posts = canView
      ? await Post.find({
        authorId: user._id,
        $or: [
          { visibility: 'public' },
          { visibility: 'community', communityId: { $in: (await Community.find({ 'members.userId': req.user._id }).distinct('_id')) } }
        ]
      }).sort({ createdAt: -1 }).populate('authorId', 'name username avatarUrl').populate('communityId', 'slug name')
      : [];
    const followRequested = await FollowRequest.exists({
      fromUserId: req.user._id, toUserId: user._id, status: 'pending'
    });
    return res.json({
      user: {
        ...cleanUser(user),
        isFollowing: req.user.following.some(id => String(id) === String(user._id)),
        followRequested: Boolean(followRequested),
        isSelf: String(req.user._id) === String(user._id),
        isContentVisible: canView
      },
      posts
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/users/:username/:relationship', authenticate, async (req, res, next) => {
  try {
    if (!['followers', 'following'].includes(req.params.relationship)) {
      return res.status(404).json({ message: 'Relationship not found.' });
    }
    const user = await User.findOne({ username: req.params.username.toLowerCase() });
    if (!user) return res.status(404).json({ message: 'User not found.' });
    if (!canViewUserContent(req.user, user)) {
      return res.status(403).json({ message: 'Follow this private account to view its community.' });
    }
    const ids = req.params.relationship === 'followers' ? user.followers : user.following;
    const hiddenIds = await hiddenUserIds(req.user);
    const users = await User.find({ _id: { $in: ids, $nin: hiddenIds } });
    return res.json({
      users: users.map(item => ({
        ...cleanUser(item),
        isFollowing: req.user.following.some(id => String(id) === String(item._id))
      }))
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/users/:id/follow', authenticate, async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    if (String(user._id) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot follow yourself.' });
    }
    if (req.user.blocked.some(id => String(id) === String(user._id)) ||
      user.blocked.some(id => String(id) === String(req.user._id))) {
      return res.status(404).json({ message: 'User not found.' });
    }
    const alreadyFollowing = req.user.following.some(id => String(id) === String(user._id));
    let requested = false;
    if (alreadyFollowing) {
      await Promise.all([
        User.updateOne({ _id: req.user._id }, { $pull: { following: user._id } }),
        User.updateOne({ _id: user._id }, { $pull: { followers: req.user._id } }),
        FollowRequest.deleteOne({ fromUserId: req.user._id, toUserId: user._id }),
        Notification.updateMany({
          recipientId: user._id,
          actorId: req.user._id,
          type: 'follow_request',
          readAt: { $exists: false }
        }, { $set: { readAt: new Date() } })
      ]);
    } else if (user.isPrivate) {
      const existingRequest = await FollowRequest.findOne({
        fromUserId: req.user._id, toUserId: user._id
      });
      if (existingRequest?.status === 'pending') {
        await Promise.all([
          existingRequest.deleteOne(),
          Notification.updateMany({
            recipientId: user._id,
            actorId: req.user._id,
            type: 'follow_request',
            readAt: { $exists: false }
          }, { $set: { readAt: new Date() } })
        ]);
      } else {
        if (existingRequest) {
          existingRequest.status = 'pending';
          existingRequest.updatedAt = new Date();
          await existingRequest.save();
        } else {
          await FollowRequest.create({ fromUserId: req.user._id, toUserId: user._id });
        }
        requested = true;
        await notify(user._id, req.user._id, 'follow_request', user._id);
      }
    } else {
      await Promise.all([
        User.updateOne({ _id: req.user._id }, { $addToSet: { following: user._id } }),
        User.updateOne({ _id: user._id }, { $addToSet: { followers: req.user._id } }),
        FollowRequest.deleteOne({ fromUserId: req.user._id, toUserId: user._id })
      ]);
      await notify(user._id, req.user._id, 'follow', user._id);
    }
    const [freshUser, freshTarget] = await Promise.all([
      User.findById(req.user._id).select('following'),
      User.findById(user._id).select('followers')
    ]);
    return res.json({
      following: !alreadyFollowing && !requested && !user.isPrivate,
      requested,
      followersCount: freshTarget.followers.length,
      followingCount: freshUser.following.length
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/users/:id/block', authenticate, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id) || String(req.params.id) === String(req.user._id)) {
      return res.status(400).json({ message: 'Choose a valid member to block.' });
    }
    const blockedUser = await User.findById(req.params.id).select('_id');
    if (!blockedUser) return res.status(404).json({ message: 'User not found.' });
    const pair = [req.user._id, blockedUser._id];
    const conversations = await Conversation.find({ participants: { $all: pair } }).distinct('_id');
    await Promise.all([
      User.updateOne({ _id: req.user._id }, {
        $addToSet: { blocked: blockedUser._id },
        $pull: { following: blockedUser._id, followers: blockedUser._id }
      }),
      User.updateOne({ _id: blockedUser._id }, {
        $pull: { following: req.user._id, followers: req.user._id }
      }),
      FollowRequest.deleteMany({
        $or: [
          { fromUserId: req.user._id, toUserId: blockedUser._id },
          { fromUserId: blockedUser._id, toUserId: req.user._id }
        ]
      }),
      Notification.deleteMany({
        $or: [
          { recipientId: req.user._id, actorId: blockedUser._id },
          { recipientId: blockedUser._id, actorId: req.user._id }
        ]
      }),
      Conversation.updateMany({ _id: { $in: conversations } }, {
        $set: { typingUsers: [] }
      })
    ]);
    conversations.forEach(conversationId => pair.forEach(userId => {
      for (const socketId of activeSockets.get(String(userId)) || []) {
        io.sockets.sockets.get(socketId)?.leave(conversationRoom(conversationId));
      }
    }));
    pair.forEach(userId => io.to(userRoom(userId)).emit('conversations:deleted', {
      conversationIds: conversations.map(String)
    }));
    return res.json({ blocked: true });
  } catch (error) {
    return next(error);
  }
});

app.delete('/api/users/:id/block', authenticate, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Choose a valid member to unblock.' });
    }
    const result = await User.updateOne(
      { _id: req.user._id },
      { $pull: { blocked: req.params.id } }
    );
    if (!result.matchedCount) return res.status(404).json({ message: 'User not found.' });
    const conversations = await Conversation.find({
      participants: { $all: [req.user._id, req.params.id] }
    }).distinct('_id');
    [req.user._id, req.params.id].forEach(userId => io.to(userRoom(userId)).emit('conversations:restored', {
      conversationIds: conversations.map(String)
    }));
    return res.json({ blocked: false });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/follow-requests', authenticate, async (req, res, next) => {
  try {
    const requests = await FollowRequest.find({ toUserId: req.user._id, status: 'pending' })
      .sort({ createdAt: -1 })
      .populate('fromUserId', 'name username avatarUrl bio');
    return res.json({ requests });
  } catch (error) {
    return next(error);
  }
});

app.patch('/api/follow-requests/:id', authenticate, async (req, res, next) => {
  try {
    const status = req.body.status;
    if (!['accepted', 'declined'].includes(status)) {
      return res.status(400).json({ message: 'Choose accept or decline for this request.' });
    }
    const followRequest = await FollowRequest.findOne({
      _id: req.params.id, toUserId: req.user._id, status: 'pending'
    });
    if (!followRequest) return res.status(404).json({ message: 'This follow request is no longer available.' });
    followRequest.status = status;
    await Promise.all([
      followRequest.save(),
      Notification.updateMany({
        recipientId: req.user._id,
        actorId: followRequest.fromUserId,
        type: 'follow_request',
        readAt: { $exists: false }
      }, { $set: { readAt: new Date() } })
    ]);
    if (status === 'accepted') {
      await Promise.all([
        User.updateOne({ _id: req.user._id }, { $addToSet: { followers: followRequest.fromUserId } }),
        User.updateOne({ _id: followRequest.fromUserId }, { $addToSet: { following: req.user._id } })
      ]);
      await notify(followRequest.fromUserId, req.user._id, 'follow_accepted', req.user._id);
    }
    const [currentUser, requester] = await Promise.all([
      User.findById(req.user._id).select('followers'),
      User.findById(followRequest.fromUserId).select('following')
    ]);
    return res.json({
      status,
      followersCount: currentUser.followers.length,
      followingCount: requester.following.length
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/stories', authenticate, async (req, res, next) => {
  try {
    const stories = await Story.find({
      authorId: { $in: [req.user._id, ...req.user.following] },
      expiresAt: { $gt: new Date() }
    }).sort({ createdAt: 1 }).populate('authorId', 'name username avatarUrl isPrivate').lean();
    const commentCounts = await StoryComment.aggregate([
      { $match: { storyId: { $in: stories.map(story => story._id) } } },
      { $group: { _id: '$storyId', count: { $sum: 1 } } }
    ]);
    const commentCountById = new Map(commentCounts.map(item => [String(item._id), item.count]));
    return res.json({
      stories: stories.map(({ viewers = [], likes = [], ...story }) => ({
        ...story,
        viewerCount: viewers.length,
        viewedByMe: viewers.some(id => String(id) === String(req.user._id)),
        likeCount: likes.length,
        likedByMe: likes.some(id => String(id) === String(req.user._id)),
        commentCount: commentCountById.get(String(story._id)) || 0,
      }))
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/stories', authenticate, (req, res, next) => {
  uploadStoryMedia(req, res, async uploadError => {
    if (uploadError) {
      removeUploadedFiles(uploadedFiles(req));
      return next(uploadError);
    }
    const mediaFile = uploadedMediaFiles(req)[0];
    const musicFile = uploadedMusicFile(req);
    const files = uploadedFiles(req);
    const storedUrls = [];
    let storySaved = false;
    try {
      const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
      if (text.length > 300) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Status text is limited to 300 characters.' });
      }
      if (!text && !mediaFile && !musicFile) {
        removeUploadedFiles(files);
        return res.status(400).json({ message: 'Add a status, photo/video, or audio.' });
      }
      if (mediaFile && imageTypes.has(mediaFile.mimetype) && mediaFile.size > 12 * 1024 * 1024) {
        removeUploadedFiles(files);
        return res.status(413).json({ message: 'Photos must be 12 MB or smaller.' });
      }
      if (musicFile && musicFile.size > 20 * 1024 * 1024) {
        removeUploadedFiles(files);
        return res.status(413).json({ message: 'Audio must be 20 MB or smaller.' });
      }
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const mediaUrl = mediaFile ? await storeUploadedFile(mediaFile, expiresAt) : '';
      if (mediaUrl) storedUrls.push(mediaUrl);
      const musicUrl = musicFile ? await storeUploadedFile(musicFile, expiresAt) : '';
      if (musicUrl) storedUrls.push(musicUrl);
      const story = await Story.create({
        authorId: req.user._id,
        text,
        mediaUrl,
        mediaType: mediaFile ? (imageTypes.has(mediaFile.mimetype) ? 'image' : 'video') : '',
        musicUrl,
        musicTitle: musicFile && typeof req.body.musicTitle === 'string'
          ? req.body.musicTitle.trim().slice(0, 120)
          : '',
        expiresAt
      });
      storySaved = true;
      await story.populate('authorId', 'name username avatarUrl');
      return res.status(201).json({ story });
    } catch (error) {
      removeUploadedFiles(files);
      if (!storySaved) await Promise.all(storedUrls.map(deleteStoredMedia));
      return next(error);
    }
  });
});

app.post('/api/stories/:id/view', authenticate, async (req, res, next) => {
  try {
    const story = await Story.findOne({ _id: req.params.id, expiresAt: { $gt: new Date() } });
    if (!story) return res.status(404).json({ message: 'This status has expired or is unavailable.' });
    if (!canViewStory(req.user, story)) {
      return res.status(403).json({ message: 'Follow this member to view their status.' });
    }
    if (String(story.authorId) !== String(req.user._id)) {
      await Story.updateOne({ _id: story._id }, { $addToSet: { viewers: req.user._id } });
    }
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/stories/:id/like', authenticate, async (req, res, next) => {
  try {
    const story = await Story.findOne({
      _id: req.params.id,
      expiresAt: { $gt: new Date() }
    }).select('authorId likes');
    if (!story) return res.status(404).json({ message: 'This status has expired or is unavailable.' });
    if (!canViewStory(req.user, story)) {
      return res.status(403).json({ message: 'Follow this member to interact with their status.' });
    }
    const alreadyLiked = story.likes.some(id => String(id) === String(req.user._id));
    if (alreadyLiked) {
      await Story.updateOne({ _id: story._id }, { $pull: { likes: req.user._id } });
      await Notification.deleteMany({
        recipientId: story.authorId,
        actorId: req.user._id,
        type: 'story_like',
        entityId: story._id
      });
    } else {
      await Story.updateOne({ _id: story._id }, { $addToSet: { likes: req.user._id } });
      await notify(story.authorId, req.user._id, 'story_like', story._id);
    }
    const updatedStory = await Story.findById(story._id).select('likes').lean();
    return res.json({
      likedByMe: !alreadyLiked,
      likeCount: updatedStory.likes.length
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/stories/:id/comments', authenticate, async (req, res, next) => {
  try {
    const story = await Story.findOne({
      _id: req.params.id,
      expiresAt: { $gt: new Date() }
    }).select('authorId');
    if (!story) return res.status(404).json({ message: 'This status has expired or is unavailable.' });
    if (!canViewStory(req.user, story)) {
      return res.status(403).json({ message: 'Follow this member to view their status comments.' });
    }
    const [comments, commentCount] = await Promise.all([
      StoryComment.find({ storyId: story._id })
        .sort({ createdAt: -1 })
        .limit(100)
        .populate('authorId', 'name username avatarUrl')
        .lean(),
      StoryComment.countDocuments({ storyId: story._id })
    ]);
    return res.json({ comments: comments.reverse(), commentCount });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/stories/:id/comments', authenticate, async (req, res, next) => {
  try {
    const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
    if (!body || body.length > 500) {
      return res.status(400).json({ message: 'Story comments must be 1–500 characters.' });
    }
    const story = await Story.findOne({
      _id: req.params.id,
      expiresAt: { $gt: new Date() }
    }).select('authorId expiresAt');
    if (!story) return res.status(404).json({ message: 'This status has expired or is unavailable.' });
    if (!canViewStory(req.user, story)) {
      return res.status(403).json({ message: 'Follow this member to comment on their status.' });
    }
    const comment = await StoryComment.create({
      storyId: story._id,
      authorId: req.user._id,
      body,
      expiresAt: story.expiresAt
    });
    await comment.populate('authorId', 'name username avatarUrl');
    await notify(story.authorId, req.user._id, 'story_comment', story._id);
    return res.status(201).json({
      comment: comment.toObject(),
      commentCount: await StoryComment.countDocuments({ storyId: story._id })
    });
  } catch (error) {
    return next(error);
  }
});

app.delete('/api/stories/:id', authenticate, async (req, res, next) => {
  try {
    const story = await Story.findOne({ _id: req.params.id, authorId: req.user._id });
    if (!story) return res.status(404).json({ message: 'Status not found.' });
    await story.deleteOne();
    await StoryComment.deleteMany({ storyId: story._id });
    await Promise.all([story.mediaUrl, story.musicUrl].filter(Boolean).map(removeUnusedStoredMedia));
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

app.get('/api/conversations', authenticate, async (req, res, next) => {
  try {
    const conversations = await Conversation.find({
      participants: { $all: [req.user._id], $nin: await hiddenUserIds(req.user) },
      hiddenFor: { $ne: req.user._id }
    })
      .sort({ lastMessageAt: -1 })
      .populate('participants', 'name username avatarUrl lastActiveAt')
      .lean();
    const unreadGroups = await Message.aggregate([
      {
        $match: {
          conversationId: { $in: conversations.map(item => item._id) },
          senderId: { $ne: req.user._id },
          readBy: { $ne: req.user._id }
        }
      },
      { $group: { _id: '$conversationId', unreadCount: { $sum: 1 } } }
    ]);
    const unreadCounts = new Map(unreadGroups.map(item => [String(item._id), item.unreadCount]));
    const results = conversations.map(conversation => ({
      ...conversation,
      participants: conversation.participants.map(addUserPresence),
      unreadCount: unreadCounts.get(String(conversation._id)) || 0
    }));
    return res.json({ conversations: results });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/conversations/unread-count', authenticate, async (req, res, next) => {
  try {
    const conversationIds = await Conversation.find({
      participants: { $all: [req.user._id], $nin: await hiddenUserIds(req.user) },
      hiddenFor: { $ne: req.user._id }
    }).distinct('_id');
    const unreadCount = await Message.countDocuments({
      conversationId: { $in: conversationIds },
      senderId: { $ne: req.user._id },
      readBy: { $ne: req.user._id }
    });
    return res.json({ unreadCount });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/conversations', authenticate, async (req, res, next) => {
  try {
    const participantId = req.body.userId;
    if (!mongoose.isValidObjectId(participantId) || String(participantId) === String(req.user._id)) {
      return res.status(400).json({ message: 'Choose another valid member to message.' });
    }
    const otherUser = await User.findById(participantId).select('_id blocked');
    if (!otherUser) return res.status(404).json({ message: 'Member not found.' });
    const blockedByMe = req.user.blocked.some(id => String(id) === String(otherUser._id));
    const blockedMe = otherUser.blocked.some(id => String(id) === String(req.user._id));
    if (blockedByMe || blockedMe) {
      return res.status(403).json({ message: 'Messages are unavailable for this member.' });
    }
    const participants = [String(req.user._id), String(otherUser._id)].sort();
    const conversation = await Conversation.findOneAndUpdate(
      { participantKey: participants.join(':') },
      {
        $setOnInsert: {
          participants,
          participantKey: participants.join(':'),
          lastMessageAt: new Date()
        },
        $pull: { hiddenFor: req.user._id }
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).populate('participants', 'name username avatarUrl lastActiveAt');
    return res.status(200).json({ conversation: addConversationPresence(conversation) });
  } catch (error) {
    return next(error);
  }
});

app.delete('/api/conversations/:id', authenticate, async (req, res, next) => {
  try {
    const conversation = await Conversation.findOneAndUpdate({
      _id: req.params.id,
      participants: req.user._id
    }, {
      $addToSet: { hiddenFor: req.user._id },
      $pull: { typingUsers: { userId: req.user._id } }
    }).select('_id');
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    await Notification.updateMany({
      recipientId: req.user._id,
      type: 'message',
      entityId: conversation._id,
      readAt: { $exists: false }
    }, { $set: { readAt: new Date() } });
    io.to(userRoom(req.user._id)).emit('conversations:deleted', {
      conversationIds: [String(conversation._id)]
    });
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

app.get('/api/conversations/:id/messages', authenticate, async (req, res, next) => {
  try {
    let cursor = null;
    if (typeof req.query.after === 'string') {
      if (!mongoose.isValidObjectId(req.query.after)) {
        return res.status(400).json({ message: 'Message cursor is invalid.' });
      }
      cursor = await Message.findOne({
        _id: req.query.after,
        conversationId: req.params.id
      }).select('_id createdAt');
      if (!cursor) return res.status(400).json({ message: 'Message cursor is no longer available.' });
    }
    await Conversation.updateOne({
      _id: req.params.id, participants: req.user._id
    }, { $pull: { typingUsers: { expiresAt: { $lte: new Date() } } } });
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      participants: req.user._id,
      hiddenFor: { $ne: req.user._id }
    }).populate('participants', 'name username avatarUrl lastActiveAt')
      .populate('typingUsers.userId', 'name username');
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    const otherId = conversation.participants.find(participant =>
      String(participant._id) !== String(req.user._id))?._id;
    const otherUser = otherId ? await User.findById(otherId).select('blocked') : null;
    if (!otherUser || req.user.blocked.some(id => String(id) === String(otherId)) ||
      otherUser.blocked.some(id => String(id) === String(req.user._id))) {
      return res.status(404).json({ message: 'Conversation not found.' });
    }
    const readResult = await Message.updateMany({
      conversationId: conversation._id,
      senderId: { $ne: req.user._id },
      readBy: { $ne: req.user._id }
    }, { $addToSet: { readBy: req.user._id } });
    if (readResult.modifiedCount) {
      io.to(conversationRoom(conversation._id)).emit('messages:read', {
        conversationId: String(conversation._id),
        readerId: String(req.user._id)
      });
    }
    await Notification.updateMany({
      recipientId: req.user._id,
      type: 'message',
      entityId: conversation._id,
      readAt: { $exists: false }
    }, { $set: { readAt: new Date() } });
    const messageQuery = cursor
      ? Message.find({
        conversationId: conversation._id,
        $or: [
          { createdAt: { $gt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $gt: cursor._id } }
        ]
      }).sort({ createdAt: 1, _id: 1 }).limit(100)
      : Message.find({ conversationId: conversation._id })
        .sort({ createdAt: -1, _id: -1 }).limit(100);
    const [messages, lastOwnMessage] = await Promise.all([
      messageQuery
      .populate('senderId', 'name username avatarUrl')
      .populate({
        path: 'replyTo',
        select: 'text mediaUrl mediaType senderId createdAt',
        populate: { path: 'senderId', select: 'name username avatarUrl' }
      })
      .lean(),
      Message.findOne({ conversationId: conversation._id, senderId: req.user._id })
        .sort({ createdAt: -1, _id: -1 })
        .select('_id readBy')
        .lean()
    ]);
    if (!cursor) messages.reverse();
    return res.json({
      conversation: addConversationPresence(conversation),
      messages,
      lastOwnMessageId: lastOwnMessage?._id || null,
      lastOwnMessageReadBy: lastOwnMessage?.readBy || []
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/conversations/:id/messages', authenticate, (req, res, next) => {
  uploadMessageMedia(req, res, async uploadError => {
    if (uploadError) return next(uploadError);
    let messageSaved = false;
    let storedMediaUrl = '';
    try {
      const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
      if (!text && !req.file) {
        return res.status(400).json({ message: 'Write a message or attach a photo, video or voice message.' });
      }
      if (text.length > 2000) {
        removeUploadedFiles(req.file ? [req.file] : []);
        return res.status(400).json({ message: 'Messages are limited to 2,000 characters.' });
      }
      if (req.file && imageTypes.has(req.file.mimetype) && req.file.size > 12 * 1024 * 1024) {
        removeUploadedFiles([req.file]);
        return res.status(413).json({ message: 'Photos must be 12 MB or smaller.' });
      }
      const conversation = await Conversation.findOne({
        _id: req.params.id,
        participants: req.user._id,
        hiddenFor: { $ne: req.user._id }
      });
      if (!conversation) {
        removeUploadedFiles(req.file ? [req.file] : []);
        return res.status(404).json({ message: 'Conversation not found.' });
      }
      const otherId = conversation.participants.find(id => String(id) !== String(req.user._id));
      const otherUser = await User.findById(otherId).select('blocked');
      if (!otherUser || req.user.blocked.some(id => String(id) === String(otherId)) ||
        otherUser.blocked.some(id => String(id) === String(req.user._id))) {
        removeUploadedFiles(req.file ? [req.file] : []);
        return res.status(403).json({ message: 'Messages are unavailable for this member.' });
      }
      let replyTo = null;
      if (req.body.replyToId) {
        if (!mongoose.isValidObjectId(req.body.replyToId)) {
          removeUploadedFiles(req.file ? [req.file] : []);
          return res.status(400).json({ message: 'Choose a valid message to reply to.' });
        }
        replyTo = await Message.findOne({
          _id: req.body.replyToId,
          conversationId: conversation._id
        });
        if (!replyTo) {
          removeUploadedFiles(req.file ? [req.file] : []);
          return res.status(400).json({ message: 'The message you are replying to is unavailable.' });
        }
      }
      const mediaUrl = req.file ? await storeUploadedFile(req.file) : '';
      storedMediaUrl = mediaUrl;
      const mediaType = req.file
        ? imageTypes.has(req.file.mimetype) ? 'image' : videoTypes.has(req.file.mimetype) ? 'video' : 'audio'
        : '';
      const message = await Message.create({
        conversationId: conversation._id,
        senderId: req.user._id,
        text,
        mediaUrl,
        mediaType,
        replyTo: replyTo?._id || null,
        readBy: [req.user._id]
      });
      messageSaved = true;
      const lastMessageText = text || (mediaType === 'video' ? 'Video' :
        mediaType === 'audio' ? 'Voice message' : 'Photo');
      await Conversation.updateOne(
        { _id: conversation._id, participants: req.user._id },
        {
          $set: { lastMessageText, lastMessageAt: message.createdAt },
          $pull: { typingUsers: { userId: req.user._id } }
        }
      );
      await notify(otherId, req.user._id, 'message', conversation._id);
      await message.populate([
        { path: 'senderId', select: 'name username avatarUrl' },
        {
          path: 'replyTo',
          select: 'text mediaUrl mediaType senderId createdAt',
          populate: { path: 'senderId', select: 'name username avatarUrl' }
        }
      ]);
      io.to(userRoom(req.user._id)).to(userRoom(otherId)).emit('messages:new', {
        conversationId: String(conversation._id),
        message: message.toObject(),
        lastMessageText,
        lastMessageAt: message.createdAt
      });
      return res.status(201).json({ message });
    } catch (error) {
      if (!messageSaved) {
        removeUploadedFiles(req.file ? [req.file] : []);
        if (storedMediaUrl) await deleteStoredMedia(storedMediaUrl);
      }
      return next(error);
    }
  });
});

app.patch('/api/conversations/:id/messages/:messageId', authenticate, async (req, res, next) => {
  try {
    const conversation = await Conversation.exists({
      _id: req.params.id,
      participants: req.user._id,
      hiddenFor: { $ne: req.user._id }
    });
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    const message = await Message.findOne({
      _id: req.params.messageId,
      conversationId: req.params.id,
      senderId: req.user._id
    });
    if (!message) return res.status(404).json({ message: 'Message not found.' });
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    if (text.length > 2000) {
      return res.status(400).json({ message: 'Messages are limited to 2,000 characters.' });
    }
    if (!text && !message.mediaUrl) {
      return res.status(400).json({ message: 'A message needs text or an attachment.' });
    }
    message.text = text;
    message.editedAt = new Date();
    await message.save();
    await Conversation.updateOne({
      _id: req.params.id,
      lastMessageAt: message.createdAt
    }, {
      $set: { lastMessageText: text || (message.mediaType === 'video' ? 'Video' :
        message.mediaType === 'audio' ? 'Voice message' : 'Photo') }
    });
    await message.populate('senderId', 'name username avatarUrl');
    io.to(conversationRoom(req.params.id)).emit('messages:update', {
      conversationId: req.params.id,
      message: message.toObject()
    });
    return res.json({ message });
  } catch (error) {
    return next(error);
  }
});

app.delete('/api/conversations/:id/messages/:messageId', authenticate, async (req, res, next) => {
  try {
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      participants: req.user._id,
      hiddenFor: { $ne: req.user._id }
    }).select('_id createdAt');
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    const message = await Message.findOne({
      _id: req.params.messageId,
      conversationId: conversation._id,
      senderId: req.user._id
    });
    if (!message) return res.status(404).json({ message: 'Message not found.' });
    const mediaUrl = message.mediaUrl;
    await message.deleteOne();
    const latestMessage = await Message.findOne({ conversationId: conversation._id })
      .sort({ createdAt: -1, _id: -1 })
      .select('text mediaType createdAt');
    await Conversation.updateOne({ _id: conversation._id }, {
      $set: {
        lastMessageText: latestMessage?.text || (latestMessage?.mediaType === 'video' ? 'Video' :
          latestMessage?.mediaType === 'audio' ? 'Voice message' :
            latestMessage?.mediaType === 'image' ? 'Photo' : ''),
        lastMessageAt: latestMessage?.createdAt || conversation.createdAt
      }
    });
    if (mediaUrl) await removeUnusedStoredMedia(mediaUrl);
    io.to(conversationRoom(conversation._id)).emit('messages:deleted', {
      conversationId: String(conversation._id),
      messageId: String(message._id)
    });
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

app.post('/api/conversations/:id/messages/:messageId/reactions', authenticate, async (req, res, next) => {
  try {
    const emoji = req.body.emoji;
    const allowedReactions = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
    if (!allowedReactions.includes(emoji)) {
      return res.status(400).json({ message: 'Choose a supported reaction.' });
    }
    const conversation = await Conversation.exists({
      _id: req.params.id,
      participants: req.user._id,
      hiddenFor: { $ne: req.user._id }
    });
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    const message = await Message.findOne({
      _id: req.params.messageId,
      conversationId: req.params.id
    });
    if (!message) return res.status(404).json({ message: 'Message not found.' });
    const existing = message.reactions.find(reaction =>
      String(reaction.userId) === String(req.user._id));
    message.reactions = message.reactions.filter(reaction =>
      String(reaction.userId) !== String(req.user._id));
    if (existing?.emoji !== emoji) message.reactions.push({ userId: req.user._id, emoji });
    await message.save();
    await message.populate('senderId', 'name username avatarUrl');
    io.to(conversationRoom(req.params.id)).emit('messages:update', {
      conversationId: req.params.id,
      message: message.toObject()
    });
    return res.json({ message });
  } catch (error) {
    return next(error);
  }
});

app.put('/api/conversations/:id/typing', authenticate, async (req, res, next) => {
  try {
    if (typeof req.body.typing !== 'boolean') {
      return res.status(400).json({ message: 'Typing state must be true or false.' });
    }
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      participants: req.user._id
    }).select('_id participants').lean();
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    const now = new Date();
    const retainedTypingUsers = {
      $filter: {
        input: { $ifNull: ['$typingUsers', []] },
        as: 'typingUser',
        cond: {
          $and: [
            { $ne: ['$$typingUser.userId', req.user._id] },
            { $gt: ['$$typingUser.expiresAt', now] }
          ]
        }
      }
    };
    const typingUsers = req.body.typing
      ? {
        $concatArrays: [
          retainedTypingUsers,
          [{ userId: req.user._id, expiresAt: new Date(now.getTime() + 5000) }]
        ]
      }
      : retainedTypingUsers;
    const updateResult = await Conversation.updateOne(
      { _id: conversation._id, participants: req.user._id },
      [{ $set: { typingUsers } }]
    );
    if (!updateResult.matchedCount) return res.status(404).json({ message: 'Conversation not found.' });
    const typingUpdate = {
      conversationId: String(conversation._id),
      userId: String(req.user._id),
      typing: req.body.typing
    };
    conversation.participants.forEach(participantId => {
      io.to(userRoom(participantId)).emit('typing:update', typingUpdate);
    });
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/communities', authenticate, async (req, res, next) => {
  try {
    const term = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const query = term ? { $text: { $search: term } } : {};
    const communityQuery = Community.find(query);
    if (term) communityQuery.sort({ score: { $meta: 'textScore' }, createdAt: -1 });
    else communityQuery.sort({ createdAt: -1 });
    const communities = await communityQuery.lean();
    return res.json({
      communities: communities.map(community => ({
        ...community,
        memberCount: community.members.length,
        isMember: community.members.some(member => String(member.userId) === String(req.user._id))
      }))
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/communities', authenticate, async (req, res, next) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    const rules = typeof req.body.rules === 'string' ? req.body.rules.trim() : '';
    if (!name || !description) return res.status(400).json({ message: 'Name and description are required.' });
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    if (!slug) return res.status(400).json({ message: 'Choose a name with letters or numbers.' });
    if (await Community.exists({ slug })) {
      return res.status(409).json({ message: 'A community with that name already exists.' });
    }
    const community = await Community.create({
      name,
      description,
      rules,
      slug,
      ownerId: req.user._id,
      members: [{ userId: req.user._id, role: 'owner' }]
    });
    return res.status(201).json({ community: { ...community.toObject(), isMember: true } });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/communities/:id', authenticate, async (req, res, next) => {
  try {
    const community = await Community.findById(req.params.id).lean();
    if (!community) return res.status(404).json({ message: 'Community not found.' });
    const isMember = community.members.some(member => String(member.userId) === String(req.user._id));
    const hiddenIds = await hiddenUserIds(req.user);
    const visibleAuthors = await User.find({
      _id: { $nin: hiddenIds },
      $or: [
        { isPrivate: false },
        { _id: req.user._id },
        { _id: { $in: req.user.following } }
      ]
    }).distinct('_id');
    const posts = isMember
      ? await Post.find({ communityId: community._id, authorId: { $in: visibleAuthors } }).sort({ createdAt: -1 })
        .populate('authorId', 'name username avatarUrl').populate('communityId', 'slug name')
      : [];
    return res.json({
      community: { ...community, isMember, memberCount: community.members.length },
      posts
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/communities/:id/join', authenticate, async (req, res, next) => {
  try {
    const community = await Community.findById(req.params.id);
    if (!community) return res.status(404).json({ message: 'Community not found.' });
    const alreadyMember = community.members.some(member => String(member.userId) === String(req.user._id));
    community.members = alreadyMember
      ? community.members.filter(member => String(member.userId) !== String(req.user._id))
      : [...community.members, { userId: req.user._id, role: 'member' }];
    await community.save();
    return res.json({
      community: {
        ...community.toObject(),
        isMember: !alreadyMember,
        memberCount: community.members.length
      }
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/notifications', authenticate, async (req, res, next) => {
  try {
    const notifications = await Notification.find({ recipientId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('actorId', 'name username avatarUrl');
    return res.json({ notifications });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/notifications/unread-count', authenticate, async (req, res, next) => {
  try {
    const unreadCount = await Notification.countDocuments({
      recipientId: req.user._id,
      readAt: { $exists: false }
    });
    return res.json({ unreadCount });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/notifications/:id/read', authenticate, async (req, res, next) => {
  try {
    await Notification.updateOne(
      { _id: req.params.id, recipientId: req.user._id, readAt: { $exists: false } },
      { $set: { readAt: new Date() } }
    );
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/notifications/read', authenticate, async (req, res, next) => {
  try {
    await Notification.updateMany(
      { recipientId: req.user._id, readAt: { $exists: false } },
      { $set: { readAt: new Date() } }
    );
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/reports', authenticate, async (req, res, next) => {
  try {
    const { targetType, targetId, reason } = req.body;
    if (!['post', 'user'].includes(targetType) || !mongoose.isValidObjectId(targetId)) {
      return res.status(400).json({ message: 'Choose a valid post or user to report.' });
    }
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 500) {
      return res.status(400).json({ message: 'Add a reason (up to 500 characters).' });
    }
    const targetExists = targetType === 'post'
      ? await Post.exists({ _id: targetId })
      : await User.exists({ _id: targetId });
    if (!targetExists) return res.status(404).json({ message: 'The reported item no longer exists.' });
    const report = await Report.create({
      reporterId: req.user._id,
      targetType,
      targetId,
      reason: reason.trim()
    });
    return res.status(201).json({ report });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/moderation/reports', authenticate, requireModerator, async (req, res, next) => {
  try {
    const reports = await Report.find({ status: 'open' })
      .sort({ createdAt: -1 })
      .populate('reporterId', 'name username')
      .lean();
    const postIds = reports.filter(item => item.targetType === 'post').map(item => item.targetId);
    const userIds = reports.filter(item => item.targetType === 'user').map(item => item.targetId);
    const [posts, users] = await Promise.all([
      Post.find({ _id: { $in: postIds } }).populate('authorId', 'username name').lean(),
      User.find({ _id: { $in: userIds } }).select('username name').lean()
    ]);
    const targets = new Map([
      ...posts.map(post => [String(post._id), post]),
      ...users.map(user => [String(user._id), user])
    ]);
    return res.json({ reports: reports.map(report => ({ ...report, target: targets.get(String(report.targetId)) || null })) });
  } catch (error) {
    return next(error);
  }
});

app.patch('/api/moderation/reports/:id', authenticate, requireModerator, async (req, res, next) => {
  try {
    const status = req.body.status;
    if (!['reviewed', 'resolved'].includes(status)) {
      return res.status(400).json({ message: 'Choose a valid report status.' });
    }
    const report = await Report.findOneAndUpdate(
      { _id: req.params.id, status: 'open' },
      { $set: { status, moderatorNote: String(req.body.moderatorNote || '').slice(0, 500) } },
      { new: true, runValidators: true }
    );
    if (!report) return res.status(404).json({ message: 'Open report not found.' });
    if (status === 'resolved' && report.targetType === 'post') {
      const post = await Post.findById(report.targetId);
      if (post && String(req.body.action) === 'remove') {
        await Comment.deleteMany({ postId: post._id });
        await post.deleteOne();
      }
    }
    return res.json({ report });
  } catch (error) {
    return next(error);
  }
});

app.use((error, req, res, next) => {
  console.error(error);
  if (error.statusCode === 415) {
    return res.status(415).json({ message: error.message });
  }
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ message: 'This file is too large to upload.' });
  }
  if (error instanceof multer.MulterError && error.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ message: 'Posts can contain up to 10 photos or videos.' });
  }
  const status = error.name === 'ValidationError' ? 400 : error.name === 'CastError' ? 400 : 500;
  const message = error.code === 11000
    ? 'That value is already in use.'
    : error.message || 'Server error.';
  return res.status(status).json({ message });
});

async function connectToDatabase() {
  const uri = new URL(process.env.MONGODB_URI);
  if (uri.protocol === 'mongodb+srv:' && !uri.searchParams.has('authSource')) {
    uri.searchParams.set('authSource', 'admin');
  }
  await mongoose.connect(uri.toString());
  mediaBucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'media' });
  await mongoose.connection.db.collection('media.files').createIndex(
    { 'metadata.expiresAt': 1 },
    { expireAfterSeconds: 0, name: 'media_expiration' }
  );
  await User.updateMany(
    { $or: [{ nameLower: { $exists: false } }, { nameLower: '' }, { isPrivate: { $exists: false } }] },
    [{
      $set: {
        nameLower: { $toLower: { $ifNull: ['$name', ''] } },
        isPrivate: { $ifNull: ['$isPrivate', false] }
      }
    }]
  );
}

connectToDatabase()
  .then(() => httpServer.listen(PORT, () => console.log(`API listening on :${PORT}`)))
  .catch(error => {
    console.error('MongoDB connection failed:', error.message);
    process.exit(1);
  });
