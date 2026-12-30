"use strict";

const maxCents = 999_999_999;
const accountNames = { cash: "现金", bank: "银行卡" };

function toCents(value, allowZero = false) {
  if (!/^[0-9]{1,7}(\.[0-9]{1,2})?$/.test(value)) return null;
  const [yuan, fraction = ""] = value.split(".");
  const cents = Number(yuan) * 100 + Number(fraction.padEnd(2, "0"));
  return cents || (allowZero ? 0 : null);
}

function totals(saved, target) {
  return {
    saved,
    remaining: Math.max(0, target - saved),
    percent: Math.max(0, Math.min(100, Math.floor(saved * 100 / target))),
  };
}

function localDay(date) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return [year, month, day].join("-");
}

function isCalendarDay(day) {
  if (typeof day !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) return false;
  const date = new Date(day + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

function entryDay(date) {
  return date.includes("T") ? localDay(new Date(date)) : date;
}

function spendingForPeriod(expenses, period) {
  const categories = new Map();
  let total = 0;
  let count = 0;
  for (const { date, amount, category } of expenses) {
    if (!date.startsWith(period)) continue;
    categories.set(category, (categories.get(category) ?? 0) + amount);
    total += amount;
    count++;
  }
  return { total, count, categories: [...categories].sort((a, b) => b[1] - a[1]) };
}

function cashFlowForPeriod(deposits, expenses, period) {
  const income = { total: 0, count: 0 };
  for (const { date, amount } of deposits) {
    if (!entryDay(date).startsWith(period)) continue;
    income.total += amount;
    income.count++;
  }
  const spending = spendingForPeriod(expenses, period);
  return { income, spending, net: income.total - spending.total };
}

function comparisonPeriods(today) {
  const day = localDay(today);
  const lastMonth = new Date(today);
  lastMonth.setMonth(today.getMonth() - 1, 1);
  return {
    month: day.slice(0, 7),
    previousMonth: localDay(lastMonth).slice(0, 7),
    year: day.slice(0, 4),
    previousYear: String(today.getFullYear() - 1).padStart(4, "0"),
  };
}

function periodLabel(period) {
  const [year, month] = period.split("-");
  return month ? year + "年" + Number(month) + "月" : year + "年";
}

function isEntry(entry) {
  return Number.isInteger(entry?.amount) && entry.amount > 0 && entry.amount <= maxCents &&
    typeof entry.note === "string" && typeof entry.date === "string" &&
    (entry.createdAt === undefined || (typeof entry.createdAt === "string" && Number.isFinite(Date.parse(entry.createdAt)))) &&
    (isCalendarDay(entry.date) || (entry.date.includes("T") && Number.isFinite(Date.parse(entry.date))));
}

function entryTime(entry) {
  const time = Date.parse(entry.createdAt ?? (entry.date.includes("T") ? entry.date : ""));
  return Number.isFinite(time) ? time : 0;
}

function countsTowardBalance(entry, checkpoint) {
  const created = entryTime(entry);
  return entryDay(entry.date) >= checkpoint.day && created > 0 && created > Date.parse(checkpoint.since);
}

function accountBalance(checkpoint, deposits, expenses, account) {
  if (!checkpoint) return null;
  const later = entry => entry.account === account && countsTowardBalance(entry, checkpoint);
  const spent = expenses.reduce((balance, entry) =>
    later(entry) ? balance - entry.amount : balance, checkpoint.amount);
  return deposits.reduce((balance, entry) => later(entry) ? balance + entry.amount : balance, spent);
}

function accountSummary(checkpoints, deposits, expenses, ids) {
  let total = 0;
  let known = 0;
  const names = [];
  for (const id of ids) {
    const balance = accountBalance(checkpoints[id], deposits, expenses, id);
    if (balance === null) continue;
    total += balance;
    known++;
    names.push(id);
  }
  return { total, known, names };
}

function goalSaved(deposits, summary) {
  return summary.known ? summary.total : deposits.reduce((sum, deposit) => sum + deposit.amount, 0);
}

function enableNavOptics(nav) {
  const reflection = nav.querySelector(".nav-reflection");
  const optic = nav.querySelector(".lens-optics");
  const scene = document.createElement("canvas");
  const source = scene.getContext("2d");
  const reflected = reflection.getContext("2d");
  const distorted = optic.getContext("2d");
  if (!source || !reflected || !distorted) return () => {};
  const panels = [document.querySelector("main"), document.querySelector("footer")];
  const targets = "h1, h2, h3, p, dt, dd, strong, time, label, button, .record-meta span, .hero-art img";
  const visible = new Set();
  const scale = Math.min(1.5, window.devicePixelRatio);
  const range = document.createRange();
  let frame = 0;

  function paintScene() {
    frame = 0;
    if (nav.dataset.gesture) return;
    const bounds = reflection.getBoundingClientRect();
    const width = Math.round(bounds.width * scale);
    const height = Math.round(bounds.height * scale);
    if (!width || !height) return;
    if (scene.width !== width || scene.height !== height * 2) {
      scene.width = reflection.width = width;
      scene.height = height * 2;
      reflection.height = height;
    }
    const lensWidth = Math.round(optic.clientWidth * scale);
    const lensHeight = Math.round(optic.clientHeight * scale);
    if (optic.width !== lensWidth) optic.width = lensWidth;
    if (optic.height !== lensHeight) optic.height = lensHeight;

    source.resetTransform();
    source.clearRect(0, 0, width, height * 2);
    const bandTop = bounds.top - bounds.height;
    source.setTransform(scale, 0, 0, scale, -bounds.left * scale, -bandTop * scale);
    for (const element of visible) {
      const box = element.getBoundingClientRect();
      if (box.bottom < bandTop || box.top > bounds.bottom || box.right < bounds.left || box.left > bounds.right || !box.height) continue;
      if (element instanceof HTMLImageElement) {
        if (element.complete && element.naturalWidth) source.drawImage(element, box.left, box.top, box.width, box.height);
        continue;
      }
      const style = getComputedStyle(element);
      source.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
      source.fillStyle = style.color;
      source.textBaseline = "middle";
      for (const node of element.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.data.trim()) continue;
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        source.fillText(node.data.trim(), text.left, text.top + text.height / 2, text.width);
      }
    }

    reflected.setTransform(1, 0, 0, -1, 0, height);
    reflected.clearRect(0, 0, width, height);
    reflected.drawImage(scene, 0, 0, width, height, 0, 0, width, height);
  }

  function queueScene() {
    if (!frame && !nav.dataset.gesture) frame = requestAnimationFrame(paintScene);
  }
  const visibility = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    queueScene();
  });
  function observeContent() {
    visibility.disconnect();
    visible.clear();
    for (const panel of panels) for (const element of panel.querySelectorAll(targets)) visibility.observe(element);
    queueScene();
  }
  const changes = new MutationObserver(mutations => {
    // Existing elements stay observed across visibility and text changes.
    if (mutations.some(change => change.type === "childList" &&
        [...change.addedNodes, ...change.removedNodes].some(node => node.nodeType === Node.ELEMENT_NODE))) {
      observeContent();
    } else queueScene();
  });
  for (const panel of panels) changes.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  const appearance = new MutationObserver(queueScene);
  appearance.observe(nav, { attributes: true, attributeFilter: ["data-gesture"] });
  appearance.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  window.addEventListener("scroll", queueScene, { passive: true });
  window.addEventListener("resize", queueScene);
  document.addEventListener("load", queueScene, true);
  observeContent();

  return offset => {
    const { width, height } = optic;
    if (!width || !height) return;
    distorted.clearRect(0, 0, width, height);
    const center = (offset + 5) * scale + width / 2;
    const band = scene.height / 2;
    // Convex sampling enlarges the center and bends both axes more near the rounded edge.
    const sourceRow = t => band * (1.5 + 0.37 * t + 0.09 * t * t * t);
    for (let row = 0; row < 14; row++) {
      const y = Math.round(row / 14 * height);
      const next = Math.round((row + 1) / 14 * height);
      const t = (2 * row + 1) / 14 - 1;
      const span = width * (0.69 + 0.23 * t * t);
      const from = sourceRow(row / 7 - 1);
      const to = sourceRow((row + 1) / 7 - 1);
      distorted.drawImage(scene, center - span / 2, from, span, to - from, 0, y, width, next - y);
    }
  };
}

