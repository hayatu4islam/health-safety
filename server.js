const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = process.env.PORT || 3000;
const uploadsDir = path.join(__dirname, 'uploads');
const dbDir = path.join(__dirname, 'data');
const dbPath = path.join(dbDir, 'health_safety.db');

fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(dbDir, { recursive: true });

const db = new sqlite3.Database(dbPath);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(session({
  secret: 'health-safety-session-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 8 },
}));
app.use('/public', express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const safeName = `${Date.now()}-${file.originalname.replace(/\s+/g, '-')}`;
    cb(null, safeName);
  },
});

const upload = multer({ storage });

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

async function initDatabase() {
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user'
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS risk_assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      owner TEXT NOT NULL,
      progress INTEGER NOT NULL,
      attachment TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      image TEXT,
      video TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS coshh_assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chemical TEXT NOT NULL,
      assessor TEXT NOT NULL,
      status TEXT NOT NULL,
      attachment TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS training_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff TEXT NOT NULL,
      course TEXT NOT NULL,
      status TEXT NOT NULL,
      expiry TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS elearning_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff TEXT NOT NULL,
      module TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS hazard_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      image TEXT,
      video TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS responsibilities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff TEXT NOT NULL,
      duty TEXT NOT NULL,
      due TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS permits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      location TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const adminExists = await get('SELECT id FROM users WHERE username = ?', ['admin']);
  if (!adminExists) {
    const adminHash = await bcrypt.hash('admin123', 10);
    await run(
      'INSERT INTO users (username, password_hash, name, role) VALUES (?, ?, ?, ?)',
      ['admin', adminHash, 'System Administrator', 'admin']
    );
  }
}

async function getDashboardData() {
  const [riskAssessments, incidents, coshh, training, elearning, hazards, documents, responsibilities, permits] = await Promise.all([
    all('SELECT * FROM risk_assessments ORDER BY created_at DESC'),
    all('SELECT * FROM incidents ORDER BY created_at DESC'),
    all('SELECT * FROM coshh_assessments ORDER BY created_at DESC'),
    all('SELECT * FROM training_records ORDER BY created_at DESC'),
    all('SELECT * FROM elearning_records ORDER BY created_at DESC'),
    all('SELECT * FROM hazard_reports ORDER BY created_at DESC'),
    all('SELECT * FROM documents ORDER BY created_at DESC'),
    all('SELECT * FROM responsibilities ORDER BY created_at DESC'),
    all('SELECT * FROM permits ORDER BY created_at DESC'),
  ]);

  const totalStaff = training.length + elearning.length;
  const completedElearning = elearning.filter((item) => item.status === 'Completed').length;
  const lostDays = incidents.length * 2 + hazards.length;

  const chartStats = {
    riskStatus: [
      riskAssessments.filter((item) => item.status === 'In Progress').length,
      riskAssessments.filter((item) => item.status === 'Completed').length,
    ],
    incidentSeverity: [
      incidents.filter((item) => item.severity === 'Low').length,
      incidents.filter((item) => item.severity === 'Medium').length,
      incidents.filter((item) => item.severity === 'High').length,
    ],
    eLearningStatus: [
      elearning.filter((item) => item.status === 'Completed').length,
      elearning.filter((item) => item.status === 'In Progress').length,
    ],
    permitTypes: [
      permits.filter((item) => item.type === 'Hot Work').length,
      permits.filter((item) => item.type === 'Cold Work').length,
    ],
  };

  return {
    riskAssessments,
    incidents,
    coshh,
    training,
    elearning,
    hazards,
    documents,
    responsibilities,
    permits,
    totalStaff,
    completedElearning,
    lostDays,
    chartStats,
  };
}

function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.redirect('/login');
  }
  next();
}

app.get('/login', (_req, res) => {
  res.render('login', { error: '' });
});

app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  const user = await get('SELECT * FROM users WHERE username = ?', [username]);

  if (!user) {
    return res.render('login', { error: 'Invalid username or password' });
  }

  const passwordOk = await bcrypt.compare(password, user.password_hash);
  if (!passwordOk) {
    return res.render('login', { error: 'Invalid username or password' });
  }

  req.session.user = {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
  };

  res.redirect('/');
});

