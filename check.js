"use strict";

const assert = require("node:assert/strict");
const { toCents, totals, spendingForPeriod, cashFlowForPeriod, isCalendarDay, localDay, entryTime, accountBalance, accountSummary, goalSaved, comparisonPeriods } = require("./app.js");

assert.deepEqual(["0", "0.01", "10.2", "01.09", "9999999.99", "1e3", "-3", "4.005", "10000000"]
  .map(toCents), [null, 1, 1020, 109, 999999999, null, null, null, null]);

assert.deepEqual(totals(30, 31), { saved: 30, remaining: 1, percent: 96 });
assert.deepEqual(totals(30, 30), { saved: 30, remaining: 0, percent: 100 });
assert.deepEqual(totals(30, 29), { saved: 30, remaining: 0, percent: 100 });
assert.deepEqual(totals(20, 30), { saved: 20, remaining: 10, percent: 66 });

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
assert.deepEqual(spendingForPeriod(expenses, "2026-12"), {
  total: 45, count: 3, categories: [["餐饮", 25], ["交通", 20]],
});
assert.deepEqual(spendingForPeriod(expenses, "2026-01"), { total: 0, count: 0, categories: [] });

const deposits = [
  { date: "2026-12-06", amount: 100 },
  { date: new Date(2026, 11, 1, 0, 15).toISOString(), amount: 25 },
  { date: new Date(2026, 10, 30, 23, 45).toISOString(), amount: 50 },
  { date: "2027-12-06", amount: 200 },
];
assert.deepEqual(cashFlowForPeriod(deposits, expenses, "2026-12"), {
  income: { total: 125, count: 2 },
  spending: { total: 45, count: 3, categories: [["餐饮", 25], ["交通", 20]] },
  net: 80,
});
assert.equal(cashFlowForPeriod([], expenses, "2026-12").net, -45);
assert.equal(cashFlowForPeriod(deposits, [], "2026-12").net, 125);
assert.equal(cashFlowForPeriod(deposits, expenses, "2026-01").net, 0);
assert.equal(cashFlowForPeriod(deposits, expenses, "2026").income.total, 175);
assert.equal(cashFlowForPeriod(deposits, expenses, "2026").spending.total, 145);
assert.deepEqual(comparisonPeriods(new Date(2027, 0, 31)), {
  month: "2027-01", previousMonth: "2026-12", year: "2027", previousYear: "2026",
});
assert.equal(comparisonPeriods(new Date(2026, 2, 31)).previousMonth, "2026-02");


assert.equal(toCents("0.00", true), 0);
const checkpoint = { amount: 10000, day: "2026-12-05", since: "2026-12-05T01:00:00.000Z" };
const accountExpenses = [
  { account: "bank", amount: 1200, date: "2026-12-05", createdAt: "2026-12-05T02:00:00.000Z" },
  { account: "bank", amount: 500, date: "2026-12-05", createdAt: "2026-12-05T00:55:00.000Z" },
  { account: "bank", amount: 240, date: "2026-12-04", createdAt: "2026-12-05T02:05:00.000Z" },
  { account: "cash", amount: 300, date: "2026-12-05", createdAt: "2026-12-05T02:10:00.000Z" },
];
const accountDeposits = [
  { account: "bank", amount: 1000, date: "2026-12-05", createdAt: "2026-12-05T02:00:00.000Z" },
  { account: "bank", amount: 700, date: "2026-12-05", createdAt: "2026-12-05T00:55:00.000Z" },
  { account: "bank", amount: 950, date: "2026-12-04", createdAt: "2026-12-05T02:05:00.000Z" },
  { amount: 500, date: "2026-12-05", createdAt: "2026-12-05T02:00:00.000Z" },
];
assert.equal(accountBalance(undefined, accountDeposits, accountExpenses, "bank"), null);
assert.equal(accountBalance(checkpoint, accountDeposits, accountExpenses, "bank"), 9800);
assert.equal(accountBalance(checkpoint, accountDeposits, accountExpenses, "cash"), 9700);
assert.equal(accountBalance(checkpoint, [], [], "bank"), 10000);
assert.deepEqual(accountSummary({ bank: checkpoint }, accountDeposits, accountExpenses, ["cash", "bank"]), {
  total: 9800, known: 1, names: ["bank"],
});
assert.deepEqual(accountSummary({}, accountDeposits, accountExpenses, ["cash", "bank"]), {
  total: 0, known: 0, names: [],
});
assert.equal(goalSaved(accountDeposits, { known: 1, total: 9800, names: ["bank"] }), 9800);
assert.equal(goalSaved(accountDeposits, { known: 0, total: 0, names: [] }), 3150);

// 透支仍显示真实余额，但进度不能小于零。
assert.deepEqual(totals(-30, 100), { saved: -30, remaining: 130, percent: 0 });
assert.equal(toCents("30"), 3000);
// 以实际时刻比较带时区的备份时间，不能直接比较字符串。
const offsetEntry = { account: "bank", amount: 3000, date: checkpoint.day, createdAt: "2026-12-05T08:59:59+08:00" };
assert.equal(accountBalance(checkpoint, [offsetEntry], [], "bank"), 10000);
assert.equal(accountBalance(checkpoint, [{ ...offsetEntry, createdAt: "2026-12-05T09:00:01+08:00" }], [], "bank"), 13000);
assert.ok(entryTime({ date: "2026-12-05", createdAt: "2026-12-05T01:05:00.000Z" }) >
  entryTime({ date: "2026-12-05", createdAt: "2026-12-05T09:00:01+08:00" }));
assert.equal(accountBalance(checkpoint, [{ account: "bank", amount: 2500, date: "2026-12-05T02:00:00.000Z" }], [], "bank"), 12500);

console.log("金额、储蓄进度、月度收支、账户余额与存入账户检查通过");

const { parseReceipt } = require("./receipt.js");
assert.deepEqual(parseReceipt("日期 2026年3月9日\n合计 40.00\n优惠 5\n实 付 金 额：￥３５．００"), {
  amount: "35.00", date: "2026-03-09",
});
assert.deepEqual(parseReceipt("2025/02/29\nTOTAL\n1,234.50"), { amount: "1234.50", date: "" });
assert.equal(parseReceipt("实付: 9元\n总计 25.00").amount, "9.00");
assert.equal(parseReceipt("应付（元）：0.01").amount, "0.01");
assert.equal(parseReceipt("合计: 35.00元\n优惠: 5.00元\n实际付款: 30.00元").amount, "30.00");
assert.equal(parseReceipt("合计: 35.00\n总计件数: 3").amount, "35.00");
assert.equal(parseReceipt("Total: 35.00\nTotal items: 3").amount, "35.00");
assert.equal(parseReceipt("实付：￥35.00\n实付凭证号：123456").amount, "35.00");
assert.equal(parseReceipt("合计: ¥35.00 (微信支付)").amount, "35.00");
assert.equal(parseReceipt("实付金额(RMB): 35.00").amount, "35.00");
assert.equal(parseReceipt("消费金额: 35.00").amount, "35.00");
assert.equal(parseReceipt("应收金额: 35.00").amount, "35.00");
for (const receipt of [
  "", "Subtotal 34.20", "实收 100\n找零 10", "优惠合计 10.50", "订单号 123456",
  "合计 1.00\n合计 2.00", "实付 0.00\n应付 10", "实付 -5.00", "退款\n合计 10.00",
  "实付 1.345", "合计 2 36.00", "总计 10000000", "实付 1,23.00", "实付金额: 35.00(2件)",
]) assert.equal(parseReceipt(receipt).amount, "", receipt);
console.log("小票金额与日期检查通过");
