import React, { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  addMonths, DEFAULT_EMERGENCY_MONTHS, emiFor, EXPENSE_CATEGORIES, expensesFor, financeSummary, loanSchedule, monthOf, num, PREPAYMENT_EFFECTS, prepaymentSavings, rupees, SAVING_TYPES, WEDDING_CATEGORIES,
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

// What is owed after each EMI and prepayment. Text sits outside the stretched
// SVG so it stays readable; point or tap anywhere to read one month.
function BalanceChart({ schedule: s, plain }) {
  const [at, setAt] = useState(null);
  const q = at ?? s.now, end = Math.max(s.points.at(-1).x, plain ? plain.months : 0);
  const x = v => v / end * 100, y = owed => 100 - owed / s.borrowed * 100;
  // A prepayment drops straight down on its day.
  const line = s.points.flatMap((v, i) => [...(v.prepayment ? [`${x(v.x)},${y(s.points[i - 1].owed)}`] : []), `${x(v.x)},${y(v.owed)}`]).join(" ");
  const move = e => {
    const box = e.currentTarget.getBoundingClientRect(), want = (e.clientX - box.left) / box.width * end;
    setAt(s.points.reduce((a, b) => (Math.abs(b.x - want) <= Math.abs(a.x - want) ? b : a)));
  };
  const when = !q.date ? "Before the first EMI" : q.prepayment ? `After your prepayment on ${dayName(q.date)}` : `After EMI ${q.emis} of ${s.months}, ${monthName(monthOf(q.date), "short")}`;
  return (
    <>
      <p className="ucc-chartread"><strong>{rupees(q.owed)} owed</strong> {when}{q === s.now ? " (today)" : ""}</p>
      {plain && <p className="ucc-chartread ucc-key"><span><i className="line" /> With prepayments</span><span><i className="line plain" /> Without</span></p>}
      <div className="ucc-balance" role="img" aria-label={`Amount owed falls from ${rupees(s.borrowed)} to zero by ${dayName(s.endDate)}. ${rupees(s.outstanding)} is owed today.`}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`0,100 ${line} ${x(s.points.at(-1).x)},100`} />
          {plain && <polyline className="plain" points={plain.points.map(v => `${x(v.x)},${y(v.owed)}`).join(" ")} />}
          <polyline points={line} />
        </svg>
        <i className="rule" style={{ left: `${x(q.x)}%` }} />
        <i className="dot" style={{ left: `${x(q.x)}%`, top: `${y(q.owed)}%` }} />
      </div>
      <div className="ucc-axis"><span>{monthName(s.startMonth, "short")}</span><span>{monthName(monthOf(plain && plain.endDate > s.endDate ? plain.endDate : s.endDate), "short")}</span></div>
    </>
  );
}

function Prepayments({ loan, saved, today, updateSlice, Tracker }) {
  const months = saved?.months || 0;
  return (
    <div className="ucc-card">
      <h3>Prepayments</h3>
      <p className="ucc-tiny">Add any extra amount you pay towards this loan, apart from the EMI. "Finish sooner" keeps your EMI the same. "Lower my EMI" keeps the end date about the same. You can add a future date to see what it would save.</p>
      {saved && (
        <p style={{ margin: "0 0 12px" }}>
          <strong>Your prepayments save {rupees(saved.interest)} in interest{months > 0 ? ` and finish the loan ${months} month${months === 1 ? "" : "s"} early` : ""}.</strong> Bank prepayment charges aren't included.
        </p>
      )}
      <Tracker key={loan.id} hideReorder records={loan.prepayments || []} emptyMessage="No prepayments yet."
        setRecords={u => updateSlice("loans", prev => prev.map(l => (l.id === loan.id ? { ...l, prepayments: u(l.prepayments || []) } : l)))}
        columns={[
          { key: "date", label: "Date", type: "date", width: 120 },
          money("amount", "Amount (₹)"),
          { key: "effect", label: "What it does", type: "select", options: PREPAYMENT_EFFECTS, width: 150 },
          { key: "notes", label: "Notes", type: "textarea", width: 260 },
        ]}
        newRecord={() => ({ date: today, amount: "", effect: PREPAYMENT_EFFECTS[0], notes: "" })} />
    </div>
  );
}

