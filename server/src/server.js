import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express from 'express';
import nodemailer from 'nodemailer';
import { OAuth2Client } from 'google-auth-library';
import jsonwebtoken from 'jsonwebtoken';
import mongoose from 'mongoose';
import morgan from 'morgan';
import multer from 'multer';
import { Comment, Community, Conversation, Message, Notification, Post, Report, User } from './models.js';

const app = express();
const PORT = process.env.PORT || 5000;
const secret = process.env.JWT_SECRET || 'development-only-change-me';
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
const allowedTypes = new Map([...imageTypes, ...videoTypes]);

fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: uploadsDir,
  filename: (req, file, callback) => {
    callback(null, `${crypto.randomUUID()}${allowedTypes.get(file.mimetype)}`);
  }
});
const createUpload = (types, maxSize) => multer({
  storage,
  limits: { fileSize: maxSize },
  fileFilter: (req, file, callback) => {
    if (!types.has(file.mimetype)) {
      const error = new Error('Choose a supported image or video file.');
      error.statusCode = 415;
      callback(error);
      return;
    }
    callback(null, true);
  }
});
const uploadMedia = createUpload(allowedTypes, 50 * 1024 * 1024).single('media');
const uploadAvatar = createUpload(imageTypes, 12 * 1024 * 1024).single('media');

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan('dev'));
app.use('/uploads', express.static(uploadsDir, { index: false, maxAge: '1d' }));

const createToken = user => jsonwebtoken.sign(
  { id: user._id, role: user.role },
  secret,
  { expiresIn: '7d' }
);

const cleanUser = user => ({
  _id: user._id,
  id: String(user._id),
  name: user.name,
  username: user.username,
  role: user.role,
  bio: user.bio,
  interests: user.interests || [],
  avatarUrl: user.avatarUrl || '',
  followersCount: user.followers?.length || 0,
  followingCount: user.following?.length || 0
});

