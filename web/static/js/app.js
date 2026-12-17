/* Missing Person Search: frontend.
   Uses only the endpoints in docs/API.md. The scan request returns once, at
   the end, so while it runs the clip is played locally at high speed; when the
   answer arrives each sighting is replayed: ping, frame, face travel, report. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const state = { cases: [], photos: [], video: null, clipBlob: null, objectUrl: "", scan: null, busy: false, replayToken: 0, playable: false, metaReady: false };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function clock(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
  }
  const span = (a, b) => (Math.round(a) === Math.round(b) ? `at ${clock(a)}` : `${clock(a)} to ${clock(b)}`);
  const caseById = (id) => state.cases.find((c) => c.case_id === id);
  const show = (img, src) => { if (src) { img.src = src; img.hidden = false; } else { img.hidden = true; img.removeAttribute("src"); } };

  function setMsg(el, text, kind) {
    el.textContent = text || "";
    el.className = `msg${kind ? " " + kind : ""}`;
  }

  async function api(path, opts) {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({ ok: false, error: `The server sent an unreadable reply (${res.status}).` }));
    if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status}).`);
    return data;
  }

  function describeMatch(similarity, matchedBy) {
    const pct = Math.round((Number(similarity) || 0) * 100);
    if (matchedBy === "body") {
      return { pct, label: "Body and clothing match",
        note: "Matched on body and clothing after a face match earlier in the clip. Weaker evidence: confirm by eye." };
    }
    if (pct >= 60) return { pct, label: "Strong face match", note: "The face closely matches the reference photos." };
    if (pct >= 45) return { pct, label: "Face match", note: "The face matches the reference photos. Check the frame to confirm." };
    return { pct, label: "Weak face match", note: "Low similarity. Treat as a lead and check the frame by eye." };
  }

  const views = ["cases", "new", "scan", "results"];
  function route() {
    let v = location.hash.slice(1);
    if (!views.includes(v)) v = "cases";
    $$(".view").forEach((el) => el.classList.toggle("on", el.id === `view-${v}`));
    $$(".tab").forEach((t) => (t.dataset.go === v ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    placeTab();
    scrollTo(0, 0);
    if (v === "scan") { renderPerson(); fitClip(); requestAnimationFrame(fitClip); }
  }

  function placeTab() {
    const tabs = $(".tabs");
    const tab = $(".tab[aria-current='page']");
    if (!tabs || !tab) return;
    tabs.style.setProperty("--tx", `${tab.offsetLeft}px`);
    tabs.style.setProperty("--tw", `${tab.offsetWidth}px`);
  }

  function fitClip() {
    const stage = $("#stage");
    const screen = $("#screen");
    const desk = $(".scan-desk");
    if (!stage || !screen || !desk || !$("#view-scan").classList.contains("on")) return;
    screen.style.width = "";
    screen.style.height = "";
    $("#pair").style.height = "";
    const side = $(".scan-side");
    const person = $(".person");
    if (innerWidth <= 1100) {
      stage.style.height = "";
      if (side) side.style.height = "";
      if (person) person.style.height = "";
      return;
    }
    const top = stage.getBoundingClientRect().top;
    const gap = 8;
    const below = $("#playbar").offsetHeight + $(".strip").offsetHeight + $(".track-wrap").offsetHeight + gap * 3 + 10;
    const h = Math.max(320, Math.round(innerHeight - top - below));
    stage.style.height = `${h}px`;
    if (side) side.style.height = `${h}px`;
    if (person) person.style.height = `${h}px`;
  }
  function go(v) { if (location.hash !== `#${v}`) location.hash = v; else route(); scrollTo(0, 0); }

  async function health() {
    const el = $("#engine");
    try {
      const d = await api("/api/health");
      el.textContent = d.engine === "insightface" ? "Matching engine ready" : `Matching engine: ${d.engine}`;
      el.classList.remove("down");
    } catch {
      el.textContent = "Server offline";
      el.classList.add("down");
    }
  }

  async function loadCases() {
    try {
      state.cases = (await api("/api/cases")).cases || [];
    } catch (e) {
      $("#caseList").innerHTML = `<p class="msg bad">Could not load cases. ${esc(e.message)}</p>`;
      return;
    }
    renderCases();
    renderSelect();
  }

  function renderCases() {
    const list = $("#caseList");
    if (!state.cases.length) {
      list.innerHTML = `<div class="empty"><p>No cases yet. A case holds one missing person's name, details and reference photos.</p>
        <a class="btn btn-primary" href="#new" data-go="new">Open the first case</a></div>`;
      return;
    }
    list.innerHTML = state.cases.map((c) => `
      <a class="case-row" href="#scan" data-case="${esc(c.case_id)}">
        ${c.photo_urls?.[0] ? `<img src="${esc(c.photo_urls[0])}" alt="Reference photo of ${esc(c.name)}" loading="lazy" data-source="client" data-subject="reference photo" />` : `<span class="no-photo"></span>`}
        <span class="btn btn-primary" aria-hidden="true">Scan</span>
        <div class="case-copy">
          <p class="cid">${esc(c.case_id)}</p>
          <h3>${esc(c.name)}</h3>
          <p class="seen">${c.last_seen ? `Last seen ${esc(c.last_seen)}` : "Last seen not recorded"}</p>
        </div>
      </a>`).join("");
    list.querySelectorAll("img").forEach((img) => {
      const fit = () => {
        if (img.naturalWidth && img.naturalWidth < img.parentElement.clientWidth) {
          img.classList.add("is-small");
          img.style.width = `${img.naturalWidth}px`;
        }
      };
      img.addEventListener("load", fit);
      if (img.complete) fit();
    });
  }

  function openCaseList() {
    const block = $("#caseBoard");
    if (!block) return;
    const top = block.getBoundingClientRect().top + scrollY - 88;
    scrollTo(0, Math.max(0, top));
  }

  function renderSelect() {
    const sel = $("#caseSelect");
    const keep = sel.value;
    sel.innerHTML = state.cases.length
      ? state.cases.map((c) => `<option value="${esc(c.case_id)}">${esc(c.name)}</option>`).join("")
      : `<option value="">No cases yet</option>`;
    sel.disabled = !state.cases.length;
    if (keep && caseById(keep)) sel.value = keep;
    renderCaseMenu();
    renderPerson();
  }

  function renderCaseMenu() {
    const sel = $("#caseSelect");
    const menu = $("#caseMenu");
    const current = caseById(sel.value);
    $("#casePickValue").textContent = current ? current.name : (state.cases.length ? "Choose a case" : "No cases yet");
    $("#casePickBtn").disabled = !state.cases.length;
    menu.innerHTML = state.cases.map((c) => {
      const on = c.case_id === sel.value;
      return `<li role="option" data-case="${esc(c.case_id)}" aria-selected="${on ? "true" : "false"}" tabindex="-1">${esc(c.name)}</li>`;
    }).join("");
  }

  function setCaseMenu(open) {
    const menu = $("#caseMenu");
    const btn = $("#casePickBtn");
    menu.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      const selected = menu.querySelector('[aria-selected="true"]') || menu.querySelector("[role='option']");
      selected?.focus();
    }
  }

  function chooseCase(id) {
    const sel = $("#caseSelect");
    if (!id || sel.value === id) { setCaseMenu(false); $("#casePickBtn").focus(); return; }
    sel.value = id;
    sel.dispatchEvent(new Event("change"));
    renderCaseMenu();
    setCaseMenu(false);
    $("#casePickBtn").focus();
  }

  function renderPerson() {
    const c = caseById($("#caseSelect").value);
    show($("#personPhoto"), c?.photo_urls?.[0]);
    show($("#refCrop"), c?.photo_urls?.[0]);
    $("#personPhoto").alt = c ? `Reference photo of ${c.name}` : "";
    $("#refCrop").alt = c ? `Reference photo of ${c.name}` : "";
    $("#personId").textContent = c ? `Case ${c.case_id}` : "";
    $("#personName").textContent = c ? c.name : "No case selected";
    $("#personSeen").textContent = c ? (c.last_seen ? `Last seen ${c.last_seen}` : "Last seen not recorded") : "";
    $("#personRefs").innerHTML = (c?.photo_urls || []).slice(1, 6)
      .map((u) => `<li><img src="${esc(u)}" alt="" loading="lazy" /></li>`).join("");
    const photos = c ? `${c.photos.length} ${c.photos.length === 1 ? "photo" : "photos"}` : "";
    $("#personFacts").textContent = c ? `${c.notes || "No description"} · ${photos}` : "";
    $("#confirm").hidden = true;
    $("#personFacts").hidden = false;
    readyCheck();
  }

  function addPhotos(files) {
    state.photos.push(...[...files].filter((f) => f.type.startsWith("image/")));
    $("#photoDrop").classList.remove("bad");
    renderThumbs();
  }
  function renderThumbs() {
    const ul = $("#photoThumbs");
    ul.innerHTML = "";
    state.photos.forEach((f, i) => {
      const li = document.createElement("li");
      const url = URL.createObjectURL(f);
      li.innerHTML = `<img src="${url}" alt="${esc(f.name)}" />
        <button type="button" aria-label="Remove ${esc(f.name)}"><svg viewBox="0 0 12 12" fill="none"><path d="M2 2l8 8M10 2l-8 8"/></svg></button>`;
      $("img", li).onload = () => URL.revokeObjectURL(url);
      $("button", li).onclick = () => { state.photos.splice(i, 1); renderThumbs(); };
      ul.appendChild(li);
    });
  }

  function dropZone(zone, onFiles) {
    ["dragenter", "dragover"].forEach((t) => zone.addEventListener(t, (e) => { e.preventDefault(); zone.classList.add("over"); }));
    ["dragleave", "drop"].forEach((t) => zone.addEventListener(t, () => zone.classList.remove("over")));
    zone.addEventListener("drop", (e) => { e.preventDefault(); onFiles(e.dataTransfer.files); });
  }

  function showReady(c) {
    const card = $("#readyCard");
    show($("#readyPhoto"), c.photo_urls?.[0]);
    $("#readyPhoto").alt = `Reference photo of ${c.name}`;
    $("#readyTitle").textContent = `${c.name} is registered`;
    $("#readyCopy").textContent = "The face is scanned and saved. This case is ready to search.";
    card.hidden = false;
    affirm();
    $("#readyContinue").focus();
  }

  async function saveCase(e) {
    e.preventDefault();
    const f = e.currentTarget, msg = $("#caseMsg"), btn = $("#caseSubmit");
    $$(".field", f).forEach((x) => x.classList.remove("bad"));
    const fail = (text, el) => { setMsg(msg, text, "bad"); el?.classList.add("bad"); };
    if (!f.name.value.trim()) return fail("Enter the person's full name.", f.name.closest(".field"));
    if (!/^[A-Za-z0-9_-]+$/.test(f.case_id.value.trim())) return fail("Case ID can only use letters, numbers, dash or underscore.", f.case_id.closest(".field"));
    if (!state.photos.length) return fail("Add at least one reference photo.", $("#photoDrop"));

    const body = new FormData();
    ["name", "case_id", "last_seen", "notes"].forEach((k) => body.append(k, f[k].value.trim()));
    state.photos.forEach((p) => body.append("photos", p, p.name));
    btn.disabled = true; btn.textContent = "Saving case";
    setMsg(msg, "");
    try {
      const d = await api("/api/cases", { method: "POST", body });
      f.reset(); state.photos = []; renderThumbs();
      await loadCases();
      $("#caseSelect").value = d.case.case_id;
      renderPerson();
      resetStage();
      state.playable = false;
      $("#clipName").textContent = state.video ? state.video.name : "Choose CCTV footage";
      go("scan");
      showReady(d.case);
    } catch (err) {
      setMsg(msg, err.message, "bad");
    } finally {
      btn.disabled = false; btn.textContent = "Save case";
    }
  }

  const video = $("#video");

  function pickVideo(files) {
    const file = [...files].find((f) => f.type.startsWith("video/") || /\.(mp4|avi|mov|mkv|webm)$/i.test(f.name));
    if (!file) { status("That file is not a video. Use mp4, avi, mov, mkv or webm."); return; }
    state.video = file;
    state.clipBlob = null;
    state.playable = false;
    state.metaReady = false;
    resetStage();
    file.arrayBuffer().then((buf) => {
      if (state.video !== file) return;
      state.clipBlob = new Blob([buf], { type: file.type || "video/mp4" });
    }).catch(() => { state.clipBlob = null; });
    if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = URL.createObjectURL(file);
    video.src = state.objectUrl;
    $("#videoDrop").hidden = true;
    $("#clipName").textContent = file.name;
    $("#fileBtnText").textContent = "Change footage";
    const mb = file.size < 1048576 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1048576).toFixed(1)} MB`;
    $("#clipMeta").textContent = mb;
    $("#noPreview").hidden = true;
    video.onloadedmetadata = () => {
      state.metaReady = true;
      $("#noPreview").hidden = true;
      $("#clipMeta").textContent = `${clock(video.duration)} long, ${video.videoWidth} × ${video.videoHeight}, ${mb}`;
      ticks($("#ticks"), video.duration);
      fitClip();
      $("#playbar").hidden = false;
      $("#playbar").classList.toggle("is-pending", !state.playable);
    };
    video.onerror = () => {
      if (state.metaReady || video.readyState >= 1) return;
      $("#clipMeta").textContent = `${mb}, format not playable in this browser`;
      $("#noPreview").hidden = false;
    };
    status("Ready. Start the scan to search this clip.");
    readyCheck();
  }

  function restoreClip(force) {
    const source = state.clipBlob || state.video;
    if (!source) return;
    const broken = force || video.error || video.readyState < 2 || (state.objectUrl && video.src !== state.objectUrl);
    if (!broken) return;
    const t = video.currentTime || 0;
    if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = URL.createObjectURL(source);
    video.src = state.objectUrl;
    if (t) video.addEventListener("loadedmetadata", () => { video.currentTime = t; }, { once: true });
  }

  function readyCheck() {
    $("#scanBtn").disabled = state.busy || !state.video || !caseById($("#caseSelect").value);
  }

  function ticks(el, dur) {
    const n = 4;
    el.innerHTML = dur > 0
      ? Array.from({ length: n + 1 }, (_, i) => `<span style="left:${(100 * i) / n}%">${clock((dur * i) / n)}</span>`).join("")
      : "";
  }

  function status(html) { $("#statusText").innerHTML = html; }

  (function follow() {
    if (video.duration) {
      const pct = (100 * video.currentTime) / video.duration;
      $("#playhead").style.left = `${pct}%`;
      $("#track").setAttribute("aria-valuenow", String(Math.round(pct)));
      if (state.busy && !$("#scanline").hidden) $("#scanline").style.top = `${pct}%`;
      if (state.playable) $("#playTime").textContent = `${clock(video.currentTime)} / ${clock(video.duration)}`;
    }
    requestAnimationFrame(follow);
  })();

  let stripTimer = null;
  function startStrip() {
    const strip = $("#strip");
    strip.innerHTML = "";
    stripTimer = setInterval(() => {
      if (!video.videoWidth || video.readyState < 2) return;
      const h = 52, w = Math.round((h * video.videoWidth) / video.videoHeight);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(video, 0, 0, w, h);
      strip.appendChild(c);
      const max = Math.ceil(strip.clientWidth / (w + 4)) + 1;
      while (strip.children.length > max) strip.firstChild.remove();
    }, calm ? 900 : 220);
  }
  function stopStrip() { clearInterval(stripTimer); stripTimer = null; }

  function upload(url, body, onProgress) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("POST", url);
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      x.upload.onload = () => onProgress(1);
      x.onload = () => {
        let d; try { d = JSON.parse(x.responseText); } catch { d = { ok: false }; }
        if (x.status >= 400 || d.ok === false) reject(new Error(d.error || `Scan failed (${x.status}).`));
        else resolve(d);
      };
      x.onerror = () => reject(new Error("Could not reach the server. Is run_web.py still running?"));
      x.send(body);
    });
  }

  let audio;
  function tone(freq, start, dur, gain) {
    const o = audio.createOscillator(), g = audio.createGain(), f = audio.createBiquadFilter();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, start);
    f.type = "lowpass";
    f.frequency.setValueAtTime(1200, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(f).connect(g).connect(audio.destination);
    o.start(start); o.stop(start + dur + 0.04);
  }
  function ping() {
    try {
      audio = audio || new AudioContext();
      const t = audio.currentTime;
      tone(587, t, 0.34, 0.062);
      tone(880, t + 0.12, 0.4, 0.038);
    } catch { /* sound is optional */ }
  }
  function affirm() {
    try {
      audio = audio || new AudioContext();
      const t = audio.currentTime;
      tone(392, t, 0.5, 0.018);
      tone(494, t + 0.18, 0.56, 0.014);
    } catch { /* sound is optional */ }
  }

  async function startScan() {
    const c = caseById($("#caseSelect").value);
    if (!c || !state.video) return;
    state.busy = true; state.playable = false; state.replayToken++;
    readyCheck();
    resetStage();
    restoreClip();
    try { audio = audio || new AudioContext(); audio.resume(); } catch { /* optional */ }

    const btn = $("#scanBtn");
    btn.textContent = "Scanning"; btn.classList.add("busy");
    const bar = $("#upload"), fill = $("#uploadFill");
    bar.hidden = false; fill.style.width = "0%";

    let searching = false, t0 = 0, tick = null;
    if (!state.clipBlob) {
      try {
        const buf = await state.video.arrayBuffer();
        state.clipBlob = new Blob([buf], { type: state.video.type || "video/mp4" });
      } catch { /* keep the original file if the copy fails */ }
    }
    const body = new FormData();
    body.append("video", state.clipBlob || state.video, state.video.name);

    const beginSearch = () => {
      if (searching) return;
      searching = true; bar.hidden = true; t0 = performance.now();
      restoreClip();
      video.loop = true; video.currentTime = 0;
      video.playbackRate = 16;
      video.play().catch(() => {});
      $("#screenRate").hidden = false;
      $("#screenRate").textContent = `Playing at ${video.playbackRate}×`;
      $("#scanline").hidden = false;
      $("#scanline").style.top = "0%";
      startStrip();
      const update = () => {
        const el = (performance.now() - t0) / 1000;
        status(`Searching for <strong>${esc(c.name)}</strong>. ${clock(el)} elapsed. The server checks 3 frames for every second of footage, so long clips take a while.`);
      };
      update(); tick = setInterval(update, 1000);
    };

    try {
      const data = await upload(`/api/cases/${encodeURIComponent(c.case_id)}/scan`, body, (p) => {
        fill.style.width = `${Math.round(p * 100)}%`;
        status(`Uploading the clip, ${Math.round(p * 100)}%`);
        if (p >= 1) beginSearch();
      });
      beginSearch();
      const shown = performance.now() - t0;
      if (shown < 1600) await sleep(1600 - shown);
      clearInterval(tick);
      stopStrip();
      $("#scanline").hidden = true;
      state.scan = data;
      renderResults(data);
      await presentScan(data);
    } catch (err) {
      clearInterval(tick); stopStrip();
      $("#scanline").hidden = true;
      video.pause(); video.loop = false; video.playbackRate = 1;
      $("#screenRate").hidden = true; bar.hidden = true;
      status(`<strong>Scan stopped.</strong> ${esc(err.message)}`);
    } finally {
      state.busy = false;
      btn.textContent = "Start scan"; btn.classList.remove("busy");
      readyCheck();
    }
  }

  function resetStage() {
    $("#zoom").style.transform = "";
    $("#hit").hidden = true;
    $("#evidence").hidden = true;
    $("#faceCrop").classList.remove("on");
    $("#pair").hidden = true;
    $("#pair").setAttribute("aria-hidden", "true");
    $("#stage").classList.remove("paired");
    $("#confirm").hidden = true;
    $("#personFacts").hidden = false;
    $("#report").hidden = true;
    $("#report").setAttribute("aria-hidden", "true");
    $("#report").classList.remove("is-in");
    $("#pair").classList.remove("is-in");
    setReportActions(false);
    $("#trackHits").innerHTML = "";
    $("#strip").innerHTML = "";
    $("#screenRate").hidden = true;
    $("#playbar").hidden = true;
    $("#playbar").classList.remove("is-pending");
    $("#scanline").hidden = true;
    $("#playBtn").textContent = "Play clip";
    fitClip();
  }

  function drawSegs(el, sightings, dur) {
    el.innerHTML = sightings.map((s, i) => {
      const left = (100 * s.start_sec) / dur;
      const width = Math.max(0.8, (100 * (s.end_sec - s.start_sec)) / dur);
      return `<span class="seg ${s.matched_by === "body" ? "body" : "face"}" data-i="${i}" style="left:${left}%;width:${width}%"
        title="${span(s.start_sec, s.end_sec)}, ${s.matched_by} match"></span>`;
    }).join("");
  }

  function markHit(s, i, dur) {
    if ($(`#trackHits .seg[data-i="${i}"]`)) return;
    const left = (100 * s.start_sec) / Math.max(dur, 0.001);
    const width = Math.max(1.2, (100 * (s.end_sec - s.start_sec)) / Math.max(dur, 0.001));
    const el = document.createElement("span");
    el.className = `seg ${s.matched_by === "body" ? "body" : "face"}`;
    el.dataset.i = String(i);
    el.style.left = `${left}%`;
    el.style.width = `${width}%`;
    el.title = `${span(s.start_sec, s.end_sec)}, ${s.matched_by} match`;
    $("#trackHits").appendChild(el);
  }

  function seek(sec) {
    return new Promise((resolve) => {
      if (!video.duration) return resolve();
      const done = () => { video.removeEventListener("seeked", done); resolve(); };
      video.addEventListener("seeked", done);
      video.currentTime = Math.min(sec, Math.max(0, video.duration - 0.05));
      setTimeout(done, 1500);
    });
  }

  function loadImg(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => resolve(null);
      i.src = src;
    });
  }

  function findBox(img) {
    const scale = Math.min(1, 640 / img.naturalWidth);
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const rows = new Uint32Array(h), cols = new Uint32Array(w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4, r = px[k], g = px[k + 1], b = px[k + 2];
      if (g > 110 && g - r > 35 && g - b > 35) { rows[y]++; cols[x]++; }
    }
    const edgeMin = Math.max(40, Math.round(w * 0.16));
    let top = -1, bottom = -1;
    rows.forEach((v, y) => { if (v >= edgeMin) { if (top < 0) top = y; bottom = y; } });
    if (top < 0 || bottom - top < 20) return null;
    let left = w, right = -1;
    for (let y = top; y <= bottom; y++) for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4, r = px[k], g = px[k + 1], b = px[k + 2];
      if (g > 110 && g - r > 35 && g - b > 35) { if (x < left) left = x; if (x > right) right = x; }
    }
    if (right - left < 20) return null;
    return { x: left / scale, y: top / scale, w: (right - left) / scale, h: (bottom - top) / scale };
  }

  function faceOf(box, img) {
    const side = Math.min(box.w, box.h) * 0.78;
    let f = { x: box.x + (box.w - side) / 2, y: box.y + Math.min(box.h * 0.06, 18), w: side, h: side };
    const pad = f.w * 0.18, top = -3;
    const x = Math.max(0, f.x - pad), y = Math.max(0, f.y - top);
    return { x, y, w: Math.min(img.naturalWidth - x, f.w + 2 * pad), h: Math.min(img.naturalHeight - y, f.h + pad + top) };
  }

  function fit(img) {
    const W = $("#screen").clientWidth, H = $("#screen").clientHeight;
    const s = Math.min(W / img.naturalWidth, H / img.naturalHeight);
    return { W, H, s, ox: (W - img.naturalWidth * s) / 2, oy: (H - img.naturalHeight * s) / 2 };
  }

  function cropFace(img, face) {
    const fc = $("#faceCrop"), ctx = fc.getContext("2d");
    const side = Math.max(face.w, face.h);
    ctx.fillStyle = "#121214"; ctx.fillRect(0, 0, fc.width, fc.height);
    ctx.drawImage(img, face.x + face.w / 2 - side / 2, face.y, side, side, 0, 0, fc.width, fc.height);
  }

  async function flyFace() {
    const hit = $("#hit").getBoundingClientRect();
    const dest = $("#faceCrop").getBoundingClientRect();
    const flight = $("#faceFlight");
    flight.width = 240; flight.height = 240;
    flight.getContext("2d").drawImage($("#faceCrop"), 0, 0);
    flight.hidden = false;
    flight.style.left = "0"; flight.style.top = "0";
    flight.style.width = `${dest.width}px`; flight.style.height = `${dest.height}px`;
    if (calm || !hit.width || !dest.width) { flight.hidden = true; return; }
    const startScaleX = hit.width / dest.width, startScaleY = hit.height / dest.height;
    const midX = (hit.left + dest.left) / 2 - 18;
    const midY = Math.min(hit.top, dest.top) - 28;
    const move = flight.animate([
      { transform: `translate(${hit.left}px, ${hit.top}px) scale(${startScaleX}, ${startScaleY})`, opacity: 1, offset: 0 },
      { transform: `translate(${midX}px, ${midY}px) scale(${(startScaleX + 1) / 2}, ${(startScaleY + 1) / 2})`, opacity: 1, offset: 0.46 },
      { transform: `translate(${dest.left}px, ${dest.top}px) scale(1, 1)`, opacity: 1, offset: 1 },
    ], { duration: 920, easing: "cubic-bezier(0.45, 0, 0.1, 1)", fill: "forwards" });
    await move.finished.catch(() => {});
    flight.hidden = true;
  }

  function enablePlayback() {
    restoreClip();
    state.playable = true;
    $("#playbar").hidden = false;
    $("#playbar").classList.remove("is-pending");
    $("#playBtn").textContent = video.paused ? "Play clip" : "Pause clip";
    if (!state.metaReady && video.error) {
      status(`<strong>Found.</strong> The clip cannot be played in this browser.`);
    }
  }

  async function showSighting(s, i, all, c, token, dur) {
    const kind = s.matched_by === "body" ? "body" : "face";
    const m = describeMatch(s.similarity, kind);
    markHit(s, i, dur);
    $$("#trackHits .seg").forEach((el) => el.classList.toggle("now", el.dataset.i === String(i)));
    $("#zoom").style.transform = "";
    $("#hit").hidden = true;
    $("#faceCrop").classList.remove("on");

    video.pause();
    await seek(s.start_sec);
    if (token !== state.replayToken) return;
    ping();
    await sleep(calm ? 0 : 180);
    if (token !== state.replayToken) return;
    affirm();

    const img = await loadImg(s.snapshot);
    if (token !== state.replayToken) return;
    const ev = $("#evidence");
    if (img) { ev.src = img.src; ev.alt = `Frame ${span(s.start_sec, s.end_sec)} with ${c.name} marked`; ev.hidden = false; }
    else ev.hidden = true;

    const box = img && findBox(img);
    if (img && box) {
      const g = fit(img), face = faceOf(box, img);
      const hit = $("#hit");
      Object.assign(hit.style, { left: `${g.ox + face.x * g.s}px`, top: `${g.oy + face.y * g.s}px`, width: `${face.w * g.s}px`, height: `${face.h * g.s}px` });
      hit.hidden = false;
      void hit.offsetWidth;
      cropFace(img, face);

      $("#stage").classList.add("paired");
      $("#pair").hidden = false;
      $("#pair").setAttribute("aria-hidden", "false");
      $("#pair").classList.remove("is-in");
      void $("#pair").offsetWidth;
      $("#pair").classList.add("is-in");
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const g2 = fit(img);
      Object.assign(hit.style, { left: `${g2.ox + face.x * g2.s}px`, top: `${g2.oy + face.y * g2.s}px`, width: `${face.w * g2.s}px`, height: `${face.h * g2.s}px` });
      await flyFace();
      if (token !== state.replayToken) return;
      $("#faceCrop").classList.add("on");

      await sleep(calm ? 0 : 280);
      if (token !== state.replayToken) return;
      const z = 1.35;
      const g3 = fit(img);
      const cx = g3.ox + (face.x + face.w / 2) * g3.s, cy = g3.oy + (face.y + face.h / 2) * g3.s;
      const tx = Math.min(0, Math.max(g3.W - g3.W * z, g3.W / 2 - cx * z));
      const ty = Math.min(0, Math.max(g3.H - g3.H * z, g3.H / 2 - cy * z));
      const zoom = $("#zoom");
      zoom.style.transformOrigin = "0 0";
      zoom.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    }

    $("#personFacts").hidden = true;
    $("#confirm").hidden = false;
    $("#confirmWhen").textContent = `${all.length === 1 ? "Once" : `${all.length} times`}, ${span(s.start_sec, s.end_sec)}, ${kind} match.`;

    const r = $("#report");
    r.hidden = false;
    r.setAttribute("aria-hidden", "false");
    r.className = "report found";
    r.classList.remove("is-in");
    void r.offsetWidth;
    r.classList.add("is-in");
    $("#reportCount").textContent = `Sighting ${i + 1} of ${all.length}`;
    $("#reportTitle").textContent = kind === "face" ? `This is ${c.name}` : `Likely ${c.name}`;
    $("#rSim").textContent = `${m.pct}%`;
    $("#rName").textContent = c.name;
    $("#rLast").textContent = c.last_seen || "Not recorded";
    $("#rSeen").textContent = span(s.start_sec, s.end_sec);
    $("#rBy").textContent = kind === "face" ? "Face" : "Body";
    $("#rCase").textContent = c.case_id;
    $("#rNote").textContent = `${m.label}. ${m.note}`;
    $("#rNote").title = $("#rNote").textContent;
    setReportActions(false);
  }

  function setReportActions(on) {
    [$("#replayBtn"), $("#toResults")].forEach((el) => {
      el.hidden = false;
      el.classList.toggle("is-pending", !on);
      el.setAttribute("aria-hidden", on ? "false" : "true");
      if (el.tagName === "BUTTON") el.disabled = !on;
    });
  }

  async function presentScan(d) {
    const c = caseById(d.case_id) || { name: d.case_id, case_id: d.case_id, last_seen: "" };
    const token = ++state.replayToken;
    video.loop = false; video.pause(); video.playbackRate = 1;
    $("#screenRate").hidden = true;
    const sightings = [...(d.sightings || [])].sort((a, b) => a.start_sec - b.start_sec);
    const dur = Number(d.video?.duration_sec) || video.duration || Math.max(1, ...sightings.map((s) => s.end_sec));
    ticks($("#ticks"), dur);
    $("#trackHits").innerHTML = "";

    if (!d.found || !sightings.length) {
      await seek(0);
      status(`<strong>Not found.</strong> ${esc(c.name)} does not appear in this clip. ${Number(d.video?.sampled_frames || 0).toLocaleString()} frames were checked.`);
      const r = $("#report");
      r.hidden = false;
      r.setAttribute("aria-hidden", "false");
      r.className = "report is-in";
      $("#reportCount").textContent = "Scan finished";
      $("#reportTitle").textContent = "Not found in this footage";
      $("#rSim").textContent = "None";
      $("#rName").textContent = c.name;
      $("#rLast").textContent = c.last_seen || "Not recorded";
      $("#rSeen").textContent = "Not seen";
      $("#rBy").textContent = "None";
      $("#rCase").textContent = c.case_id;
      $("#rNote").textContent = "Try another camera, a longer clip, or add clearer reference photos to the case. Distant, dark, masked or back-facing people can be missed.";
      $("#rNote").title = $("#rNote").textContent;
      setReportActions(true);
      $("#replayBtn").classList.add("is-pending");
      $("#replayBtn").disabled = true;
      enablePlayback();
      return;
    }

    status(`<strong>Found.</strong> ${esc(c.name)} appears ${sightings.length === 1 ? "once" : `${sightings.length} times`} in this clip.`);
    for (let i = 0; i < sightings.length; i++) {
      await showSighting(sightings[i], i, sightings, c, token, dur);
      if (token !== state.replayToken) return;
      if (i < sightings.length - 1) await sleep(calm ? 1500 : 3200);
      if (token !== state.replayToken) return;
    }
    setReportActions(true);
    enablePlayback();
    status(`<strong>Found.</strong> ${esc(c.name)} appears ${sightings.length === 1 ? "once" : `${sightings.length} times`}. Play the clip, or click the timeline, to see what they were doing.`);
  }

  function renderResults(d) {
    const c = caseById(d.case_id) || { name: d.case_id, photo_urls: [] };
    const sightings = [...(d.sightings || [])].sort((a, b) => a.start_sec - b.start_sec);
    const v = d.video || {};
    const dur = Number(v.duration_sec) || Math.max(1, ...sightings.map((s) => s.end_sec));
    $("#resultsEmpty").hidden = true;
    $("#resultsBody").hidden = false;

    show($("#vPhoto"), c.photo_urls?.[0]);
    $("#vPhoto").alt = `Reference photo of ${c.name}`;
    $("#vId").textContent = `Case ${d.case_id}`;
    $("#vName").textContent = c.name;
    const line = $("#vLine");
    line.className = `verdict-line${d.found ? " found" : ""}`;
    line.textContent = d.found
      ? `Found in ${v.filename || "the clip"}: ${sightings.length} sighting${sightings.length === 1 ? "" : "s"}`
      : `Not found in ${v.filename || "the clip"}`;

    $("#vFacts").innerHTML = [
      ["Clip", v.filename || ""], ["Length", clock(v.duration_sec)], ["Frame rate", `${v.fps ?? 0} fps`],
      ["Frames", Number(v.frames || 0).toLocaleString()], ["Frames checked", Number(v.sampled_frames || 0).toLocaleString()],
      ["Reference photos", d.reference_photos ?? 0],
    ].map(([k, val]) => `<div><dt>${esc(k)}</dt><dd>${esc(val)}</dd></div>`).join("");

    drawSegs($("#rTrackHits"), sightings, dur);
    ticks($("#rTicks"), dur);

    $("#sightings").innerHTML = sightings.length ? sightings.map((s, i) => {
      const kind = s.matched_by === "body" ? "body" : "face";
      const m = describeMatch(s.similarity, kind);
      return `<li class="sighting ${kind}">
        <div class="snap">${s.snapshot ? `<img src="${esc(s.snapshot)}" alt="Frame ${span(s.start_sec, s.end_sec)}" loading="lazy" />` : "<p>No snapshot saved</p>"}</div>
        <div>
          <h3>Sighting ${i + 1}: ${span(s.start_sec, s.end_sec)}</h3>
          <dl class="s-grid">
            <div><dt>Matched by</dt><dd>${kind === "face" ? "Face" : "Body"}</dd></div>
            <div><dt>Similarity</dt><dd>${m.pct}%</dd><div class="meter"><i style="width:${Math.min(100, m.pct)}%"></i></div></div>
            <div><dt>Reading</dt><dd>${esc(m.label)}</dd></div>
          </dl>
          <p class="s-note">${esc(m.note)}</p>
        </div>
      </li>`;
    }).join("") : `<li class="sighting"><div><h3>No sightings</h3><p class="s-note">The person was not seen in this clip.</p></div></li>`;

    $("#rawJson").textContent = JSON.stringify(d, null, 2);
  }

  function seekFromTrack(e) {
    if (!state.playable || !video.duration || state.busy) return;
    const rect = $("#track").getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    $("#evidence").hidden = true;
    $("#hit").hidden = true;
    $("#zoom").style.transform = "";
    video.currentTime = x * video.duration;
  }

  document.addEventListener("click", (e) => {
    const row = e.target.closest(".case-row");
    if (row) { e.preventDefault(); $("#caseSelect").value = row.dataset.case; go("scan"); return; }
    const t = e.target.closest("[data-go]");
    if (t) {
      e.preventDefault();
      if (t.classList.contains("is-pending")) return;
      const openCases = t.classList.contains("tab") && t.dataset.go === "cases";
      go(t.dataset.go);
      if (openCases) requestAnimationFrame(openCaseList);
    }
  });
  addEventListener("hashchange", route);

  $("#photoInput").addEventListener("change", (e) => { addPhotos(e.target.files); e.target.value = ""; });
  dropZone($("#photoDrop"), addPhotos);
  $("#caseForm").addEventListener("submit", saveCase);
  $("#readyContinue").addEventListener("click", () => { $("#readyCard").hidden = true; });

  $("#videoInput").addEventListener("change", (e) => { if (e.target.files.length) pickVideo(e.target.files); e.target.value = ""; });
  dropZone($("#screen"), pickVideo);
  $("#videoDrop").addEventListener("click", () => $("#videoInput").click());
  $("#caseSelect").addEventListener("change", () => { renderCaseMenu(); renderPerson(); resetStage(); state.playable = false; });
  $("#casePickBtn").addEventListener("click", () => setCaseMenu($("#caseMenu").hidden));
  $("#caseMenu").addEventListener("click", (e) => {
    const opt = e.target.closest("[role='option']");
    if (opt) chooseCase(opt.dataset.case);
  });
  $("#caseMenu").addEventListener("keydown", (e) => {
    const opts = $$("#caseMenu [role='option']");
    const i = opts.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); setCaseMenu(false); $("#casePickBtn").focus(); }
    if (e.key === "ArrowDown") { e.preventDefault(); opts[Math.min(opts.length - 1, i + 1)]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); opts[Math.max(0, i - 1)]?.focus(); }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (i >= 0) chooseCase(opts[i].dataset.case); }
  });
  $("#casePickBtn").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") { e.preventDefault(); setCaseMenu(true); }
  });
  document.addEventListener("click", (e) => {
    if (!$("#caseMenu").hidden && !e.target.closest(".case-pick")) setCaseMenu(false);
  });
  $("#scanBtn").addEventListener("click", startScan);
  $("#replayBtn").addEventListener("click", () => state.scan && presentScan(state.scan));
  $("#playBtn").addEventListener("click", async () => {
    if (!state.playable) return;
    const t = video.currentTime || 0;
    if (video.error || video.readyState < 2) {
      restoreClip(true);
      await new Promise((resolve) => {
        if (video.readyState >= 2) resolve();
        else video.addEventListener("loadeddata", resolve, { once: true });
      });
      if (t) video.currentTime = t;
    } else restoreClip();
    $("#evidence").hidden = true;
    $("#hit").hidden = true;
    $("#zoom").style.transform = "";
    if (video.paused) video.play().catch(() => status("The clip could not start playing in this browser."));
    else video.pause();
    $("#playBtn").textContent = video.paused ? "Play clip" : "Pause clip";
  });
  video.addEventListener("play", () => { if (state.playable) $("#playBtn").textContent = "Pause clip"; });
  video.addEventListener("pause", () => { if (state.playable) $("#playBtn").textContent = "Play clip"; });
  $("#track").addEventListener("click", seekFromTrack);
  $("#track").addEventListener("keydown", (e) => {
    if (!state.playable || !video.duration) return;
    if (e.key === "ArrowRight") { video.currentTime = Math.min(video.duration, video.currentTime + 1); e.preventDefault(); }
    if (e.key === "ArrowLeft") { video.currentTime = Math.max(0, video.currentTime - 1); e.preventDefault(); }
  });
  addEventListener("resize", () => { placeTab(); fitClip(); $("#zoom").style.transform = ""; $("#hit").hidden = true; });

  route();
  health();
  loadCases();
})();
