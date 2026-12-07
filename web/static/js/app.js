(() => {
  const TARGET_CAMERA = 25;
  const MIN_GALLERY = 5;

  const state = {
    mode: "camera",
    galleryFiles: [],
    captureFrames: [],
    enrollStream: null,
    recognizeStream: null,
    recognizeTimer: null,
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
            <button class="danger" data-del="${p.id}">remove</button>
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
          throw new Error(`Select at least ${MIN_GALLERY} photos.`);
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
      setMsg(
        $("#enrollMsg"),
        `enrolled ${data.person.name} · ${data.saved} faces · model ${data.trained}`,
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

  async function startRecognize() {
    stopRecognize();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    state.recognizeStream = stream;
    const video = $("#recognizeVideo");
    video.srcObject = stream;
    await video.play();
    $("#startRecognize").disabled = true;
    $("#stopRecognize").disabled = false;
    $("#recognizeStatus").textContent = "matching…";
    setRec(true);

    const loop = async () => {
      if (!state.recognizeStream) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        canvas.getContext("2d").drawImage(video, 0, 0);
        const data = await api("/api/recognize/frame", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: canvas.toDataURL("image/jpeg", 0.7) }),
        });
        if (data.image) $("#recognizeOut").src = data.image;
        const names = (data.matches || [])
          .map((m) => m.name || "Unknown")
          .join(" · ");
        $("#recognizeStatus").textContent = names || "no face";
        if (data.marked?.length) {
          setMsg($("#recognizeMsg"), `marked present: ${data.marked.join(", ")}`, "ok");
        }
      } catch (err) {
        setMsg($("#recognizeMsg"), err.message, "bad");
      }
      state.recognizeTimer = setTimeout(loop, 280);
    };
    loop();
  }

  function stopRecognize() {
    if (state.recognizeTimer) {
      clearTimeout(state.recognizeTimer);
      state.recognizeTimer = null;
    }
    if (state.recognizeStream) {
      state.recognizeStream.getTracks().forEach((t) => t.stop());
      state.recognizeStream = null;
    }
    const video = $("#recognizeVideo");
    if (video) video.srcObject = null;
    $("#startRecognize").disabled = false;
    $("#stopRecognize").disabled = true;
    $("#recognizeStatus").textContent = "stopped";
    if (!state.enrollStream) setRec(false);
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

    tickClock();
    setInterval(tickClock, 1000);
    refreshOverview();
  }

  wire();
})();
