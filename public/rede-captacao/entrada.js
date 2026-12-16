/* Página estática de entrada: abre o sistema (Apps Script) dentro da página, com tela de carregamento e tratamento de falha. */
(function () {
  'use strict';
  var meta = document.querySelector('meta[name="rc-endereco-exec"]');
  var endereco = meta ? String(meta.content || '').trim() : '';
  var quadro = document.getElementById('quadro'), carga = document.getElementById('carga'), falha = document.getElementById('falha');
  var texto = document.getElementById('carga-texto'), barra = document.getElementById('carga-barra');
  var valido = /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endereco);
  ['abrir-nova', 'abrir-nova-2'].forEach(function (id) { var a = document.getElementById(id); if (a && valido) a.href = endereco; });
  var limite = null, progresso = null;
  // Abre o sistema sabendo que veio do portal (o "Entrar com Google" volta para esta página) e repassa, uma única vez,
  // a confirmação do Google (?g=…), tirando-a do endereço desta página.
  var parametros = '?origem=portal';
  try {
    var busca = new URLSearchParams(location.search), g = busca.get('g');
    if (g) { parametros += '&g=' + encodeURIComponent(g); busca.delete('g'); history.replaceState(null, '', location.pathname + (busca.toString() ? '?' + busca : '') + location.hash); }
  } catch (e) { /* navegador antigo: abre sem parâmetros */ }
  function mostrarFalha(msg) {
    clearTimeout(limite); clearInterval(progresso);
    carga.hidden = true; falha.hidden = false; quadro.hidden = true; document.body.classList.remove('carregado');
    if (msg) falha.querySelector('p.aviso').textContent = msg;
    document.getElementById('tentar').focus();
  }
  function carregar() {
    if (!valido) { mostrarFalha('Endereço do sistema não configurado ou inválido. Ajuste a meta "rc-endereco-exec" desta página com a URL /exec da implantação.'); return; }
    falha.hidden = true; quadro.hidden = false; carga.hidden = false; carga.classList.remove('saindo');
    var p = 10; barra.style.width = p + '%'; texto.textContent = 'Conectando ao servidor…';
    progresso = setInterval(function () { p = Math.min(90, p + 8); barra.style.width = p + '%'; if (p > 40) texto.textContent = 'Preparando as telas…'; }, 600);
    limite = setTimeout(function () { mostrarFalha(); }, 45000);
    quadro.src = endereco + parametros;
  }
  quadro.addEventListener('load', function () {
    if (!quadro.src) return;
    clearTimeout(limite); clearInterval(progresso);
    barra.style.width = '100%'; texto.textContent = 'Tudo pronto!';
    setTimeout(function () { carga.classList.add('saindo'); document.body.classList.add('carregado'); setTimeout(function () { carga.hidden = true; }, 450); }, 200);
  });
  document.getElementById('tentar').addEventListener('click', function () { quadro.removeAttribute('src'); carregar(); });
  carregar();
})();
