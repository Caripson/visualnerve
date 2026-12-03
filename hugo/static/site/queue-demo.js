function loadStyles() {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("./queue-demo.css", import.meta.url).href;
  return new Promise((resolve, reject) => {
    link.addEventListener("load", resolve, { once: true });
    link.addEventListener(
      "error",
      () => {
        link.remove();
        reject(new Error("Could not load queue styles."));
      },
      { once: true },
    );
    document.head.append(link);
  });
}

async function loadRuns() {
  const response = await fetch(
    new URL("./queue-demo-data.json", import.meta.url),
  );
  if (!response.ok) throw new Error("Could not load queue samples.");
  const runs = await response.json();
  if (runs.schemaVersion !== 1) throw new Error("Unsupported queue samples.");
  return runs;
}

export async function mountQueueDemo(experiment) {
  const { durationMinutes, series } = await loadRuns();
  await loadStyles();
  const panel = experiment.querySelector("[data-queue-panel]");
  const control = (name) => panel.querySelector(`[data-queue-${name}]`);
  const demand = control("demand");
  const staff = control("staff");
  const play = control("play");
  const step = control("step");
  const time = control("time");
  const status = control("status");
  const flows = [...panel.querySelectorAll("[data-queue-flow]")].map(
    (flow) => ({
      bar: flow.querySelector("[data-queue-bar]"),
      values: [...flow.querySelectorAll("[data-queue-value]")],
    }),
  );
  // Keep the bar scale fixed when the visitor compares settings.
  const maximumQueue = Math.max(
    1,
    ...Object.values(series).flatMap((run) =>
      run.flatMap((frame) => frame.map(([waiting]) => waiting)),
    ),
  );
  let minute = 0;
  let timer;
  let frames = series[`${demand.value}-${staff.value}`];

  function displayFrame() {
    frames[minute].forEach((counts, index) => {
      const { bar, values } = flows[index];
      bar.style.setProperty(
        "--queue-fraction",
        String(counts[0] / maximumQueue),
      );
      values.forEach((value, field) => {
        value.textContent = String(counts[field]);
      });
    });
    time.textContent = `Minute ${minute} of ${durationMinutes}`;
    step.setAttribute("aria-disabled", String(minute === durationMinutes));
  }

  function describeFrame(message) {
    const [
      [storeWaiting, , storeDone, storeLeft],
      [pickupWaiting, , pickupDone, pickupLeft],
    ] = frames[minute];
    status.textContent = `${message} Minute ${minute}. Store purchases: ${storeWaiting} waiting, ${storeDone} completed, ${storeLeft} left. Package pickups: ${pickupWaiting} waiting, ${pickupDone} completed, ${pickupLeft} left.`;
  }

  function pause() {
    clearInterval(timer);
    timer = undefined;
    play.textContent = "Play";
  }

  function restart(message) {
    pause();
    minute = 0;
    displayFrame();
    describeFrame(message);
  }

  function advance(manual) {
    if (minute === durationMinutes) return;
    minute++;
    displayFrame();
    if (minute === durationMinutes) {
      pause();
      describeFrame("End of the sampled hour.");
    } else if (manual) describeFrame("Stepped one minute.");
  }

  for (const setting of [demand, staff]) {
    setting.addEventListener("change", () => {
      frames = series[`${demand.value}-${staff.value}`];
      restart("Settings changed.");
    });
  }
  play.addEventListener("click", () => {
    if (timer !== undefined) {
      pause();
      describeFrame("Paused.");
    } else {
      if (minute === durationMinutes) {
        minute = 0;
        displayFrame();
      }
      play.textContent = "Pause";
      status.textContent = `Playing from minute ${minute}.`;
      timer = setInterval(() => advance(false), 350);
    }
  });
  step.addEventListener("click", () => {
    pause();
    advance(true);
  });
  control("reset").addEventListener("click", () => restart("Reset."));

  displayFrame();
  panel.hidden = false;
  experiment.querySelector("[data-queue-intro]").hidden = true;
  demand.focus();
}
