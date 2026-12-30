"use strict";

// Prefer actual payments to subtotals. Leave uncertain amounts for manual review.
function parseReceipt(text, validators) {
  const { toCents, isCalendarDay } = validators;
  const lines = text.normalize("NFKC").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  // Do not concatenate quantity and price columns into a larger number.
  const joinWords = line => line.replace(/(\d)\s+(?=\d)/g, "$1|").replace(/\s/g, "");
  const amounts = new Set();
  let priority = 0;
  let date = "";
  for (const [i, line] of lines.entries()) {
    const compact = joinWords(line);
    const day = compact.match(/(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})(?!\d)/);
    if (!date && day && !/有效期|到期|开票/.test(compact)) {
      const value = day[1] + "-" + day[2].padStart(2, "0") + "-" + day[3].padStart(2, "0");
      if (isCalendarDay(value)) date = value;
    }
    if (/^(?:退款|退货|refund)|退款金额/i.test(compact)) return { amount: "", date };
    const label = compact.match(/实付(?:金额|款)?|实际(?:支付|付款)(?:金额)?|支付金额|amountpaid|grandtotal|合计(?:金额)?|总计|应付(?:金额)?|应收(?:金额)?|消费金额|总金额|amountdue|total/i);
    if (!label || /小计|优惠合计|节省|折扣合计|数量合计|总计件数|合计件数|合计数量|总计数量|积分合计|凭证号|单号|流水号|subtotal|total(?:items|qty|quantity|count|pieces)/i.test(compact)) continue;
    const rank = /实付|实际(?:支付|付款)|支付金额|amountpaid/i.test(label[0]) ? 2 : 1;
    if (rank < priority) continue;
    if (rank > priority) {
      amounts.clear();
      priority = rank;
    }
    let tail = compact.slice(label.index + label[0].length).replace(/^(?:\((?:元|人民币|CNY|RMB|[¥￥])\))?[:=]?/i, "");
    if (!tail) tail = joinWords(lines[i + 1] || "");
    const price = tail.match(/^(?:人民币|CNY|RMB)?[¥￥]?(\d{1,3}(?:,\d{3})+|\d{1,7})(\.\d{1,2})?元?(?:\([^0-9)]+\))?$/i);
    const cents = price && toCents(price[1].replace(/,/g, "") + (price[2] || ""));
    amounts.add(cents ? (cents / 100).toFixed(2) : "");
  }
  return { amount: amounts.size === 1 ? [...amounts][0] : "", date };
}

if (typeof module !== "undefined") {
  const app = require("./app.js");
  module.exports = { parseReceipt: (text) => parseReceipt(text, app) };
}

function setupReceipt(fillExpense) {
  const get = id => document.getElementById(id);
  const dialog = get("receipt-dialog");
  if (!dialog) return;
  const preview = get("receipt-preview");
  const review = get("receipt-review");
  const status = get("receipt-status");
  const total = get("receipt-total");
  const date = get("receipt-date");
  const manual = get("receipt-manual");
  let job = 0;
  let frame, timeout, idle, url, pending;
  let ready = false;
  let recognizing = false;

  function dispose() {
    clearTimeout(idle);
    frame?.remove();
    frame = null;
    pending = null;
    ready = false;
    recognizing = false;
  }

  // Warm up while the user takes a photo. Keep the sandbox isolated from the ledger.
  function prepare() {
    clearTimeout(idle);
    if (frame) return;
    frame = document.createElement("iframe");
    frame.hidden = true;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.src = "receipt-ocr.html?v=3";
    document.body.append(frame);
  }

  function recognize() {
    if (!pending || !ready) return;
    status.textContent = "正在识别金额和日期…";
    recognizing = true;
    frame.contentWindow.postMessage(pending, "*");
    pending = null;
  }

  function cancelScan() {
    job++;
    clearTimeout(timeout);
    manual.hidden = true;
    pending = null;
    // Never let an old response fill a newer receipt.
    if (recognizing) dispose();
  }

  function clearPhoto() {
    cancelScan();
    preview.hidden = review.hidden = true;
    preview.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
    url = null;
    status.textContent = "";
    review.reset();
    dialog.scrollTop = 0;
  }

  function display(text, error) {
    cancelScan();
    const result = parseReceipt(text, { toCents, isCalendarDay });
    total.value = result.amount;
    date.value = result.date || get("entry-date").value || localDay(new Date());
    status.textContent = (error || (result.amount ? "已识别金额，请核对。" : "未找到明确的实付金额，请手动填写。")) +
      (result.date ? "" : " 日期沿用记账页，请核对。");
    review.hidden = false;
    review.scrollIntoView({ block: "nearest" });
  }

  async function scan(file) {
    clearPhoto();
    const current = job;
    if (file.size > 20 * 1024 * 1024 || (file.type && !file.type.startsWith("image/"))) {
      status.textContent = "请选择 20 MB 以内的小票照片。";
      return;
    }
    prepare();
    manual.hidden = false;
    timeout = setTimeout(() => {
      dispose();
      display("", "识别超时，请手动填写或重试。");
    }, 45000);
    status.textContent = "正在读取照片…";
    try {
      url = URL.createObjectURL(file);
      preview.src = url;
      const photo = url;
      await preview.decode();
      // Keep the preview available even if the user skipped OCR during decoding.
      if (url === photo) preview.hidden = false;
      if (job !== current) return;
      status.textContent = ready ? "正在处理照片…" : "正在准备识别工具…";
      const canvas = document.createElement("canvas");
      // Limit work on large camera photos without shrinking long, narrow receipts twice.
      const { naturalWidth: w, naturalHeight: h } = preview;
      const scale = Math.min(1, 960 / Math.min(w, h), 2000 / Math.max(w, h));
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(preview, 0, 0, canvas.width, canvas.height);
      const image = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
      canvas.width = 0;
      if (job !== current) return;
      if (!image) throw new Error("Image conversion failed");
      pending = image;
      recognize();
    } catch {
      if (current === job) display("", "照片读取失败，请重拍或手动填写。");
    }
  }

  window.addEventListener("message", event => {
    if (!frame || event.source !== frame.contentWindow) return;
    if (event.data?.error) {
      dispose();
      if (!manual.hidden) display("", "识别失败，请检查网络或手动填写。");
    } else if (event.data?.ready) {
      ready = true;
      recognize();
    } else if (recognizing && typeof event.data?.text === "string") {
      recognizing = false;
      display(event.data.text);
    }
  });

  manual.onclick = () => display("", "请对照小票填写金额。");
  get("scan-receipt").onclick = () => {
    clearPhoto();
    dialog.showModal();
    prepare();
  };
  get("receipt-close").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    clearPhoto();
    if (ready) idle = setTimeout(dispose, 300000);
    else dispose();
  });
  for (const [button, input] of [["camera", "photo"], ["album", "file"]]) {
    const picker = get("receipt-" + input);
    get("receipt-" + button).onclick = () => picker.click();
    picker.onchange = () => {
      const file = picker.files[0];
      picker.value = "";
      if (file) scan(file);
    };
  }
  review.onsubmit = event => {
    event.preventDefault();
    if (review.hidden) return;
    if (!toCents(total.value) || !isCalendarDay(date.value)) {
      status.textContent = "请填写有效日期和大于 0 的金额，金额最多两位小数、整数最多七位。";
      (!toCents(total.value) ? total : date).focus();
      return;
    }
    fillExpense(total.value, date.value);
    dialog.close();
  };
}
