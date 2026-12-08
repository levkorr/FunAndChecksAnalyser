"use strict";

function compareRows(before, after) {
  const id = row => {
    const value = row.studentId ?? row.id;
    return typeof value === "number" || (typeof value === "string" && value)
      ? String(value) : null;
  };
  const counts = rows => {
    const totals = new Map();
    for (const row of rows) totals.set(id(row), (totals.get(id(row)) ?? 0) + 1);
    return totals;
  };
  const beforeCounts = counts(before);
  const afterCounts = counts(after);
  const key = row => {
    const value = id(row);
    return value !== null && (beforeCounts.get(value) ?? 0) <= 1 && (afterCounts.get(value) ?? 0) <= 1
      ? "id:" + value : "row:" + JSON.stringify(row);
  };
  const remaining = new Map();
  for (const row of before) {
    const rowKey = key(row);
    if (!remaining.has(rowKey)) remaining.set(rowKey, []);
    remaining.get(rowKey).push(row);
  }
  const added = [];
  const changed = [];
  for (const row of after) {
    const prior = remaining.get(key(row))?.pop();
    if (!prior) added.push([null, row]);
    else if (JSON.stringify(prior) !== JSON.stringify(row)) changed.push([prior, row]);
  }
  const removed = [...remaining.values()].flat().map(row => [row, null]);
  return { added, changed, removed };
}

function element(tag, content) {
  const node = document.createElement(tag);
  node.textContent = content;
  return node;
}

function changedFields(prior, next) {
  const keys = new Set([...Object.keys(prior), ...Object.keys(next)]);
  for (const field of keys) {
    if (JSON.stringify(prior[field]) === JSON.stringify(next[field])) {
      keys.delete(field);
    }
  }
  const select = row => Object.fromEntries([...keys].map(field => [field, row[field] ?? null]));
  return [select(prior), select(next)];
}

async function showHistory() {
  const response = await fetch("history.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("History download failed");
  const history = await response.json();
  const dates = Object.keys(history).sort();
  const status = document.querySelector("#status");
  if (!dates.length) {
    status.textContent = "История пока пуста. Здесь появятся данные после первой выгрузки.";
    return;
  }

  const before = document.querySelector("#before");
  const after = document.querySelector("#after");
  const summary = document.querySelector("#summary");
  const changes = document.querySelector("#changes");
  const format = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeZone: "Europe/Moscow" });
  const dateLabel = date => format.format(new Date(date));
  for (const date of dates) {
    before.add(new Option(dateLabel(date), date));
    after.add(new Option(dateLabel(date), date));
  }
  after.value = dates.at(-1);
  before.value = dates.at(-2) ?? after.value;

  function render() {
    if (before.value > after.value) {
      [before.value, after.value] = [after.value, before.value];
    }
    const current = history[after.value].rows;
    const diff = compareRows(history[before.value].rows, current);
    changes.replaceChildren();
    summary.textContent = before.value === after.value
      ? `Записей в снимке: ${current.length}`
      : `Записей: ${current.length} · Добавлено: ${diff.added.length} · Изменено: ${diff.changed.length} · Удалено: ${diff.removed.length}`;
    const groups = before.value === after.value
      ? [["Список результатов", current.map(row => [null, row])]]
      : [["Добавленные", diff.added], ["Изменённые", diff.changed], ["Удалённые", diff.removed]];
    for (const [title, pairs] of groups) {
      if (!pairs.length) continue;
      changes.append(element("h2", title));
      for (const [prior, next] of pairs) {
        const row = next ?? prior;
        const label = [row.fullName ?? row.name, row.groupName, Number.isFinite(row.totalPoints) ? `${row.totalPoints} баллов` : null]
          .filter(value => typeof value === "string" && value).join(" · ");
        const details = element("details", "");
        details.append(element("summary", label || `Запись ${changes.children.length}`));
        const versions = element("div", "");
        versions.className = "versions";
        const [oldValues, newValues] = prior && next ? changedFields(prior, next) : [prior, next];
        for (const [caption, version] of [["Было", oldValues], [prior ? "Стало" : "Данные", newValues]]) {
          if (!version) continue;
          const column = element("div", "");
          column.append(element("h3", caption), element("pre", JSON.stringify(version, null, 2)));
          versions.append(column);
        }
        details.append(versions);
        changes.append(details);
      }
    }
  }
  before.addEventListener("change", render);
  after.addEventListener("change", render);
  render();
  status.hidden = true;
  document.querySelector("#comparison").hidden = false;
}

if (typeof document !== "undefined") {
  showHistory().catch(() => {
    document.querySelector("#status").textContent = "Не удалось загрузить историю. Откройте страницу через HTTP-сервер.";
  });
}
