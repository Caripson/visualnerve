import "./network.js";

const menu = document.querySelector("#menu");
const sections = document.querySelector("#sections");
const navigation = menu.closest("nav");
const links = [...sections.querySelectorAll("a")];
const targets = links.map((link) => document.querySelector(link.hash));

function setMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
}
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

// Native radio controls work independently of the optional image viewer.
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

shots.forEach((shot) => {
  if (!preview.showModal) return;
  const link = shot.querySelector("a");
  const input = document.querySelector(`input[aria-controls="${shot.id}"]`);
  const name = input.labels[0].querySelector("strong").textContent;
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