function YearChart({ years, prepaid }) {
  const max = Math.max(...years.map(y => y.principal + y.interest));
  const step = Math.ceil(years.length / 8);
  return (
    <>
      <p className="ucc-chartread ucc-key"><span><i /> {prepaid ? "Principal and prepayments" : "Principal"}</span><span><i className="interest" /> Interest</span></p>
      <div className="ucc-years" aria-hidden="true">
        {years.map((y, i) => (
          <div key={y.year} title={`${y.year}: ${rupees(y.principal)} principal, ${rupees(y.interest)} interest`}>
            <span className="bar">
              {y.interest > 0 && <b className="interest" style={{ height: `${y.interest / max * 100}%` }} />}
              <b style={{ height: `${y.principal / max * 100}%` }} />
            </span>
            <span className="lab">{i % step === 0 ? y.year : ""}</span>
          </div>
        ))}
      </div>
      <details className="ucc-yeartable">
        <summary>See the numbers year by year</summary>
        <div style={{ overflowX: "auto" }}>
          <table className="ucc-table">
            <thead><tr><th>Year</th><th>{prepaid ? "Principal and prepayments" : "Principal"}</th><th>Interest</th><th>Owed at year end</th></tr></thead>
            <tbody>{years.map(y => <tr key={y.year}><td>{y.year}</td><td>{rupees(y.principal)}</td><td>{rupees(y.interest)}</td><td>{rupees(y.left)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function LoanDetails({ loans, today, ...rest }) {
  const [id, setId] = useState(null);
  const ready = loans.map(l => ({ loan: l, s: loanSchedule(l, today) })).filter(x => x.s);
  if (!ready.length) {
    return loans.length > 0 && <div className="ucc-card"><p className="ucc-tiny" style={{ margin: 0 }}>Fill in Borrowed, Interest, Months and First EMI on for a loan to see its charts and add prepayments here.</p></div>;
  }
  const { loan, s } = ready.find(x => x.loan.id === id) || ready.find(x => x.loan.status !== "Closed") || ready[0];
  const saved = prepaymentSavings(loan, today);
  return (
    <>
      {ready.length > 1 && (
        <label className="ucc-planinput" style={{ marginBottom: 14 }}>Show loan
          <select className="ucc-select" style={{ width: "auto" }} value={loan.id} onChange={e => setId(e.target.value)}>
            {ready.map(x => <option key={x.loan.id} value={x.loan.id}>{x.loan.lender || "Untitled loan"}</option>)}
          </select>
        </label>
      )}
      <div className="ucc-card">
        <h3>{loan.lender || "Untitled loan"}</h3>
        <Meter value={s.principalPaid} target={s.borrowed}>
          {s.paid} of {s.months} EMIs paid. {rupees(s.principalPaid)} of the {rupees(s.borrowed)} principal is paid back{s.prepaid > 0 ? `, including ${rupees(s.prepaid)} in prepayments` : ""}.
        </Meter>
        <Stats>
          <Stat value={rupees(s.emi)} label="EMI" />
          <Stat value={rupees(s.outstanding)} label="Principal still owed" />
          <Stat value={rupees(s.interestPaid)} label="Interest paid so far" />
          <Stat value={rupees(s.interestLeft)} label="Interest still to come" />
          <Stat value={rupees(s.borrowed + s.interestTotal)} label="You'll pay in total" />
        </Stats>
      </div>
      <Prepayments loan={loan} saved={saved} today={today} {...rest} />
      <div className="ucc-moneycols">
        <div className="ucc-card"><h3>How the loan goes down</h3><BalanceChart key={loan.id} schedule={s} plain={saved?.plain} /></div>
        <div className="ucc-card"><h3>What your EMIs pay for each year</h3><YearChart years={s.years} prepaid={!!saved} /></div>
      </div>
    </>
  );
}

function Loans({ db, updateSlice, today, Tracker }) {
  const l = financeSummary(db, today).loans;
  // Shows the calculated figure once there is one, and a box to type in until then.
  const calculated = (key, label, type, figure) => ({
    key, label, type: "custom", width: 130, noFilter: true,
    render: (rec, _onChange, updateRecord) => figure(rec) ??
      <input type={type} className="ucc-input" aria-label={label} style={{ width: type === "date" ? 140 : 115 }} value={rec[key] ?? ""} onChange={e => updateRecord({ [key]: e.target.value })} />,
  });
  const strong = text => <strong className="ucc-calc" title="Calculated">{text}</strong>;
  return (
    <>
      <Stats>
        <Stat value={rupees(l.outstanding)} label="Still owed" />
        <Stat value={rupees(l.emi)} label="EMIs each month" />
        <Stat value={l.count} label="Open loans" />
      </Stats>
      <div className="ucc-card">
        <h3>Loans</h3>
        <p className="ucc-tiny">Fill in Borrowed, Interest, Months and First EMI on. The EMI, amount still owed and end date are then calculated, assuming every EMI is paid on time. Add prepayments below the table. Don't write account numbers here.</p>
        <Tracker records={db.loans} setRecords={u => updateSlice("loans", u)}
          columns={[
            { key: "lender", label: "Loan", width: 170 },
            money("borrowed", "Borrowed (₹)"),
            { key: "rate", label: "Interest (% a year)", type: "number", width: 90 },
            { key: "months", label: "Months", type: "number", width: 80 },
            { key: "startDate", label: "First EMI on", type: "date", width: 120 },
            calculated("emi", "EMI (₹)", "number", r => { const e = loanSchedule(r, today)?.emi ?? emiFor(r); return e === null ? null : strong(rupees(e)); }),
            calculated("outstanding", "Still owed (₹)", "number", r => { const s = loanSchedule(r, today); return s && strong(rupees(s.outstanding)); }),
            calculated("endDate", "Ends on", "date", r => { const s = loanSchedule(r, today); return s && strong(dayName(s.endDate)); }),
            { key: "status", label: "Status", type: "select", options: ["Open", "Closed"], width: 95 },
            { key: "notes", label: "Notes", type: "textarea", width: 180 },
          ]}
          newRecord={() => ({ lender: "", borrowed: "", rate: "", months: "", startDate: "", emi: "", outstanding: "", endDate: "", status: "Open", notes: "" })} />
      </div>
      <LoanDetails loans={db.loans} today={today} updateSlice={updateSlice} Tracker={Tracker} />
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
