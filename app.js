"use strict";
const $ = (id) => document.getElementById(id);
let captureId = 0,
  toneId = 0;
let ctx,
  musicSource,
  filters = [],
  recSource,
  clarityFilter,
  oscNodes = [],
  latencyTimers = [],
  recorder,
  stream,
  micRAF,
  recClock,
  recordURL,
  musicURL,
  recStart,
  recordingPending = false,
  page = "home";
const audioContext = async () => {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) throw Error("Áudio Web indisponível.");
    ctx = new C();
  }
  if (ctx.state !== "running") await ctx.resume();
  return ctx;
};
function go(id) {
  if (id === page) return;
  if (page === "tests") stopTones();
  if (page === "mic") stopRecording();
  if (page === "audio") $("music").pause();
  if (page === "mic") $("recorded").pause();
  page = id;
  document
    .querySelectorAll(".page")
    .forEach((p) => p.classList.toggle("active", p.id === id));
  document.querySelectorAll("nav button").forEach((b) => {
    b.classList.toggle("selected", b.dataset.go === id);
    if (b.dataset.go === id) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  window.scrollTo(0, 0);
}
document.querySelectorAll("[data-go]").forEach(
  (b) =>
    (b.onclick = () => {
      go(b.dataset.go);
      if (b.id === "latencyLink")
        $("flash").parentElement.scrollIntoView({ block: "center" });
    }),
);
let timerState = { elapsed: 0, start: null };
try {
  let v = JSON.parse(localStorage.getItem("j206timer"));
  if (v && Number.isFinite(v.elapsed) && v.elapsed >= 0)
    timerState = {
      elapsed: v.elapsed,
      start: Number.isFinite(v.start) ? v.start : null,
    };
} catch {}
const timerElapsed = () =>
  Math.max(
    0,
    timerState.elapsed + (timerState.start ? Date.now() - timerState.start : 0),
  );
const format = (ms, h = true) => {
  let t = Math.floor(ms / 1000),
    p = (n) => String(n).padStart(2, "0");
  return h
    ? p(Math.floor(t / 3600)) +
        ":" +
        p(Math.floor(t / 60) % 60) +
        ":" +
        p(t % 60)
    : p(Math.floor(t / 60)) + ":" + p(t % 60);
};
function saveTimer() {
  try {
    localStorage.setItem("j206timer", JSON.stringify(timerState));
  } catch {}
}
function tick() {
  $("clock").textContent = format(timerElapsed());
  $("timer").classList.toggle("playing", !!timerState.start);
  $("timer").querySelector("span").textContent = timerState.start
    ? "Pausar"
    : timerState.elapsed
      ? "Retomar"
      : "Iniciar";
}
$("timer").onclick = () => {
  if (timerState.start) {
    timerState.elapsed = timerElapsed();
    timerState.start = null;
  } else timerState.start = Date.now();
  saveTimer();
  tick();
};
$("resetTimer").onclick = () => {
  timerState = { elapsed: 0, start: null };
  saveTimer();
  tick();
};
tick();
setInterval(tick, 500);
const freqs = [60, 150, 400, 1000, 2000, 6000, 12000],
  labels = ["60", "150", "400", "1k", "2k", "6k", "12k"],
  values = [0, 0, 0, 0, 0, 0, 0],
  presets = {
    flat: [0, 0, 0, 0, 0, 0, 0],
    bass: [5, 4, 2, 0, -1, -1, 0],
    voice: [-4, -3, -2, 1, 4, 3, 1],
    treble: [-1, -1, 0, 0, 1, 4, 5],
  };
const bands = freqs.map((hz, i) => {
  const label = document.createElement("label");
  label.className = "band";
  label.innerHTML =
    '<output>0</output><input type="range" min="-8" max="8" value="0" step="1" aria-label="' +
    hz +
    ' Hz"><span>' +
    labels[i] +
    "</span>";
  const input = label.querySelector("input"),
    out = label.querySelector("output");
  input.oninput = () => {
    values[i] = Number(input.value);
    out.textContent = (values[i] > 0 ? "+" : "") + values[i];
    if (filters[i]) filters[i].gain.value = values[i];
    updatePresets();
  };
  $("eq").append(label);
  return input;
});
function updatePresets() {
  document.querySelectorAll("[data-preset]").forEach((b) =>
    b.setAttribute(
      "aria-pressed",
      presets[b.dataset.preset].every((v, i) => values[i] === v),
    ),
  );
}
updatePresets();
function preset(key) {
  presets[key].forEach((v, i) => {
    bands[i].value = v;
    bands[i].oninput();
  });
}
document
  .querySelectorAll("[data-preset]")
  .forEach((b) => (b.onclick = () => preset(b.dataset.preset)));
$("flat").onclick = () => preset("flat");
async function setupMusic() {
  const c = await audioContext();
  if (musicSource) return;
  musicSource = c.createMediaElementSource($("music"));
  let prev = musicSource;
  filters = freqs.map((hz, i) => {
    const f = c.createBiquadFilter();
    f.type = i === 0 ? "lowshelf" : i === 6 ? "highshelf" : "peaking";
    f.frequency.value = hz;
    f.Q.value = 1;
    f.gain.value = values[i];
    prev.connect(f);
    prev = f;
    return f;
  });
  const gain = c.createGain();
  gain.gain.value = 0.5;
  prev.connect(gain).connect(c.destination);
}
$("file").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    if (musicURL) URL.revokeObjectURL(musicURL);
    musicURL = URL.createObjectURL(f);
    $("music").src = musicURL;
    $("fileName").textContent = f.name;
    if (window.AudioContext || window.webkitAudioContext) await setupMusic();
    else
      $("fileName").textContent +=
        " · Equalizador indisponível neste navegador.";
  } catch (err) {
    $("fileName").textContent = "Erro ao preparar áudio: " + err.message;
  }
};
$("music").addEventListener(
  "play",
  () =>
    (window.AudioContext || window.webkitAudioContext) &&
    setupMusic().catch((e) => ($("fileName").textContent = e.message)),
);
function highlightTone(button) {
  document
    .querySelectorAll("[data-tone],[data-hz]")
    .forEach((b) => b.setAttribute("aria-pressed", b === button));
}
function stopTones() {
  highlightTone(null);
  toneId++;
  $("cancelLatency").hidden = true;
  for (const n of oscNodes) {
    try {
      n.stop();
    } catch {}
  }
  oscNodes = [];
  latencyTimers.forEach(clearTimeout);
  latencyTimers = [];
  $("flash").classList.remove("on");
  $("toneStatus").textContent = "";
  $("latencyStatus").textContent = "";
  $("latency").disabled = false;
}
function beep(c, hz, channel, duration = 0.45) {
  const o = c.createOscillator(),
    gain = c.createGain(),
    pan = c.createStereoPanner();
  o.frequency.value = hz;
  pan.pan.value = channel === "left" ? -1 : channel === "right" ? 1 : 0;
  const t = c.currentTime;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.035, t + 0.025);
  gain.gain.setValueAtTime(0.035, t + Math.max(0.04, duration - 0.035));
  gain.gain.linearRampToValueAtTime(0, t + duration);
  o.connect(gain).connect(pan).connect(c.destination);
  oscNodes.push(o);
  o.onended = () => {
    oscNodes = oscNodes.filter((n) => n !== o);
    o.disconnect();
    gain.disconnect();
    pan.disconnect();
  };
  o.start(t);
  o.stop(t + duration + 0.01);
}
async function tone(button, channel, hz = 440) {
  stopTones();
  const id = toneId;
  try {
    const c = await audioContext();
    if (id !== toneId || page !== "tests" || document.hidden) return;
    beep(c, hz, channel, 1);
    highlightTone(button);
    latencyTimers.push(setTimeout(() => highlightTone(null), 1000));
    $("toneStatus").textContent =
      "Reproduzindo " +
      (channel === "left"
        ? "canal esquerdo"
        : channel === "right"
          ? "canal direito"
          : hz + " Hz");
    latencyTimers.push(
      setTimeout(
        () => ($("toneStatus").textContent = "Teste concluído."),
        1100,
      ),
    );
  } catch (e) {
    $("toneStatus").textContent = e.message;
  }
}
document
  .querySelectorAll("[data-tone]")
  .forEach((b) => (b.onclick = () => tone(b, b.dataset.tone)));
