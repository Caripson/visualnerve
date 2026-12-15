import "./network.js";

const menu = document.querySelector("#menu");
const sections = document.querySelector("#sections");
const navigation = menu.closest("nav");
const links = [...sections.querySelectorAll("a")];
const targets = links.map((link) => document.querySelector(link.hash));

function setMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
}
menu.hidden = false;
menu.onclick = () => setMenu(menu.getAttribute("aria-expanded") !== "true");
navigation.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    setMenu(false);
    menu.focus();
  }
});
navigation.addEventListener("focusout", (event) => {
  if (!navigation.contains(event.relatedTarget)) setMenu(false);
});
document.addEventListener("click", (event) => {
  if (!navigation.contains(event.target) || event.target.closest("a"))
    setMenu(false);
});
let activeIndex = -1;
function currentSection() {
  const atEnd =
    scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const index = atEnd
    ? targets.length - 1
    : targets.findLastIndex(
        (section) =>
          section.getBoundingClientRect().top <= Math.min(innerHeight / 3, 280),
      );
  if (index === activeIndex) return;
  activeIndex = index;
  links.forEach((link, i) => {
    if (i === index) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
}
currentSection();
window.addEventListener("scroll", currentSection, { passive: true });
window.addEventListener("resize", currentSection);

// The screenshots remain ordinary links with captions without JavaScript.
const controls = document.querySelector(".switch");
const shots = document.querySelectorAll(".screens figure");
const preview = document.querySelector("dialog");
const enlarged = preview.querySelector("img");
const photo = preview.querySelector(".photo");
const zoom = preview.querySelector("#zoom");

function setZoom(actual, x = 0.5, y = 0.5) {
  photo.classList.toggle("actual", actual);
  zoom.textContent = actual ? "Fit image" : "Actual size";
  if (actual) {
    photo.tabIndex = 0;
    photo.scrollTo(
      enlarged.width * x - photo.clientWidth / 2,
      enlarged.height * y - photo.clientHeight / 2,
    );
  } else {
    photo.removeAttribute("tabindex");
    updateZoom();
  }
}
// Only offer 1:1 when the image needs scaling to fit the screen.
function updateZoom() {
  if (!preview.open || !enlarged.naturalWidth) return;
  zoom.hidden =
    !photo.classList.contains("actual") &&
    enlarged.width >= enlarged.naturalWidth;
}
enlarged.onload = updateZoom;
window.addEventListener("resize", updateZoom);
zoom.onclick = () => setZoom(!photo.classList.contains("actual"));
enlarged.onclick = (event) => {
  if (zoom.hidden) return;
  setZoom(
    !photo.classList.contains("actual"),
    event.offsetX / enlarged.width,
    event.offsetY / enlarged.height,
  );
};

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "#" + name);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}
function selectView(selected) {
  shots.forEach((shot, index) => {
    shot.hidden = index !== selected;
    controls.children[index].setAttribute(
      "aria-pressed",
      String(index === selected),
    );
  });
}
shots.forEach((shot, index) => {
  const caption = shot.querySelector("figcaption");
  const name = caption.querySelector("strong").textContent;
  const button = document.createElement("button");
  button.append(icon(shot.dataset.icon), ...caption.cloneNode(true).childNodes);
  button.setAttribute("aria-controls", shot.id);
  button.onclick = () => selectView(index);
  controls.append(button);
  const link = shot.querySelector("a");
  if (!preview.showModal) return;
  link.append(icon("expand"));
  link.setAttribute("aria-haspopup", "dialog");
  link.setAttribute("aria-label", "Enlarge " + name + " screenshot");
  link.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    enlarged.alt = link.querySelector("img").alt;
    enlarged.src = link.href;
    preview.querySelector("#preview-title").textContent = name;
    preview.querySelector("a").href = link.href;
    preview.showModal();
    updateZoom();
  });
});
selectView(0);
controls.hidden = false;
preview.onclose = () => setZoom(false);
preview.querySelector("[autofocus]").onclick = () => preview.close();
preview.onclick = (event) => {
  if (event.target === preview) preview.close();
};

const copy = document.querySelector("#copy");
const status = copy.querySelector("span");
const commands = document.querySelector("#setup pre");
let reset;
copy.hidden = false;
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(commands.textContent);
    status.textContent = "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(commands);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    status.textContent = "Text selected";
  }
  clearTimeout(reset);
  reset = setTimeout(() => (status.textContent = "Copy commands"), 2000);
};
