const db = require('./db');
async function notify(userId, type, message, link = null) {
  try {
    await db.run('INSERT INTO notifications (user_id, type, message, link) VALUES (?,?,?,?)',
      [userId, type, message, link]);
  } catch (e) { console.error('Notify error:', e.message); }
}
module.exports = notify;
