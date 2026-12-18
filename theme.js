// Puts the chosen look on the page before it is drawn. "dark" until somebody chooses otherwise.
(function () {
  var LOOKS = { dark: "#0b0e13", light: "#f7f8fa", green: "#0f2a20" };
  function set(t) {
    if (!LOOKS[t]) t = "dark";
    document.documentElement.setAttribute("data-theme", t);
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", LOOKS[t]);
    return t;
  }
  var saved = null; try { saved = localStorage.getItem("md_theme"); } catch (e) {}
  set(saved);
  window.MatchdayLook = {
    now: function () { return document.documentElement.getAttribute("data-theme"); },
    choose: function (t) { t = set(t); try { localStorage.setItem("md_theme", t); } catch (e) {} },
  };
})();
