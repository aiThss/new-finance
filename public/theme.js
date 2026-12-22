(function () {
  var theme = "system";
  try {
    theme = localStorage.getItem("tui-nho-theme") || "system";
  } catch {
    /* bộ nhớ bị chặn: theo thiết bị */
  }
  var dark = theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
})();
