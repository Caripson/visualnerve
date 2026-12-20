import { createBasicModel } from "../frontend/src/simulation/examples";
import { runSimulation } from "../frontend/src/simulation/engine";

const slider = document.querySelector("#capacity");
function simulate() {
  const capacity = slider.valueAsNumber;
  const model = createBasicModel({ particles: 100, capacity });
  const result = runSimulation(model, { untilComplete: true });
  const minutes = result.completedAtSeconds / 60;
  document.querySelector("#slots").textContent = capacity;
  document.querySelector("#value").textContent = capacity;
  document.querySelector("#duration").textContent = minutes;
  document.querySelector("#bar").style.width = minutes + "%";
  document.querySelector("#wait").textContent = (
    result.metrics.queue.wait.average / 60
  ).toFixed(1);
  document.querySelector("#completed").textContent = result.metrics.completed;
}
simulate();
slider.disabled = false;
slider.addEventListener("input", simulate);
