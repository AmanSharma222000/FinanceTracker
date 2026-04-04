/* ===== Finance Tracker — Data Layer (localStorage) ===== */

const DB_KEY = 'finance_tracker_transactions';
const RAW_IMPORT_KEY = 'finance_tracker_raw_import';

const EntryTypes = [
  'Income',
  'Expense',
  'EMI',
  'Loan Given',
  'Loan Taken',
  'Loan Repaid',
  'Loan Received Back',
];

/* ---------- CRUD helpers ---------- */

function getAllTransactions() {
  const raw = localStorage.getItem(DB_KEY);
  return raw ? JSON.parse(raw) : [];
}

function saveAllTransactions(txns) {
  localStorage.setItem(DB_KEY, JSON.stringify(txns));
}

function getRawImportData() {
  const raw = localStorage.getItem(RAW_IMPORT_KEY);
  return raw ? JSON.parse(raw) : null;
}

function saveRawImportData(headers, rows) {
  localStorage.setItem(RAW_IMPORT_KEY, JSON.stringify({ headers, rows }));
}

function addTransaction(txn) {
  const txns = getAllTransactions();
  txn.id = txns.length ? Math.max(...txns.map(t => t.id)) + 1 : 1;
  txns.push(txn);
  saveAllTransactions(txns);
  return txn;
}

function updateTransaction(id, updates) {
  const txns = getAllTransactions();
  const idx = txns.findIndex(t => t.id === id);
  if (idx === -1) return null;
  txns[idx] = { ...txns[idx], ...updates, id };
  saveAllTransactions(txns);
  return txns[idx];
}

function deleteTransaction(id) {
  const txns = getAllTransactions().filter(t => t.id !== id);
  saveAllTransactions(txns);
}

/* ---------- Derived data ---------- */

