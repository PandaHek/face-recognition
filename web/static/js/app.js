(() => {
  const TARGET_CAMERA = 25;
  const MIN_GALLERY = 3;

  const STRENGTHEN_BURST = 20;
  const state = {
    mode: "camera",
    galleryFiles: [],
    captureFrames: [],
    enrollStream: null,
    recognizeStream: null,
    recognizeTimer: null,
    recognizeRaf: null,
    faceDetector: null,
    tracks: [],
    identities: [],
    identifyBusy: false,
    strengthenStream: null,
    strengthenPersonId: null,
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  function setMsg(el, text, kind = "") {
    el.textContent = text || "";
    el.classList.remove("ok", "bad");
    if (kind) el.classList.add(kind);
  }

  function tickClock() {
    const now = new Date();
    $("#clock").textContent = now.toTimeString().slice(0, 8);
  }

  function setRec(live) {
    const pill = $("#recPill");
    pill.classList.toggle("live", live);
    pill.innerHTML = live ? "<i></i> REC" : "<i></i> REC";
  }

  async function api(url, options = {}) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({ ok: false, error: "Bad response" }));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function showView(name) {
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
    $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    if (name === "people") loadPeople();
    if (name === "attendance") loadAttendance();
    if (name === "overview") refreshOverview();
    if (name !== "enroll") stopEnrollCamera();
    if (name !== "recognize") stopRecognize();
    if (name !== "people") closeStrengthen();
  }

  function setMode(mode) {
    state.mode = mode;
    $$("[data-mode]").forEach((b) => {
      if (b.disabled) return;
      b.classList.toggle("active", b.dataset.mode === mode);
    });
    $("#mode-camera").classList.toggle("active", mode === "camera");
    $("#mode-gallery").classList.toggle("active", mode === "gallery");
    showView("enroll");
  }

  async function refreshOverview() {
    try {
      const data = await api("/api/people");
      $("#overviewCount").textContent = String(data.people.length);
    } catch {
      $("#overviewCount").textContent = "0";
    }
  }

  async function loadPeople() {
    const table = $("#peopleTable");
    try {
      const data = await api("/api/people");
      if (!data.people.length) {
        table.innerHTML = `<div class="empty">no one enrolled yet</div>`;
        return;
      }
      table.innerHTML = `
        <div class="row head"><span>name</span><span>roll</span><span>branch</span><span>photos</span><span></span></div>
        ${data.people
          .map(
            (p) => `
          <div class="row">
            <strong>${escapeHtml(p.name)}</strong>
            <span class="mono">${escapeHtml(p.roll_number)}</span>
            <span>${escapeHtml(p.branch)}</span>
            <span class="mono">${p.samples}</span>
            <div class="row-actions-cell">
              <button class="strengthen" data-boost="${p.id}" data-name="${escapeHtml(p.name)}">STRENGTHEN</button>
              <button class="danger" data-del="${p.id}">REMOVE</button>
            </div>
          </div>`
          )
          .join("")}
      `;
      table.querySelectorAll("[data-del]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!confirm("Remove this person?")) return;
          await api(`/api/people/${btn.dataset.del}`, { method: "DELETE" });
          loadPeople();
          refreshOverview();
        });
      });
      table.querySelectorAll("[data-boost]").forEach((btn) => {
        btn.addEventListener("click", () =>
          openStrengthen(Number(btn.dataset.boost), btn.dataset.name).catch((err) =>
            alert(err.message)
          )
        );
      });
    } catch (err) {
      table.innerHTML = `<div class="empty">${escapeHtml(err.message)}</div>`;
    }
  }

  async function loadAttendance() {
    const table = $("#attendanceTable");
    try {
      const data = await api("/api/attendance");
      if (!data.rows.length) {
        table.innerHTML = `<div class="empty">no attendance marked today</div>`;
        return;
      }
      table.innerHTML = `
        <div class="row head"><span>time</span><span>roll</span><span>name</span><span>branch</span><span></span></div>
        ${data.rows
          .map(
            (r) => `
          <div class="row">
            <span class="mono">${escapeHtml(r.time)}</span>
            <span class="mono">${escapeHtml(r.roll_number)}</span>
            <strong>${escapeHtml(r.name)}</strong>
            <span>${escapeHtml(r.branch)}</span>
            <span></span>
          </div>`
          )
          .join("")}
      `;
    } catch (err) {
      table.innerHTML = `<div class="empty">${escapeHtml(err.message)}</div>`;
    }
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  async function startEnrollCamera() {
    stopEnrollCamera();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    state.enrollStream = stream;
    const video = $("#enrollVideo");
    video.srcObject = stream;
    await video.play();
    $("#captureEnroll").disabled = false;
    $("#enrollStatus").textContent = "camera ready · look at the lens";
    setRec(true);
  }

  function stopEnrollCamera() {
    if (state.enrollStream) {
      state.enrollStream.getTracks().forEach((t) => t.stop());
      state.enrollStream = null;
    }
    const video = $("#enrollVideo");
    if (video) video.srcObject = null;
    $("#captureEnroll").disabled = true;
    if (!$("#recognizeVideo")?.srcObject) setRec(false);
  }

  function grabFrame(video) {
    const canvas = $("#enrollCanvas");
    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", 0.85);
  }

  async function captureSamples() {
    const video = $("#enrollVideo");
    if (!state.enrollStream || !video.videoWidth) {
      setMsg($("#enrollMsg"), "Start the camera first.", "bad");
      return;
    }
    state.captureFrames = [];
    $("#captureEnroll").disabled = true;
    $("#enrollStatus").textContent = "capturing… move your head slightly";
    setMsg($("#enrollMsg"), "");

    for (let i = 0; i < TARGET_CAMERA; i++) {
      state.captureFrames.push(grabFrame(video));
      $("#captureCount").textContent = `${i + 1} / ${TARGET_CAMERA}`;
      await wait(120);
    }
    $("#enrollStatus").textContent = `${state.captureFrames.length} frames captured`;
    $("#captureEnroll").disabled = false;
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function renderGalleryThumbs() {
    const box = $("#galleryThumbs");
    box.innerHTML = state.galleryFiles
      .map((file) => {
        const url = URL.createObjectURL(file);
        return `<figure><img src="${url}" alt="" /></figure>`;
      })
      .join("");
    $("#galleryHint").textContent = `${state.galleryFiles.length} photos selected`;
  }

  function addGalleryFiles(fileList) {
    const incoming = [...fileList].filter((f) => f.type.startsWith("image/"));
    state.galleryFiles = [...state.galleryFiles, ...incoming].slice(0, 40);
    renderGalleryThumbs();
  }

  async function submitEnroll(event) {
    event.preventDefault();
    const form = event.target;
    const name = form.name.value.trim();
    const roll_number = form.roll_number.value.trim();
    const branch = form.branch.value.trim();
    const btn = $("#enrollSubmit");
    btn.disabled = true;
    setMsg($("#enrollMsg"), "enrolling…");

    try {
      let data;
      if (state.mode === "gallery") {
        if (state.galleryFiles.length < MIN_GALLERY) {
          throw new Error(`Select at least ${MIN_GALLERY} different photos with a clear face.`);
        }
        const body = new FormData();
        body.append("name", name);
        body.append("roll_number", roll_number);
        body.append("branch", branch);
        state.galleryFiles.forEach((file) => body.append("photos", file));
        data = await api("/api/enroll/gallery", { method: "POST", body });
      } else {
        if (state.captureFrames.length < 10) {
          throw new Error("Capture camera samples first.");
        }
        data = await api("/api/enroll/camera", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, roll_number, branch, frames: state.captureFrames }),
        });
      }
      const dup = data.duplicated
        ? ` · ${data.unique} unique + ${data.duplicated} filled`
        : "";
      setMsg(
        $("#enrollMsg"),
        `enrolled ${data.person.name} · ${data.saved} samples${dup} · model ${data.trained}`,
        "ok"
      );
      form.reset();
      state.galleryFiles = [];
      state.captureFrames = [];
      $("#galleryThumbs").innerHTML = "";
      $("#galleryHint").textContent = "0 photos selected";
      $("#captureCount").textContent = `0 / ${TARGET_CAMERA}`;
      refreshOverview();
    } catch (err) {
      setMsg($("#enrollMsg"), err.message, "bad");
    } finally {
      btn.disabled = false;
    }
  }

  async function ensureFaceDetector() {
    if (state.faceDetector !== undefined && state.faceDetector !== null) {
      return state.faceDetector;
    }
    if (!("FaceDetector" in window)) {
      state.faceDetector = false;
      return false;
    }
    try {
      state.faceDetector = new FaceDetector({ fastMode: true, maxDetectedFaces: 6 });
      return state.faceDetector;
    } catch {
      state.faceDetector = false;
      return false;
    }
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function iou(a, b) {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w);
    const y2 = Math.min(a.y + a.h, b.y + b.h);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    const union = a.w * a.h + b.w * b.h - inter;
    return union <= 0 ? 0 : inter / union;
  }

  function grabVideoFrame(video, mirror = true) {
    const canvas = document.createElement("canvas");
    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (mirror) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, w, h);
    return canvas;
  }

  async function detectLocalBoxes(video) {
    const detector = await ensureFaceDetector();
    if (!detector) return null;
    try {
      const faces = await detector.detect(video);
      const vw = video.videoWidth || 1;
      const vh = video.videoHeight || 1;
      // Video is CSS-mirrored; convert detector coords into mirrored display space.
      return faces.map((face) => {
        const box = face.boundingBox;
        return {
          x: 1 - (box.x + box.width) / vw,
          y: box.y / vh,
          w: box.width / vw,
          h: box.height / vh,
        };
      });
    } catch {
      return null;
    }
  }

  function assignIdentities(tracks, identities) {
    const used = new Set();
    tracks.forEach((track) => {
      let best = null;
      let bestScore = 0.12;
      identities.forEach((identity, index) => {
        if (used.has(index) || !identity.box) return;
        const score = iou(track.box, identity.box);
        if (score > bestScore) {
          bestScore = score;
          best = { identity, index };
        }
      });
      if (best) {
        used.add(best.index);
        track.identity = best.identity;
      }
    });
  }

  function updateTracks(detected) {
    const next = [];
    const leftover = [...state.tracks];
    detected.forEach((box) => {
      let bestIndex = -1;
      let bestScore = 0.08;
      leftover.forEach((track, index) => {
        const score = iou(track.box, box);
        if (score > bestScore) {
          bestScore = score;
          bestIndex = index;
        }
      });
      if (bestIndex >= 0) {
        const track = leftover.splice(bestIndex, 1)[0];
        track.target = box;
        track.missed = 0;
        next.push(track);
      } else {
        next.push({
          box: { ...box },
          target: { ...box },
          identity: null,
          missed: 0,
        });
      }
    });
    leftover.forEach((track) => {
      track.missed += 1;
      if (track.missed < 8) next.push(track);
    });
    state.tracks = next;
    if (state.identities.length) assignIdentities(state.tracks, state.identities);
  }

  function smoothTracks() {
    state.tracks.forEach((track) => {
      const t = 0.5;
      track.box = {
        x: lerp(track.box.x, track.target.x, t),
        y: lerp(track.box.y, track.target.y, t),
        w: lerp(track.box.w, track.target.w, t),
        h: lerp(track.box.h, track.target.h, t),
      };
    });
  }

  function ensureFaceBox(track) {
    if (track.el && track.el.isConnected) return track.el;
    const el = document.createElement("div");
    el.className = "face-box unknown";
    el.innerHTML = `
      <div class="face-tag">
        <div class="name">Unknown</div>
        <div class="meta"></div>
      </div>
    `;
    track.el = el;
    track.nameEl = el.querySelector(".name");
    track.metaEl = el.querySelector(".meta");
    return el;
  }

  function renderTrackOverlays(sourceEl) {
    const layer = $("#faceOverlays");
    if (!layer || !sourceEl) return;
    const rect = sourceEl.getBoundingClientRect();
    const feed = $("#recognizeFeed").getBoundingClientRect();
    const ox = rect.left - feed.left;
    const oy = rect.top - feed.top;
    const dw = rect.width;
    const dh = rect.height;
    const live = new Set();

    state.tracks.forEach((track) => {
      const match = track.identity || {};
      const box = track.box;
      const el = ensureFaceBox(track);
      if (!el.parentElement) layer.appendChild(el);
      live.add(el);

      el.style.left = `${ox + box.x * dw}px`;
      el.style.top = `${oy + box.y * dh}px`;
      el.style.width = `${Math.max(24, box.w * dw)}px`;
      el.style.height = `${Math.max(24, box.h * dh)}px`;

      const known = Boolean(match.name);
      el.classList.toggle("known", known);
      el.classList.toggle("unknown", !known);
      track.nameEl.textContent = match.name || "Unknown";
      track.metaEl.textContent = known
        ? [match.roll_number, match.branch].filter(Boolean).join(" · ")
        : "";
    });

    [...layer.children].forEach((node) => {
      if (!live.has(node)) node.remove();
    });
  }

  async function identifyLoop(video) {
    if (!state.recognizeStream || state.identifyBusy) return;
    state.identifyBusy = true;
    try {
      // Smaller frame = faster upload + faster server detect.
      // Send the frame UNMIRRORED: enrollment samples are unmirrored, and LBP
      // codes change when an image is flipped (a mirrored face scored a median
      // distance of ~52 instead of ~34 on real samples), so matching must see
      // the same orientation. Only the on-screen preview is mirrored.
      const canvas = grabVideoFrame(video, false);
      const small = document.createElement("canvas");
      const scale = Math.min(1, 480 / Math.max(canvas.width, canvas.height));
      small.width = Math.max(1, Math.round(canvas.width * scale));
      small.height = Math.max(1, Math.round(canvas.height * scale));
      small.getContext("2d").drawImage(canvas, 0, 0, small.width, small.height);
      const data = await api("/api/recognize/frame", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: small.toDataURL("image/jpeg", 0.55),
          include_image: false,
        }),
      });
      // Server boxes are in camera (unmirrored) space; the preview is
      // CSS-mirrored, so flip x to line the boxes up with the face on screen.
      state.identities = (data.matches || []).map((m) =>
        m.box ? { ...m, box: { ...m.box, x: 1 - m.box.x - m.box.w } } : m
      );
      // If browser face detection is unavailable, drive tracks from server boxes.
      const local = await detectLocalBoxes(video);
      if (local === null) {
        updateTracks(
          state.identities.filter((m) => m.box).map((m) => ({ ...m.box }))
        );
      }
      assignIdentities(state.tracks, state.identities);
      const names = state.identities.map((m) => m.name || "Unknown").join(" · ");
      $("#recognizeStatus").textContent = names || "tracking…";
      if (data.marked?.length) {
        setMsg($("#recognizeMsg"), `marked present: ${data.marked.join(", ")}`, "ok");
      }
    } catch (err) {
      setMsg($("#recognizeMsg"), err.message, "bad");
    } finally {
      state.identifyBusy = false;
    }
  }

  async function startRecognize() {
    stopRecognize();
    await ensureFaceDetector();
    // Start each session with a fresh vote history on the server.
    await api("/api/recognize/reset", { method: "POST" });
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    state.recognizeStream = stream;
    state.tracks = [];
    state.identities = [];
    const video = $("#recognizeVideo");
    video.hidden = false;
    video.srcObject = stream;
    await video.play();
    $("#startRecognize").disabled = true;
    $("#stopRecognize").disabled = false;
    $("#recognizeStatus").textContent = "tracking…";
    setRec(true);

    const tick = async () => {
      if (!state.recognizeStream) return;
      const local = await detectLocalBoxes(video);
      if (local && local.length) updateTracks(local);
      else if (local && local.length === 0) updateTracks([]);
      smoothTracks();
      renderTrackOverlays(video);
      state.recognizeRaf = requestAnimationFrame(tick);
    };
    state.recognizeRaf = requestAnimationFrame(tick);
    identifyLoop(video);
    state.recognizeTimer = setInterval(() => identifyLoop(video), 90);
  }

  function clearFaceOverlays() {
    const layer = $("#faceOverlays");
    if (layer) layer.innerHTML = "";
  }

  function stopRecognize() {
    if (state.recognizeTimer) {
      clearInterval(state.recognizeTimer);
      state.recognizeTimer = null;
    }
    if (state.recognizeRaf) {
      cancelAnimationFrame(state.recognizeRaf);
      state.recognizeRaf = null;
    }
    if (state.recognizeStream) {
      state.recognizeStream.getTracks().forEach((t) => t.stop());
      state.recognizeStream = null;
    }
    state.tracks = [];
    state.identities = [];
    state.identifyBusy = false;
    const video = $("#recognizeVideo");
    if (video) video.srcObject = null;
    clearFaceOverlays();
    $("#startRecognize").disabled = false;
    $("#stopRecognize").disabled = true;
    $("#recognizeStatus").textContent = "stopped";
    if (!state.enrollStream) setRec(false);
  }

  async function openStrengthen(personId, name) {
    closeStrengthen();
    state.strengthenPersonId = personId;
    $("#strengthenTitle").textContent = name || "Person";
    $("#strengthenCount").textContent = `0 / ${STRENGTHEN_BURST}`;
    setMsg($("#strengthenMsg"), "");
    $("#strengthenModal").classList.remove("hidden");
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    state.strengthenStream = stream;
    const video = $("#strengthenVideo");
    video.srcObject = stream;
    await video.play();
    $("#strengthenStatus").textContent = "look at the camera · then capture burst";
  }

  function closeStrengthen() {
    if (state.strengthenStream) {
      state.strengthenStream.getTracks().forEach((t) => t.stop());
      state.strengthenStream = null;
    }
    const video = $("#strengthenVideo");
    if (video) video.srcObject = null;
    state.strengthenPersonId = null;
    $("#strengthenModal")?.classList.add("hidden");
  }

  async function captureStrengthenBurst() {
    const personId = state.strengthenPersonId;
    const video = $("#strengthenVideo");
    if (!personId || !state.strengthenStream || !video.videoWidth) {
      throw new Error("Start the strengthen camera first.");
    }
    const btn = $("#strengthenCapture");
    btn.disabled = true;
    setMsg($("#strengthenMsg"), "capturing…");
    const frames = [];
    for (let i = 0; i < STRENGTHEN_BURST; i++) {
      // Unmirrored, to match enrollment and recognition orientation.
      frames.push(grabVideoFrame(video, false).toDataURL("image/jpeg", 0.85));
      $("#strengthenCount").textContent = `${i + 1} / ${STRENGTHEN_BURST}`;
      $("#strengthenStatus").textContent = "capturing · move your head slightly";
      await wait(90);
    }
    try {
      const data = await api(`/api/people/${personId}/strengthen`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frames }),
      });
      setMsg(
        $("#strengthenMsg"),
        `added ${data.added} samples · now ${data.person.samples} photos · model ${data.trained}`,
        "ok"
      );
      loadPeople();
      refreshOverview();
      setTimeout(closeStrengthen, 900);
    } finally {
      btn.disabled = false;
    }
  }

  function wire() {
    $$(".nav-item").forEach((btn) => btn.addEventListener("click", () => showView(btn.dataset.view)));
    $$("[data-go]").forEach((btn) =>
      btn.addEventListener("click", () => {
        showView(btn.dataset.go);
        $$(".mod").forEach((m) => m.classList.toggle("active", m.dataset.go === btn.dataset.go));
      })
    );
    $$("[data-mode]").forEach((btn) => {
      if (btn.disabled) return;
      btn.addEventListener("click", () => setMode(btn.dataset.mode));
    });

    $("#themeToggle")?.addEventListener("click", () => {
      document.body.classList.toggle("dark");
    });
    $("#exitBtn")?.addEventListener("click", () => {
      stopRecognize();
      stopEnrollCamera();
      showView("overview");
      setMsg($("#recognizeMsg"), "");
      setMsg($("#enrollMsg"), "");
    });

    $("#startEnrollCam").addEventListener("click", () =>
      startEnrollCamera().catch((err) => setMsg($("#enrollMsg"), err.message, "bad"))
    );
    $("#captureEnroll").addEventListener("click", () =>
      captureSamples().catch((err) => setMsg($("#enrollMsg"), err.message, "bad"))
    );
    $("#enrollForm").addEventListener("submit", submitEnroll);

    const drop = $("#dropzone");
    const input = $("#galleryInput");
    drop.addEventListener("click", () => input.click());
    input.addEventListener("change", () => addGalleryFiles(input.files));
    drop.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("drag");
    });
    drop.addEventListener("dragleave", () => drop.classList.remove("drag"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("drag");
      addGalleryFiles(e.dataTransfer.files);
    });

    $("#startRecognize").addEventListener("click", () =>
      startRecognize().catch((err) => setMsg($("#recognizeMsg"), err.message, "bad"))
    );
    $("#stopRecognize").addEventListener("click", stopRecognize);

    $("#strengthenClose")?.addEventListener("click", closeStrengthen);
    $("#strengthenCancel")?.addEventListener("click", closeStrengthen);
    $("#strengthenCapture")?.addEventListener("click", () =>
      captureStrengthenBurst().catch((err) => setMsg($("#strengthenMsg"), err.message, "bad"))
    );

    tickClock();
    setInterval(tickClock, 1000);
    refreshOverview();
  }

  wire();
})();
