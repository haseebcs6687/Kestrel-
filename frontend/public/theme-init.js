(function () {
  try {
    var stored = window.localStorage.getItem("kestrel.theme");
    if (stored === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
})();