document
  .querySelectorAll("[data-hz]")
  .forEach((b) => (b.onclick = () => tone(b, "both", Number(b.dataset.hz))));
$("stopTone").onclick = stopTones;
$("latency").onclick = async () => {
  stopTones();
  const id = toneId;
  try {
    const c = await audioContext();
    if (id !== toneId || page !== "tests" || document.hidden) return;
    $("latency").disabled = true;
    $("cancelLatency").hidden = false;
    for (let i = 0; i < 5; i++)
      latencyTimers.push(
        setTimeout(
          () => {
            if (page !== "tests") return;
            beep(c, 1000, "both", 0.12);
            $("flash").classList.add("on");
            $("latencyStatus").textContent = "Pulso " + (i + 1) + " de 5";
            latencyTimers.push(
              setTimeout(() => $("flash").classList.remove("on"), 130),
            );
          },
          500 + i * 950,
        ),
      );
    latencyTimers.push(
      setTimeout(() => {
        $("cancelLatency").hidden = true;
        $("latencyStatus").textContent =
          "Teste concluído. Compare o flash com o som.";
        $("latency").disabled = false;
      }, 5100),
    );
  } catch (e) {
    $("latencyStatus").textContent = e.message;
    $("latency").disabled = false;
  }
};
const canvas = $("wave"),
  draw = canvas.getContext("2d");