function deriveMonth(dateStr) {
  const d = new Date(dateStr);
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${months[d.getMonth()]} ${d.getFullYear()}`;
}

function getUniqueMonths() {
  const txns = getAllTransactions();
  const set = new Set(txns.map(t => deriveMonth(t.date)));
  // Sort descending by date
  return [...set].sort((a, b) => {
    const pa = parseMonthKey(a);
    const pb = parseMonthKey(b);
    return pb - pa;
  });
}

function parseMonthKey(key) {
  const [mon, year] = key.split(' ');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return new Date(parseInt(year), months.indexOf(mon));
}

function getTransactionsForMonth(monthKey) {
  return getAllTransactions().filter(t => deriveMonth(t.date) === monthKey);
}

function getMonthSummary(monthKey) {
  const txns = getTransactionsForMonth(monthKey);
  let income = 0, expense = 0, loanGiven = 0, loanTaken = 0, loanRepaid = 0, loanReceivedBack = 0, emi = 0;
  txns.forEach(t => {
    const amt = parseFloat(t.amount) || 0;
    switch (t.entryType) {
      case 'Income': income += amt; break;
      case 'Expense': expense += amt; break;
      case 'EMI': emi += amt; break;
      case 'Loan Given': loanGiven += amt; break;
      case 'Loan Taken': loanTaken += amt; break;
      case 'Loan Repaid': loanRepaid += amt; break;
      case 'Loan Received Back': loanReceivedBack += amt; break;
    }
  });
  return { income, expense, emi, loanGiven, loanTaken, loanRepaid, loanReceivedBack,
    invested: income - expense - emi };
}

/* ---------- Loan aggregation ---------- */

function getPendingLoans() {
  const txns = getAllTransactions();
  // Two buckets: loans I gave (Loan Given / Loan Received Back)
  //              loans I took  (Loan Taken / Loan Repaid)
  const given = {};  // person -> { given:0, receivedBack:0 }
  const taken = {};  // person -> { taken:0, repaid:0 }

  txns.forEach(t => {
    const amt = parseFloat(t.amount) || 0;
    const person = (t.person || 'Unknown').trim();
    if (t.entryType === 'Loan Given') {
      if (!given[person]) given[person] = { given: 0, receivedBack: 0, transactions: [] };
      given[person].given += amt;
      given[person].transactions.push(t);
    }
    if (t.entryType === 'Loan Received Back') {
      if (!given[person]) given[person] = { given: 0, receivedBack: 0, transactions: [] };
      given[person].receivedBack += amt;
      given[person].transactions.push(t);
    }
    if (t.entryType === 'Loan Taken') {
      if (!taken[person]) taken[person] = { taken: 0, repaid: 0, transactions: [] };
      taken[person].taken += amt;
      taken[person].transactions.push(t);
    }
    if (t.entryType === 'Loan Repaid') {
      if (!taken[person]) taken[person] = { taken: 0, repaid: 0, transactions: [] };
      taken[person].repaid += amt;
      taken[person].transactions.push(t);
    }
  });

  const loansGiven = Object.entries(given).map(([person, d]) => ({
    person,
    type: 'Given',
    total: d.given,
    settled: d.receivedBack,
    pending: d.given - d.receivedBack,
    status: d.given - d.receivedBack <= 0 ? 'Settled' : 'Pending',
    transactions: d.transactions,
  }));

  const loansTaken = Object.entries(taken).map(([person, d]) => ({
    person,
    type: 'Taken',
    total: d.taken,
    settled: d.repaid,
    pending: d.taken - d.repaid,
    status: d.taken - d.repaid <= 0 ? 'Settled' : 'Pending',
    transactions: d.transactions,
  }));

  return { loansGiven, loansTaken };
}

function getMonthLoanInfo(monthKey) {
  const txns = getTransactionsForMonth(monthKey);
  const loanTxns = txns.filter(t =>
    ['Loan Given','Loan Taken','Loan Repaid','Loan Received Back'].includes(t.entryType));
  return loanTxns;
}

/* ---------- Formatting ---------- */

function formatCurrency(n) {
  return '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0 });
}

function badgeClass(entryType) {
  const map = {
    'Income': 'badge-income',
    'Expense': 'badge-expense',
    'EMI': 'badge-emi',
    'Loan Given': 'badge-loan-given',
    'Loan Taken': 'badge-loan-taken',
    'Loan Repaid': 'badge-loan-repaid',
    'Loan Received Back': 'badge-loan-received',
  };
  return map[entryType] || '';
}

function loanStatusBadge(status) {
  return status === 'Pending' ? 'badge-pending' : 'badge-settled';
}

/* ---------- Navbar renderer ---------- */

function renderNavbar(activePage) {
  const nav = document.getElementById('navbar');
  if (!nav) return;
  const pages = [
    { name: 'Home', href: 'index.html' },
    { name: 'Transactions', href: 'transactions.html' },
    { name: 'Month Wise', href: 'months.html' },
    { name: 'Loans', href: 'loans.html' },
  ];
  nav.innerHTML = `
    <span class="logo">💰 Finance Tracker</span>
    <nav>${pages.map(p =>
      `<a href="${p.href}" class="${p.name === activePage ? 'active' : ''}">${p.name}</a>`
    ).join('')}</nav>`;
}

/* ---------- Sanitize helper ---------- */
function esc(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/* ---------- CSV Import / Export ---------- */

const CSV_HEADERS = ['date', 'amount', 'entryType', 'person', 'loanStatus', 'category', 'description'];

function downloadCSVTemplate() {
  const rows = [
    CSV_HEADERS.join(','),
    '2025-10-15,5000,Income,,,Salary,Monthly salary',
    '2025-10-16,200,Expense,,,Groceries,Weekly groceries',
    '2025-10-17,3000,Loan Given,Rahul,Pending,,',
    '2025-10-18,1500,EMI,,,EMI,Home loan EMI',
  ];
  downloadCSV(rows.join('\n'), 'finance_tracker_template.csv');
}

function exportTransactionsCSV() {
  const txns = getAllTransactions();
  if (!txns.length) { alert('No transactions to export.'); return; }
  const rows = [CSV_HEADERS.join(',')];
  txns.forEach(t => {
    rows.push([
      t.date,
      t.amount,
      t.entryType,
      csvEscape(t.person || ''),
      t.loanStatus || '',
      csvEscape(t.category || ''),
      csvEscape(t.description || ''),
    ].join(','));
  });
  downloadCSV(rows.join('\n'), 'finance_tracker_export.csv');
}

function csvEscape(val) {
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

function downloadCSV(content, filename) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

function parseCSV(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return { error: 'CSV file is empty or has only headers.' };

  const header = lines[0].split(',').map(h => h.trim().toLowerCase());
  const dateIdx = header.indexOf('date');
  const amtIdx = header.indexOf('amount');
  const typeIdx = header.indexOf('entrytype');
  const personIdx = header.indexOf('person');
  const statusIdx = header.indexOf('loanstatus');
  const catIdx = header.indexOf('category');
  const descIdx = header.indexOf('description');

  if (dateIdx === -1 || amtIdx === -1 || typeIdx === -1) {
    return { error: 'CSV must have columns: date, amount, entryType. Found: ' + header.join(', ') };
  }

  const transactions = [];
  const errors = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    const date = (cols[dateIdx] || '').trim();
    const amount = parseFloat(cols[amtIdx]);
    const entryType = (cols[typeIdx] || '').trim();
    const person = personIdx !== -1 ? (cols[personIdx] || '').trim() : '';
    const loanStatus = statusIdx !== -1 ? (cols[statusIdx] || '').trim() : '';
    const category = catIdx !== -1 ? (cols[catIdx] || '').trim() : '';
    const description = descIdx !== -1 ? (cols[descIdx] || '').trim() : '';

    if (!date || !date.match(/^\d{4}-\d{2}-\d{2}$/)) {
      errors.push(`Row ${i + 1}: Invalid date "${date}". Use YYYY-MM-DD format.`);
      continue;
    }
    if (isNaN(amount) || amount < 0) {
      errors.push(`Row ${i + 1}: Invalid amount "${cols[amtIdx]}".`);
      continue;
    }
    if (!EntryTypes.includes(entryType)) {
      errors.push(`Row ${i + 1}: Invalid entryType "${entryType}". Must be one of: ${EntryTypes.join(', ')}`);
      continue;
    }

    transactions.push({ date, amount, entryType, person, loanStatus: loanStatus || '', category, description });
  }

  return { transactions, errors };
}

function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        result.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
  }
  result.push(current);
  return result;
}

function importCSV(file, onComplete) {
  const reader = new FileReader();
  reader.onload = function(e) {
    const result = parseCSV(e.target.result);
    if (result.error) {
      onComplete({ success: false, message: result.error });
      return;
    }
    const txns = getAllTransactions();
    let nextId = txns.length ? Math.max(...txns.map(t => t.id)) + 1 : 1;
    result.transactions.forEach(t => {
      t.id = nextId++;
      txns.push(t);
    });
    saveAllTransactions(txns);
    const msg = `Successfully imported ${result.transactions.length} transactions.` +
      (result.errors.length ? `\n\n${result.errors.length} rows skipped:\n` + result.errors.slice(0, 10).join('\n') +
        (result.errors.length > 10 ? `\n...and ${result.errors.length - 10} more` : '') : '');
    onComplete({ success: true, message: msg, imported: result.transactions.length, skipped: result.errors.length });
  };
  reader.readAsText(file);
}
