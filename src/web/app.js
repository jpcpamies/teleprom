// TeleProm web app · start-up.
(async function () {
  const TP = window.TP;

  // The page is an app, not a document: no browser context menu, no file drops navigating away.
  document.addEventListener('contextmenu', (e) => {
    if (!/INPUT|TEXTAREA/.test(e.target.tagName)) e.preventDefault();
  });
  for (const type of ['dragover', 'drop']) {
    window.addEventListener(type, (e) => {
      if (![...(e.dataTransfer ? e.dataTransfer.types : [])].includes('text/teleprom-path')) e.preventDefault();
    });
  }
  window.addEventListener('error', (e) => console.error('TeleProm error:', e.message, e.filename, e.lineno));

  await TP.loadState();
  TP.library.render();
  await TP.library.refresh();
  document.body.classList.add('ready');
  // First launch: the short guide through the macOS permissions and the scripts folder.
  if (!TP.state.ui.onboarded) TP.onboarding.open();
})();
