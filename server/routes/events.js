const express = require('express');
const QRCode  = require('qrcode');
const crypto  = require('crypto');
const multer  = require('multer');
const path    = require('path');
const db      = require('../db');
const notify  = require('../notify');
const config  = require('../config');
const router  = express.Router();

const auth  = (req, res, next) => req.session.userId ? next() : res.status(401).json({ ok:false, message:'Login required.' });
const admin = (req, res, next) => req.session.userRole==='admin' ? next() : res.status(403).json({ ok:false, message:'Admins only.' });

async function canManage(userId, role, eventId) {
  if (role === 'admin') return true;
  const ev = await db.get('SELECT submitted_by FROM events WHERE id=?', [eventId]);
  if (!ev) return false;
  if (ev.submitted_by === userId) return true;
  const org = await db.get('SELECT id FROM event_organizers WHERE event_id=? AND user_id=?', [eventId, userId]);
  return !!org;
}

const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(__dirname, '../../uploads'),
    filename: (req, file, cb) => cb(null, 'receipt-'+Date.now()+'-'+Math.random().toString(36).slice(2)+path.extname(file.originalname))
  }),
  limits: { fileSize: 5*1024*1024 },
  fileFilter: (req, file, cb) => cb(null, ['.jpg','.jpeg','.png','.gif','.webp'].includes(path.extname(file.originalname).toLowerCase()))
});

// Must be before /:id
router.get('/user/all', auth, async (req, res) => {
  res.json(await db.all(
    `SELECT r.*,e.title,e.event_date,e.start_time,e.end_time,e.venue,e.category,e.is_ticketed,e.ticket_price,e.status AS event_status
     FROM registrations r JOIN events e ON r.event_id=e.id WHERE r.user_id=? ORDER BY e.event_date DESC`,
    [req.session.userId]));
});

router.get('/managed', auth, async (req, res) => {
  const uid = req.session.userId, role = req.session.userRole;
  if (role === 'admin') return res.json(await db.all('SELECT * FROM events ORDER BY created_at DESC'));
  res.json(await db.all(
    `SELECT e.* FROM events e WHERE e.submitted_by=?
     UNION SELECT e.* FROM events e JOIN event_organizers eo ON eo.event_id=e.id WHERE eo.user_id=?
     ORDER BY created_at DESC`, [uid, uid]));
});

router.get('/', async (req, res) => {
  const { category } = req.query;
  const isAdmin = req.session.userRole === 'admin';
  let sql = 'SELECT e.*,u.full_name AS organizer FROM events e LEFT JOIN users u ON e.submitted_by=u.id WHERE 1=1';
  const params = [];
  if (!isAdmin) { sql += " AND e.status='approved'"; }
  if (category) { sql += ' AND e.category=?'; params.push(category); }
  sql += ' ORDER BY e.event_date ASC';
  res.json(await db.all(sql, params));
});

router.get('/:id', async (req, res) => {
  const ev = await db.get(
    'SELECT e.*,u.full_name AS organizer_name,u.title AS organizer_title FROM events e LEFT JOIN users u ON e.submitted_by=u.id WHERE e.id=?',
    [req.params.id]);
  if (!ev) return res.status(404).json({ ok:false, message:'Event not found.' });
  const coOrgs = await db.all(
    'SELECT u.id,u.full_name,u.student_id,u.title,u.role FROM event_organizers eo JOIN users u ON eo.user_id=u.id WHERE eo.event_id=?',
    [req.params.id]);
  res.json({ ...ev, co_organizers: coOrgs });
});

router.post('/', auth, async (req, res) => {
  const { title, description, category, venue, event_date, start_time, end_time, is_ticketed, ticket_price, capacity } = req.body;
  if (!title||!venue||!event_date||!start_time) return res.json({ ok:false, message:'Title, venue, date and start time are required.' });
  const user = await db.get('SELECT role,is_verified FROM users WHERE id=?', [req.session.userId]);
  if (!user.is_verified) return res.json({ ok:false, message:'Your account must be verified to submit events.' });
  if (!['organizer','admin'].includes(user.role)) return res.json({ ok:false, message:'Only organizers and admins can submit events.' });
  const result = await db.run(
    `INSERT INTO events (title,description,category,venue,event_date,start_time,end_time,is_ticketed,ticket_price,capacity,submitted_by,status)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending')`,
    [title, description, category||'Academic', venue, event_date, start_time, end_time||null,
     is_ticketed?1:0, ticket_price||0, capacity||100, req.session.userId]);
  res.json({ ok:true, eventId:result.lastID });
});

