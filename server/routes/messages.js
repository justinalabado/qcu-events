const express = require('express');
const db      = require('../db');
const notify  = require('../notify');
const router  = express.Router();

const auth  = (req,res,next) => req.session.userId ? next() : res.status(401).json({ ok:false });
const admin = (req,res,next) => req.session.userRole==='admin' ? next() : res.status(403).json({ ok:false });

router.post('/', auth, async (req, res) => {
  const { subject, body, type } = req.body;
  if (!subject||!body) return res.json({ ok:false, message:'Subject and message required.' });
  const valid = ['general','report','payment','event','technical'];
  await db.run('INSERT INTO messages (from_user,subject,body,type) VALUES (?,?,?,?)',
    [req.session.userId, subject.trim(), body.trim(), valid.includes(type)?type:'general']);
  const user   = await db.get('SELECT full_name FROM users WHERE id=?', [req.session.userId]);
  const admins = await db.all("SELECT id FROM users WHERE role='admin'");
  for (const a of admins)
    await notify(a.id,'message',`New message from ${user.full_name}: "${subject.trim()}"`,'/pages/admin.html');
  res.json({ ok:true });
});

router.get('/mine', auth, async (req, res) => {
  res.json(await db.all(
    `SELECT m.*,u.full_name AS sender_name,
       (SELECT COUNT(*) FROM message_replies r WHERE r.message_id=m.id) AS reply_count
     FROM messages m JOIN users u ON m.from_user=u.id WHERE m.from_user=? ORDER BY m.created_at DESC`,
    [req.session.userId]));
});

router.get('/:id/replies', auth, async (req, res) => {
  const msg = await db.get('SELECT * FROM messages WHERE id=?', [req.params.id]);
  if (!msg) return res.status(404).json({ ok:false });
  if (req.session.userRole!=='admin' && msg.from_user!==req.session.userId) return res.status(403).json({ ok:false });
  const replies = await db.all(
    'SELECT r.*,u.full_name,u.role FROM message_replies r JOIN users u ON r.from_user=u.id WHERE r.message_id=? ORDER BY r.created_at ASC',
    [req.params.id]);
  res.json({ ok:true, message:msg, replies });
});

router.post('/:id/reply', auth, async (req, res) => {
  const { body } = req.body;
  if (!body) return res.json({ ok:false, message:'Reply cannot be empty.' });
  const msg = await db.get('SELECT * FROM messages WHERE id=?', [req.params.id]);
  if (!msg) return res.status(404).json({ ok:false });
  const isAdmin = req.session.userRole==='admin', isOwner = msg.from_user===req.session.userId;
  if (!isAdmin&&!isOwner) return res.status(403).json({ ok:false });
  await db.run('INSERT INTO message_replies (message_id,from_user,body) VALUES (?,?,?)', [req.params.id, req.session.userId, body.trim()]);
  const replier = await db.get('SELECT full_name FROM users WHERE id=?', [req.session.userId]);
  if (isAdmin) {
    await notify(msg.from_user,'message',`Admin replied to your message: "${msg.subject}"`,'/pages/contact.html');
  } else {
    const admins = await db.all("SELECT id FROM users WHERE role='admin'");
    for (const a of admins)
      await notify(a.id,'message',`${replier.full_name} replied to their message: "${msg.subject}"`,'/pages/admin.html');
  }
  res.json({ ok:true });
});

router.patch('/:id/status', admin, async (req, res) => {
  const { status } = req.body;
  if (!['open','resolved'].includes(status)) return res.json({ ok:false });
  await db.run('UPDATE messages SET status=? WHERE id=?', [status, req.params.id]);
  const msg = await db.get('SELECT * FROM messages WHERE id=?', [req.params.id]);
  if (status==='resolved')
    await notify(msg.from_user,'message',`Your message "${msg.subject}" has been resolved.`,'/pages/contact.html');
  res.json({ ok:true });
});

router.get('/', admin, async (req, res) => {
  res.json(await db.all(
    `SELECT m.*,u.full_name AS sender_name,u.student_id,u.title,
       (SELECT COUNT(*) FROM message_replies r WHERE r.message_id=m.id) AS reply_count
     FROM messages m JOIN users u ON m.from_user=u.id ORDER BY m.status ASC,m.created_at DESC`));
});

module.exports = router;
