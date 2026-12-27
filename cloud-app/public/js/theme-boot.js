// Paints the splash/login in the saved theme before the app module loads
// (main passes ?t=dark|light&p=<palette> from global settings).
(function () {
  var q = new URLSearchParams(location.search);
  var d = document.documentElement.dataset;
  d.theme = q.get('t') === 'dark' ? 'dark' : 'light';
  d.palette = ['katha-loon', 'whatsapp', 'claude', 'vercel'].includes(q.get('p')) ? q.get('p') : 'katha-loon';
})();