function baseline() {
  draw.clearRect(0, 0, canvas.width, canvas.height);
  draw.strokeStyle = "#45545e";
  draw.beginPath();
  draw.moveTo(0, canvas.height / 2);
  draw.lineTo(canvas.width, canvas.height / 2);
  draw.stroke();
}
baseline();
function drawWave(analyser) {
  const data = new Uint8Array(analyser.fftSize);
  function frame() {
    analyser.getByteTimeDomainData(data);
    draw.clearRect(0, 0, canvas.width, canvas.height);
    draw.lineWidth = 2;
    draw.strokeStyle = "#86e5d2";
    draw.beginPath();
    for (let i = 0; i < data.length; i++) {
      const x = (i / (data.length - 1)) * canvas.width,
        y = (data[i] / 255) * canvas.height;
      i ? draw.lineTo(x, y) : draw.moveTo(x, y);
    }
    draw.stroke();
    micRAF = requestAnimationFrame(frame);
  }
  frame();
}
function cleanMic() {
  $("recorded").hidden = false;
  if (recordURL)
    ["original", "clarity", "erase"].forEach((id) => ($(id).disabled = false));
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  cancelAnimationFrame(micRAF);
  clearInterval(recClock);
  baseline();
  $("record").disabled = false;
  $("stopRecord").disabled = true;
  $("micState").textContent = "Pronto";
}
async function startRecording() {
  if (recordingPending || recorder?.state === "recording") return;
  const ticket = ++captureId;
  $("recorded").pause();
  recordingPending = true;
  $("record").disabled = true;
  $("micStatus").textContent = "Solicitando permissão…";
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      throw Error("Gravação indisponível neste navegador.");
    const c = await audioContext();
    if (ticket !== captureId || document.hidden) {
      cleanMic();
      return;
    }
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (ticket !== captureId || page !== "mic" || document.hidden) {
      cleanMic();
      $("micStatus").textContent = "Captura cancelada.";
      return;
    }
    const src = c.createMediaStreamSource(stream),
      analyser = c.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    recorder = new MediaRecorder(
      stream,
      MediaRecorder.isTypeSupported?.("audio/mp4")
        ? { mimeType: "audio/mp4" }
        : {},
    );
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onerror = () => {
      cleanMic();
      $("micStatus").textContent = "Não foi possível gravar.";
    };
    recorder.onstop = () => {
      src.disconnect();
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/mp4" });
      cleanMic();
      if (!blob.size) {
        $("micStatus").textContent = "Nenhum áudio capturado.";
        return;
      }
      if (recordURL) URL.revokeObjectURL(recordURL);
      recordURL = URL.createObjectURL(blob);
      $("recorded").src = recordURL;
      ["original", "clarity", "erase"].forEach(
        (id) => ($(id).disabled = false),
      );
      if (clarityFilter) clarityFilter.gain.value = 0;
      showFilter(false);
      $("micStatus").textContent = "Gravação pronta para ouvir.";
    };
    recorder.start();
    $("recorded").hidden = true;
    ["original", "clarity", "erase"].forEach((id) => ($(id).disabled = true));
    recStart = Date.now();
    $("recordTime").textContent = "00:00";
    $("micState").textContent = "Gravando";
    $("stopRecord").disabled = false;
    const name = stream.getAudioTracks()[0]?.label;
    $("micStatus").textContent = name
      ? "Entrada informada pelo navegador: " + name
      : "Gravando com a entrada de áudio selecionada pelo iOS.";
    drawWave(analyser);
    recClock = setInterval(() => {
      const elapsed = Date.now() - recStart;
      $("recordTime").textContent = format(elapsed, false);
      if (elapsed >= 60000) stopRecording();
    }, 250);
  } catch (e) {
    cleanMic();
    $("micStatus").textContent = "Não foi possível gravar: " + e.message;
  } finally {
    recordingPending = false;
  }
}
function stopRecording() {
  captureId++;
  if (recordingPending) $("micStatus").textContent = "Captura cancelada.";
  if (recorder?.state === "recording") {
    recorder.stop();
    $("stopRecord").disabled = true;
  }
}
$("record").onclick = startRecording;
$("stopRecord").onclick = stopRecording;
async function voiceFilter(enabled) {
  try {
    const c = await audioContext();
    if (!recSource) {
      recSource = c.createMediaElementSource($("recorded"));
      const low = c.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 300;
      low.gain.value = 0;
      clarityFilter = c.createBiquadFilter();
      clarityFilter.type = "highshelf";
      clarityFilter.frequency.value = 1800;
      clarityFilter.gain.value = 0;
      recSource.connect(low).connect(clarityFilter).connect(c.destination);
    }
    clarityFilter.gain.value = enabled ? 4 : 0;
    showFilter(enabled);
    $("micStatus").textContent = enabled
      ? "Filtro de clareza ativado nesta reprodução."
      : "Reprodução original.";
  } catch (e) {
    $("micStatus").textContent = e.message;
  }
}
$("original").onclick = () => voiceFilter(false);
$("clarity").onclick = () => voiceFilter(true);
$("recorded").addEventListener("play", () => {
  if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
});
$("erase").onclick = () => {
  $("recorded").pause();
  $("recorded").removeAttribute("src");
  $("recorded").load();
  if (recordURL) URL.revokeObjectURL(recordURL);
  recordURL = null;
  showFilter(null);
  ["original", "clarity", "erase"].forEach((id) => ($(id).disabled = true));
  $("recordTime").textContent = "00:00";
  $("micStatus").textContent = "Gravação apagada.";
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopTones();
    stopRecording();
    $("music").pause();
    $("recorded").pause();
  }
});

