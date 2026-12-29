import test from "node:test";
import assert from "node:assert/strict";
import { addMonths, financeSummary, rupees } from "../src/finance.js";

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
