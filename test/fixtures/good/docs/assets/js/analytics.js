// GA4 after consent, only on the production host.
if (location.hostname === "www.example.com" && localStorage.getItem("consent") === "granted") {
  const s = document.createElement("script");
  s.src = "https://www.googletagmanager.com/gtag/js?id=G-TEST";
  document.head.appendChild(s);
}