$("cancelLatency").onclick = stopTones;
$("music").addEventListener("error", () => {
  $("fileName").textContent =
    "Formato indisponível. Tente um arquivo MP3, AAC ou WAV.";
});
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .catch(() => console.warn("Modo offline indisponível."));

function showFilter(enabled) {
  $("clarity").setAttribute("aria-pressed", enabled === true);
  $("original").setAttribute("aria-pressed", enabled === false);
}
const music = $("music"),
  seek = $("seek"),
  play = $("playMusic");
function updatePlayer() {
  const ready =
    Number.isFinite(music.duration) && music.duration > 0 && !music.error;
  for (const button of document.querySelectorAll(".transport button"))
    button.disabled = !ready;
  seek.disabled = !ready;
  seek.max = ready ? music.duration : 1;
  seek.value = ready ? music.currentTime : 0;
  seek.setAttribute("aria-valuetext", format(1000 * Number(seek.value), false));
  play.classList.toggle("playing", !music.paused);
  play.setAttribute("aria-label", music.paused ? "Reproduzir" : "Pausar");
}
for (const event of [
  "timeupdate",
  "loadedmetadata",
  "durationchange",
  "play",
  "pause",
  "ended",
  "emptied",
  "error",
])
  music.addEventListener(event, updatePlayer);
seek.oninput = () => (music.currentTime = Number(seek.value));
play.onclick = async () => {
  if (!music.paused) return music.pause();
  try {
    await music.play();
  } catch {
    $("fileName").textContent = "Não foi possível reproduzir este arquivo.";
  }
};
$("restart").onclick = () => (music.currentTime = 0);
$("prev").onclick = () =>
  (music.currentTime = Math.max(0, music.currentTime - 10));
$("next").onclick = () =>
  (music.currentTime = Math.min(music.duration, music.currentTime + 10));
$("repeat").onclick = () => {
  music.loop = !music.loop;
  $("repeat").setAttribute("aria-pressed", music.loop);
};
updatePlayer();
