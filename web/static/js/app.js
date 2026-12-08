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

  // The "Camera on" chip is shown only while a camera stream is actually open.
  function setRec(live) {
    $("#recPill").hidden = !live;
  }

  function todayISO() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function prettyDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
      weekday: "long", day: "numeric", month: "long", year: "numeric",
    });
  }

  // In-page confirmation dialog (instead of the browser's confirm()).
  function askConfirm(title, text, yesLabel = "Remove") {
    return new Promise((resolve) => {
      const modal = $("#confirmModal");
      $("#confirmTitle").textContent = title;
      $("#confirmText").textContent = text;
      $("#confirmYes").textContent = yesLabel;
      modal.classList.remove("hidden");
      $("#confirmNo").focus();
      const done = (answer) => {
        modal.classList.add("hidden");
        $("#confirmYes").removeEventListener("click", yes);
        $("#confirmNo").removeEventListener("click", no);
        document.removeEventListener("keydown", esc);
        resolve(answer);
      };
      const yes = () => done(true);
      const no = () => done(false);
      const esc = (e) => { if (e.key === "Escape") done(false); };
      $("#confirmYes").addEventListener("click", yes);
      $("#confirmNo").addEventListener("click", no);
      document.addEventListener("keydown", esc);
    });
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

  function personItems(people, emptyText) {
    if (!people.length) return `<li class="empty">${escapeHtml(emptyText)}</li>`;
    return people
      .map(
        (p) => `<li><span class="who">${escapeHtml(p.name)}</span>${
          p.time ? `<span class="time">${escapeHtml(p.time)}</span>` : "<span></span>"
        }<span class="meta">${escapeHtml(p.roll_number)} · ${escapeHtml(p.branch)}</span></li>`
      )
      .join("");
  }

  async function refreshOverview() {
    try {
      const data = await api("/api/summary");
      const present = data.present.length;
      const absent = data.absent.length;
      $("#overviewDate").textContent = prettyDate(data.date);
      $("#overviewCount").textContent = String(data.enrolled);
      $("#overviewPresent").textContent = String(present);
      $("#overviewAbsent").textContent = String(absent);
      $("#overviewBar").style.width = data.enrolled ? `${(present / data.enrolled) * 100}%` : "0";
      $("#overviewPresentList").innerHTML = personItems(
        data.present, data.enrolled ? "Nobody yet. Start Take attendance." : "Enroll people first."
      );
      $("#overviewAbsentList").innerHTML = personItems(
        data.absent, data.enrolled ? "Everyone is present." : "No one enrolled yet."
      );
      $("#overviewModel").textContent = data.model_ready
        ? `Matching: LBPH, accept distance ≤ ${data.threshold}, up to ${data.max_samples} samples per person, CLAHE lighting correction.`
        : "No trained model yet: enroll at least one person to start taking attendance.";
    } catch (err) {
      $("#overviewModel").textContent = err.message;
    }
  }

  async function loadPeople() {
    const table = $("#peopleTable");
    try {
      const data = await api("/api/people");
      if (!data.people.length) {
        table.innerHTML = `<p class="empty">No one is enrolled yet. Use "Enroll a person" to add someone.</p>`;
        return;
      }
      table.innerHTML = `
        <table>
          <thead><tr><th>Name</th><th>Roll number</th><th class="hide-sm">Branch</th><th class="num">Samples</th><th><span class="hide-sm">Actions</span></th></tr></thead>
          <tbody>
          ${data.people
            .map(
              (p) => `
            <tr>
              <td class="name">${escapeHtml(p.name)}</td>
              <td class="mono">${escapeHtml(p.roll_number)}</td>
              <td class="hide-sm">${escapeHtml(p.branch)}</td>
              <td class="num">${p.samples < 10 ? `<span class="pill low" title="Few samples: add photos">${p.samples}</span>` : p.samples}</td>
              <td class="actions">
                <button type="button" class="btn small" data-boost="${p.id}" data-name="${escapeHtml(p.name)}">Add photos</button>
                <button type="button" class="btn small quiet-danger" data-del="${p.id}" data-name="${escapeHtml(p.name)}" data-samples="${p.samples}">Remove</button>
              </td>
            </tr>`
            )
            .join("")}
          </tbody>
        </table>`;
      table.querySelectorAll("[data-del]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const ok = await askConfirm(
            `Remove ${btn.dataset.name}?`,
            `This deletes their details and ${btn.dataset.samples} face samples from this computer and retrains the model. Their past attendance rows are kept. This can't be undone.`
          );
          if (!ok) return;
          try {
            await api(`/api/people/${btn.dataset.del}`, { method: "DELETE" });
          } catch (err) {
            table.insertAdjacentHTML("afterbegin", `<p class="empty status bad">${escapeHtml(err.message)}</p>`);
          }
          loadPeople();
          refreshOverview();
        });
      });
      table.querySelectorAll("[data-boost]").forEach((btn) => {
        btn.addEventListener("click", () =>
          openStrengthen(Number(btn.dataset.boost), btn.dataset.name).catch((err) =>
            setMsg($("#strengthenMsg"), err.message, "bad")
          )
        );
      });
    } catch (err) {
      table.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
    }
  }

  async function loadAttendance() {
    const table = $("#attendanceTable");
    const picker = $("#attDate");
    if (!picker.value) picker.value = todayISO();
    picker.max = todayISO();
    const date = picker.value;
    $("#attCsv").href = `/api/attendance.csv?date=${encodeURIComponent(date)}`;
    try {
      const data = await api(`/api/attendance?date=${encodeURIComponent(date)}`);
      $("#attTitle").textContent = `Present (${data.count}) · ${prettyDate(data.date)}`;
      $("#attendanceAbsent").innerHTML = personItems(
        data.absent, "Everyone enrolled was present."
      );
      if (!data.rows.length) {
        table.innerHTML = `<p class="empty">No one was marked present on this day.</p>`;
        return;
      }
      table.innerHTML = `
        <table>
          <thead><tr><th>Time</th><th>Name</th><th>Roll number</th><th class="hide-sm">Branch</th></tr></thead>
          <tbody>
          ${data.rows
            .map(
              (r) => `
            <tr>
              <td class="mono">${escapeHtml(r.time)}</td>
              <td class="name">${escapeHtml(r.name)}</td>
              <td class="mono">${escapeHtml(r.roll_number)}</td>
              <td class="hide-sm">${escapeHtml(r.branch)}</td>
            </tr>`
            )
            .join("")}
          </tbody>
        </table>`;
    } catch (err) {
      table.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
    }
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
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
    $("#enrollStatus").textContent = "Camera ready: look at the camera";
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
    $("#enrollStatus").textContent = "Capturing: turn your head slightly";
    setMsg($("#enrollMsg"), "");

    for (let i = 0; i < TARGET_CAMERA; i++) {
      state.captureFrames.push(grabFrame(video));
      $("#captureCount").textContent = `${i + 1} / ${TARGET_CAMERA}`;
      $("#captureBar").style.width = `${((i + 1) / TARGET_CAMERA) * 100}%`;
      await wait(120);
    }
    $("#enrollStatus").textContent = `${state.captureFrames.length} frames captured`;
    setMsg($("#enrollMsg"), "Frames captured. Check the details, then press Enroll person.", "ok");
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
    const n = state.galleryFiles.length;
    $("#galleryHint").textContent =
      n < MIN_GALLERY
        ? `${n} photo${n === 1 ? "" : "s"} selected · add at least ${MIN_GALLERY - n} more`
        : `${n} photos selected`;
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
    const missing = [form.name, form.roll_number, form.branch].filter((el) => !el.value.trim());
    [form.name, form.roll_number, form.branch].forEach((el) =>
      el.setAttribute("aria-invalid", String(missing.includes(el)))
    );
    if (missing.length) {
      setMsg($("#enrollMsg"), "Fill in name, roll number and branch.", "bad");
      missing[0].focus();
      return;
    }
    const btn = $("#enrollSubmit");
    btn.disabled = true;
    setMsg($("#enrollMsg"), "Enrolling… this takes a few seconds.");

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
      const extra = data.duplicated
        ? ` (${data.unique} photos + ${data.duplicated} varied copies)`
        : "";
      setMsg(
        $("#enrollMsg"),
        `Enrolled ${data.person.name} with ${data.saved} samples${extra}.`,
        "ok"
      );
      form.reset();
      state.galleryFiles = [];
      state.captureFrames = [];
      $("#galleryThumbs").innerHTML = "";
      renderGalleryThumbs();
      $("#captureCount").textContent = `0 / ${TARGET_CAMERA}`;
      $("#captureBar").style.width = "0";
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
      $("#recognizeStatus").textContent = names || "Looking for faces…";
      if (data.marked?.length) {
        setMsg($("#recognizeMsg"), `Marked present: ${data.marked.join(", ")}`, "ok");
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
    $("#recognizeStatus").textContent = "Looking for faces…";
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
    $("#recognizeStatus").textContent = "Camera off";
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
    $("#strengthenStatus").textContent = "Look at the camera, then press Capture";
    setRec(true);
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
    if (!state.enrollStream && !state.recognizeStream) setRec(false);
  }

  async function captureStrengthenBurst() {
    const personId = state.strengthenPersonId;
    const video = $("#strengthenVideo");
    if (!personId || !state.strengthenStream || !video.videoWidth) {
      throw new Error("Start the strengthen camera first.");
    }
    const btn = $("#strengthenCapture");
    btn.disabled = true;
    setMsg($("#strengthenMsg"), "Capturing…");
    const frames = [];
    for (let i = 0; i < STRENGTHEN_BURST; i++) {
      // Unmirrored, to match enrollment and recognition orientation.
      frames.push(grabVideoFrame(video, false).toDataURL("image/jpeg", 0.85));
      $("#strengthenCount").textContent = `${i + 1} / ${STRENGTHEN_BURST}`;
      $("#strengthenStatus").textContent = "Capturing: turn your head slightly";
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
        `Added ${data.added} samples. ${data.person.samples} stored in total.`,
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
      btn.addEventListener("click", () => showView(btn.dataset.go))
    );
    $$("[data-mode]").forEach((btn) => {
      if (btn.disabled) return;
      btn.addEventListener("click", () => setMode(btn.dataset.mode));
    });

    $("#themeToggle")?.addEventListener("click", () => {
      const dark = document.documentElement.classList.toggle("dark");
      try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch {}
    });
    $("#attDate").addEventListener("change", loadAttendance);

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

    refreshOverview();
    // Keep the Overview counts fresh while recognition runs in another tab.
    setInterval(() => {
      if ($("#view-overview").classList.contains("active")) refreshOverview();
    }, 15000);
  }

  wire();
})();