router.patch('/:id', auth, async (req, res) => {
  if (!await canManage(req.session.userId, req.session.userRole, req.params.id))
    return res.status(403).json({ ok:false, message:'Permission denied.' });
  const { title, description, category, venue, event_date, start_time, end_time, is_ticketed, ticket_price, capacity } = req.body;
  await db.run(
    `UPDATE events SET title=?,description=?,category=?,venue=?,event_date=?,start_time=?,end_time=?,is_ticketed=?,ticket_price=?,capacity=? WHERE id=?`,
    [title, description, category||'Academic', venue, event_date, start_time, end_time||null,
     is_ticketed?1:0, ticket_price||0, capacity||100, req.params.id]);
  res.json({ ok:true });
});

// Co-organizers
router.get('/:id/organizers', auth, async (req, res) => {
  if (!await canManage(req.session.userId, req.session.userRole, req.params.id)) return res.status(403).json({ ok:false });
  res.json(await db.all(
    'SELECT u.id,u.full_name,u.student_id,u.title,u.role,eo.added_at FROM event_organizers eo JOIN users u ON eo.user_id=u.id WHERE eo.event_id=?',
    [req.params.id]));
});

router.post('/:id/organizers', auth, async (req, res) => {
  if (!await canManage(req.session.userId, req.session.userRole, req.params.id)) return res.status(403).json({ ok:false });
  const { studentId } = req.body;
  if (!studentId) return res.json({ ok:false, message:'Student ID is required.' });
  const user = await db.get('SELECT * FROM users WHERE student_id=?', [studentId.trim()]);
  if (!user) return res.json({ ok:false, message:'No user found with that Student ID.' });
  if (!user.is_verified) return res.json({ ok:false, message:'User must be verified first.' });
  const ev = await db.get('SELECT title,submitted_by FROM events WHERE id=?', [req.params.id]);
  if (ev.submitted_by === user.id) return res.json({ ok:false, message:'This user is already the event creator.' });
  try {
    await db.run('INSERT INTO event_organizers (event_id,user_id,added_by) VALUES (?,?,?)', [req.params.id, user.id, req.session.userId]);
    await notify(user.id, 'event', `You were added as co-organizer for "${ev.title}".`, '/pages/event-detail.html?id='+req.params.id);
    res.json({ ok:true, user:{ id:user.id, full_name:user.full_name, student_id:user.student_id, title:user.title } });
  } catch(e) { res.json({ ok:false, message:'This user is already a co-organizer.' }); }
});

router.delete('/:id/organizers/:userId', auth, async (req, res) => {
  if (!await canManage(req.session.userId, req.session.userRole, req.params.id)) return res.status(403).json({ ok:false });
  await db.run('DELETE FROM event_organizers WHERE event_id=? AND user_id=?', [req.params.id, req.params.userId]);
  res.json({ ok:true });
});

router.post('/:id/register', auth, async (req, res) => {
  const eventId = parseInt(req.params.id), userId = req.session.userId;
  const ev = await db.get("SELECT * FROM events WHERE id=? AND status='approved'", [eventId]);
  if (!ev) return res.json({ ok:false, message:'Event not found or not approved.' });
  if (await db.get('SELECT id FROM registrations WHERE event_id=? AND user_id=?', [eventId, userId]))
    return res.json({ ok:false, message:'Already registered.' });
  const { cnt } = await db.get('SELECT COUNT(*) AS cnt FROM registrations WHERE event_id=?', [eventId]);
  if (cnt >= ev.capacity) return res.json({ ok:false, message:'Event is full.' });
  const code = crypto.randomBytes(8).toString('hex').toUpperCase();
  const result = await db.run(
    'INSERT INTO registrations (event_id,user_id,ticket_code,payment_status) VALUES (?,?,?,?)',
    [eventId, userId, code, ev.is_ticketed?'unpaid':'free']);
  res.json({ ok:true, ticketCode:code, registrationId:result.lastID, isTicketed:ev.is_ticketed===1 });
});

router.delete('/:id/register', auth, async (req, res) => {
  const eventId = parseInt(req.params.id), userId = req.session.userId;
  const ev = await db.get('SELECT * FROM events WHERE id=?', [eventId]);
  if (!ev) return res.json({ ok:false, message:'Event not found.' });
  if (new Date(ev.event_date) < new Date()) return res.json({ ok:false, message:'Cannot unregister from a past event.' });
  const reg = await db.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', [eventId, userId]);
  if (!reg) return res.json({ ok:false, message:'Not registered.' });
  if (reg.payment_status==='paid') return res.json({ ok:false, message:'Cannot unregister after payment. No refunds.' });
  await db.run('DELETE FROM payments WHERE registration_id=?', [reg.id]);
  await db.run('DELETE FROM registrations WHERE id=?', [reg.id]);
  res.json({ ok:true });
});

