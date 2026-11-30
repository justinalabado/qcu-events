const express = require('express');
const path    = require('path');
const fs      = require('fs');
const db      = require('../db');
const notify  = require('../notify');
const router  = express.Router();

const admin = (req, res, next) =>
  req.session.userRole==='admin' ? next() : res.status(403).json({ ok:false, message:'Admins only.' });
router.use(admin);

// ── USERS ──────────────────────────────────────────────────────────────────
router.get('/users', async (req, res) => {
  res.json(await db.all(
    'SELECT id,student_id,full_name,email,role,title,is_verified,id_image,created_at FROM users ORDER BY created_at DESC'));
});

router.get('/users/:id/id-image', async (req, res) => {
  const user = await db.get('SELECT id_image FROM users WHERE id=?', [req.params.id]);
  if (!user||!user.id_image) return res.status(404).json({ ok:false });
  const fp = path.join(__dirname,'../../uploads', user.id_image);
  if (!fs.existsSync(fp)) return res.status(404).json({ ok:false });
  res.sendFile(fp);
});

// Approve or reject verification — reject includes optional reason
router.patch('/users/:id/verify', async (req, res) => {
  const { action, reject_note } = req.body;
  const verified = action==='approve' ? 1 : 0;
  await db.run('UPDATE users SET is_verified=? WHERE id=?', [verified, req.params.id]);
  const msg = verified
    ? 'Your account has been verified! You can now register for events.'
    : `Your account verification was rejected. ${reject_note ? 'Reason: '+reject_note : 'Please contact admin for details.'}`;
  await notify(req.params.id, 'account', msg, '/pages/profile.html');
  res.json({ ok:true });
});

router.patch('/users/:id/role', async (req, res) => {
  const { role } = req.body;
  if (!['student','organizer','admin'].includes(role)) return res.json({ ok:false, message:'Invalid role.' });
  await db.run('UPDATE users SET role=? WHERE id=?', [role, req.params.id]);
  res.json({ ok:true });
});

router.patch('/users/:id/title', async (req, res) => {
  const { title } = req.body;
  if (!['student','professor','staff'].includes(title)) return res.json({ ok:false, message:'Invalid title.' });
  await db.run('UPDATE users SET title=? WHERE id=?', [title, req.params.id]);
  res.json({ ok:true });
});

// ── EVENTS ─────────────────────────────────────────────────────────────────
router.get('/events/pending', async (req, res) => {
  res.json(await db.all(
    `SELECT e.*,u.full_name AS organizer FROM events e LEFT JOIN users u ON e.submitted_by=u.id
     WHERE e.status='pending' ORDER BY e.created_at DESC`));
});

router.patch('/events/:id/status', async (req, res) => {
  const { action } = req.body;
  if (!['approve','reject'].includes(action)) return res.json({ ok:false, message:'Invalid action.' });
  const status = action==='approve' ? 'approved' : 'rejected';
  await db.run('UPDATE events SET status=? WHERE id=?', [status, req.params.id]);
  const ev = await db.get('SELECT title,submitted_by FROM events WHERE id=?', [req.params.id]);
  if (ev && ev.submitted_by) {
    const msg = status==='approved'
      ? `Your event "${ev.title}" was approved and is now live.`
      : `Your event "${ev.title}" was not approved. Contact admin for details.`;
    await notify(ev.submitted_by, 'event', msg, '/pages/event-detail.html?id='+req.params.id);
  }
  res.json({ ok:true, status });
});

router.get('/events/:id/registrations', async (req, res) => {
  res.json(await db.all(
    `SELECT r.*,u.full_name,u.student_id,u.email FROM registrations r JOIN users u ON r.user_id=u.id
     WHERE r.event_id=? ORDER BY r.registered_at DESC`, [req.params.id]));
});

