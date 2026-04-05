require('dotenv').config({ path: __dirname + '/.env' });
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));

/* ===== MongoDB Models ===== */

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true, minlength: 3 },
  password: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model('User', userSchema);

const transactionSchema = new mongoose.Schema({
  userId:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  localId:     { type: Number, required: true }, // the client-side id
  date:        { type: String, required: true },
  amount:      { type: Number, required: true },
  entryType:   { type: String, required: true },
  person:      { type: String, default: '' },
  loanStatus:  { type: String, default: '' },
  category:    { type: String, default: '' },
  description: { type: String, default: '' }
});
transactionSchema.index({ userId: 1, localId: 1 }, { unique: true });
const Transaction = mongoose.model('Transaction', transactionSchema);

const budgetSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  data:   { type: Object, default: {} } // { "Apr 2026": { "Groceries": 5000, ... } }
});
const Budget = mongoose.model('Budget', budgetSchema);

/* ===== Auth Middleware ===== */

function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }
  try {
    const decoded = jwt.verify(header.split(' ')[1], process.env.JWT_SECRET);
    req.userId = decoded.id;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/* ===== Auth Routes ===== */

// Register
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
    if (username.length < 3) return res.status(400).json({ error: 'Username must be at least 3 characters' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

    const existing = await User.findOne({ username: username.toLowerCase() });
    if (existing) return res.status(409).json({ error: 'Username already taken' });

    const hash = await bcrypt.hash(password, 10);
    const user = await User.create({ username: username.toLowerCase(), password: hash });

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });
    res.status(201).json({ token, user: { id: user._id, username: user.username } });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

    const user = await User.findOne({ username: username.toLowerCase() });
    if (!user) return res.status(401).json({ error: 'Invalid username or password' });

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ error: 'Invalid username or password' });

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: { id: user._id, username: user.username } });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

// Verify token & get user info
app.get('/api/auth/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select('-password');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user: { id: user._id, username: user.username } });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

/* ===== Transaction Routes ===== */

// Get all transactions for logged-in user
app.get('/api/transactions', authMiddleware, async (req, res) => {
  try {
    const txns = await Transaction.find({ userId: req.userId }).sort({ localId: 1 });
    const result = txns.map(t => ({
      id: t.localId,
      date: t.date,
      amount: t.amount,
      entryType: t.entryType,
      person: t.person,
      loanStatus: t.loanStatus,
      category: t.category,
      description: t.description
    }));
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Sync all transactions (full replace — client sends entire array)
app.post('/api/transactions/sync', authMiddleware, async (req, res) => {
  try {
    const { transactions } = req.body;
    if (!Array.isArray(transactions)) return res.status(400).json({ error: 'transactions array required' });

    // Delete all existing and insert new
    await Transaction.deleteMany({ userId: req.userId });
    if (transactions.length) {
      const docs = transactions.map(t => ({
        userId: req.userId,
        localId: t.id,
        date: t.date,
        amount: t.amount,
        entryType: t.entryType,
        person: t.person || '',
        loanStatus: t.loanStatus || '',
        category: t.category || '',
        description: t.description || ''
      }));
      await Transaction.insertMany(docs);
    }
    res.json({ ok: true, count: transactions.length });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

/* ===== Budget Routes ===== */

// Get budgets
app.get('/api/budgets', authMiddleware, async (req, res) => {
  try {
    const doc = await Budget.findOne({ userId: req.userId });
    res.json(doc ? doc.data : {});
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Save budgets (full replace)
app.post('/api/budgets/sync', authMiddleware, async (req, res) => {
  try {
    const { budgets } = req.body;
    await Budget.findOneAndUpdate(
      { userId: req.userId },
      { userId: req.userId, data: budgets || {} },
      { upsert: true, new: true }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

/* ===== Connect & Start ===== */

mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('✅ Connected to MongoDB');
    const PORT = process.env.PORT || 5000;
    app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));
  })
  .catch(err => {
    console.error('❌ MongoDB connection failed:', err.message);
    process.exit(1);
  });
