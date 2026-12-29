import test from "node:test";
import assert from "node:assert/strict";
import { addMonths, emiFor, financeSummary, loanSchedule, rupees } from "../src/finance.js";

const empty = { expenses: [], weddingExpenses: [], savings: [], loans: [], emergencyFund: [], financePlan: {} };

test("months cross the year and rupees use Indian commas", () => {
  assert.deepEqual([addMonths("2027-01", -1), addMonths("2026-12", 1)], ["2026-12", "2027-01"]);
  assert.deepEqual([rupees(1234567), rupees(-500), rupees(0)], ["₹12,34,567", "−₹500", "₹0"]);
});
test("an empty finance section is all zeros, with no invented cover", () => {
  const s = financeSummary(empty, "2026-12-29");
  assert.deepEqual([s.spent, s.net, s.monthsCovered, s.wedding.nextDue], [0, 0, null, null]);
});
test("the dashboard adds up every tab", () => {
  const s = financeSummary({
    expenses: [
      { date: "2026-12-01", category: "Food", amount: "300" }, { date: "2026-12-05", category: "Rent", amount: "1000" }, { date: "2026-12-09", category: "Food", amount: "200" },
      { date: "2026-11-02", amount: "900" }, { date: "2026-10-02", amount: "1100" }, { date: "", amount: "50" },
    ],
    weddingExpenses: [
      { item: "Hall", estimated: "5000", paid: "2000", dueDate: "2027-02-01" }, { item: "Cards", estimated: "500", paid: "600", dueDate: "2027-01-01" },
      { item: "Photos", estimated: "1000", paid: "", dueDate: "2027-01-15" },
    ],
    savings: [{ amount: "3000", target: "8000" }, { amount: "1000" }],
    loans: [{ outstanding: "3000", emi: "500", status: "Open" }, { outstanding: "9000", emi: "900", status: "Closed" }, { outstanding: "100", emi: "" }],
    emergencyFund: [{ direction: "Put in", amount: "4000" }, { direction: "Taken out", amount: "1000" }],
    financePlan: { monthlyBudget: "2000", weddingBudget: "6000", emergencyMonths: "4" },
  }, "2026-12-29");
  assert.deepEqual([s.spent, s.byCategory[0], s.byCategory[1]], [1500, { label: "Rent", value: 1000 }, { label: "Food", value: 500 }]);
  assert.deepEqual([s.wedding.estimated, s.wedding.paid, s.wedding.left, s.wedding.nextDue.item], [6500, 2600, 4000, "Photos"]);
  assert.deepEqual([s.loans.outstanding, s.loans.emi, s.loans.count], [3100, 500, 2]);
  assert.deepEqual([s.savings, s.emergency, s.net], [4000, 3000, 3900]);
  assert.deepEqual(s.goals, { count: 1, saved: 3000, target: 8000 });
  // A usual month is the finished months (900, 1100), not half of December.
  assert.deepEqual([s.need, s.monthsCovered, s.emergencyTarget], [1500, 2, 6000]);
});

test("a loan's EMI, balance and interest are calculated", () => {
  // Known case: 1,00,000 at 12% a year for 12 months has an EMI of 8,884.88.
  const loan = { borrowed: "100000", rate: "12", months: "12", startDate: "2026-01-31" };
  assert.equal(emiFor(loan).toFixed(2), "8884.88");
  const s = loanSchedule(loan, "2026-02-28"); // the 31st falls on the 28th in February
  assert.deepEqual([s.paid, s.balances[1].toFixed(2), s.outstanding.toFixed(2)], [2, "92115.12", "84151.39"]);
  assert.ok(Math.abs(s.principalPaid + s.interestPaid - 2 * s.emi) < 0.01);
  assert.ok(Math.abs(s.years.reduce((t, y) => t + y.principal, 0) - 100000) < 0.01);
  assert.deepEqual([s.endDate, s.years.length], ["2026-12-31", 1]);
  assert.deepEqual([loanSchedule(loan, "2026-01-30").paid, loanSchedule(loan, "2025-06-01").paid, loanSchedule(loan, "2030-01-01").outstanding], [0, 0, 0]);
});
test("a no-cost EMI works, and missing details give no made-up answer", () => {
  assert.equal(emiFor({ borrowed: "12000", rate: "0", months: "12" }), 1000);
  assert.equal(emiFor({ borrowed: "12000", rate: "", months: "12" }), null);
  assert.equal(loanSchedule({ borrowed: "12000", rate: "0", months: "12", startDate: "" }, "2026-12-29"), null);
});
test("loan totals use the calculation, then typed figures, and drop finished loans", () => {
  const loans = [
    { borrowed: "12000", rate: "0", months: "12", startDate: "2026-12-01", emi: "9", outstanding: "9", status: "Open" },
    { borrowed: "12000", rate: "0", months: "12", startDate: "2020-01-01", status: "Open" }, { emi: "500", outstanding: "3000", status: "Open" },
  ];
  assert.deepEqual(financeSummary({ ...empty, loans }, "2026-12-29").loans, { count: 2, outstanding: 14000, emi: 1500 });
});
