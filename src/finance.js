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
// all filled in (50 years at most, so a typo can't hang the page); interest of 0 is a real answer (a no-cost EMI).
export function emiFor(loan) {
  const p = num(loan.borrowed), n = Math.round(num(loan.months)), r = num(loan.rate) / 1200;
  if (!(p > 0 && n > 0 && n <= 600 && given(loan.rate) && r >= 0)) return null;
  return r === 0 ? p / n : p * r / (1 - (1 + r) ** -n);
}

export const PREPAYMENT_EFFECTS = ["Finish sooner", "Lower my EMI"];
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "");
const dayNumber = iso => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
// Same day each month; the 31st falls on the last day of a shorter month.
function sameDay(start, n) {
  const month = addMonths(monthOf(start), n), [y, m] = month.split("-").map(Number);
  return `${month}-${String(Math.min(Number(start.slice(8)), new Date(y, m, 0).getDate())).padStart(2, "0")}`;
}
const emisLeft = (owed, emi, r) => Math.max(1, Math.ceil((r === 0 ? owed / emi : -Math.log(1 - owed * r / emi) / Math.log(1 + r)) - 1e-6));

// The whole schedule, or null without a first EMI date. EMIs and prepayments
// count as paid once their date arrives, so future ones show as a plan.
// `points` is what is owed after each of them; `x` is its place in months.
// A prepayment saves interest from its own day, not from the next month.
export function loanSchedule(loan, today, prepayments = loan.prepayments || []) {
  const first = emiFor(loan), start = loan.startDate;
  if (first === null || !isDate(start)) return null;
  const p = num(loan.borrowed), planned = Math.round(num(loan.months)), r = num(loan.rate) / 1200;
  const extra = prepayments.filter(e => isDate(e.date) && num(e.amount) > 0).sort((a, b) => a.date.localeCompare(b.date));
  let owed = p, emi = first, last = planned, k = 0, interest = 0, prepaid = 0;
  const points = [{ x: 0, date: "", emis: 0, owed, emi, interest, prepaid }], years = [];
  const add = (x, date, principal, cost, prepayment) => {
    owed = owed - principal < 0.005 ? 0 : owed - principal;
    interest += cost;
    if (years.at(-1)?.year !== date.slice(0, 4)) years.push({ year: date.slice(0, 4), principal: 0, interest: 0, left: 0 });
    const y = years.at(-1);
    y.principal += principal; y.interest += cost; y.left = owed;
    points.push({ x, date, emis: k, owed, emi, interest, prepaid, prepayment });
  };
  while (owed > 0) {
    const from = sameDay(start, k - 1), due = sameDay(start, k), days = dayNumber(due) - dayNumber(from);
    let cost = owed * r;
    while (owed > 0 && extra.length && extra[0].date < due) {
      const e = extra.shift(), amount = Math.min(num(e.amount), owed);
      const unused = Math.min(1, Math.max(0, (dayNumber(due) - dayNumber(e.date)) / days));
      cost -= amount * r * unused;
      prepaid += amount;
      if (e.effect === "Lower my EMI" && amount < owed) {
        const left = Math.min(last - k, emisLeft(owed, emi, r)), after = owed - amount;
        emi = r === 0 ? after / left : after * r / (1 - (1 + r) ** -left);
        last = k + left;
      }
      // Clearing the loan early also settles the interest built up so far.
      add(k + 1 - unused, e.date, amount, amount === owed ? cost : 0, true);
    }
    if (!owed) break;
    k += 1;
    add(k, due, k === last ? owed : Math.min(owed, emi - cost), cost, false);
  }
  const now = points.findLast(q => !q.date || q.date <= today), end = points.at(-1);
  return {
    emi: now.emi, months: k, planned, paid: now.emis, points, now, years, borrowed: p, outstanding: now.owed, prepaid: now.prepaid,
    principalPaid: p - now.owed, interestPaid: now.interest, interestTotal: end.interest, interestLeft: end.interest - now.interest,
    startMonth: monthOf(start), endDate: end.date,
  };
}

// What the prepayments change, against the same loan without any.
export function prepaymentSavings(loan, today) {
  const s = loanSchedule(loan, today), plain = loanSchedule(loan, today, []);
  if (!s || !s.points.some(q => q.prepayment)) return null;
  return { plain, interest: plain.interestTotal - s.interestTotal, months: plain.months - s.months };
}

// Calculated figures win; typed ones are used only where a loan's details
// aren't complete enough to calculate.
export function loanFigures(loan, today) {
  const s = loanSchedule(loan, today);
  return { schedule: s, emi: s ? s.emi : emiFor(loan) ?? num(loan.emi), outstanding: s ? s.outstanding : num(loan.outstanding) };
}

export function loanTotals(rows, today) {
  const open = rows.filter(r => r.status !== "Closed").map(r => loanFigures(r, today)).filter(f => !f.schedule || f.outstanding > 0);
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
