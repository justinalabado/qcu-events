const express     = require('express');
const session     = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const path        = require('path');
const db          = require('./db');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  store:             new SQLiteStore({ db: 'sessions.db', dir: path.join(__dirname, '../db') }),
  secret:            'qcu-events-secret-2025',
  resave:            false,
  saveUninitialized: false,
  cookie:            { maxAge: 1000 * 60 * 60 * 24 }
}));
app.use(express.static(path.join(__dirname, '../public')));

app.use('/api/auth',          require('./routes/auth'));
app.use('/api/events',        require('./routes/events'));
app.use('/api/admin',         require('./routes/admin'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/messages',      require('./routes/messages'));

app.get('*', (req, res) =>
  res.sendFile(path.join(__dirname, '../public/index.html')));

db.ready.then(() => {
  app.listen(PORT, () => console.log(`QCU Events running at http://localhost:${PORT}`));
}).catch(err => { console.error('DB setup failed:', err); process.exit(1); });
