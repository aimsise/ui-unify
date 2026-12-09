// app.js - small shared helpers
function showToast(msg) {
  var t = document.createElement('div');
  t.textContent = msg;
  t.setAttribute('role', 'status');
  t.style.cssText = 'position:fixed;right:20px;bottom:20px;background:#334155;color:#fff;padding:10px 16px;border-radius:6px;font-size:13px;box-shadow:0 4px 12px rgba(0,0,0,.3);z-index:100';
  document.body.appendChild(t);
  setTimeout(function () { t.remove(); }, 3500);
}
