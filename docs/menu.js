const toggle = document.getElementById("nav-toggle");
const menu = document.getElementById("menu");

if (toggle && menu) {
  menu.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a")) toggle.checked = false;
  });
}