function enableNavGesture(nav, links) {
  let press = null;
  let suppressClick = false;
  let movementFrame = 0;
  const lens = nav.querySelector(".nav-lens");
  const icons = links.map(link => link.querySelector(".nav-icon"));
  const drawOptics = enableNavOptics(nav);

  function lensPosition(clientX) {
    return Math.max(0, Math.min(links.length - 1, (clientX - press.firstCenter) / press.width));
  }

  function paintLens() {
    movementFrame = 0;
    const position = lensPosition(press.clientX);
    const offset = position * press.width;
    lens.style.transform = "translate3d(" + offset + "px, 0, 0) scale(1.19, 1.35)";
    for (const [index, icon] of icons.entries()) {
      const distance = index - position;
      const influence = Math.max(0, 1 - Math.abs(distance));
      icon.style.transform = "translate3d(" + distance * influence * 18 + "px, 0, 0) scale(" + (1 + 0.22 * influence) + ")";
    }
    drawOptics(offset);
  }

  function moveLens(clientX) {
    press.clientX = clientX;
    if (!movementFrame) movementFrame = requestAnimationFrame(paintLens);
  }

  function liftLens(clientX) {
    clearTimeout(press.timer);
    press.held = true;
    nav.dataset.gesture = "hold";
    nav.setPointerCapture(press.id);
    moveLens(clientX);
  }

  function finishPress(destination) {
    const { id, timer } = press;
    press = null;
    clearTimeout(timer);
    cancelAnimationFrame(movementFrame);
    movementFrame = 0;
    if (destination) {
      suppressClick = true;
      nav.dataset.active = destination.dataset.view;
      if (window.location.hash !== destination.hash) window.location.hash = destination.hash;
    }
    delete nav.dataset.gesture;
    lens.style.removeProperty("transform");
    for (const icon of icons) icon.style.removeProperty("transform");
    if (nav.hasPointerCapture(id)) nav.releasePointerCapture(id);
  }

  nav.addEventListener("pointerdown", event => {
    if (press || !event.isPrimary || event.button !== 0 || !event.target.closest("[data-view]")) return;
    const tab = links[0].getBoundingClientRect();
    suppressClick = false;
    press = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      firstCenter: tab.left + tab.width / 2,
      width: tab.width,
      held: false,
      timer: setTimeout(() => liftLens(event.clientX), 180),
    };
    nav.dataset.gesture = "press";
  });

  nav.addEventListener("pointermove", event => {
    if (event.pointerId !== press?.id) return;
    if (press.held) {
      moveLens(event.clientX);
      return;
    }
    const horizontal = Math.abs(event.clientX - press.startX);
    const vertical = Math.abs(event.clientY - press.startY);
    if (vertical > 10 && vertical > horizontal) finishPress();
    else if (horizontal > 9 && horizontal > vertical) liftLens(event.clientX);
  });

  nav.addEventListener("pointerup", event => {
    if (event.pointerId !== press?.id) return;
    const bounds = nav.getBoundingClientRect();
    if (press.held && event.clientY >= bounds.top - 24 && event.clientY <= bounds.bottom + 24) {
      finishPress(links[Math.round(lensPosition(event.clientX))]);
    } else {
      suppressClick = press.held;
      finishPress();
    }
  });

  function cancelPress(event) {
    if (event.pointerId === press?.id) finishPress();
  }
  nav.addEventListener("pointercancel", cancelPress);
  nav.addEventListener("lostpointercapture", event => {
    if (event.target === nav) cancelPress(event);
  });
  nav.addEventListener("pointerleave", event => {
    if (event.target === nav && !press?.held) cancelPress(event);
  });
  nav.addEventListener("contextmenu", event => event.preventDefault());
  nav.addEventListener("dragstart", event => event.preventDefault());
  nav.addEventListener("click", event => {
    if (suppressClick && event.detail > 0) event.preventDefault();
  });
}