const populatePost = async post => {
  await post.populate([
    { path: 'authorId', select: 'name username avatarUrl' },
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
  return typeof url === 'string' && /^\/uploads\/[a-f0-9-]+\.(jpg|png|webp|gif|mp4|webm|mov)$/i.test(url);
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
  uploadMedia(req, res, error => {
    if (error) return next(error);
    if (!req.file) return res.status(400).json({ message: 'Choose a photo or video to upload.' });
    if (imageTypes.has(req.file.mimetype) && req.file.size > 12 * 1024 * 1024) {
      fs.unlinkSync(req.file.path);
      return res.status(413).json({ message: 'Photos must be 12 MB or smaller.' });
    }
    const mediaType = imageTypes.has(req.file.mimetype) ? 'image' : 'video';
    return res.status(201).json({ url: `/uploads/${req.file.filename}`, mediaType });
  });
});

app.post('/api/users/me/avatar', authenticate, (req, res, next) => {
  uploadAvatar(req, res, async error => {
    if (error) return next(error);
    if (!req.file) return res.status(400).json({ message: 'Choose a profile photo to upload.' });
    try {
      req.user.avatarUrl = `/uploads/${req.file.filename}`;
      await req.user.save();
      return res.json({ user: cleanUser(req.user) });
    } catch (saveError) {
      fs.unlinkSync(req.file.path);
      return next(saveError);
    }
  });
});

app.put('/api/users/me', authenticate, async (req, res, next) => {
  try {
    const { name, bio, interests } = req.body;
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ message: 'Name is required.' });
    }
    if (name.trim().length > 80 || (typeof bio === 'string' && bio.length > 300)) {
      return res.status(400).json({ message: 'Name or bio is too long.' });
    }
    req.user.name = name.trim();
    req.user.bio = typeof bio === 'string' ? bio.trim() : '';
    req.user.interests = Array.isArray(interests)
      ? [...new Set(interests.map(item => String(item).trim()).filter(Boolean))].slice(0, 12)
      : [];
    await req.user.save();
    return res.json({ user: cleanUser(req.user) });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/posts', authenticate, async (req, res, next) => {
  try {
    const page = Math.max(0, Number.parseInt(req.query.page, 10) || 0);
    const memberships = await Community.find({ 'members.userId': req.user._id }).select('_id').lean();
    const visible = [
      { visibility: 'public' },
      { visibility: 'community', communityId: { $in: memberships.map(item => item._id) } }
    ];
    const query = { $or: visible };
    if (req.query.feed === 'following') {
      query.authorId = { $in: req.user.following };
    }
    if (req.query.authorId && mongoose.isValidObjectId(req.query.authorId)) {
      query.authorId = req.query.authorId;
    }
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const escaped = req.query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.text = { $regex: escaped, $options: 'i' };
    }
    const posts = await Post.find(query)
      .sort({ createdAt: -1 })
      .skip(page * 20)
      .limit(21)
      .populate('authorId', 'name username avatarUrl')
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
    const posts = await Post.find({ bookmarkedBy: req.user._id })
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
      .populate('authorId', 'name username avatarUrl')
      .populate('communityId', 'slug name');
    if (!post) return res.status(404).json({ message: 'Post not found.' });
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

app.post('/api/posts', authenticate, async (req, res, next) => {
  try {
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    const intent = typeof req.body.intent === 'string' ? req.body.intent : '';
    const mediaUrl = req.body.mediaUrl || '';
    const mediaType = req.body.mediaType || '';
    const communityId = req.body.communityId || null;
    if (!text && !mediaUrl) {
      return res.status(400).json({ message: 'Add a caption or choose a photo/video.' });
    }
    if (text.length > 2200) return res.status(400).json({ message: 'Captions are limited to 2,200 characters.' });
    if (intent && !['question', 'celebration', 'support', 'sharing'].includes(intent)) {
      return res.status(400).json({ message: 'Choose a valid post context.' });
    }
    if (mediaUrl && (!validMediaUrl(mediaUrl) || !['image', 'video'].includes(mediaType))) {
      return res.status(400).json({ message: 'Upload a supported photo or video before posting.' });
    }
    if (communityId && !await Community.exists({ _id: communityId, 'members.userId': req.user._id })) {
      return res.status(403).json({ message: 'Join this community before posting.' });
    }
    const post = await Post.create({
      authorId: req.user._id,
      text,
      intent,
      mediaUrl,
      mediaType,
      communityId,
      visibility: communityId ? 'community' : 'public'
    });
    await populatePost(post);
    return res.status(201).json({ post: { ...post.toObject(), commentCount: 0 } });
  } catch (error) {
    return next(error);
  }
});

app.put('/api/posts/:id', authenticate, async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ message: 'Post not found.' });
    if (String(post.authorId) !== String(req.user._id) && req.user.role !== 'moderator') {
      return res.status(403).json({ message: 'You cannot edit this post.' });
    }
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    if (!text && !post.mediaUrl) return res.status(400).json({ message: 'Add a caption or media.' });
    if (text.length > 2200) return res.status(400).json({ message: 'Captions are limited to 2,200 characters.' });
    post.text = text;
    await post.save();
    await populatePost(post);
    return res.json({ post });
  } catch (error) {
    return next(error);
  }
});

