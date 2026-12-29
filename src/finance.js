// Finance sums. Pure, so the dashboard and every sub-tab show the same numbers.
// Amounts are rupees. Nothing worked out here is ever stored.
export const EXPENSE_CATEGORIES = ["Rent", "Food", "Travel", "Bills", "Shopping", "Health", "Family", "Learning", "Entertainment", "Other"];
export const WEDDING_CATEGORIES = ["Venue", "Food", "Clothes", "Jewellery", "Photos", "Decoration", "Invitations", "Travel", "Gifts", "Other"];
export const SAVING_TYPES = ["Bank savings", "Fixed deposit", "Recurring deposit", "Mutual fund", "PPF / EPF / NPS", "Stocks", "Gold", "Other"];
export const DEFAULT_EMERGENCY_MONTHS = 6;

export const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const sum = (rows, key) => rows.reduce((t, r) => t + num(r[key]), 0);
export const rupees = n => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;

export const monthOf = iso => String(iso || "").slice(0, 7);
export function addMonths(month, n) {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

export function expensesFor(expenses, month) {
  const rows = expenses.filter(e => monthOf(e.date) === month);
  const by = {};
  rows.forEach(e => { const c = e.category || "Not set"; by[c] = (by[c] || 0) + num(e.amount); });
  return {
    total: sum(rows, "amount"),
    byCategory: Object.entries(by).map(([label, value]) => ({ label, value })).filter(c => c.value > 0).sort((a, b) => b.value - a.value),
  };
}

export function weddingTotals(rows) {
  const left = r => Math.max(0, num(r.estimated) - num(r.paid));
  const due = rows.filter(r => r.dueDate && left(r) > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  return {
    estimated: sum(rows, "estimated"), paid: sum(rows, "paid"), left: rows.reduce((t, r) => t + left(r), 0),
    nextDue: due ? { item: due.item || "Untitled", date: due.dueDate, amount: left(due) } : null,
  };
}

const given = v => v !== "" && v != null && Number.isFinite(Number(v));

// EMI for a reducing-balance loan. Null until amount, interest and months are
// all filled in; interest of 0 is a real answer (a no-cost EMI).
export function emiFor(loan) {
  const p = num(loan.borrowed), n = Math.round(num(loan.months)), r = num(loan.rate) / 1200;
  if (!(p > 0 && n > 0 && given(loan.rate) && r >= 0)) return null;
  return r === 0 ? p / n : p * r / (1 - (1 + r) ** -n);
}

// The whole schedule, or null without a first EMI date. `balances[k]` is what
// is owed after k EMIs. EMIs count as paid once their date arrives.
export function loanSchedule(loan, today) {
  const emi = emiFor(loan), start = loan.startDate;
  if (emi === null || !/^\d{4}-\d{2}-\d{2}$/.test(start || "")) return null;
  const p = num(loan.borrowed), n = Math.round(num(loan.months)), r = num(loan.rate) / 1200;
  const balances = [p], years = [];
  for (let k = 1; k <= n; k++) {
    const interest = balances[k - 1] * r, principal = emi - interest;
    balances.push(k === n ? 0 : balances[k - 1] - principal);
    const year = addMonths(monthOf(start), k - 1).slice(0, 4);
    if (years.at(-1)?.year !== year) years.push({ year, principal: 0, interest: 0, left: 0 });
    const y = years.at(-1);
    y.principal += principal; y.interest += interest; y.left = balances[k];
  }
  const [sy, sm, sd] = start.split("-").map(Number), [ty, tm, td] = today.split("-").map(Number);
  // An EMI due on the 31st falls on the last day of a shorter month.
  const due = Math.min(sd, new Date(ty, tm, 0).getDate());
  const paid = Math.min(n, Math.max(0, (ty - sy) * 12 + (tm - sm) + (td >= due ? 1 : 0)));
  const principalPaid = p - balances[paid], interestPaid = emi * paid - principalPaid, interestTotal = emi * n - p;
  const last = addMonths(monthOf(start), n - 1), [ly, lm] = last.split("-").map(Number);
  return {
    emi, months: n, paid, balances, years, outstanding: balances[paid], principalPaid, interestPaid, interestTotal,
    interestLeft: interestTotal - interestPaid, startMonth: monthOf(start),
    endDate: `${last}-${String(Math.min(sd, new Date(ly, lm, 0).getDate())).padStart(2, "0")}`,
  };
}

// Calculated figures win; typed ones are used only where a loan's details
// aren't complete enough to calculate.
export function loanFigures(loan, today) {
  const s = loanSchedule(loan, today);
  return { schedule: s, emi: emiFor(loan) ?? num(loan.emi), outstanding: s ? s.outstanding : num(loan.outstanding) };
}

export function loanTotals(rows, today) {
  const open = rows.filter(r => r.status !== "Closed").map(r => loanFigures(r, today)).filter(f => !f.schedule || f.schedule.paid < f.schedule.months);
  return { count: open.length, outstanding: sum(open, "outstanding"), emi: sum(open, "emi") };
}

export const emergencyBalance = rows => rows.reduce((t, r) => t + (r.direction === "Taken out" ? -1 : 1) * num(r.amount), 0);

export function financeSummary(db, today) {
  const plan = db.financePlan || {};
  const month = monthOf(today);
  const now = expensesFor(db.expenses, month);
  const months = [-5, -4, -3, -2, -1, 0].map(n => addMonths(month, n)).map(m => ({ month: m, value: expensesFor(db.expenses, m).total }));
  // This month is not over, so a usual month comes from the last 3 finished
  // months with any spending, then the budget, then this month so far.
  const finished = months.slice(2, 5).filter(m => m.value > 0);
  const usual = finished.length ? finished.reduce((t, m) => t + m.value, 0) / finished.length : num(plan.monthlyBudget) || now.total;
  const loans = loanTotals(db.loans, today);
  const savings = sum(db.savings, "amount");
  const withGoal = db.savings.filter(r => num(r.target) > 0);
  const emergency = emergencyBalance(db.emergencyFund);
  const need = usual + loans.emi;
  const targetMonths = num(plan.emergencyMonths) || DEFAULT_EMERGENCY_MONTHS;
  return {
    month, spent: now.total, byCategory: now.byCategory, months, budget: num(plan.monthlyBudget),
    wedding: { ...weddingTotals(db.weddingExpenses), budget: num(plan.weddingBudget) },
    goals: { count: withGoal.length, saved: sum(withGoal, "amount"), target: sum(withGoal, "target") },
    loans, savings, emergency, net: savings + emergency - loans.outstanding,
    need, targetMonths, emergencyTarget: need * targetMonths, monthsCovered: need > 0 ? emergency / need : null,
  };
}
