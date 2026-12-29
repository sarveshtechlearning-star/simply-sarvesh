import React, { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  addMonths, DEFAULT_EMERGENCY_MONTHS, EXPENSE_CATEGORIES, expensesFor, financeSummary, monthOf, num, rupees, SAVING_TYPES, WEDDING_CATEGORIES,
} from "./finance.js";

const monthName = (m, style = "long") => new Date(`${m}-01T00:00`).toLocaleDateString("en-IN", { month: style, year: "numeric" });
const dayName = iso => new Date(`${iso}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const money = (key, label, width = 130) => ({ key, label, type: "number", width, inputWidth: 115 });

function Stat({ value, label }) {
  return <div className="ucc-stat"><div className="n">{value}</div><div className="l">{label}</div></div>;
}
function Stats({ children }) {
  return <div className="ucc-statgrid ucc-moneygrid">{children}</div>;
}

// One measure, one colour; the value is always written beside the bar.
function Bars({ rows, empty }) {
  const max = Math.max(...rows.map(r => r.value), 0);
  if (!max) return <p className="ucc-tiny" style={{ margin: 0 }}>{empty}</p>;
  return (
    <ul className="ucc-bars">
      {rows.map(r => (
        <li key={r.label} title={`${r.label}: ${rupees(r.value)}`}>
          <span>{r.label}</span><i><b style={{ width: `${Math.max(0, r.value) / max * 100}%` }} /></i><span className="v">{rupees(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

function Meter({ value, target, over, children }) {
  const share = target > 0 ? value / target : 0;
  return (
    <div className="ucc-meter">
      <i><b className={over && share > 1 ? "over" : ""} style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }} /></i>
      <p>{children}</p>
    </div>
  );
}

function PlanInput({ db, updateSlice, name, label, placeholder }) {
  return (
    <label className="ucc-planinput">{label}
      <input type="number" min="0" className="ucc-input" placeholder={placeholder} value={db.financePlan[name] ?? ""}
        onChange={e => updateSlice("financePlan", prev => ({ ...prev, [name]: e.target.value }))} />
    </label>
  );
}

function FinanceDashboard({ db, today, open }) {
  const s = financeSummary(db, today), w = s.wedding;
  const weddingGoal = w.budget || w.estimated;
  const go = (id, text) => <button className="ucc-btn" onClick={() => open(id)}>{text}</button>;
  return (
    <>
      <Stats>
        <Stat value={rupees(s.spent)} label={`Spent in ${monthName(s.month)}`} />
        <Stat value={rupees(s.loans.emi)} label="Loan EMIs each month" />
        <Stat value={rupees(s.savings)} label="Savings" />
        <Stat value={rupees(s.emergency)} label="Emergency fund" />
        <Stat value={rupees(s.loans.outstanding)} label={`Still owed on ${s.loans.count} open loan${s.loans.count === 1 ? "" : "s"}`} />
        <Stat value={rupees(s.net)} label="Savings and emergency fund, minus loans" />
      </Stats>
      <div className="ucc-moneycols">
        <div className="ucc-card">
          <h3>This month's budget</h3>
          {s.budget > 0 ? (
            <Meter value={s.spent} target={s.budget} over>
              {rupees(s.spent)} of {rupees(s.budget)}. {s.spent > s.budget ? <strong>{rupees(s.spent - s.budget)} over budget.</strong> : `${rupees(s.budget - s.spent)} left.`}
            </Meter>
          ) : <p className="ucc-tiny">No monthly budget set yet.</p>}
          {go("expenses", "Open monthly expenses")}
        </div>
        <div className="ucc-card">
          <h3>Emergency fund</h3>
          {s.need > 0 ? (
            <Meter value={s.emergency} target={s.emergencyTarget}>
              Covers {s.monthsCovered.toFixed(1)} month{s.monthsCovered.toFixed(1) === "1.0" ? "" : "s"} of spending and EMIs. Your goal is {s.targetMonths} months, about {rupees(s.emergencyTarget)}.
            </Meter>
          ) : <p className="ucc-tiny">Add some monthly expenses to see how many months this covers.</p>}
          {go("emergency", "Open emergency fund")}
        </div>
        <div className="ucc-card">
          <h3>Wedding</h3>
          {weddingGoal > 0 ? (
            <Meter value={w.paid} target={weddingGoal} over>
              {rupees(w.paid)} paid of {rupees(weddingGoal)} {w.budget ? "budget" : "estimated"}. {rupees(w.left)} still to pay.
              {w.budget > 0 && w.estimated > w.budget && <strong> Estimates are {rupees(w.estimated - w.budget)} over budget.</strong>}
              {w.nextDue && ` Next: ${w.nextDue.item}, ${rupees(w.nextDue.amount)} on ${dayName(w.nextDue.date)}.`}
            </Meter>
          ) : <p className="ucc-tiny">No wedding expenses yet.</p>}
          {go("wedding", "Open wedding expenses")}
        </div>
        <div className="ucc-card">
          <h3>Savings goals</h3>
          {s.goals.target > 0 ? (
            <Meter value={s.goals.saved} target={s.goals.target}>
              {rupees(s.goals.saved)} of {rupees(s.goals.target)}, across {s.goals.count} saving{s.goals.count === 1 ? "" : "s"} with a goal.
            </Meter>
          ) : <p className="ucc-tiny">No savings goals set yet.</p>}
          {go("savings", "Open savings")}
        </div>
        <div className="ucc-card">
          <h3>Where the money went in {monthName(s.month)}</h3>
          <Bars rows={s.byCategory} empty="No expenses logged this month." />
        </div>
        <div className="ucc-card">
          <h3>Spending, last 6 months</h3>
          <Bars rows={s.months.map(m => ({ label: monthName(m.month, "short"), value: m.value }))} empty="Nothing logged in the last 6 months." />
        </div>
      </div>
    </>
  );
}

function Expenses({ db, updateSlice, today, Tracker }) {
  const current = monthOf(today);
  const [month, setMonth] = useState(current);
  const { total, byCategory } = expensesFor(db.expenses, month);
  const budget = num(db.financePlan.monthlyBudget);
  return (
    <>
      <div className="ucc-flex wrap" style={{ marginBottom: 14 }}>
        <button className="ucc-btn" aria-label="Previous month" onClick={() => setMonth(m => addMonths(m, -1))}><ChevronLeft size={16} /></button>
        <strong>{monthName(month)}</strong>
        <button className="ucc-btn" aria-label="Next month" onClick={() => setMonth(m => addMonths(m, 1))}><ChevronRight size={16} /></button>
        {month !== current && <button className="ucc-btn" onClick={() => setMonth(current)}>This month</button>}
        <PlanInput db={db} updateSlice={updateSlice} name="monthlyBudget" label="Monthly budget (₹)" />
      </div>
      <Stats>
        <Stat value={rupees(total)} label="Spent" />
        {budget > 0 && <Stat value={rupees(Math.abs(budget - total))} label={total > budget ? "Over budget" : "Left in budget"} />}
        {byCategory[0] && <Stat value={rupees(byCategory[0].value)} label={`Most on: ${byCategory[0].label}`} />}
      </Stats>
      <div className="ucc-card">
        <h3>Expenses in {monthName(month)}</h3>
        <p className="ucc-tiny">Leave out loan EMIs and wedding costs. They have their own tabs, and adding them here would count them twice.</p>
        <Tracker key={month} hideReorder
          records={db.expenses.filter(e => !e.date || monthOf(e.date) === month)} setRecords={u => updateSlice("expenses", u)}
          columns={[
            { key: "date", label: "Date", type: "date", width: 120 },
            { key: "what", label: "Spent on", width: 220 },
            { key: "category", label: "Category", type: "select", options: EXPENSE_CATEGORIES, width: 130 },
            money("amount", "Amount (₹)"),
            { key: "notes", label: "Notes", type: "textarea", width: 260 },
          ]}
          newRecord={() => ({ date: month === current ? today : `${month}-01`, what: "", category: "", amount: "", notes: "" })} />
      </div>
    </>
  );
}

function Wedding({ db, updateSlice, today, Tracker }) {
  const w = financeSummary(db, today).wedding;
  return (
    <>
      <div className="ucc-flex wrap" style={{ marginBottom: 14 }}>
        <PlanInput db={db} updateSlice={updateSlice} name="weddingBudget" label="Total wedding budget (₹)" />
      </div>
      <Stats>
        <Stat value={rupees(w.estimated)} label="Estimated in total" />
        <Stat value={rupees(w.paid)} label="Paid so far" />
        <Stat value={rupees(w.left)} label="Still to pay" />
        {w.budget > 0 && <Stat value={rupees(Math.abs(w.budget - w.estimated))} label={w.estimated > w.budget ? "Estimates over budget" : "Budget not yet planned"} />}
      </Stats>
      <div className="ucc-card">
        <h3>Wedding expenses</h3>
        <Tracker records={db.weddingExpenses} setRecords={u => updateSlice("weddingExpenses", u)}
          columns={[
            { key: "item", label: "Item", width: 190 },
            { key: "category", label: "Category", type: "select", options: WEDDING_CATEGORIES, width: 130 },
            { key: "paidTo", label: "Paid to", width: 150 },
            money("estimated", "Estimate (₹)"), money("paid", "Paid (₹)"),
            { key: "dueDate", label: "Next payment", type: "date", width: 120 },
            { key: "notes", label: "Notes", type: "textarea", width: 220 },
          ]}
          newRecord={() => ({ item: "", category: "", paidTo: "", estimated: "", paid: "", dueDate: "", notes: "" })} />
      </div>
    </>
  );
}

function Savings({ db, updateSlice, today, Tracker }) {
  return (
    <>
      <Stats>
        <Stat value={rupees(financeSummary(db, today).savings)} label="Saved in total" />
        <Stat value={rupees(db.savings.reduce((t, r) => t + num(r.monthly), 0))} label="Planned each month" />
      </Stats>
      <div className="ucc-card">
        <h3>Savings</h3>
        <p className="ucc-tiny">One row for each place you save, with what it's worth now. Update the amount once a month. Keep your emergency fund on its own tab, so it isn't counted twice.</p>
        <Tracker records={db.savings} setRecords={u => updateSlice("savings", u)}
          columns={[
            { key: "name", label: "Name", width: 190 },
            { key: "kind", label: "Type", type: "select", options: SAVING_TYPES, width: 150 },
            money("amount", "Worth now (₹)"), money("monthly", "Each month (₹)"), money("target", "Goal (₹)"),
            { key: "updated", label: "Updated on", type: "date", width: 120 },
            { key: "notes", label: "Notes", type: "textarea", width: 220 },
          ]}
          newRecord={() => ({ name: "", kind: "", amount: "", monthly: "", target: "", updated: today, notes: "" })} />
      </div>
    </>
  );
}

function Loans({ db, updateSlice, today, Tracker }) {
  const l = financeSummary(db, today).loans;
  return (
    <>
      <Stats>
        <Stat value={rupees(l.outstanding)} label="Still owed" />
        <Stat value={rupees(l.emi)} label="EMIs each month" />
        <Stat value={l.count} label="Open loans" />
      </Stats>
      <div className="ucc-card">
        <h3>Loans</h3>
        <p className="ucc-tiny">Update "Still owed" when your statement comes. Closed loans stay in the list but aren't counted. Don't write account numbers here.</p>
        <Tracker records={db.loans} setRecords={u => updateSlice("loans", u)}
          columns={[
            { key: "lender", label: "Loan", width: 180 },
            money("borrowed", "Borrowed (₹)"), money("outstanding", "Still owed (₹)"), money("emi", "EMI (₹)", 120),
            { key: "rate", label: "Interest (%)", type: "number", width: 90 },
            { key: "emiDay", label: "EMI day", type: "number", width: 80 },
            { key: "endDate", label: "Ends on", type: "date", width: 120 },
            { key: "status", label: "Status", type: "select", options: ["Open", "Closed"], width: 95 },
            { key: "notes", label: "Notes", type: "textarea", width: 180 },
          ]}
          newRecord={() => ({ lender: "", borrowed: "", outstanding: "", emi: "", rate: "", emiDay: "", endDate: "", status: "Open", notes: "" })} />
      </div>
    </>
  );
}

function Emergency({ db, updateSlice, today, Tracker }) {
  const s = financeSummary(db, today);
  return (
    <>
      <div className="ucc-flex wrap" style={{ marginBottom: 14 }}>
        <PlanInput db={db} updateSlice={updateSlice} name="emergencyMonths" label="Goal (months of spending)" placeholder={String(DEFAULT_EMERGENCY_MONTHS)} />
      </div>
      <Stats>
        <Stat value={rupees(s.emergency)} label="In the fund now" />
        <Stat value={s.monthsCovered === null ? "—" : s.monthsCovered.toFixed(1)} label="Months it would last" />
        <Stat value={s.need > 0 ? rupees(Math.max(0, s.emergencyTarget - s.emergency)) : "—"} label={`Still to save for ${s.targetMonths} months`} />
      </Stats>
      <div className="ucc-card">
        <h3>Money in and out</h3>
        <p className="ucc-tiny">{s.need > 0 ? `One month is taken as ${rupees(s.need)}: your usual spending plus loan EMIs.` : "Add monthly expenses to see how long this fund would last."}</p>
        <Tracker records={db.emergencyFund} setRecords={u => updateSlice("emergencyFund", u)}
          columns={[
            { key: "date", label: "Date", type: "date", width: 120 },
            { key: "direction", label: "In or out", type: "select", options: ["Put in", "Taken out"], width: 120 },
            money("amount", "Amount (₹)"),
            { key: "place", label: "Kept in", width: 180 },
            { key: "notes", label: "Notes", type: "textarea", width: 260 },
          ]}
          newRecord={() => ({ date: today, direction: "Put in", amount: "", place: "", notes: "" })} />
      </div>
    </>
  );
}

const PAGES = [
  ["dashboard", "Dashboard", FinanceDashboard], ["expenses", "Monthly Expenses", Expenses], ["wedding", "Wedding Expenses", Wedding],
  ["savings", "Savings", Savings], ["loans", "Loans", Loans], ["emergency", "Emergency Fund", Emergency],
];

// `Tracker` is App.jsx's GenericTracker, passed in to avoid a circular import.
export function FinanceTab(props) {
  const [page, setPage] = useState("dashboard");
  const Page = PAGES.find(([id]) => id === page)[2];
  return (
    <div>
      <div className="ucc-tabbar">
        {PAGES.map(([id, label]) => <button key={id} className={page === id ? "active" : ""} aria-pressed={page === id} onClick={() => setPage(id)}>{label}</button>)}
      </div>
      <Page {...props} open={setPage} />
    </div>
  );
}