app.delete('/api/posts/:id', authenticate, async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ message: 'Post not found.' });
    if (String(post.authorId) !== String(req.user._id) && req.user.role !== 'moderator') {
      return res.status(403).json({ message: 'You cannot delete this post.' });
    }
    await Promise.all([
      Comment.deleteMany({ postId: post._id }),
      Report.deleteMany({ targetType: 'post', targetId: post._id })
    ]);
    if (post.mediaUrl && validMediaUrl(post.mediaUrl)) {
      const filePath = path.join(uploadsDir, path.basename(post.mediaUrl));
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    await post.deleteOne();
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

app.get('/api/posts/:id/comments', authenticate, async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id).select('_id visibility communityId authorId');
    if (!post) return res.status(404).json({ message: 'Post not found.' });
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
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const users = await User.find(term ? {
      $or: [
        { name: { $regex: escaped, $options: 'i' } },
        { username: { $regex: escaped, $options: 'i' } }
      ],
      _id: { $ne: req.user._id }
    } : { _id: { $ne: req.user._id } }).limit(24);
    return res.json({
      users: users.map(user => ({
        ...cleanUser(user),
        isFollowing: req.user.following.some(id => String(id) === String(user._id))
      }))
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/users/:username', authenticate, async (req, res, next) => {
  try {
    const user = await User.findOne({ username: req.params.username.toLowerCase() });
    if (!user) return res.status(404).json({ message: 'User not found.' });
    const posts = await Post.find({
      authorId: user._id,
      $or: [
        { visibility: 'public' },
        { visibility: 'community', communityId: { $in: (await Community.find({ 'members.userId': req.user._id }).distinct('_id')) } }
      ]
    }).sort({ createdAt: -1 }).populate('authorId', 'name username avatarUrl').populate('communityId', 'slug name');
    return res.json({
      user: {
        ...cleanUser(user),
        isFollowing: req.user.following.some(id => String(id) === String(user._id)),
        isSelf: String(req.user._id) === String(user._id)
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
    const ids = req.params.relationship === 'followers' ? user.followers : user.following;
    const users = await User.find({ _id: { $in: ids } });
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
    const alreadyFollowing = req.user.following.some(id => String(id) === String(user._id));
    req.user.following = alreadyFollowing
      ? req.user.following.filter(id => String(id) !== String(user._id))
      : [...req.user.following, user._id];
    user.followers = alreadyFollowing
      ? user.followers.filter(id => String(id) !== String(req.user._id))
      : [...user.followers, req.user._id];
    await Promise.all([req.user.save(), user.save()]);
    if (!alreadyFollowing) await notify(user._id, req.user._id, 'follow', user._id);
    return res.json({
      following: !alreadyFollowing,
      followersCount: user.followers.length,
      followingCount: req.user.following.length
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/conversations', authenticate, async (req, res, next) => {
  try {
    const conversations = await Conversation.find({ participants: req.user._id })
      .sort({ lastMessageAt: -1 })
      .populate('participants', 'name username avatarUrl')
      .lean();
    const results = await Promise.all(conversations.map(async conversation => ({
      ...conversation,
      unreadCount: await Message.countDocuments({
        conversationId: conversation._id,
        senderId: { $ne: req.user._id },
        readBy: { $ne: req.user._id }
      })
    })));
    return res.json({ conversations: results });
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
        }
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).populate('participants', 'name username avatarUrl');
    return res.status(200).json({ conversation });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/conversations/:id/messages', authenticate, async (req, res, next) => {
  try {
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      participants: req.user._id
    }).populate('participants', 'name username avatarUrl');
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    await Message.updateMany({
      conversationId: conversation._id,
      senderId: { $ne: req.user._id },
      readBy: { $ne: req.user._id }
    }, { $addToSet: { readBy: req.user._id } });
    const messages = await Message.find({ conversationId: conversation._id })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('senderId', 'name username avatarUrl')
      .lean();
    return res.json({ conversation, messages: messages.reverse() });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/conversations/:id/messages', authenticate, async (req, res, next) => {
  try {
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    if (!text) return res.status(400).json({ message: 'Write a message before sending.' });
    if (text.length > 2000) return res.status(400).json({ message: 'Messages are limited to 2,000 characters.' });
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      participants: req.user._id
    });
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    const otherId = conversation.participants.find(id => String(id) !== String(req.user._id));
    const otherUser = await User.findById(otherId).select('blocked');
    if (!otherUser || req.user.blocked.some(id => String(id) === String(otherId)) ||
      otherUser.blocked.some(id => String(id) === String(req.user._id))) {
      return res.status(403).json({ message: 'Messages are unavailable for this member.' });
    }
    const message = await Message.create({
      conversationId: conversation._id,
      senderId: req.user._id,
      text,
      readBy: [req.user._id]
    });
    conversation.lastMessageText = text;
    conversation.lastMessageAt = message.createdAt;
    await conversation.save();
    await message.populate('senderId', 'name username avatarUrl');
    return res.status(201).json({ message });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/communities', authenticate, async (req, res, next) => {
  try {
    const communities = await Community.find().sort({ createdAt: -1 }).lean();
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
    const posts = isMember
      ? await Post.find({ communityId: community._id }).sort({ createdAt: -1 })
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
}

connectToDatabase()
  .then(() => app.listen(PORT, () => console.log(`API listening on :${PORT}`)))
  .catch(error => {
    console.error('MongoDB connection failed:', error.message);
    process.exit(1);
  });
