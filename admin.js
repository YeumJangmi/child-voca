const form = document.querySelector("#admin-form");
const loginPanel = document.querySelector("#login-panel");
const dashboard = document.querySelector("#dashboard");
const errorText = document.querySelector("#admin-error");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = String(new FormData(form).get("password") || "");
  errorText.classList.add("hidden");

  try {
    const response = await fetch("/api/admin/stats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password })
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || "통계를 불러오지 못했습니다.");
    }

    renderDashboard(payload);
    loginPanel.classList.add("hidden");
    dashboard.classList.remove("hidden");
  } catch (error) {
    errorText.textContent = error.message || "비밀번호를 확인해 주세요.";
    errorText.classList.remove("hidden");
  }
});

function renderDashboard(stats) {
  const top = stats.topQueries?.[0];
  const recent = stats.recent?.[0];
  document.querySelector("#total-count").textContent = stats.total ?? 0;
  document.querySelector("#top-query").textContent = top ? top.query : "-";
  document.querySelector("#recent-date").textContent = recent ? formatDate(recent.createdAt) : "-";

  const topTable = document.querySelector("#top-table");
  topTable.replaceChildren();
  if (!stats.topQueries?.length) {
    const row = document.createElement("tr");
    row.innerHTML = '<td colspan="4">아직 검색 기록이 없습니다.</td>';
    topTable.append(row);
  } else {
    stats.topQueries.forEach((item) => {
      const row = document.createElement("tr");
      row.append(
        makeCell(item.query),
        makeCell(String(item.count)),
        makeCell(labelLanguage(item.language)),
        makeCell(formatDate(item.lastSearchedAt))
      );
      topTable.append(row);
    });
  }

  const recentList = document.querySelector("#recent-list");
  recentList.replaceChildren();
  if (!stats.recent?.length) {
    const empty = document.createElement("p");
    empty.className = "muted-line";
    empty.textContent = "아직 검색 기록이 없습니다.";
    recentList.append(empty);
  } else {
    stats.recent.forEach((item) => {
      const row = document.createElement("div");
      row.className = "recent-item";
      const query = document.createElement("strong");
      query.textContent = item.query;
      const meta = document.createElement("span");
      meta.textContent = `${labelLanguage(item.detectedLanguage)} · ${formatDate(item.createdAt)}`;
      row.append(query, meta);
      recentList.append(row);
    });
  }
}

function makeCell(text) {
  const cell = document.createElement("td");
  cell.textContent = text || "-";
  return cell;
}

function labelLanguage(language) {
  return {
    ko: "한국어",
    en: "영어",
    mixed: "혼합",
    unknown: "알 수 없음"
  }[language] || "알 수 없음";
}

function formatDate(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}
