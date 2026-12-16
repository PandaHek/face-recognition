(() => {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  function showView(name) {
    $$(".view").forEach((el) => el.classList.toggle("active", el.id === `view-${name}`));
    $$(".nav-item").forEach((el) => el.classList.toggle("active", el.dataset.view === name));
  }

  function setMsg(el, text, kind) {
    if (!el) return;
    el.textContent = text || "";
    el.classList.remove("ok", "bad");
    if (kind) el.classList.add(kind);
  }

  async function api(path, options) {
    const res = await fetch(path, options);
    const data = await res.json().catch(() => ({ ok: false, error: "Bad response" }));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  async function refreshCases() {
    const data = await api("/api/cases");
    const select = $("#caseSelect");
    if (!select) return;
    select.innerHTML = data.cases
      .map((c) => `<option value="${c.case_id}">${c.case_id} · ${c.name}</option>`)
      .join("");
  }

  async function refreshHealth() {
    try {
      const data = await api("/api/health");
      $("#healthLine").textContent = `ENGINE: ${data.engine}`;
    } catch (err) {
      $("#healthLine").textContent = `ENGINE: ${err.message}`;
    }
  }

  function tickClock() {
    const now = new Date();
    $("#clock").textContent = now.toTimeString().slice(0, 8);
  }

  function wire() {
    $$(".nav-item").forEach((btn) =>
      btn.addEventListener("click", () => {
        showView(btn.dataset.view);
        if (btn.dataset.view === "search") refreshCases().catch(() => {});
      })
    );

    $("#themeToggle")?.addEventListener("click", () => {
      document.body.classList.toggle("dark");
    });

    $("#caseForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const body = new FormData(form);
      try {
        const data = await api("/api/cases", { method: "POST", body });
        setMsg($("#caseMsg"), `Saved case ${data.case.case_id}`, "ok");
        form.reset();
        await refreshCases();
      } catch (err) {
        setMsg($("#caseMsg"), err.message, "bad");
      }
    });

    $("#scanForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const caseId = form.case_id.value;
      const body = new FormData();
      body.append("video", form.video.files[0]);
      setMsg($("#scanMsg"), "Scanning…");
      try {
        const data = await api(`/api/cases/${encodeURIComponent(caseId)}/scan`, {
          method: "POST",
          body,
        });
        $("#resultBox").textContent = JSON.stringify(data, null, 2);
        setMsg($("#scanMsg"), data.found ? "Match found" : "Scan finished · no match yet", "ok");
        showView("results");
      } catch (err) {
        setMsg($("#scanMsg"), err.message, "bad");
      }
    });

    tickClock();
    setInterval(tickClock, 1000);
    refreshHealth();
    refreshCases().catch(() => {});
  }

  wire();
})();
