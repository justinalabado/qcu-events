const bcrypt  = require('bcrypt');
const sqlite3 = require('sqlite3').verbose();
const path    = require('path');
const fs      = require('fs');

const dbDir = path.join(__dirname, 'db');
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir);

require('./server/db');

setTimeout(async () => {
  const raw = new sqlite3.Database(path.join(__dirname, 'db/qcu_events.db'));
  const get = (sql, p) => new Promise((res,rej) => raw.get(sql, p, (e,r) => e?rej(e):res(r)));
  const run = (sql, p) => new Promise((res,rej) => raw.run(sql, p, function(e){ e?rej(e):res(this); }));

  const ADMIN_EMAIL = 'admin@qcu.edu.ph', ADMIN_PW = 'admin1234';
  if (await get('SELECT id FROM users WHERE email=?', [ADMIN_EMAIL])) {
    console.log('Admin already exists.'); process.exit(0);
  }
  const hash = await bcrypt.hash(ADMIN_PW, 10);
  await run('INSERT INTO users (student_id,full_name,email,password,role,is_verified) VALUES (?,?,?,?,?,?)',
    ['ADMIN-001','QCU Admin', ADMIN_EMAIL, hash, 'admin', 1]);
  console.log('\n✓ Admin created!\n  Email:    '+ADMIN_EMAIL+'\n  Password: '+ADMIN_PW+'\n');
  raw.close(); process.exit(0);
}, 800);
