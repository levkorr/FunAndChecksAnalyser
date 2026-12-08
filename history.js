"use strict";

const day = 86_400_000;
const fullDate = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeZone: "Europe/Moscow" });
const shortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "Europe/Moscow" });
const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const empty = "—";

function snapshotRows(rows) {
  const counts = new Map();
  return new Map(rows.map(row => {
    const identity = row.studentId ?? row.id ?? JSON.stringify(row);
    const count = counts.get(identity) ?? 0;
    counts.set(identity, count + 1);
    return [JSON.stringify([identity, count]), row];
  }));
}

function dateLabel(date, formatter = fullDate) {
  return formatter.format(new Date(date));
}

function compare(before, after, hasBaseline) {
  return Array.from(new Set([...after.keys(), ...before.keys()]), key => {
    const previous = before.get(key);
    const current = after.get(key);
    const points = current?.totalPoints;
    const baseline = previous ? previous.totalPoints : 0;
    const delta = hasBaseline && Number.isFinite(points) && Number.isFinite(baseline)
      ? points - baseline : null;
    const movement = hasBaseline && previous?.rank > 0 && current?.rank > 0
      ? previous.rank - current.rank : 0;
    return { key, previous, current, delta, movement };
  }).sort((a, b) => {
    const rank = row => row?.rank > 0 ? row.rank : Infinity;
    return rank(a.current) - rank(b.current)
      || (b.current?.totalPoints ?? -Infinity) - (a.current?.totalPoints ?? -Infinity)
      || (a.current ?? a.previous).fullName?.localeCompare((b.current ?? b.previous).fullName ?? "", "ru")
      || 0;
  });
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  return node;
}

function signed(value) {
  return value === null ? empty : value > 0 ? "+" + number.format(value) : number.format(value);
}

function direction(value) {
  return value > 0 ? "positive" : value < 0 ? "negative" : "muted";
}