router.get('/events/:id/attendance', async (req, res) => {
  const { cnt:total }    = await db.get('SELECT COUNT(*) AS cnt FROM registrations WHERE event_id=?', [req.params.id]);
  const { cnt:attended } = await db.get('SELECT COUNT(*) AS cnt FROM registrations WHERE event_id=? AND attended=1', [req.params.id]);
  const list = await db.all(
    `SELECT r.ticket_code,r.attended,r.registered_at,u.full_name,u.student_id FROM registrations r
     JOIN users u ON r.user_id=u.id WHERE r.event_id=? ORDER BY r.attended DESC,u.full_name ASC`, [req.params.id]);
  res.json({ total, attended, absent:total-attended, list });
});

// ── FINANCE ────────────────────────────────────────────────────────────────
router.get('/finance', async (req, res) => {
  res.json(await db.all(
    `SELECT e.id,e.title,e.event_date,COUNT(r.id) AS registrations,
       SUM(CASE WHEN r.payment_status='paid' THEN 1 ELSE 0 END) AS paid_count,
       SUM(r.amount_paid) AS total_collected,e.ticket_price
     FROM events e LEFT JOIN registrations r ON r.event_id=e.id
     WHERE e.is_ticketed=1 GROUP BY e.id ORDER BY e.event_date DESC`));
});

router.get('/finance/:eventId', async (req, res) => {
  res.json(await db.all(
    `SELECT p.*,u.full_name,u.student_id,r.ticket_code FROM payments p
     JOIN registrations r ON p.registration_id=r.id JOIN users u ON r.user_id=u.id
     WHERE r.event_id=? ORDER BY p.paid_at DESC`, [req.params.eventId]));
});

// ── PAYMENT REVIEWS (GCash only) ───────────────────────────────────────────
router.get('/payments/pending', async (req, res) => {
  res.json(await db.all(
    `SELECT p.*,r.ticket_code,r.event_id,r.user_id,e.title AS event_title,e.event_date,u.full_name,u.student_id,u.email
     FROM payments p JOIN registrations r ON p.registration_id=r.id
     JOIN events e ON r.event_id=e.id JOIN users u ON r.user_id=u.id
     WHERE p.status='pending' ORDER BY p.paid_at ASC`));
});

router.get('/payments/screenshot/:filename', async (req, res) => {
  const fp = path.join(__dirname,'../../uploads', req.params.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ ok:false });
  res.sendFile(fp);
});

router.patch('/payments/:id/review', async (req, res) => {
  const { action, reject_reason } = req.body;
  if (!['approve','reject'].includes(action)) return res.json({ ok:false, message:'Invalid action.' });
  const payment = await db.get(
    `SELECT p.*,r.user_id,r.id AS reg_id,e.ticket_price,e.title,r.event_id
     FROM payments p JOIN registrations r ON p.registration_id=r.id JOIN events e ON r.event_id=e.id
     WHERE p.id=?`, [req.params.id]);
  if (!payment) return res.json({ ok:false, message:'Payment not found.' });
  if (action==='approve') {
    await db.run(`UPDATE payments SET status='approved',reviewed_by=?,reviewed_at=datetime('now') WHERE id=?`,
      [req.session.userId, req.params.id]);
    await db.run("UPDATE registrations SET payment_status='paid',amount_paid=? WHERE id=?",
      [payment.ticket_price, payment.reg_id]);
    await notify(payment.user_id,'payment',`Your GCash payment for "${payment.title}" was confirmed. Your ticket is active.`,
      '/pages/event-detail.html?id='+payment.event_id);
  } else {
    await db.run(`UPDATE payments SET status='rejected',reviewed_by=?,reviewed_at=datetime('now'),reject_reason=? WHERE id=?`,
      [req.session.userId, reject_reason||'Could not be verified.', req.params.id]);
    await db.run("UPDATE registrations SET payment_status='unpaid' WHERE id=?", [payment.reg_id]);
    await notify(payment.user_id,'payment',
      `Your GCash payment for "${payment.title}" was not verified. ${reject_reason||'Please try again or pay in person.'}`,
      '/pages/event-detail.html?id='+payment.event_id);
  }
  res.json({ ok:true, action });
});

