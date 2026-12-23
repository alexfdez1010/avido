(() => {
  // The ID predates the move to GitHub Pages and is kept so the visit history stays in one series.
  const siteId = 'avido.alejandrofernandezcamello.me';
  if (window.location.hostname !== 'alexfdez1010.github.io') return;

  const doNotTrack = navigator.doNotTrack ?? window.doNotTrack;
  if (doNotTrack === '1' || doNotTrack === 'yes' || navigator.globalPrivacyControl === true) return;

  const script = document.createElement('script');
  script.id = 'counterscale-script';
  script.dataset.siteId = siteId;
  script.src = 'https://analytics.alejandrofernandezcamello.me/tracker.js';
  document.head.appendChild(script);
})();
