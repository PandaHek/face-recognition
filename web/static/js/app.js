/* Missing Person CCTV Search: frontend logic.
   Talks only to the endpoints in docs/API.md. */
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const state = {
    cases: [],
    photos: [],      // File objects picked for a new case
    lastScan: null,  // last scan response
  };

  // ---------- helpers ----------
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );

  function fmtTime(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
  }

  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  function setMsg(el, text, kind) {
    el.textContent = text || "";
    el.classList.remove("ok", "bad");
    if (kind) el.classList.add(kind);
  }

  let toastTimer;
  function toast(text) {
    const el = $("#toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  async function api(path, options) {
    const res = await fetch(path, options);
    const data = await res.json().catch(() => ({ ok: false, error: `The server sent an unreadable reply (${res.status}).` }));
    if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status}).`);
    return data;
  }

  // XHR is used for the scan so the upload can report progress.
  function uploadWithProgress(url, body, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", url);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.upload.onload = () => onProgress(1);
      xhr.onload = () => {
        let data;
        try { data = JSON.parse(xhr.responseText); } catch { data = { ok: false }; }
        if (xhr.status >= 400 || data.ok === false) {
          reject(new Error(data.error || `Scan failed (${xhr.status}).`));
        } else resolve(data);
      };
      xhr.onerror = () => reject(new Error("Could not reach the server. Is run_web.py still running?"));
      xhr.send(body);
    });
  }

  // ---------- navigation ----------
  function go(view) {
    $$(".view").forEach((el) => el.classList.toggle("active", el.id === `view-${view}`));
    $$(".nav-link").forEach((el) => el.classList.toggle("active", el.dataset.go === view));
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (view === "scan") renderCaseSelect();
  }

  // ---------- engine status ----------
  async function refreshHealth() {
    const pill = $("#enginePill");
    const label = $("span", pill);
    try {
      const data = await api("/api/health");
      const stub = data.engine === "stub";
      pill.className = `engine-pill ${stub ? "stub" : "live"}`;
      label.textContent = stub ? "Matching in testing" : "Matching ready";
      $("#footerEngine").textContent = `Engine: ${data.engine}`;
    } catch {
      pill.className = "engine-pill down";
      label.textContent = "Server offline";
      $("#footerEngine").textContent = "Engine: offline";
    }
  }

  // ---------- cases ----------
  async function refreshCases() {
    try {
      const data = await api("/api/cases");
      state.cases = data.cases || [];
    } catch (err) {
      state.cases = [];
      $("#caseGrid").innerHTML = `<p class="empty">Could not load cases. ${esc(err.message)}</p>`;
      return;
    }
    animateCount($("#statCases"), state.cases.length);
    renderCaseGrid();
    renderCaseSelect();
  }

  function animateCount(el, target) {
    const start = Number(el.textContent) || 0;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 700);
      el.textContent = Math.round(start + (target - start) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function renderCaseGrid() {
    const grid = $("#caseGrid");
    if (!state.cases.length) {
      grid.innerHTML = `<p class="empty">No cases yet. Open a new case to register the missing person.</p>`;
      return;
    }
    grid.innerHTML = state.cases
      .map((c) => {
        const img = c.photo_urls?.[0]
          ? `<img src="${esc(c.photo_urls[0])}" alt="" loading="lazy" />`
          : `<span class="no-photo"></span>`;
        return `
          <button class="case-card" data-tilt data-case="${esc(c.case_id)}" title="Scan footage for this case">
            ${img}
            <div>
              <p class="case-id">${esc(c.case_id)}</p>
              <h3>${esc(c.name)}</h3>
              <p>${c.last_seen ? `Last seen: ${esc(c.last_seen)}` : `Opened ${esc(fmtDate(c.created_at))}`}</p>
            </div>
          </button>`;
      })
      .join("");
    $$(".case-card", grid).forEach((card) =>
      card.addEventListener("click", () => {
        go("scan");
        $("#caseSelect").value = card.dataset.case;
        renderCasePreview();
      })
    );
  }

  function renderCaseSelect() {
    const select = $("#caseSelect");
    const keep = select.value;
    if (!state.cases.length) {
      select.innerHTML = `<option value="">No cases yet. Open one first.</option>`;
      select.disabled = true;
    } else {
      select.disabled = false;
      select.innerHTML = state.cases
        .map((c) => `<option value="${esc(c.case_id)}">${esc(c.name)} (${esc(c.case_id)})</option>`)
        .join("");
      if (keep && state.cases.some((c) => c.case_id === keep)) select.value = keep;
    }
    renderCasePreview();
  }

  function renderCasePreview() {
    const box = $("#casePreview");
    const c = state.cases.find((x) => x.case_id === $("#caseSelect").value);
    if (!c) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = `
      ${c.photo_urls?.[0] ? `<img src="${esc(c.photo_urls[0])}" alt="Reference photo of ${esc(c.name)}" />` : "<span></span>"}
      <div>
        <h3>${esc(c.name)}</h3>
        ${c.last_seen ? `<p>Last seen: ${esc(c.last_seen)}</p>` : ""}
        ${c.notes ? `<p>${esc(c.notes)}</p>` : ""}
        <p class="refs">${c.photos.length} reference photo${c.photos.length === 1 ? "" : "s"}</p>
      </div>`;
  }

  // ---------- new case form ----------
  function addPhotos(files) {
    const images = [...files].filter((f) => f.type.startsWith("image/"));
    state.photos.push(...images);
    renderThumbs();
    $("#photoDrop").classList.remove("invalid");
  }

  function renderThumbs() {
    const wrap = $("#photoThumbs");
    wrap.innerHTML = "";
    state.photos.forEach((file, i) => {
      const fig = document.createElement("figure");
      fig.className = "thumb";
      const url = URL.createObjectURL(file);
      fig.innerHTML = `<img src="${url}" alt="${esc(file.name)}" /><button type="button" aria-label="Remove ${esc(file.name)}">×</button>`;
      $("img", fig).onload = () => URL.revokeObjectURL(url);
      $("button", fig).onclick = () => { state.photos.splice(i, 1); renderThumbs(); };
      wrap.appendChild(fig);
    });
  }

  function wireDrop(zone, input, onFiles) {
    ["dragenter", "dragover"].forEach((ev) =>
      zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add("drag"); })
    );
    ["dragleave", "drop"].forEach((ev) =>
      zone.addEventListener(ev, () => zone.classList.remove("drag"))
    );
    zone.addEventListener("drop", (e) => { e.preventDefault(); onFiles(e.dataTransfer.files); });
    input.addEventListener("change", () => { onFiles(input.files); });
  }

  async function submitCase(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const msg = $("#caseMsg");
    const btn = $("#caseSubmit");

    // simple client-side checks so the professor sees a clear message
    let problem = "";
    $$(".field", form).forEach((f) => f.classList.remove("invalid"));
    if (!form.name.value.trim()) { problem = "Enter the person's name."; form.name.closest(".field").classList.add("invalid"); }
    else if (!/^[A-Za-z0-9_-]+$/.test(form.case_id.value.trim())) { problem = "Case ID can use letters, numbers, dash or underscore."; form.case_id.closest(".field").classList.add("invalid"); }
    else if (!state.photos.length) { problem = "Add at least one photo of the person."; $("#photoDrop").classList.add("invalid"); }
    if (problem) { setMsg(msg, problem, "bad"); return; }

    const body = new FormData();
    ["name", "case_id", "last_seen", "notes"].forEach((k) => body.append(k, form[k].value.trim()));
    state.photos.forEach((f) => body.append("photos", f, f.name));

    btn.disabled = true;
    btn.classList.add("loading");
    setMsg(msg, "Saving case…");
    try {
      const data = await api("/api/cases", { method: "POST", body });
      form.reset();
      state.photos = [];
      renderThumbs();
      setMsg(msg, "");
      await refreshCases();
      toast(`Case ${data.case.case_id} saved`);
      go("scan");
      $("#caseSelect").value = data.case.case_id;
      renderCasePreview();
    } catch (err) {
      setMsg(msg, err.message, "bad");
    } finally {
      btn.disabled = false;
      btn.classList.remove("loading");
    }
  }

  // ---------- scan ----------
  function pickVideo(files) {
    const file = [...files].find((f) => f.type.startsWith("video/") || /\.(mp4|avi|mov|mkv|webm)$/i.test(f.name));
    if (!file) { setMsg($("#scanMsg"), "That file is not a video.", "bad"); return; }
    state.video = file;
    $("#videoName").textContent = file.name;
    const size = file.size < 1048576 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1048576).toFixed(1)} MB`;
    $("#videoMeta").textContent = `${size}. Click to choose a different file.`;
    $("#videoDrop").classList.remove("invalid");
    setMsg($("#scanMsg"), "");
    const prev = $("#videoPreview");
    if (prev.src) URL.revokeObjectURL(prev.src);
    prev.src = URL.createObjectURL(file);
    prev.hidden = false;
  }

  async function submitScan(e) {
    e.preventDefault();
    const caseId = $("#caseSelect").value;
    const msg = $("#scanMsg");
    if (!caseId) { setMsg(msg, "Open a case first, then come back to scan.", "bad"); return; }
    if (!state.video) { setMsg(msg, "Choose the CCTV video to scan.", "bad"); $("#videoDrop").classList.add("invalid"); return; }

    const btn = $("#scanSubmit");
    const prog = $("#scanProgress");
    const fill = $("#progressFill");
    const text = $("#progressText");
    btn.disabled = true;
    btn.classList.add("loading");
    prog.hidden = false;
    prog.classList.remove("working");
    fill.style.width = "0%";
    setMsg(msg, "");

    const body = new FormData();
    body.append("video", state.video, state.video.name);
    try {
      const data = await uploadWithProgress(`/api/cases/${encodeURIComponent(caseId)}/scan`, body, (p) => {
        fill.style.width = `${Math.round(p * 100)}%`;
        text.textContent = `Uploading video… ${Math.round(p * 100)}%`;
        if (p >= 1) {
          prog.classList.add("working");
          text.textContent = "Reading the footage frame by frame…";
        }
      });
      state.lastScan = data;
      renderResults(data);
      go("results");
    } catch (err) {
      setMsg(msg, err.message, "bad");
    } finally {
      btn.disabled = false;
      btn.classList.remove("loading");
      prog.hidden = true;
    }
  }

  // ---------- results ----------

  /**
   * Turn a similarity score into words a reviewer can act on.
   * similarity: number from 0 to 1 (cosine similarity from the matcher)
   * matchedBy:  "face" or "body"
   * Returns { percent: number, label: string }
   *
   * TODO(Rithikha): decide the wording and the cut-off scores.
   * Face matches are stronger evidence than body matches (docs/API.md),
   * so the same number may deserve a different label for each.
   */
  function describeMatch(similarity, matchedBy) {
    const percent = Math.round((Number(similarity) || 0) * 100);
    return { percent, label: `${percent}% similar` };
  }

  function renderResults(r) {
    const c = state.cases.find((x) => x.case_id === r.case_id) || { name: r.case_id, photo_urls: [] };
    const sightings = Array.isArray(r.sightings) ? r.sightings : [];
    const v = r.video || {};
    const duration = Number(v.duration_sec) || Math.max(0, ...sightings.map((s) => s.end_sec || 0)) || 1;

    $("#resultsEmpty").hidden = true;
    $("#resultsBody").hidden = false;
    $("#resultsSub").textContent = `Footage: ${v.filename || "uploaded video"}`;

    // verdict banner
    $("#verdictCase").textContent = `Case ${r.case_id}`;
    $("#verdictName").textContent = c.name;
    const photo = $("#verdictPhoto");
    if (c.photo_urls?.[0]) { photo.src = c.photo_urls[0]; photo.hidden = false; } else photo.hidden = true;

    const stamp = $("#verdictStamp");
    stamp.classList.remove("found", "notfound", "pending");
    void stamp.offsetWidth; // restart the stamp animation
    if (r.found) {
      stamp.className = "stamp found";
      stamp.textContent = `Found in ${sightings.length} sighting${sightings.length === 1 ? "" : "s"}`;
    } else if (r.engine === "stub") {
      stamp.className = "stamp pending";
      stamp.textContent = "Video read, matching not switched on yet";
    } else {
      stamp.className = "stamp notfound";
      stamp.textContent = "Not found in this video";
    }
    $("#verdictMsg").textContent = r.message || "";

    // video facts
    const facts = [
      ["Length", fmtTime(v.duration_sec)],
      ["Frames", (v.frames ?? 0).toLocaleString()],
      ["Frame rate", `${v.fps ?? 0} fps`],
      ["Frames checked", (v.sampled_frames ?? 0).toLocaleString()],
      ["Check rate", `${v.analysis_fps ?? 0} per second`],
      ["Reference photos", r.reference_photos ?? 0],
    ];
    $("#videoFacts").innerHTML = facts
      .map(([k, val]) => `<div><dt>${esc(k)}</dt><dd>${esc(val)}</dd></div>`)
      .join("");

    // timeline
    // a fresh element restarts the playhead sweep each time results load
    const oldTrack = $("#timeline .tl-track");
    const track = oldTrack.cloneNode(false);
    oldTrack.replaceWith(track);
    track.innerHTML = sightings.length
      ? sightings
          .map((s, i) => {
            const left = (100 * (s.start_sec || 0)) / duration;
            const width = (100 * Math.max(0, (s.end_sec || 0) - (s.start_sec || 0))) / duration;
            const kind = s.matched_by === "body" ? "body" : "face";
            return `<span class="seg ${kind}" style="left:${left}%;width:${width}%;animation-delay:${1 + i * 0.12}s"
                      title="${fmtTime(s.start_sec)} to ${fmtTime(s.end_sec)}, ${kind} match"></span>`;
          })
          .join("")
      : `<span class="tl-empty">No sightings marked on this recording</span>`;

    const ticks = 5;
    $("#tlTicks").innerHTML = Array.from({ length: ticks + 1 }, (_, i) =>
      `<span style="left:${(100 * i) / ticks}%">${fmtTime((duration * i) / ticks)}</span>`
    ).join("");

    // sighting cards (or a placeholder that shows where they will appear)
    const list = $("#sightings");
    if (sightings.length) {
      list.innerHTML = sightings
        .map((s, i) => {
          const kind = s.matched_by === "body" ? "body" : "face";
          const m = describeMatch(s.similarity, kind);
          return `
            <article class="sighting" data-tilt style="animation-delay:${0.15 + i * 0.08}s">
              <div class="snap">${
                s.snapshot ? `<img src="${esc(s.snapshot)}" alt="Snapshot at ${fmtTime(s.start_sec)}" loading="lazy" />` : "No snapshot saved"
              }</div>
              <div class="sighting-body">
                <div class="sighting-top">
                  <span class="sighting-time">${fmtTime(s.start_sec)} to ${fmtTime(s.end_sec)}</span>
                  <span class="badge ${kind}">${kind === "face" ? "Face match" : "Body match"}</span>
                </div>
                <div class="meter">
                  <div class="meter-row"><span>${esc(m.label)}</span><span>${m.percent}%</span></div>
                  <div class="meter-bar"><i style="width:${Math.min(100, m.percent)}%"></i></div>
                </div>
              </div>
            </article>`;
        })
        .join("");
    } else {
      list.innerHTML = `
        <article class="sighting placeholder">
          <div class="snap">Snapshot appears here</div>
          <div class="sighting-body">
            <p>${
              r.engine === "stub"
                ? "When face and body matching is connected, each moment the person appears will show here with its time, match type and score."
                : "The person was not seen in this recording. Try another camera or a longer clip."
            }</p>
          </div>
        </article>`;
    }

    $("#rawJson").textContent = JSON.stringify(r, null, 2);
  }

  // ---------- 3D tilt ----------
  // Maps the pointer position inside an element to small X/Y rotations.
  // Only for a mouse: touch screens and reduced-motion users get a flat page.
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function tiltFrom(e, el, maxDeg, area = el) {
    const r = area.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;  // -0.5 .. 0.5
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--ry", `${(x * maxDeg * 2).toFixed(2)}deg`);
    el.style.setProperty("--rx", `${(-y * maxDeg * 2).toFixed(2)}deg`);
  }
  function resetTilt(el) {
    el.style.removeProperty("--rx");
    el.style.removeProperty("--ry");
  }

  function wireTilt() {
    if (calm) return;
    // hero frame: tracks the pointer across the whole hero area
    const hero = $(".hero");
    const frame = $("#cctv");
    hero.addEventListener("pointermove", (e) => {
      if (e.pointerType === "mouse") tiltFrom(e, frame, 7, hero);
    });
    hero.addEventListener("pointerleave", () => resetTilt(frame));

    // cards: delegated, because case and sighting cards are re-rendered
    let current = null;
    document.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const card = e.target.closest("[data-tilt]");
      if (current && current !== card) { current.classList.remove("tilting"); resetTilt(current); }
      current = card;
      if (!card) return;
      card.classList.add("tilting");
      tiltFrom(e, card, 6);
    });
  }

  // ---------- light / dark theme ----------
  function syncThemeButton() {
    const dark = document.documentElement.dataset.theme === "dark";
    $("#themeBtn").setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  }

  // The new theme grows out of the button as a circle. Browsers without the
  // View Transitions API (or reduced-motion users) just switch instantly.
  function toggleTheme(e) {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    const apply = () => {
      document.documentElement.dataset.theme = next;
      localStorage.setItem("theme", next);
      syncThemeButton();
    };
    if (!document.startViewTransition || calm) { apply(); return; }

    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(apply).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 600, easing: "cubic-bezier(.2,.7,.2,1)", pseudoElement: "::view-transition-new(root)" }
      );
    });
  }

  // ---------- hero clock ----------
  function tickClock() {
    $("#hudClock").textContent = new Date().toTimeString().slice(0, 8);
  }

  // ---------- wire up ----------
  function init() {
    document.addEventListener("click", (e) => {
      const t = e.target.closest("[data-go]");
      if (!t) return;
      e.preventDefault();
      go(t.dataset.go);
    });

    wireDrop($("#photoDrop"), $("#photoInput"), (files) => { addPhotos(files); $("#photoInput").value = ""; });
    wireDrop($("#videoDrop"), $("#videoInput"), pickVideo);
    $("#caseForm").addEventListener("submit", submitCase);
    $("#scanForm").addEventListener("submit", submitScan);
    $("#caseSelect").addEventListener("change", renderCasePreview);

    $("#themeBtn").addEventListener("click", toggleTheme);
    syncThemeButton();
    wireTilt();
    tickClock();
    setInterval(tickClock, 1000);
    refreshHealth();
    refreshCases().then(() => {
      if (location.hash === "#demo-found") showDemoResult();
    });
  }

  // Preview of a "found" result in the final API shape (docs/API.md),
  // for demos before the matcher is connected. Open /#demo-found.
  function showDemoResult() {
    const c = state.cases[0];
    renderResults({
      ok: true,
      case_id: c ? c.case_id : "MP-001",
      found: true,
      engine: "insightface",
      message: "Sample result for preview. Not from a real scan.",
      video: { filename: "sample_corridor.mp4", fps: 25, frames: 1500, duration_sec: 60, sampled_frames: 180, analysis_fps: 3 },
      reference_photos: c ? c.photos.length : 2,
      sightings: [
        { start_sec: 6.2, end_sec: 11.0, matched_by: "face", similarity: 0.81, snapshot: c?.photo_urls?.[0] || "" },
        { start_sec: 24.5, end_sec: 27.1, matched_by: "body", similarity: 0.58, snapshot: "" },
        { start_sec: 41.0, end_sec: 49.6, matched_by: "face", similarity: 0.67, snapshot: "" },
      ],
    });
    go("results");
  }

  init();
})();