if (typeof module !== "undefined") module.exports = {
  toCents, totals, isCalendarDay, localDay, entryTime, accountBalance, accountSummary, goalSaved,
  spendingForPeriod, cashFlowForPeriod, comparisonPeriods,
};
if (typeof document !== "undefined") start();

function start() {
  const key = "small-savings.v1";
  const initial = { name: "我的小目标", target: 100000, deposits: [], expenses: [], accounts: {} };
  const currency = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });
  const money = cents => currency.format(cents / 100).replace("￥", "¥");
  const signedMoney = cents => (cents < 0 ? "−" : cents > 0 ? "+" : "") + money(Math.abs(cents));
  const date = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" });
  const byId = id => document.getElementById(id);
  const amount = byId("amount");
  const note = byId("note");
  const records = byId("records");
  const depositForm = byId("deposit-form");
  const feedback = byId("entry-feedback");
  const entryDate = byId("entry-date");
  const category = byId("category");
  const categories = Array.from(category.options, option => option.value);
  const payment = byId("payment-account");
  const depositAccount = byId("deposit-account");
  const accountsDialog = byId("accounts-dialog");
  const setupAccount = byId("setup-account");
  const accountIds = Object.keys(accountNames);
  const filter = byId("history-filter");
  const kind = depositForm.elements.kind;
  const dialog = byId("goal-dialog");
  const goalForm = byId("goal-form");
  const name = byId("name");
  const target = byId("goal-amount");
  const nav = byId("app-nav");
  const views = {
    home: byId("home-view"),
    entry: byId("entry-view"),
    compare: byId("compare-view"),
  };
  const viewLinks = Array.from(nav.querySelectorAll("[data-view]"));
  const comparisonTemplate = byId("comparison-table");
  const homeScreenApp = navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  let data = initial;

  function showView(moveFocus = false) {
    const hash = window.location.hash;
    const entryAnchors = ["#deposit", "#history", "#tips"];
    const active = hash === "#compare" ? "compare" : entryAnchors.includes(hash) ? "entry" : "home";
    for (const [name, panel] of Object.entries(views)) panel.hidden = name !== active;
    nav.dataset.active = active;
    for (const link of viewLinks) {
      if (link.dataset.view === active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (!moveFocus) return;
    if (hash === "#history" || hash === "#tips") {
      byId(hash.slice(1)).scrollIntoView();
      return;
    }
    window.scrollTo(0, 0);
    views[active].querySelector("h1, h2").focus({ preventScroll: true });
  }

  function openHome() {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    showView();
    window.scrollTo(0, 0);
  }

  function resumeHome() {
    if (homeScreenApp && nav.dataset.active !== "home" && !byId("receipt-dialog")?.open && !accountsDialog.open && !dialog.open) openHome();
  }

  function load() {
    const raw = localStorage.getItem(key);
    return raw === null ? initial : validateLedger(JSON.parse(raw));
  }

  function validateLedger(value) {
    const { deposits, expenses = [], accounts = {} } = value ?? {};
    if (typeof value?.name !== "string" || !value.name.trim() || !Number.isInteger(value.target) ||
        value.target < 1 || value.target > maxCents || !Array.isArray(deposits) || !deposits.every(entry =>
          isEntry(entry) && (entry.account === undefined || Object.hasOwn(accountNames, entry.account))) ||
        !Array.isArray(expenses) || !expenses.every(entry =>
          isEntry(entry) && isCalendarDay(entry.date) && categories.includes(entry.category) &&
          (entry.account === undefined || Object.hasOwn(accountNames, entry.account))) ||
        !accounts || typeof accounts !== "object" || Array.isArray(accounts) ||
        !Object.entries(accounts).every(([id, checkpoint]) => Object.hasOwn(accountNames, id) &&
          Number.isInteger(checkpoint?.amount) && checkpoint.amount >= 0 && checkpoint.amount <= maxCents &&
          isCalendarDay(checkpoint.day) && typeof checkpoint.since === "string" && Number.isFinite(Date.parse(checkpoint.since)))) {
      throw new Error("Invalid ledger data");
    }
    return { ...value, name: value.name.trim(), expenses, accounts };
  }

  function refresh() {
    try {
      data = load();
      byId("storage-note").textContent = "余额和记录保存在当前浏览器";
    } catch {
      byId("storage-note").textContent = "暂时无法读取记录，请检查浏览器的存储设置。";
    }
    render();
  }

  function announce(message) {
    byId("status").textContent = message;
  }

  function showMessage(error, message = "") {
    error.textContent = message;
    error.hidden = !message;
  }

  function apply(getNext, error, message) {
    try {
      const next = getNext();
      localStorage.setItem(key, JSON.stringify(next));
      data = next;
      byId("storage-note").textContent = "余额和记录保存在当前浏览器";
    } catch {
      showMessage(error, "未能保存，请检查浏览器的存储设置后重试。");
      return false;
    }
    showMessage(error);
    render();
    announce(message);
    return true;
  }

  function render() {
    const summary = accountSummary(data.accounts, data.deposits, data.expenses, accountIds);
    const { saved, remaining, percent } = totals(goalSaved(data.deposits, summary), data.target);
    byId("goal-name").textContent = data.name;
    byId("saved").textContent = money(saved);
    byId("target").textContent = money(data.target);
    byId("progress").value = percent;
    byId("percent").textContent = percent + "%";
    byId("remaining").textContent = remaining ? "距离目标还差 " + money(remaining) : "目标已达成！";
    byId("saved-source").textContent = !summary.known
      ? "还没登记账户余额，先按存入记录计算"
      : summary.known === accountIds.length
        ? "余额合计就是已存，记支出和存钱都会同步更新"
        : "已计入" + summary.names.map(id => accountNames[id]).join("、") + "余额";

    renderAccounts();
    renderMonth();
    renderRecords();
  }

  function renderAccounts() {
    const known = [];
    for (const id of accountIds) {
      const balance = accountBalance(data.accounts[id], data.deposits, data.expenses, id);
      const unset = balance === null;
      for (const select of [payment, depositAccount]) {
        const option = select.querySelector('option[value="' + id + '"]');
        option.disabled = unset;
        option.textContent = accountNames[id] + (unset ? "（先设置余额）" : "");
      }
      byId("balance-" + id).textContent = unset ? "未设置" : money(balance);
      if (!unset) known.push(balance);
    }
    if (setupAccount) setupAccount.hidden = known.length > 0;
    pickAccount(payment);
    pickAccount(depositAccount);
    byId("balance-total-label").textContent = known.length === 1 ? "已设账户合计" : "余额合计";
    byId("balance-total").textContent = known.length ? money(known.reduce((sum, value) => sum + value, 0)) : "—";
  }

  function renderMonth() {
    const { month, previousMonth, year, previousYear } = comparisonPeriods(new Date());
    const summarize = period => cashFlowForPeriod(data.deposits, data.expenses, period);
    const currentMonth = summarize(month);
    const { income, spending, net } = currentMonth;
    byId("month-label").textContent = periodLabel(month);

    const scale = Math.max(income.total, spending.total, 1);
    for (const [name, summary] of [["income", income], ["spending", spending]]) {
      byId("month-" + name).textContent = money(summary.total);
      byId("month-" + name + "-count").textContent = summary.count + " 笔";
      const bar = byId("month-" + name + "-bar");
      bar.max = scale;
      bar.value = summary.total;
    }
    const netTotal = byId("month-net");
    netTotal.textContent = signedMoney(net);
    netTotal.classList.toggle("deficit", net < 0);

    byId("month-empty").hidden = spending.count > 0;
    byId("categories").replaceChildren(...spending.categories.map(([label, cents]) => {
      const row = document.createElement("li");
      row.innerHTML = '<div class="category-amount"><span></span><strong></strong></div><progress></progress>';
      row.querySelector("span").textContent = label;
      row.querySelector("strong").textContent = money(cents);
      const bar = row.querySelector("progress");
      bar.max = spending.total;
      bar.value = cents;
      bar.setAttribute("aria-label", label + "占本月支出的比例");
      return row;
    }));

    const monthCard = byId("month-comparison");
    const yearCard = byId("year-comparison");
    renderComparison(monthCard, [
      { label: "本月", period: month, flow: currentMonth },
      { label: "上月", period: previousMonth, flow: summarize(previousMonth) },
    ]);
    renderComparison(yearCard, [
      { label: "本年", period: year, flow: summarize(year) },
      { label: "上年", period: previousYear, flow: summarize(previousYear) },
    ]);
    byId("comparison-empty").hidden = !monthCard.hidden || !yearCard.hidden;
  }

  function renderComparison(card, periods) {
    const [current, previous] = periods.map(period => period.flow);
    card.hidden = previous.income.count === 0 && previous.spending.count === 0;
    card.querySelector("table")?.remove();
    if (card.hidden) return;

    const table = comparisonTemplate.content.firstElementChild.cloneNode(true);
    table.setAttribute("aria-labelledby", card.getAttribute("aria-labelledby"));
    table.querySelectorAll("thead th").forEach((heading, column) => {
      const { label, period } = periods[column];
      heading.querySelector("[data-label]").textContent = label;
      heading.querySelector("[data-period]").textContent = periodLabel(period);
    });

    const amounts = [
      [current.income.total, previous.income.total],
      [current.spending.total, previous.spending.total],
      [current.net, previous.net],
    ];
    table.querySelectorAll("tbody tr").forEach((row, index) => {
      const values = amounts[index];
      const scale = Math.max(...values, 1);
      row.querySelectorAll("td").forEach((cell, column) => {
        const value = values[column];
        const total = cell.querySelector("strong");
        const bar = cell.querySelector("progress");
        total.textContent = bar ? money(value) : signedMoney(value);
        total.classList.toggle("deficit", value < 0);
        if (bar) {
          bar.max = scale;
          bar.value = value;
        }
      });
    });
    card.append(table);
  }

  function renderRecords() {
    const groups = filter.value === "all" ? ["expenses", "deposits"] : [filter.value];
    const entries = groups.flatMap(group => data[group].map(entry => ({
      group, entry, day: entryDay(entry.date),
    })));
    entries.sort((a, b) => b.day.localeCompare(a.day) ||
      (entryTime(b.entry) - entryTime(a.entry)) ||
      (b.entry.createdAt ?? b.entry.date).localeCompare(a.entry.createdAt ?? a.entry.date));
    byId("record-count").textContent = "共 " + entries.length + " 笔";
    byId("empty").hidden = entries.length > 0;
    byId("empty").textContent = filter.value === "all" ? "这里还没有账单。" : "暂无这类记录。";
    const rows = document.createDocumentFragment();
    entries.forEach(({ group, entry, day }, index) => {
      const expense = group === "expenses";
      const categoryLabel = expense ? entry.category : "收入 / 存入";
      const row = document.createElement("li");
      row.className = "record";
      row.innerHTML = '<div><h3></h3><span class="record-meta"><span></span><time></time></span></div><strong></strong><button class="icon-button" type="button">×</button>';
      const label = entry.note || categoryLabel;
      row.querySelector("h3").textContent = label;
      const details = [entry.note ? categoryLabel : "", accountNames[entry.account]].filter(Boolean);
      row.querySelector(".record-meta span").textContent = details.length ? details.join(" · ") + " · " : "";
      const time = row.querySelector("time");
      time.dateTime = day;
      time.textContent = date.format(new Date(day + "T12:00:00"));
      const amount = row.querySelector("strong");
      amount.textContent = (expense ? "−" : "+") + money(entry.amount);
      amount.classList.toggle("expense", expense);
      amount.setAttribute("aria-label", (expense ? "支出" : "收入") + money(entry.amount));
      const remove = row.querySelector("button");
      remove.setAttribute("aria-label", "删除第 " + (index + 1) + " 笔记录，" + label);
      remove.addEventListener("click", () => {
        if (!window.confirm("删除这笔 " + money(entry.amount) + " 的记录？")) return;
        const updated = apply(() => {
          const current = load();
          const match = current[group].findIndex(item => item.date === entry.date &&
            item.amount === entry.amount && item.note === entry.note && item.category === entry.category &&
            item.createdAt === entry.createdAt && item.account === entry.account);
          return { ...current, [group]: current[group].filter((_, position) => position !== match) };
        }, byId("history-error"), "已删除这笔记录");
        if (updated) (records.children[index]?.querySelector("button") ||
          records.lastElementChild?.querySelector("button") || byId("history-heading")).focus();
      });
      rows.append(row);
    });
    records.replaceChildren(rows);
  }

  function pickAccount(select) {
    if (select.dataset.chosen && select.value && !select.selectedOptions[0]?.disabled) return;
    delete select.dataset.chosen;
    select.value = "";
    for (const option of select.options) {
      if (option.value && !option.disabled) {
        select.value = option.value;
        return;
      }
    }
  }

  function updateEntryType() {
    const expense = kind.value === "expenses";
    byId("category-field").hidden = !expense;
    category.disabled = !expense;
    const incomeCategory = byId("income-category");
    if (incomeCategory) incomeCategory.hidden = expense;
    byId("account-field").hidden = !expense;
    payment.disabled = !expense;
    byId("deposit-account-field").hidden = expense;
    depositAccount.disabled = expense;
    if (!expense) pickAccount(depositAccount);
    note.placeholder = expense ? "备注（选填），例如：早餐" : "备注（选填），例如：零花钱";
    byId("entry-submit").textContent = expense ? "记下支出" : "记下收入";
    showMessage(byId("deposit-error"));
    showMessage(feedback);
  }

  let today = localDay(new Date());
  entryDate.value = today;
  function syncDay() {
    const current = localDay(new Date());
    if (current === today) return;
    if (entryDate.value === today) entryDate.value = current;
    today = current;
    renderMonth();
  }
  window.addEventListener("focus", syncDay);
  window.setInterval(syncDay, 60000);
  filter.addEventListener("change", renderRecords);
  amount.addEventListener("input", () => showMessage(feedback));
  for (const input of kind) input.addEventListener("change", updateEntryType);
  for (const select of [payment, depositAccount]) {
    select.addEventListener("change", () => {
      select.dataset.chosen = "1";
      showMessage(byId("deposit-error"));
    });
  }
  document.querySelector(".hero a").addEventListener("click", () => {
    kind.value = "expenses";
    updateEntryType();
  });

  for (const button of document.querySelectorAll("[data-amount]")) {
    button.addEventListener("click", () => {
      amount.value = button.dataset.amount;
      if (!window.matchMedia("(pointer: coarse)").matches) amount.focus();
      showMessage(byId("deposit-error"));
      showMessage(feedback);
    });
  }

  depositForm.addEventListener("submit", event => {
    event.preventDefault();
    const cents = toCents(amount.value);
    const error = byId("deposit-error");
    showMessage(feedback);
    if (!cents) {
      showMessage(error, "请输入大于 0 的金额，最多两位小数。");
      amount.focus();
      return;
    }
    syncDay();
    if (!isCalendarDay(entryDate.value)) {
      showMessage(error, "请选择有效的日期。");
      entryDate.focus();
      return;
    }
    const group = kind.value;
    const expense = group === "expenses";
    const account = expense ? payment.value : depositAccount.value;
    if (!account) {
      showMessage(error, accountIds.some(id => data.accounts[id])
        ? "先选一下" + (expense ? "付款" : "存入") + "账户。"
        : "请先设置银行卡或现金余额，余额为 0 也可以。");
      return;
    }
    const entry = { amount: cents, note: note.value.trim(), date: entryDate.value, createdAt: new Date().toISOString(), account };
    if (expense) entry.category = category.value;
    const checkpoint = data.accounts[entry.account];
    const previous = checkpoint && !countsTowardBalance(entry, checkpoint);
    const destination = expense ? "" : " 到" + accountNames[entry.account];
    const message = (expense ? "已记下支出 " : "已存入 ") + money(cents) + destination + (previous ? "（早于余额更新）" : "");
    if (apply(() => {
      const current = load();
      if (!current.accounts[account]) throw new Error("Account no longer available");
      return { ...current, [group]: [entry, ...current[group]] };
    }, error, message)) {
      showMessage(feedback, message);
      if (filter.value !== "all" && filter.value !== group) {
        filter.value = "all";
        renderRecords();
      }
      amount.value = "";
      note.value = "";
      entryDate.value = today;
      if (!window.matchMedia("(pointer: coarse)").matches) amount.focus();
    }
  });

  setupAccount?.addEventListener("click", () => byId("edit-accounts").click());
  byId("edit-accounts").addEventListener("click", () => {
    for (const id of accountIds) {
      const input = byId("current-" + id);
      const balance = accountBalance(data.accounts[id], data.deposits, data.expenses, id);
      input.value = "";
      input.placeholder = balance === null ? "输入当前余额" : "账本余额 " + money(balance);
    }
    showMessage(byId("accounts-error"));
    accountsDialog.showModal();
    if (!window.matchMedia("(pointer: coarse)").matches) byId("current-bank").focus();
  });

  byId("close-accounts").addEventListener("click", () => accountsDialog.close());

  byId("accounts-form").addEventListener("submit", event => {
    event.preventDefault();
    const error = byId("accounts-error");
    const now = new Date();
    const updates = {};
    for (const id of accountIds) {
      const input = byId("current-" + id);
      if (input.value === "") continue;
      const amount = toCents(input.value, true);
      if (amount === null) {
        showMessage(error, "请输入大于或等于 0 的金额，最多两位小数。");
        input.focus();
        return;
      }
      updates[id] = { amount, day: localDay(now), since: now.toISOString() };
    }
    if (!Object.keys(updates).length) {
      showMessage(error, "请填写至少一个账户的当前余额。");
      return;
    }
    if (apply(() => {
      const current = load();
      return { ...current, accounts: { ...current.accounts, ...updates } };
    }, error, "账户余额已更新")) {
      showMessage(byId("deposit-error"));
      accountsDialog.close();
    }
  });

  byId("edit-goal").addEventListener("click", () => {
    name.value = data.name;
    target.value = (data.target / 100).toFixed(2);
    showMessage(byId("goal-error"));
    dialog.showModal();
    if (!window.matchMedia("(pointer: coarse)").matches) name.select();
  });

  byId("close-dialog").addEventListener("click", () => dialog.close());

  goalForm.addEventListener("submit", event => {
    event.preventDefault();
    const title = name.value.trim();
    const cents = toCents(target.value);
    const error = byId("goal-error");
    if (!title || !cents) {
      showMessage(error, title ? "请输入大于 0 的金额，最多两位小数。" : "请输入目标名称。");
      (title ? target : name).focus();
      return;
    }
    if (apply(() => ({ ...load(), name: title, target: cents }), error, "储蓄目标已更新")) dialog.close();
  });

  const backupFile = byId("backup-file");
  const backupError = byId("backup-error");
  byId("export-backup").addEventListener("click", () => {
    try {
      const backup = JSON.stringify({ format: key, ledger: load() }, null, 2);
      const url = URL.createObjectURL(new Blob([backup], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "账本-" + localDay(new Date()) + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showMessage(backupError);
      announce("已导出账本备份");
    } catch {
      showMessage(backupError, "暂时无法读取账本，未导出备份。");
    }
  });

  byId("import-backup").addEventListener("click", () => backupFile.click());
  backupFile.addEventListener("change", async () => {
    const file = backupFile.files[0];
    backupFile.value = "";
    if (!file) return;
    showMessage(backupError);
    let ledger;
    try {
      const backup = JSON.parse(await file.text());
      if (backup?.format !== key) throw new Error("Unknown backup format");
      ledger = validateLedger(backup.ledger);
    } catch {
      showMessage(backupError, "无法读取这份备份，请选择从账本导出的 JSON 文件。");
      return;
    }
    let existing;
    try {
      existing = localStorage.getItem(key);
    } catch {
      showMessage(backupError, "暂时无法访问账本，请检查浏览器的存储设置。");
      return;
    }
    if (existing !== null && !window.confirm("导入会替换当前浏览器里的账本。确认导入？")) return;
    apply(() => ledger, backupError, "账本已导入");
  });

  const tips = [
    ["先定一个小目标", "把想存的总金额拆成每周的小份。每周能存多少，就先定多少。"],
    ["出门前看一眼家里有什么", "已有的水杯、零食或文具，先用起来，再决定需不需要买新的。"],
    ["把想买的东西先放一天", "遇到计划外的东西，先写进愿望清单。第二天还想要，再看看它值不值得用掉这笔钱。"],
  ];
  let tipIndex = 0;
  byId("next-tip").addEventListener("click", () => {
    const [title, description] = tips[tipIndex];
    document.querySelector(".tip h3").textContent = title;
    document.querySelector(".tip p").textContent = description;
    tipIndex = (tipIndex + 1) % tips.length;
    announce(title);
  });

  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) refresh();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    syncDay();
    resumeHome();
    refresh();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) { syncDay(); resumeHome(); refresh(); }
  });
  window.addEventListener("hashchange", () => showView(true));
  enableNavGesture(nav, viewLinks);
  if (typeof setupReceipt === "function") {
    setupReceipt((total, day) => {
      kind.value = "expenses";
      updateEntryType();
      amount.value = total;
      entryDate.value = day;
      showMessage(feedback, "已填入小票，请核对后记下支出。");
    });
  } else {
    byId("scan-receipt")?.setAttribute("hidden", "");
  }
  const reloaded = performance.getEntriesByType?.("navigation")[0]?.type === "reload";
  if (homeScreenApp && !reloaded) openHome();
  else showView();
  updateEntryType();
  refresh();
}