function drawChart(canvas, samples) {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);

  const plot = { left: 45, right: width - 18, top: 16, bottom: height - 30 };
  const scores = samples.map(sample => sample.points);
  const minimum = Math.min(...scores);
  const maximum = Math.max(...scores);
  const low = Math.floor(minimum);
  const step = Math.max(1, Math.ceil((maximum - low) / 3));
  const high = low + 3 * step;
  const y = points => plot.bottom - (points - low) * (plot.bottom - plot.top) / (high - low);
  const first = Date.parse(samples[0].date);
  const last = Date.parse(samples.at(-1).date);
  const x = date => first === last ? (plot.left + plot.right) / 2
    : plot.left + (Date.parse(date) - first) * (plot.right - plot.left) / (last - first);

  ctx.font = "12px system-ui, sans-serif";
  ctx.fillStyle = "#b8b8b8";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.strokeStyle = "#555";
  ctx.setLineDash([3, 4]);
  for (let line = 0; line <= 3; line++) {
    const value = low + step * line;
    const position = y(value);
    ctx.fillText(number.format(value), plot.left - 8, position);
    ctx.beginPath();
    ctx.moveTo(plot.left, position);
    ctx.lineTo(plot.right, position);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = "#66a2f1";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const { date, points } of samples) ctx.lineTo(x(date), y(points));
  ctx.stroke();
  if (samples.length <= 80) {
    ctx.fillStyle = "#66a2f1";
    for (const { date, points } of samples) {
      ctx.beginPath();
      ctx.arc(x(date), y(points), 3.5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  ctx.fillStyle = "#b8b8b8";
  ctx.textAlign = "center";
  const labelCount = Math.min(samples.length, Math.max(2, Math.floor(width / 135)));
  for (let index = 0; index < labelCount; index++) {
    const sample = samples[Math.round(index * (samples.length - 1) / Math.max(1, labelCount - 1))];
    const label = dateLabel(sample.date, shortDate);
    const halfWidth = ctx.measureText(label).width / 2;
    const position = Math.max(halfWidth, Math.min(width - halfWidth, x(sample.date)));
    ctx.fillText(label, position, height - 9);
  }
}

async function showHistory() {
  const response = await fetch("history.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("History download failed");
  const history = await response.json();
  const dates = Object.keys(history).sort();
  const byDate = new Map(dates.map(date => [date, snapshotRows(history[date].rows)]));
  const get = id => document.getElementById(id);
  const status = get("status");
  if (!dates.length) {
    status.textContent = "История пока пуста. Здесь появятся данные после первой выгрузки.";
    return;
  }

  const before = get("before");
  const after = get("after");
  const group = get("group");
  const search = get("search");
  const table = get("students");
  const canvas = get("chart");
  const buttons = [...document.querySelectorAll("[data-period]")];
  const latest = dates.at(-1);
  let period = "1";
  let selectedKey;
  let samples = [];
  for (const date of dates) {
    before.add(new Option(dateLabel(date), date));
    after.add(new Option(dateLabel(date), date));
  }
  after.value = latest;
  before.value = dates.at(-2) ?? latest;

  function selectedDates() {
    if (period === "custom") return [before.value, after.value].sort();
    const cutoff = Date.parse(latest) - Number(period) * day;
    const baseline = dates.findLast(date => Date.parse(date) <= cutoff) ?? dates[0];
    return [baseline, latest];
  }

  function showStudent(entry, start, end) {
    selectedKey = entry?.key;
    for (const row of table.rows) {
      const selected = Boolean(entry) && row.dataset.key === entry.key;
      row.setAttribute("aria-current", String(selected));
      row.querySelector("button")?.setAttribute("aria-pressed", String(selected));
    }
    get("student-panel").hidden = !entry;
    if (!entry) {
      samples = [];
      return;
    }
    const student = entry?.current ?? entry?.previous;
    const name = student?.fullName ?? student?.name ?? "";
    get("selected-name").textContent = name || "Результаты студента";
    const snapshotDate = entry.current ? end : start;
    const score = Number.isFinite(student.totalPoints) ? number.format(student.totalPoints) + " баллов" : "";
    get("student-summary").textContent = [student.groupName, score, dateLabel(snapshotDate)].filter(Boolean).join(" · ");
    const tasks = new Map((history[snapshotDate].taskHeaders ?? []).map(task => [String(task.taskId), task.taskName]));
    const results = Object.entries(student.results ?? {});
    get("results-empty").hidden = results.length !== 0;
    get("results-list").replaceChildren(...results.map(([id, result]) => {
      const item = element("li", "");
      item.append(element("span", tasks.get(id) || `Задание № ${id}`),
        element("strong", result?.displayValue ?? empty));
      return item;
    }));
    samples = dates.filter(date => date >= start && date <= end)
      .map(date => ({ date, points: byDate.get(date).get(selectedKey)?.totalPoints }))
      .filter(sample => Number.isFinite(sample.points));
    const message = get("chart-message");
    message.hidden = samples.length > 1;
    message.textContent = samples.length === 1
      ? "Для динамики понадобится ещё один снимок с баллами студента."
      : "За выбранный период нет баллов для графика.";
    canvas.hidden = samples.length === 0;
    if (samples.length) {
      canvas.setAttribute("aria-label", "Баллы по датам. " + samples.map(sample =>
        `${dateLabel(sample.date)} — ${number.format(sample.points)}`).join(", "));
      drawChart(canvas, samples);
    }
    const details = get("details");
    const versions = get("versions");
    versions.replaceChildren();
    details.hidden = !entry || start === end || JSON.stringify(entry.previous) === JSON.stringify(entry.current);
    if (details.hidden) return;
    for (const [label, row] of [["Было", entry.previous], ["Стало", entry.current]]) {
      const panel = element("div", "");
      panel.append(element("h2", label), element("pre", row ? JSON.stringify(row, null, 2) : empty));
      versions.append(panel);
    }
  }

  function render() {
    const [start, end] = selectedDates();
    const hasBaseline = start !== end;
    const entries = compare(byDate.get(start), byDate.get(end), hasBaseline);
    const rowFor = entry => entry.current ?? entry.previous;
    const groups = [...new Set(entries.map(entry => rowFor(entry).groupName).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, "ru", { numeric: true }));
    const previousGroup = group.value;
    group.replaceChildren(new Option("Все группы", ""), ...groups.map(name => new Option(name, name)));
    if (groups.includes(previousGroup)) group.value = previousGroup;
    const query = search.value.trim().toLocaleLowerCase("ru");
    const visible = entries.filter(entry => {
      const row = rowFor(entry);
      const name = row.fullName ?? row.name ?? "";
      return (!group.value || row.groupName === group.value) && name.toLocaleLowerCase("ru").includes(query);
    });
    const gains = visible.reduce((total, entry) => total + Math.max(0, entry.delta ?? 0), 0);
    get("points").textContent = signed(hasBaseline ? gains : null);
    get("active").textContent = hasBaseline
      ? number.format(visible.filter(entry => entry.delta !== null && entry.delta !== 0).length) : empty;
    get("range").textContent = hasBaseline
      ? `${dateLabel(start)} — ${dateLabel(end)} · ${visible.length} из ${entries.length}`
      : `Снимок за ${dateLabel(end)} · ${visible.length} из ${entries.length} · Для сравнения нужны две даты`;
    table.replaceChildren();
    for (const entry of visible) {
      const record = rowFor(entry);
      const row = element("tr", "");
      row.dataset.key = entry.key;
      const name = element("button", record.fullName ?? record.name ?? "Без имени", "student");
      name.type = "button";
      name.setAttribute("aria-controls", "student-panel");
      row.addEventListener("click", () => {
        showStudent(entry, start, end);
        get("student-results").open = true;
        get("selected-name").focus({ preventScroll: true });
        get("student-panel").scrollIntoView({ block: "start" });
      });
      const identity = element("td", "");
      identity.append(name, element("small", record.groupName || empty));
      const points = Number.isFinite(entry.current?.totalPoints) ? number.format(entry.current.totalPoints) : empty;
      const rank = entry.current?.rank > 0 ? number.format(entry.current.rank) : empty;
      const movement = entry.movement ? (entry.movement > 0 ? "↑ " : "↓ ") + Math.abs(entry.movement) : "";
      const position = element("td", rank);
      if (movement) {
        const trend = element("span", movement, direction(entry.movement));
        trend.setAttribute("aria-label", (entry.movement > 0 ? "Поднялся на " : "Опустился на ") + Math.abs(entry.movement));
        position.append(" ", trend);
      }
      const delta = entry.current ? signed(entry.delta) : "Выбыл";
      row.append(identity, element("td", points), element("td", delta, direction(entry.delta)), position);
      table.append(row);
    }
    if (!visible.length) {
      const row = table.insertRow();
      const cell = row.insertCell();
      cell.colSpan = 4;
      cell.textContent = "По выбранным фильтрам ничего не найдено.";
    }
    showStudent(visible.find(entry => entry.key === selectedKey) ?? visible[0], start, end);
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      period = button.dataset.period;
      for (const item of buttons) item.setAttribute("aria-pressed", String(item === button));
      get("dates").hidden = period !== "custom";
      render();
    });
  }
  group.addEventListener("change", render);
  before.addEventListener("change", render);
  after.addEventListener("change", render);
  search.addEventListener("input", render);
  new ResizeObserver(() => {
    if (samples.length) drawChart(canvas, samples);
  }).observe(canvas);
  status.hidden = true;
  get("dashboard").hidden = false;
  render();
}

if (typeof document !== "undefined") {
  showHistory().catch(error => {
    console.error(error);
    const status = document.getElementById("status");
    status.hidden = false;
    status.textContent = "Не удалось загрузить историю результатов. Попробуйте обновить страницу.";
  });
}
