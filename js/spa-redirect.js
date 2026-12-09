(function (location, history) {
  if (!location || typeof location.search !== "string" || location.search.charAt(1) !== "/") {
    return;
  }

  var decoded = location.search
    .slice(1)
    .split("&")
    .map(function (segment) {
      return segment.replace(/~and~/g, "&");
    })
    .join("?");

  var normalizedDecoded = "/" + decoded.replace(/^[/\\]+/, "");
  var pathname = typeof location.pathname === "string" ? location.pathname : "/";
  var basePath = pathname.slice(-1) === "/"
    ? pathname.slice(0, -1)
    : pathname.replace(/\/[^/]*$/, "");
  var targetPath = (basePath + normalizedDecoded).replace(/^[/\\]+/, "/");
  var targetUrl = targetPath + (location.hash || "");

  try {
    if (history && typeof history.replaceState === "function") {
      history.replaceState(null, "", targetUrl);
    }
  } catch (error) {
    // Ignore SecurityError / DOMException on malformed or restricted origins.
  }
}(window.location, window.history));