// ── CASHIER — IN-PERSON (immediate, no review) ─────────────────────────────
router.get('/payments/lookup', async (req, res) => {
  const code = (req.query.ticketCode||'').trim().toUpperCase();
  if (!code) return res.json({ ok:false, message:'Ticket code required.' });
  const reg = await db.get(
    `SELECT r.*,e.ticket_price,e.title,e.event_date,u.full_name,u.student_id
     FROM registrations r JOIN events e ON r.event_id=e.id JOIN users u ON r.user_id=u.id
     WHERE r.ticket_code=?`, [code]);
  if (!reg) return res.json({ ok:false, message:'Ticket code not found.' });
  res.json({ ok:true, reg });
});

// Immediately marks as paid — cashier physically received the cash
router.post('/payments/inperson', async (req, res) => {
  const code = (req.body.ticketCode||'').trim().toUpperCase();
  if (!code) return res.json({ ok:false, message:'Ticket code required.' });
  const reg = await db.get(
    `SELECT r.*,e.ticket_price,e.title,u.full_name,u.student_id
     FROM registrations r JOIN events e ON r.event_id=e.id JOIN users u ON r.user_id=u.id
     WHERE r.ticket_code=?`, [code]);
  if (!reg) return res.json({ ok:false, message:'Ticket code not found.' });
  if (reg.payment_status==='paid') return res.json({ ok:false, message:'Already paid.', reg });
  if (reg.payment_status==='free') return res.json({ ok:false, message:'Free event — no payment needed.', reg });
  await db.run("UPDATE registrations SET payment_status='paid',amount_paid=? WHERE id=?", [reg.ticket_price, reg.id]);
  await db.run("INSERT INTO payments (registration_id,amount,method,reference_no,status) VALUES (?,?,?,?,?)",
    [reg.id, reg.ticket_price, 'cash', 'IN-PERSON-'+Date.now(), 'approved']);
  await notify(reg.user_id,'payment',`In-person payment confirmed for "${reg.title}". Your ticket is now active.`,
    '/pages/event-detail.html?id='+reg.event_id);
  res.json({ ok:true, reg });
});

// ── ORGANIZER APPLICATIONS ─────────────────────────────────────────────────
router.get('/organizer-applications', async (req, res) => {
  res.json(await db.all(
    `SELECT a.*,u.full_name,u.student_id,u.email,u.title,u.role FROM organizer_applications a
     JOIN users u ON a.user_id=u.id
     ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.created_at DESC`));
});

router.patch('/organizer-applications/:id/review', async (req, res) => {
  const { action, reject_note } = req.body;
  if (!['approve','reject'].includes(action)) return res.json({ ok:false, message:'Invalid action.' });
  const app = await db.get('SELECT * FROM organizer_applications WHERE id=?', [req.params.id]);
  if (!app) return res.json({ ok:false, message:'Application not found.' });
  if (app.status!=='pending') return res.json({ ok:false, message:'Already reviewed.' });
  await db.run(
    `UPDATE organizer_applications SET status=?,reviewed_by=?,reviewed_at=datetime('now'),reject_note=? WHERE id=?`,
    [action==='approve'?'approved':'rejected', req.session.userId, reject_note||null, req.params.id]);
  if (action==='approve') {
    await db.run("UPDATE users SET role='organizer' WHERE id=?", [app.user_id]);
    await notify(app.user_id,'account','Your organizer application was approved! You can now post and manage events.','/pages/submit-event.html');
  } else {
    await notify(app.user_id,'account',
      `Your organizer application was not approved. ${reject_note?'Reason: '+reject_note:'Contact admin for details.'}`,'/pages/profile.html');
  }
  res.json({ ok:true });
});

module.exports = router;
