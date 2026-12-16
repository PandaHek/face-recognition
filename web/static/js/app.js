/* Missing Person Search: frontend.
   Uses only the endpoints in docs/API.md. The scan request returns once, at
   the end, so while it runs the clip is played locally at high speed; when the
   answer arrives each sighting is replayed: ping, frame, face zoom, report. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const state = { cases: [], photos: [], video: null, scan: null, busy: false, replayToken: 0 };

  // ---------- small helpers ----------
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

  /**
   * How strong is this sighting, in words a reviewer can act on.
   * Face matches are stronger evidence than body matches (docs/API.md).
   */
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

  // ---------- routing ----------
  const views = ["cases", "new", "scan", "results"];
  function route() {
    let v = location.hash.slice(1);
    if (!views.includes(v)) v = "cases";
    $$(".view").forEach((el) => el.classList.toggle("on", el.id === `view-${v}`));
    $$(".tab").forEach((t) => (t.dataset.go === v ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    if (v === "scan") renderPerson();
  }
  function go(v) { if (location.hash !== `#${v}`) location.hash = v; else route(); scrollTo(0, 0); }

  // ---------- engine ----------
  async function health() {
    const el = $("#engine");
    try {
      const d = await api("/api/health");
      el.textContent = d.engine === "insightface" ? "Matching engine: InsightFace" : `Matching engine: ${d.engine}`;
      el.classList.remove("down");
    } catch {
      el.textContent = "Server offline";
      el.classList.add("down");
    }
  }

  // ---------- cases ----------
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
        ${c.photo_urls?.[0] ? `<img src="${esc(c.photo_urls[0])}" alt="" loading="lazy" />` : `<span class="no-photo"></span>`}
        <div><p class="cid">${esc(c.case_id)}</p><h2>${esc(c.name)}</h2></div>
        <p class="seen">${c.last_seen ? `Last seen ${esc(c.last_seen)}` : "Last seen not recorded"}</p>
        <p class="count">${c.photos.length} reference photo${c.photos.length === 1 ? "" : "s"}${c.notes ? `. ${esc(c.notes)}` : ""}</p>
        <span class="btn btn-quiet" aria-hidden="true">Scan footage</span>
      </a>`).join("");
  }

  function renderSelect() {
    const sel = $("#caseSelect");
    const keep = sel.value;
    sel.innerHTML = state.cases.length
      ? state.cases.map((c) => `<option value="${esc(c.case_id)}">${esc(c.case_id)}: ${esc(c.name)}</option>`).join("")
      : `<option value="">No cases yet</option>`;
    sel.disabled = !state.cases.length;
    if (keep && caseById(keep)) sel.value = keep;
    renderPerson();
  }

  function renderPerson() {
    const c = caseById($("#caseSelect").value);
    show($("#personPhoto"), c?.photo_urls?.[0]);
    show($("#refCrop"), c?.photo_urls?.[0]);
    $("#personPhoto").alt = c ? `Reference photo of ${c.name}` : "";
    $("#refCrop").alt = c ? `Reference photo of ${c.name}` : "";
    $("#personId").textContent = c ? `Case ${c.case_id}` : "";
    $("#personName").textContent = c ? c.name : "No case selected";
    $("#personRefs").innerHTML = (c?.photo_urls || []).slice(1, 6)
      .map((u) => `<li><img src="${esc(u)}" alt="" loading="lazy" /></li>`).join("");
    const rows = c ? [["Last seen", c.last_seen || "Not recorded"], ["Description", c.notes || "None given"], ["Photos", String(c.photos.length)]] : [];
    $("#personFacts").innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
    readyCheck();
  }

  // ---------- new case ----------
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
      go("scan");
    } catch (err) {
      setMsg(msg, err.message, "bad");
    } finally {
      btn.disabled = false; btn.textContent = "Save case";
    }
  }

  // ---------- scan: clip ----------
  const video = $("#video");

  function pickVideo(files) {
    const file = [...files].find((f) => f.type.startsWith("video/") || /\.(mp4|avi|mov|mkv|webm)$/i.test(f.name));
    if (!file) { status("That file is not a video. Use mp4, avi, mov, mkv or webm."); return; }
    state.video = file;
    resetStage();
    if (video.src) URL.revokeObjectURL(video.src);
    video.src = URL.createObjectURL(file);
    $("#videoDrop").hidden = true;
    $("#clipName").textContent = file.name;
    $("#fileBtnText").textContent = "Change footage";
    const mb = file.size < 1048576 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1048576).toFixed(1)} MB`;
    $("#clipMeta").textContent = mb;
    $("#noPreview").hidden = true;
    video.onloadedmetadata = () => {
      $("#noPreview").hidden = true;
      $("#clipMeta").textContent = `${clock(video.duration)} long, ${video.videoWidth} × ${video.videoHeight}, ${mb}`;
      ticks($("#ticks"), video.duration);
    };
    video.onerror = () => { $("#clipMeta").textContent = `${mb}, format not playable in this browser`; $("#noPreview").hidden = false; };
    status("Ready. Start the scan to search this clip.");
    readyCheck();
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

  // playhead follows the video
  (function follow() {
    if (video.duration) $("#playhead").style.left = `${(100 * video.currentTime) / video.duration}%`;
    requestAnimationFrame(follow);
  })();

  // live strip of real frames grabbed from the playing clip
  let stripTimer = null;
  function startStrip() {
    const strip = $("#strip");
    strip.innerHTML = "";
    stripTimer = setInterval(() => {
      if (!video.videoWidth || video.readyState < 2) return;
      const h = 48, w = Math.round((h * video.videoWidth) / video.videoHeight);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(video, 0, 0, w, h);
      strip.appendChild(c);
      const max = Math.ceil(strip.clientWidth / (w + 2)) + 1;
      while (strip.children.length > max) strip.firstChild.remove();
    }, calm ? 900 : 220);
  }
  function stopStrip() { clearInterval(stripTimer); stripTimer = null; }

  // ---------- scan: request ----------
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
  function ping() {
    try {
      audio = audio || new AudioContext();
      const t = audio.currentTime;
      [880, 1320].forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = f; o.type = "sine";
        g.gain.setValueAtTime(0, t + i * .09);
        g.gain.linearRampToValueAtTime(.12, t + i * .09 + .01);
        g.gain.exponentialRampToValueAtTime(.0001, t + i * .09 + .22);
        o.connect(g).connect(audio.destination);
        o.start(t + i * .09); o.stop(t + i * .09 + .25);
      });
    } catch { /* sound is optional */ }
  }

  async function startScan() {
    const c = caseById($("#caseSelect").value);
    if (!c || !state.video) return;
    state.busy = true; state.replayToken++;
    readyCheck();
    resetStage();
    try { audio = audio || new AudioContext(); audio.resume(); } catch { /* optional */ }

    const btn = $("#scanBtn");
    btn.textContent = "Scanning"; btn.classList.add("busy");
    const bar = $("#upload"), fill = $("#uploadFill");
    bar.hidden = false; fill.style.width = "0%";

    let searching = false, t0 = 0, tick = null;
    const body = new FormData();
    body.append("video", state.video, state.video.name);

    const beginSearch = () => {
      if (searching) return;
      searching = true; bar.hidden = true; t0 = performance.now();
      video.loop = true; video.currentTime = 0;
      video.playbackRate = 16;
      video.play().catch(() => {});
      $("#screenRate").hidden = false;
      $("#screenRate").textContent = `Playing at ${video.playbackRate}×`;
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
      clearInterval(tick);
      stopStrip();
      state.scan = data;
      renderResults(data);
      await presentScan(data);
    } catch (err) {
      clearInterval(tick); stopStrip();
      video.pause(); video.loop = false; video.playbackRate = 1;
      $("#screenRate").hidden = true; bar.hidden = true;
      status(`<strong>Scan stopped.</strong> ${esc(err.message)}`);
    } finally {
      state.busy = false;
      btn.textContent = "Start scan"; btn.classList.remove("busy");
      readyCheck();
    }
  }

  // ---------- scan: the match moment ----------
  function resetStage() {
    $("#zoom").style.transform = "";
    $("#hit").hidden = true;
    $("#evidence").hidden = true;
    $("#faceCrop").classList.remove("on");
    $("#confirm").hidden = true;
    $("#report").hidden = true;
    $("#trackHits").innerHTML = "";
    $("#strip").innerHTML = "";
    $("#screenRate").hidden = true;
  }

  function drawSegs(el, sightings, dur) {
    el.innerHTML = sightings.map((s, i) => {
      const left = (100 * s.start_sec) / dur;
      const width = Math.max(0.4, (100 * (s.end_sec - s.start_sec)) / dur);
      return `<span class="seg ${s.matched_by === "body" ? "body" : "face"}" data-i="${i}" style="left:${left}%;width:${width}%"
        title="${span(s.start_sec, s.end_sec)}, ${s.matched_by} match"></span>`;
    }).join("");
  }

  function seek(sec) {
    return new Promise((resolve) => {
      if (!video.duration) return resolve();
      const done = () => { video.removeEventListener("seeked", done); resolve(); };
      video.addEventListener("seeked", done);
      video.currentTime = Math.min(sec, video.duration - 0.05);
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

  // The API has no box coordinates, but the backend draws the match box in
  // green (RGB 70,180,40) on every snapshot. Find that box's edges.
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
      if (g > 130 && g - r > 60 && g - b > 80) { rows[y]++; cols[x]++; }
    }
    const edges = (arr) => {
      const max = Math.max(...arr);
      if (max < 12) return null;
      let a = -1, z = -1;
      arr.forEach((v, i) => { if (v >= max * 0.55) { if (a < 0) a = i; z = i; } });
      return z - a > 6 ? [a, z] : null;
    };
    const ys = edges(rows), xs = edges(cols);
    if (!ys || !xs) return null;
    return { x: xs[0] / scale, y: ys[0] / scale, w: (xs[1] - xs[0]) / scale, h: (ys[1] - ys[0]) / scale };
  }

  // The box is the body box when there is one; the face sits in its top part.
  function faceOf(box, img) {
    let f = box;
    if (box.h > box.w * 1.3) {
      const side = box.w * 0.62;
      f = { x: box.x + (box.w - side) / 2, y: box.y + box.h * 0.01, w: side, h: side };
    }
    // pad the sides, but keep the top tight: the backend's label sits just above the box
    const pad = f.w * 0.18, top = -3; // start just inside the box line
    const x = Math.max(0, f.x - pad), y = Math.max(0, f.y - top);
    return { x, y, w: Math.min(img.naturalWidth - x, f.w + 2 * pad), h: Math.min(img.naturalHeight - y, f.h + pad + top) };
  }

  // map image pixels to the screen (object-fit: contain)
  function fit(img) {
    const W = $("#screen").clientWidth, H = $("#screen").clientHeight;
    const s = Math.min(W / img.naturalWidth, H / img.naturalHeight);
    return { W, H, s, ox: (W - img.naturalWidth * s) / 2, oy: (H - img.naturalHeight * s) / 2 };
  }

  async function showSighting(s, i, all, c, token) {
    const kind = s.matched_by === "body" ? "body" : "face";
    const m = describeMatch(s.similarity, kind);
    $$("#trackHits .seg").forEach((el) => el.classList.toggle("now", el.dataset.i === String(i)));
    $("#zoom").style.transform = "";
    $("#hit").hidden = true;
    $("#faceCrop").classList.remove("on");

    video.pause();
    await seek(s.start_sec);
    if (token !== state.replayToken) return;
    ping();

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

      // face crop beside the reference photo
      const fc = $("#faceCrop"), ctx = fc.getContext("2d");
      const side = Math.max(face.w, face.h);
      ctx.fillStyle = "#24272a"; ctx.fillRect(0, 0, fc.width, fc.height);
      ctx.drawImage(img, face.x + face.w / 2 - side / 2, face.y, side, side, 0, 0, fc.width, fc.height);
      fc.classList.add("on");

      // slight zoom towards the face, kept inside the frame
      await sleep(calm ? 0 : 450);
      if (token !== state.replayToken) return;
      const z = 1.7;
      const cx = g.ox + (face.x + face.w / 2) * g.s, cy = g.oy + (face.y + face.h / 2) * g.s;
      const tx = Math.min(0, Math.max(g.W - g.W * z, g.W / 2 - cx * z));
      const ty = Math.min(0, Math.max(g.H - g.H * z, g.H / 2 - cy * z));
      const zoom = $("#zoom");
      zoom.style.transformOrigin = "0 0";
      zoom.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    }

    // side panel: this is the person
    $("#confirm").hidden = false;
    $("#confirmWhen").textContent = `${all.length === 1 ? "Once" : `${all.length} times`}. Now showing ${span(s.start_sec, s.end_sec)}, ${kind} match.`;

    // report card
    const r = $("#report");
    r.hidden = true; void r.offsetWidth; r.hidden = false;
    r.className = "report found";
    $("#reportCount").textContent = `Sighting ${i + 1} of ${all.length}`;
    $("#reportTitle").textContent = kind === "face" ? `This is ${c.name}` : `Likely ${c.name}`;
    $("#rBy").textContent = kind === "face" ? "Face" : "Body";
    $("#rSim").textContent = `${m.pct}%`;
    $("#rSeen").textContent = span(s.start_sec, s.end_sec);
    $("#rCase").textContent = c.case_id;
    $("#rNote").textContent = `${m.label}. ${m.note}`;
    $("#replayBtn").hidden = true;
    $("#toResults").hidden = true;
  }

  async function presentScan(d) {
    const c = caseById(d.case_id) || { name: d.case_id, case_id: d.case_id };
    const token = ++state.replayToken;
    video.loop = false; video.pause(); video.playbackRate = 1;
    $("#screenRate").hidden = true;
    const sightings = [...(d.sightings || [])].sort((a, b) => a.start_sec - b.start_sec);
    const dur = Number(d.video?.duration_sec) || video.duration || Math.max(1, ...sightings.map((s) => s.end_sec));
    ticks($("#ticks"), dur);

    if (!d.found || !sightings.length) {
      await seek(0);
      status(`<strong>Not found.</strong> ${esc(c.name)} does not appear in this clip. ${Number(d.video?.sampled_frames || 0).toLocaleString()} frames were checked.`);
      const r = $("#report");
      r.hidden = false; r.className = "report";
      $("#reportCount").textContent = "Scan finished";
      $("#reportTitle").textContent = `${c.name} was not found in this footage`;
      $("#rBy").textContent = "None"; $("#rSim").textContent = "None";
      $("#rSeen").textContent = "Not seen"; $("#rCase").textContent = c.case_id;
      $("#rNote").textContent = "Try another camera, a longer clip, or add clearer reference photos to the case. Distant, dark, masked or back-facing people can be missed.";
      $("#replayBtn").hidden = true; $("#toResults").hidden = false;
      return;
    }

    drawSegs($("#trackHits"), sightings, dur);
    status(`<strong>Found.</strong> ${esc(c.name)} appears ${sightings.length === 1 ? "once" : `${sightings.length} times`} in this clip.`);
    for (let i = 0; i < sightings.length; i++) {
      await showSighting(sightings[i], i, sightings, c, token);
      if (token !== state.replayToken) return;
      if (i < sightings.length - 1) await sleep(calm ? 1500 : 3200);
      if (token !== state.replayToken) return;
    }
    $("#replayBtn").hidden = false;
    $("#toResults").hidden = false;
  }

  // ---------- results ----------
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

  // ---------- wire up ----------
  document.addEventListener("click", (e) => {
    const row = e.target.closest(".case-row");
    if (row) { e.preventDefault(); $("#caseSelect").value = row.dataset.case; go("scan"); return; }
    const t = e.target.closest("[data-go]");
    if (t) { e.preventDefault(); go(t.dataset.go); }
  });
  addEventListener("hashchange", route);

  $("#photoInput").addEventListener("change", (e) => { addPhotos(e.target.files); e.target.value = ""; });
  dropZone($("#photoDrop"), addPhotos);
  $("#caseForm").addEventListener("submit", saveCase);

  $("#videoInput").addEventListener("change", (e) => { if (e.target.files.length) pickVideo(e.target.files); e.target.value = ""; });
  dropZone($("#screen"), pickVideo);
  $("#videoDrop").addEventListener("click", () => $("#videoInput").click());
  $("#caseSelect").addEventListener("change", () => { renderPerson(); resetStage(); });
  $("#scanBtn").addEventListener("click", startScan);
  $("#replayBtn").addEventListener("click", () => state.scan && presentScan(state.scan));
  addEventListener("resize", () => { $("#zoom").style.transform = ""; $("#hit").hidden = true; });

  route();
  health();
  loadCases();
})();
