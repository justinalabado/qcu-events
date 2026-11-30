const express = require('express');
const db      = require('../db');
const router  = express.Router();

const auth = (req, res, next) => req.session.userId ? next() : res.status(401).json({ ok:false });
router.use(auth);

router.get('/', async (req, res) => {
  const rows = await db.all('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50', [req.session.userId]);
  res.json({ ok:true, notifications:rows, unread:rows.filter(r=>!r.is_read).length });
});
router.patch('/:id/read', async (req, res) => {
  await db.run('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?', [req.params.id, req.session.userId]);
  res.json({ ok:true });
});
router.patch('/read-all', async (req, res) => {
  await db.run('UPDATE notifications SET is_read=1 WHERE user_id=?', [req.session.userId]);
  res.json({ ok:true });
});

module.exports = router;
