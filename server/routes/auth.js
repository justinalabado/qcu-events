const express = require('express');
const bcrypt  = require('bcrypt');
const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');
const db      = require('../db');
const notify  = require('../notify');
const router  = express.Router();

const storage = multer.diskStorage({
  destination: path.join(__dirname, '../../uploads'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2) + ext);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    cb(null, ['.jpg','.jpeg','.png','.gif','.webp']
      .includes(path.extname(file.originalname).toLowerCase()))
});

router.post('/register', upload.single('id_image'), async (req, res) => {
  const { student_id, full_name, email, password } = req.body;
  if (!student_id || !full_name || !email || !password)
    return res.json({ ok: false, message: 'All fields are required.' });
  const existing = await db.get('SELECT id FROM users WHERE email=? OR student_id=?', [email, student_id]);
  if (existing) return res.json({ ok: false, message: 'Email or Student ID already registered.' });
  const hash   = await bcrypt.hash(password, 10);
  const result = await db.run(
    'INSERT INTO users (student_id,full_name,email,password,id_image) VALUES (?,?,?,?,?)',
    [student_id, full_name, email, hash, req.file ? req.file.filename : null]
  );
  req.session.userId   = result.lastID;
  req.session.userRole = 'student';
  res.json({ ok: true });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.json({ ok: false, message: 'Email and password are required.' });
  const user = await db.get('SELECT * FROM users WHERE email=?', [email]);
  if (!user) return res.json({ ok: false, message: 'Invalid credentials.' });
  const match = await bcrypt.compare(password, user.password);
  if (!match)  return res.json({ ok: false, message: 'Invalid credentials.' });
  req.session.userId     = user.id;
  req.session.userRole   = user.role;
  req.session.isVerified = user.is_verified === 1;
  res.json({ ok: true, role: user.role, isVerified: user.is_verified === 1 });
});

router.post('/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

router.get('/me', async (req, res) => {
  if (!req.session.userId) return res.json({ loggedIn: false });
  const user = await db.get(
    'SELECT id,student_id,full_name,email,role,title,is_verified,id_image FROM users WHERE id=?',
    [req.session.userId]
  );
  if (!user) return res.json({ loggedIn: false });
  req.session.userRole = user.role;
  res.json({ loggedIn: true, user });
});

router.post('/update-profile', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ ok: false });
  const { full_name } = req.body;
  if (!full_name) return res.json({ ok: false, message: 'Name is required.' });
  await db.run('UPDATE users SET full_name=? WHERE id=?', [full_name, req.session.userId]);
  res.json({ ok: true });
});

router.post('/change-password', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ ok: false });
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password) return res.json({ ok: false, message: 'Both fields are required.' });
  if (new_password.length < 8) return res.json({ ok: false, message: 'New password must be at least 8 characters.' });
  const user  = await db.get('SELECT password FROM users WHERE id=?', [req.session.userId]);
  const match = await bcrypt.compare(current_password, user.password);
  if (!match) return res.json({ ok: false, message: 'Current password is incorrect.' });
  await db.run('UPDATE users SET password=? WHERE id=?', [await bcrypt.hash(new_password, 10), req.session.userId]);
  res.json({ ok: true });
});

router.get('/my-id-image', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ ok: false });
  const user = await db.get('SELECT id_image FROM users WHERE id=?', [req.session.userId]);
  if (!user || !user.id_image) return res.status(404).json({ ok: false });
  const fp = path.join(__dirname, '../../uploads', user.id_image);
  if (!fs.existsSync(fp)) return res.status(404).json({ ok: false });
  res.sendFile(fp);
});

router.post('/upload-id', upload.single('id_image'), async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ ok: false });
  if (!req.file) return res.json({ ok: false, message: 'No file uploaded.' });
  const existing = await db.get('SELECT id_image FROM users WHERE id=?', [req.session.userId]);
  if (existing && existing.id_image) {
    const old = path.join(__dirname, '../../uploads', existing.id_image);
    if (fs.existsSync(old)) fs.unlinkSync(old);
  }
  await db.run('UPDATE users SET id_image=?, is_verified=0 WHERE id=?', [req.file.filename, req.session.userId]);
  res.json({ ok: true });
});

router.post('/apply-organizer', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ ok: false });
  const user = await db.get('SELECT * FROM users WHERE id=?', [req.session.userId]);
  if (!user.is_verified) return res.json({ ok: false, message: 'Your account must be verified before applying.' });
  if (['organizer','admin'].includes(user.role))
    return res.json({ ok: false, message: 'You are already an organizer or admin.' });
  const existing = await db.get(
    "SELECT id FROM organizer_applications WHERE user_id=? AND status='pending'", [req.session.userId]);
  if (existing) return res.json({ ok: false, message: 'You already have a pending application.' });
  const { reason, experience } = req.body;
  if (!reason || reason.trim().length < 20)
    return res.json({ ok: false, message: 'Please provide a reason (at least 20 characters).' });
  await db.run('INSERT INTO organizer_applications (user_id,reason,experience) VALUES (?,?,?)',
    [req.session.userId, reason.trim(), (experience||'').trim()]);
  const admins = await db.all("SELECT id FROM users WHERE role='admin'");
  for (const a of admins)
    await notify(a.id, 'account', `${user.full_name} applied to become an organizer.`, '/pages/admin.html');
  res.json({ ok: true });
});

router.get('/organizer-application-status', async (req, res) => {
  if (!req.session.userId) return res.json({ ok: false });
  const app = await db.get(
    'SELECT status,reject_note,created_at FROM organizer_applications WHERE user_id=? ORDER BY created_at DESC LIMIT 1',
    [req.session.userId]);
  res.json({ ok: true, application: app || null });
});

module.exports = router;
