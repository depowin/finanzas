// Arranque. «Anotar» se abre sin cargar el resto de la app, que solo hace falta para ver las cuentas.
const NOTE = '#anotar', app = () => import('./app.js');
if (location.hash !== NOTE || self !== top) app();
else {
  const { openNote, closeNote } = await import('./ui/note.js'); let left = false;
  const leave = () => { if (left) return; left = true; removeEventListener('hashchange', moved); closeNote(); document.body.classList.remove('noting'); if (location.hash === NOTE) history.replaceState(null, '', location.pathname); return app(); }, moved = () => { if (location.hash !== NOTE) leave(); };
  document.body.classList.add('noting'); addEventListener('hashchange', moved); openNote({ leave });
}
