const { chromium, webkit } = require("playwright"),
  http = require("http"),
  fs = require("fs"),
  assert = require("node:assert/strict");
let offline = false;
const server = http.createServer((req, res) => {
  if (offline) return req.socket.destroy();
  const f = req.url.split("/").pop() || "index.html";
  if (
    !/^(index.html|app.js|sw.js|style.css|manifest.webmanifest|earbuds.png|icon-(192|512).png)$/.test(
      f,
    )
  ) {
    res.writeHead(404);
    return res.end();
  }
  res.setHeader(
    "Content-Type",
    {
      js: "application/javascript",
      html: "text/html",
      webmanifest: "application/manifest+json",
      css: "text/css",
      png: "image/png",
    }[f.split(".").pop()] + "; charset=utf-8",
  );
  res.end(fs.readFileSync(f));
});
async function test(engine) {
  const chrome = engine === chromium;
  const browser = await engine.launch(
    chrome
      ? {
          args: [
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            "--mute-audio",
          ],
        }
      : {},
  );
  try {
    const context = await browser.newContext({
      viewport: { width: 414, height: 896 },
      isMobile: true,
      hasTouch: true,
    });
    const p = await context.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(6500);
    async function until(check) {
      for (let i = 0; i < 100; i++) {
        if (await p.evaluate(check)) return;
        await p.waitForTimeout(100);
      }
      throw new Error(String(check));
    }
    const click = (s) => p.locator(s).click(),
      read = (s) => p.locator(s).textContent(),
      nav = (id) => click("nav [data-go=" + id + "]"),
      wait = (t) => p.waitForTimeout(t);
    await p.goto(
      process.argv[2] ||
        "http://127.0.0.1:" + server.address().port + "/J206-Lab-PWA/",
    );
    console.log(engine.name(), browser.version(), await p.title());
    await until(() => navigator.serviceWorker.controller);
    await until(() => document.querySelector(".hero img").naturalWidth > 0);
    offline = true;
    if (process.argv[2]) await context.setOffline(true);
    await p.reload();
    offline = false;
    if (process.argv[2]) await context.setOffline(false);
    for (const page of ["home", "audio", "tests", "mic", "settings", "home"]) {
      await nav(page);
      assert.equal(await p.locator(".page.active").getAttribute("id"), page);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        page,
      );
      if (!chrome) await p.screenshot({ path: ".qa/" + page + ".png" });
    }
    await click("#timer");
    await wait(1200);
    await click("#timer");
    await p.reload();
    assert.equal(await read("#timer span"), "Retomar");
    assert.notEqual(await read("#clock"), "00:00:00");
    await click("#timer");
    await click("#resetTimer");
    assert.equal(await read("#clock"), "00:00:00");
    console.log("offline, layout, timer OK");
    await click(".tile[data-go=audio]");
    await p.locator("#file").setInputFiles(".qa/test.wav");
    await until(() => document.querySelector("#music").readyState > 0);
    await click("#playMusic");
    await wait(250);
    assert(
      await p.evaluate(() => document.querySelector("#music").currentTime > 0),
    );
    for (const preset of ["bass", "voice", "treble", "flat"]) {
      await click("[data-preset=" + preset + "]");
      assert(
        await p.evaluate(
          (key) => filters.every((f, i) => f.gain.value === presets[key][i]),
          preset,
        ),
      );
    }
    for (const band of await p.locator("#eq input").all())
      await band.press("ArrowUp");
    await click("#flat");
    assert(await p.evaluate(() => filters.every((f) => f.gain.value === 0)));
    console.log("playback, EQ OK");
    await nav("home");
    await click(".tile:not(#latencyLink)[data-go=tests]");
    for (const x of ["left", "right", "both", "80", "1000", "6000"]) {
      await click(isNaN(x) ? "[data-tone=" + x + "]" : '[data-hz="' + x + '"]');
      await until(() => oscNodes.length > 0);
      assert.equal(
        await p.evaluate(() => oscNodes.at(-1).frequency.value),
        Number(x) || 440,
      );
      await click("#stopTone");
    }
    await nav("home");
    await click("#latencyLink");
    await click("#latency");
    await click("#cancelLatency");
    await p.evaluate(() => {
      window.pulses = 0;
      new MutationObserver(() => {
        if (document.querySelector("#flash").classList.contains("on")) pulses++;
      }).observe(document.querySelector("#flash"), { attributes: true });
    });
    await click("#latency");
    await until(() => !document.querySelector("#latency").disabled);
    assert.equal(await p.evaluate(() => pulses), 5);
    console.log("tones, pulses OK");
    await nav("home");
    await click(".tile[data-go=mic]");
    if (!chrome)
      await p.evaluate(() => {
        Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
          configurable: true,
          value: async () => {
            const dest = ctx.createMediaStreamDestination();
            const oscillator = ctx.createOscillator();
            oscillator.connect(dest);
            oscillator.start();
            oscillator.stop(ctx.currentTime + 2);
            return dest.stream;
          },
        });
      });
    if (await p.evaluate(() => !!window.MediaRecorder)) {
      await click("#record");
      await until(() => !document.querySelector("#stopRecord").disabled);
      await wait(1500);
      await click("#stopRecord");
      await until(() => !document.querySelector("#clarity").disabled);
      await click("#clarity");
      assert.equal(await p.evaluate(() => clarityFilter.gain.value), 4);
      await p.evaluate(() => document.querySelector("#recorded").play());
      await wait(250);
      assert(
        await p.evaluate(
          () => document.querySelector("#recorded").currentTime > 0,
        ),
      );
      await click("#original");
      await click("#erase");
      assert(await p.evaluate(() => !recordURL && !stream));
      console.log("test microphone OK");
    } else
      console.log(
        "WebKit mic APIs",
        await p.evaluate(() => [
          !!navigator.mediaDevices?.getUserMedia,
          !!window.MediaRecorder,
        ]),
      );
    await p.evaluate(() => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: async () => {
          throw new DOMException("Denied", "NotAllowedError");
        },
      });
    });
    await click("#record");
    await wait(600);
    console.log("permission test", await read("#micStatus"), errors);
    assert.match(await read("#micStatus"), /Denied/);
    assert(
      await p.evaluate(
        () => !stream && !document.querySelector("#record").disabled,
      ),
    );
    assert.deepEqual(errors, []);
    console.log("denial OK");
  } finally {
    await browser.close();
  }
}
server.listen(0, "127.0.0.1", async () => {
  const results = await Promise.allSettled([
    test(process.env.J206_BROWSER === "chromium" ? chromium : webkit),
  ]);
  for (const x of results)
    if (x.status === "rejected") {
      console.error(x.reason);
      process.exitCode = 1;
    }
  server.close();
});
