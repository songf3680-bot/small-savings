"use strict";

const assert = require("node:assert/strict");
const { toCents, totals, monthlySpending, isCalendarDay, localDay, accountBalance } = require("./app.js");

assert.deepEqual(["0", "0.01", "10.2", "01.09", "9999999.99", "1e3", "-3", "4.005", "10000000"]
  .map(toCents), [null, 1, 1020, 109, 999999999, null, null, null, null]);

const deposits = [{ amount: toCents("0.10") }, { amount: toCents("0.20") }];
assert.deepEqual(totals(deposits, 31), { saved: 30, remaining: 1, percent: 96 });
assert.deepEqual(totals(deposits, 30), { saved: 30, remaining: 0, percent: 100 });
assert.deepEqual(totals(deposits, 29), { saved: 30, remaining: 0, percent: 100 });
assert.deepEqual(totals(deposits.slice(1), 30), { saved: 20, remaining: 10, percent: 66 });

assert.equal(isCalendarDay("2028-02-29"), true);
assert.equal(isCalendarDay("2026-02-29"), false);
assert.equal(localDay(new Date(2026, 0, 1, 0, 5)), "2026-01-01");

const expenses = [
  { date: "2026-12-01", category: "餐饮", amount: 10 },
  { date: "2026-12-05", category: "交通", amount: 20 },
  { date: "2026-12-31", category: "餐饮", amount: 15 },
  { date: "2026-11-30", category: "餐饮", amount: 100 },
  { date: "2027-12-01", category: "餐饮", amount: 200 },
];
assert.deepEqual(monthlySpending(expenses, "2026-12"), {
  total: 45, count: 3, categories: [["餐饮", 25], ["交通", 20]],
});
assert.deepEqual(monthlySpending(expenses, "2026-01"), { total: 0, count: 0, categories: [] });

assert.equal(toCents("0.00", true), 0);
const checkpoint = { amount: 10000, day: "2026-12-05", since: "2026-12-05T01:00:00.000Z" };
const accountExpenses = [
  { account: "bank", amount: 1200, date: "2026-12-05", createdAt: "2026-12-05T02:00:00.000Z" },
  { account: "bank", amount: 500, date: "2026-12-05", createdAt: "2026-12-05T00:55:00.000Z" },
  { account: "bank", amount: 240, date: "2026-12-04", createdAt: "2026-12-05T02:05:00.000Z" },
  { account: "cash", amount: 300, date: "2026-12-05", createdAt: "2026-12-05T02:10:00.000Z" },
];
assert.equal(accountBalance(undefined, accountExpenses, "bank"), null);
assert.equal(accountBalance(checkpoint, accountExpenses, "bank"), 8800);
assert.equal(accountBalance(checkpoint, accountExpenses, "cash"), 9700);
assert.equal(accountBalance(checkpoint, accountExpenses.slice(1), "bank"), 10000);

console.log("金额、储蓄进度、月度支出和账户余额检查通过");