// GCash payment — needs admin review
router.post('/:id/pay', auth, upload.single('screenshot'), async (req, res) => {
  const { reference_no } = req.body, userId = req.session.userId;
  if (!reference_no || reference_no.trim().length < 6)
    return res.json({ ok:false, message:'Please enter a valid GCash reference number (at least 6 digits).' });
  const reg = await db.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', [req.params.id, userId]);
  if (!reg) return res.json({ ok:false, message:'Registration not found.' });
  if (reg.payment_status==='paid') return res.json({ ok:false, message:'Already paid.' });
  if (reg.payment_status==='free') return res.json({ ok:false, message:'Free event.' });
  if (await db.get("SELECT id FROM payments WHERE registration_id=? AND status='pending'", [reg.id]))
    return res.json({ ok:false, message:'A payment is already under review.' });
  const ev = await db.get('SELECT ticket_price,title FROM events WHERE id=?', [req.params.id]);
  await db.run(`INSERT INTO payments (registration_id,amount,method,reference_no,screenshot,status) VALUES (?,?,?,?,?,'pending')`,
    [reg.id, ev.ticket_price, 'gcash', reference_no.trim(), req.file?req.file.filename:null]);
  await db.run("UPDATE registrations SET payment_status='pending_review' WHERE id=?", [reg.id]);
  const user = await db.get('SELECT full_name FROM users WHERE id=?', [userId]);
  const admins = await db.all("SELECT id FROM users WHERE role='admin'");
  for (const a of admins)
    await notify(a.id,'payment',`GCash payment from ${user.full_name} for "${ev.title}". Ref: ${reference_no.trim()}`,'/pages/admin.html');
  res.json({ ok:true, status:'pending_review', message:'Payment submitted for review. Ticket issued once admin confirms.' });
});

router.get('/:id/ticket', auth, async (req, res) => {
  const reg = await db.get(
    `SELECT r.*,e.title,e.event_date,e.start_time,e.venue,u.full_name,u.student_id
     FROM registrations r JOIN events e ON r.event_id=e.id JOIN users u ON r.user_id=u.id
     WHERE r.event_id=? AND r.user_id=?`, [req.params.id, req.session.userId]);
  if (!reg) return res.status(404).json({ ok:false });
  if (reg.payment_status!=='paid' && reg.payment_status!=='free')
    return res.status(403).json({ ok:false, message:'Payment not yet confirmed.' });
  const qrImage = await QRCode.toDataURL(JSON.stringify({ code:reg.ticket_code, event:reg.title, student:reg.student_id }), { width:200, margin:1 });
  res.json({ ok:true, ticket:{ ...reg, qrImage } });
});

router.patch('/:id/attend', auth, async (req, res) => {
  if (!await canManage(req.session.userId, req.session.userRole, req.params.id))
    return res.status(403).json({ ok:false });
  const { ticketCode } = req.body;
  const reg = await db.get('SELECT * FROM registrations WHERE ticket_code=? AND event_id=?', [ticketCode, req.params.id]);
  if (!reg) return res.json({ ok:false, message:'Ticket not found.' });
  if (reg.attended) return res.json({ ok:false, message:'Already checked in.' });
  if (reg.payment_status!=='paid' && reg.payment_status!=='free')
    return res.json({ ok:false, message:'Payment not confirmed.' });
  await db.run('UPDATE registrations SET attended=1 WHERE id=?', [reg.id]);
  const user = await db.get('SELECT full_name,student_id FROM users WHERE id=?', [reg.user_id]);
  res.json({ ok:true, user });
});

router.get('/:id/gcash-qr', auth, async (req, res) => {
  const { amount, code } = req.query;
  const { GCASH_NUMBER, GCASH_NAME } = config;
  const content = `GCash Payment\nTo: ${GCASH_NAME}\nNumber: ${GCASH_NUMBER}\nAmount: ₱${amount}\nRef: QCU-${code}`;
  const qrImage = await QRCode.toDataURL(content, { width:200, margin:2 });
  res.json({ ok:true, qrImage, gcashNumber:GCASH_NUMBER, gcashName:GCASH_NAME });
});

module.exports = router;