app.get('/register', (_req, res) => {
  res.render('register', { error: '' });
});

app.post('/register', async (req, res) => {
  const { username, password, name } = req.body;
  const existing = await get('SELECT id FROM users WHERE username = ?', [username]);
  if (existing) {
    return res.render('register', { error: 'Username already exists' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await run('INSERT INTO users (username, password_hash, name, role) VALUES (?, ?, ?, ?)', [username, passwordHash, name, 'user']);

  res.redirect('/login');
});

app.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
});

app.get('/', requireAuth, async (_req, res) => {
  const data = await getDashboardData();
  res.render('index', { data, user: _req.session.user });
});

app.post('/risk-assessment', requireAuth, upload.single('attachment'), async (req, res) => {
  await run(
    'INSERT INTO risk_assessments (title, status, owner, progress, attachment) VALUES (?, ?, ?, ?, ?)',
    [req.body.title, req.body.status, req.body.owner, req.body.progress || 0, req.file ? req.file.filename : null]
  );
  res.redirect('/');
});

app.post('/incident', requireAuth, upload.fields([{ name: 'image' }, { name: 'video' }]), async (req, res) => {
  await run(
    'INSERT INTO incidents (type, title, severity, status, image, video) VALUES (?, ?, ?, ?, ?, ?)',
    [req.body.type, req.body.title, req.body.severity, req.body.status, req.files?.image?.[0]?.filename || null, req.files?.video?.[0]?.filename || null]
  );
  res.redirect('/');
});

app.post('/coshh', requireAuth, upload.single('attachment'), async (req, res) => {
  await run(
    'INSERT INTO coshh_assessments (chemical, assessor, status, attachment) VALUES (?, ?, ?, ?)',
    [req.body.chemical, req.body.assessor, req.body.status, req.file ? req.file.filename : null]
  );
  res.redirect('/');
});

app.post('/training', requireAuth, async (req, res) => {
  await run('INSERT INTO training_records (staff, course, status, expiry) VALUES (?, ?, ?, ?)', [req.body.staff, req.body.course, req.body.status, req.body.expiry]);
  res.redirect('/');
});

app.post('/elearning', requireAuth, async (req, res) => {
  await run('INSERT INTO elearning_records (staff, module, status) VALUES (?, ?, ?)', [req.body.staff, req.body.module, req.body.status]);
  res.redirect('/');
});

app.post('/hazard', requireAuth, upload.fields([{ name: 'image' }, { name: 'video' }]), async (req, res) => {
  await run(
    'INSERT INTO hazard_reports (title, severity, status, image, video) VALUES (?, ?, ?, ?, ?)',
    [req.body.title, req.body.severity, req.body.status, req.files?.image?.[0]?.filename || null, req.files?.video?.[0]?.filename || null]
  );
  res.redirect('/');
});

app.post('/documents', requireAuth, upload.single('document'), async (req, res) => {
  await run('INSERT INTO documents (category, name) VALUES (?, ?)', [req.body.category, req.file ? req.file.filename : req.body.name]);
  res.redirect('/');
});

app.post('/responsibility', requireAuth, async (req, res) => {
  await run('INSERT INTO responsibilities (staff, duty, due) VALUES (?, ?, ?)', [req.body.staff, req.body.duty, req.body.due]);
  res.redirect('/');
});

app.post('/permit', requireAuth, async (req, res) => {
  await run('INSERT INTO permits (type, location, status) VALUES (?, ?, ?)', [req.body.type, req.body.location, req.body.status]);
  res.redirect('/');
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', message: 'Health and safety dashboard ready' });
});

initDatabase().then(() => {
  app.listen(PORT, () => {
    console.log(`Health & Safety dashboard running on http://localhost:${PORT}`);
  });
}).catch((error) => {
  console.error('Database initialization failed', error);
  process.exit(1);
});
