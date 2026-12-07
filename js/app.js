(function () {
  const FILIAIS = ["Matriz", "Mossoró", "Fortaleza"];
  const PRIORIDADES = { baixa: "Baixa", media: "Média", alta: "Alta", critica: "Crítica" };
  const PESO = { critica: 4, alta: 3, media: 2, baixa: 1 };
  const STATUS = (window.STATUS = { aberto: "Aberto", andamento: "Em andamento", aguardando: "Aguardando solicitante", erp: "Enviado ao Solution ERP", encerrado: "Encerrado" });
  const TIPOS = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  const MAX = 5 * 1024 * 1024, MAX_ANEXOS = 5;

  let eu = null, relogio = null, colar = null, tela = 0, ultimo = null;
  const filtro = { status: "ativos", filial: "", prioridade: "", busca: "" };
  const raiz = document.getElementById("app");

  // Cria elementos sem innerHTML (texto do usuário nunca vira HTML)
  function h(tag, attrs, ...filhos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...filhos.flat().filter((f) => f != null && f !== false));
    return el;
  }
  const opcoes = (lista, atual) => lista.map(([v, t]) => h("option", { value: v, selected: v === atual }, t));
  const data = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const num = (c) => "#" + String(c.numero).padStart(4, "0");
  const selo = (classe, texto) => h("span", { class: "selo " + classe }, texto);
  const PRAZO = { critica: 1, alta: 2, media: 4, baixa: 7 }; // dias corridos até destacar como atrasado
  // "Aberto há X": só para chamados não encerrados
  function idade(c) {
    if (c.status === "encerrado") return null;
    const min = Math.max(0, Math.floor((Date.now() - new Date(c.criado_em)) / 60000)), dias = Math.floor(min / 1440);
    const tempo = dias ? `${dias} ${dias === 1 ? "dia" : "dias"}` : min >= 60 ? `${Math.floor(min / 60)} h` : `${min} min`;
    const atrasado = c.status !== "aguardando" && min >= PRAZO[c.prioridade] * 1440;
    return h("span", { class: "idade" + (atrasado ? " atrasado" : "") }, `Aberto há ${tempo}${atrasado ? " · atrasado" : ""}`);
  }

  function aviso(texto, erro) {
    const el = h("div", { class: "aviso" + (erro ? " erro" : ""), role: "status" }, texto);
    document.body.append(el);
    setTimeout(() => el.remove(), 4500);
  }
  // Executa uma ação travando o botão e mostrando erros
  async function tentar(botao, acao) {
    if (botao) botao.disabled = true;
    try { await acao(); } catch (e) { aviso(e.message || "Algo deu errado.", true); }
    finally { if (botao) botao.disabled = false; }
  }
  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); aviso("Copiado."); }
    catch { aviso("Não consegui copiar. Selecione o texto e use Ctrl+C.", true); }
  }

  function marca() {
    return h("div", { class: "marca" }, h("strong", {}, "PIONEIRA"), h("span", {}, "Chamados de TI"));
  }

  function telaLogin() {
    const u = h("input", { id: "u", autocomplete: "username", required: true, autocapitalize: "none" });
    const s = h("input", { id: "s", type: "password", autocomplete: "current-password", required: true });
    const manter = h("input", { type: "checkbox" });
    const b = h("button", { class: "btn principal" }, "Entrar");
    raiz.replaceChildren(h("main", { class: "login" },
      h("section", { class: "login-capa" }, h("p", { class: "chapeu" }, "Chamados de TI"),
        h("div", { class: "destaque" }, h("h1", {}, "Deu problema no sistema? Abre um chamado."), h("img", { src: "logo.png?v=1", alt: "Pioneira, concessionária Yanmar" })), h("p", {}, "Matriz · Mossoró · Fortaleza")),
      h("form", { class: "login-form", onsubmit: (ev) => { ev.preventDefault(); tentar(b, async () => { eu = await DB.entrar(u.value.trim().toLowerCase(), s.value, manter.checked); location.hash = "#/chamados"; desenhar(); }); } },
        h("h2", {}, "Entrar"),
        h("label", { for: "u" }, "Usuário"), u,
        h("label", { for: "s" }, "Senha"), s,
        h("label", { class: "check manter" }, manter, " Manter conectado"),
        h("p", { class: "dica" }, "Não marque em computador compartilhado."), b,
        DEMO && h("p", { class: "dica" }, "Modo demonstração. TI: luisao / 1234. Usuário: maria / 1234."))));
  }

  function casca(conteudo) {
    const link = (href, texto) => h("a", { href, class: location.hash.startsWith(href) ? "ativo" : null }, texto);
    raiz.replaceChildren(
      h("header", { class: "topo" }, marca(),
        h("nav", {}, link("#/chamados", eu.papel === "admin" ? "Painel" : "Meus chamados"), link("#/novo", "Abrir chamado"),
          eu.papel === "admin" && link("#/usuarios", "Usuários"), link("#/conta", "Minha senha")),
        h("div", { class: "quem" }, h("span", {}, eu.nome),
          h("button", { class: "btn fantasma", onclick: async () => { await DB.sair(); eu = null; location.hash = ""; desenhar(); } }, "Sair"))),
      DEMO ? h("div", { class: "faixa-demo" }, "Modo demonstração: os dados ficam só neste navegador. Configure o Supabase para usar de verdade.") : "",
      h("main", { class: "pagina" }, conteudo));
  }

  async function telaLista(vez) {
    const admin = eu.papel === "admin";
    let todos = await DB.listar();
    if (vez !== tela) return;
    const corpo = h("div", {}), resumo = h("div", { class: "resumo" });

    function filtrados() {
      const q = filtro.busca.toLowerCase();
      return todos.filter((c) =>
        (filtro.status === "todos" || (filtro.status === "ativos" ? c.status !== "encerrado" : c.status === filtro.status)) &&
        (!filtro.filial || c.filial === filtro.filial) && (!filtro.prioridade || c.prioridade === filtro.prioridade) &&
        (!q || `${num(c)} ${c.modulo} ${c.erro} ${c.autor_nome} ${c.protocolo_erp}`.toLowerCase().includes(q)))
        .sort((a, b) => (a.status === "encerrado") - (b.status === "encerrado") ||
          (admin ? PESO[b.prioridade] - PESO[a.prioridade] || a.numero - b.numero : b.numero - a.numero));
    }
    function pintar() {
      resumo.replaceChildren(...Object.entries(STATUS).map(([k, t]) =>
        h("button", { class: "contador s-" + k + (filtro.status === k ? " marcado" : ""), onclick: () => { filtro.status = filtro.status === k ? "ativos" : k; sel.value = filtro.status; pintar(); } },
          h("b", {}, String(todos.filter((c) => c.status === k).length)), h("span", {}, t))));
      const lista = filtrados();
      corpo.replaceChildren(...(lista.length ? lista.map((c) =>
        h("a", { class: "linha p-" + c.prioridade, href: "#/chamado/" + c.id },
          h("span", { class: "num" }, num(c)),
          h("span", { class: "assunto" }, h("strong", {}, c.modulo), h("small", {}, c.erro),
            h("small", { class: "meta" }, [admin && c.autor_nome, c.filial, c.empresa, data(c.criado_em)].filter(Boolean).join(" · "))),
          h("span", { class: "selos" }, idade(c), selo("p-" + c.prioridade, PRIORIDADES[c.prioridade]), selo("s-" + c.status, STATUS[c.status])))) :
        [h("p", { class: "vazio" }, todos.length ? "Nenhum chamado com esses filtros." : "Nenhum chamado ainda.")]));
      const novos = todos.filter((c) => c.status === "aberto").length;
      document.title = (admin && novos ? `(${novos}) ` : "") + "Chamados de TI · Pioneira";
    }
    const campo = (k, rotulo, lista) => h("select", { "aria-label": rotulo, onchange: (e) => { filtro[k] = e.target.value; pintar(); } }, opcoes(lista, filtro[k]));
    const sel = campo("status", "Status", [["ativos", "Em aberto (todos os ativos)"], ["todos", "Todos"], ...Object.entries(STATUS)]);
    const barra = h("div", { class: "filtros" },
      h("input", { type: "search", placeholder: "Buscar por módulo, erro, número…", "aria-label": "Buscar", value: filtro.busca, oninput: (e) => { filtro.busca = e.target.value; pintar(); } }),
      sel, campo("prioridade", "Prioridade", [["", "Toda prioridade"], ...Object.entries(PRIORIDADES)]),
      admin && campo("filial", "Filial", [["", "Toda filial"], ...FILIAIS.map((f) => [f, f])]),
      admin && h("button", { class: "btn", onclick: () => exportar(filtrados()) }, "Exportar CSV"));
    casca([h("div", { class: "titulo" }, h("h1", {}, admin ? "Painel de chamados" : "Meus chamados"), h("a", { class: "btn principal", href: "#/novo" }, "Abrir chamado")), resumo, barra, corpo]);
    pintar();
    relogio = setInterval(async () => { try { const n = await DB.listar(); if (vez === tela) { todos = n; pintar(); } } catch {} }, 30000);
  }

  function exportar(lista) {
    // apóstrofo evita que o Excel execute texto começando com = + - @
    const cel = (v) => { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
    const linhas = [["Número", "Aberto em", "Solicitante", "Filial", "Empresa", "Módulo/Rotina", "Erro", "Ação", "Prioridade", "Status", "Protocolo ERP"],
      ...lista.map((c) => [num(c), data(c.criado_em), c.autor_nome, c.filial, c.empresa, c.modulo, c.erro, c.acao, PRIORIDADES[c.prioridade], STATUS[c.status], c.protocolo_erp])];
    const a = h("a", { href: URL.createObjectURL(new Blob(["﻿" + linhas.map((l) => l.map(cel).join(";")).join("\r\n")], { type: "text/csv" })), download: "chamados.csv" });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // Reduz prints grandes para economizar espaço
  async function reduzir(f) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(f.type) || f.size < (DEMO ? 150000 : 700000)) return f;
    const img = await createImageBitmap(f), e = Math.min(1, (DEMO ? 1280 : 1920) / Math.max(img.width, img.height));
    const cv = h("canvas", { width: Math.round(img.width * e), height: Math.round(img.height * e) });
    const x = cv.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise((ok) => cv.toBlob(ok, "image/jpeg", 0.85));
    return blob && blob.size < f.size ? new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  }

  function telaNovo() {
    const arquivos = [];
    const previas = h("div", { class: "anexos" });
    const filial = h("select", { id: "filial" }, opcoes(FILIAIS.map((f) => [f, f === "Matriz" ? "Matriz (Vitória da Conquista)" : f]), eu.filial));
    const empresa = h("select", { id: "empresa" });
    const ajustar = () => {
      const matriz = filial.value === "Matriz";
      empresa.replaceChildren(...opcoes(matriz ? [["", "Selecione…"], ["Pioneira", "Pioneira"], ["Conkiste", "Conkiste"]] : [["Pioneira", "Pioneira"]]));
      empresa.disabled = !matriz;
    };
    filial.addEventListener("change", ajustar); ajustar(); empresa.required = true;
    const modulo = h("input", { id: "modulo", required: true, maxlength: 200, placeholder: "Ex.: Faturamento > Emissão de nota" });
    const erro = h("textarea", { id: "erro", required: true, maxlength: 5000, rows: 4, placeholder: "O que apareceu na tela? Copie a mensagem, se der." });
    const acao = h("textarea", { id: "acao", required: true, maxlength: 5000, rows: 4, placeholder: "O que você estava fazendo quando o erro apareceu?" });

    function pintar() {
      previas.replaceChildren(...arquivos.map((f, i) => h("figure", {},
        f.type.startsWith("image/") ? h("img", { src: URL.createObjectURL(f), alt: f.name }) : h("div", { class: "pdf" }, "PDF"),
        h("figcaption", {}, f.name),
        h("button", { type: "button", class: "tirar", "aria-label": "Remover " + f.name, onclick: () => { arquivos.splice(i, 1); pintar(); } }, "×"))));
    }
    async function juntar(lista) {
      for (let f of lista) {
        if (!TIPOS.includes(f.type)) { aviso("Só imagens (PNG, JPG, WEBP ou GIF).", true); continue; }
        try { f = await reduzir(f); } catch { aviso("Não consegui ler essa imagem.", true); continue; }
        if (f.size > MAX) { aviso(`"${f.name}" passa de 5 MB.`, true); continue; }
        if (arquivos.length >= MAX_ANEXOS) { aviso("Máximo de 5 anexos.", true); break; }
        arquivos.push(f);
      }
      pintar();
    }
    colar = (e) => {
      const fs = [...(e.clipboardData?.items || [])].filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter(Boolean);
      if (!fs.length) return;
      e.preventDefault();
      juntar(fs.map((f, i) => new File([f], `print-${Date.now()}-${i + 1}.${f.type.split("/")[1]}`, { type: f.type })));
    };
    const entrada = h("input", { type: "file", id: "arquivo", multiple: true, accept: TIPOS.join(","), class: "oculto", onchange: (e) => { juntar([...e.target.files]); e.target.value = ""; } });
    const zona = h("div", { class: "zona",
      ondragover: (e) => { e.preventDefault(); zona.classList.add("sobre"); }, ondragleave: () => zona.classList.remove("sobre"),
      ondrop: (e) => { e.preventDefault(); zona.classList.remove("sobre"); juntar([...e.dataTransfer.files]); } },
      h("p", {}, "Cole o print com ", h("kbd", {}, "Ctrl"), " + ", h("kbd", {}, "V"), ", arraste aqui ou"),
      h("label", { for: "arquivo", class: "btn", tabindex: 0, onkeydown: (e) => { if (e.key === "Enter") entrada.click(); } }, "Escolher do computador"), entrada);
    const enviar = h("button", { class: "btn principal grande" }, "Enviar chamado");
    const radios = h("fieldset", { class: "prioridades" }, h("legend", {}, "Prioridade:"),
      Object.entries(PRIORIDADES).map(([v, t]) => h("label", { class: "p-" + v }, h("input", { type: "radio", name: "prio", value: v, required: true }), h("span", {}, t))),
      h("p", { class: "dica" }, "Baixa: dá para esperar. Média: atrapalha. Alta: trava uma tarefa importante. Crítica: setor ou filial parados."));
    const form = h("form", { class: "cartao", onsubmit: (e) => {
      e.preventDefault();
      const campos = { filial: filial.value, empresa: empresa.value, modulo: modulo.value.trim(), erro: erro.value.trim(), acao: acao.value.trim(), prioridade: new FormData(form).get("prio") };
      if (!campos.modulo || !campos.erro || !campos.acao) return aviso("Preencha módulo, erro e ação.", true);
      tentar(enviar, async () => { const id = await DB.criar(campos, arquivos); aviso("Chamado enviado para o TI."); location.hash = "#/chamado/" + id; });
    } },
      h("div", { class: "dupla" }, h("div", {}, h("label", { for: "filial" }, "Filial:"), filial), h("div", {}, h("label", { for: "empresa" }, "Empresa:"), empresa)),
      h("label", { for: "modulo" }, "Módulo/Rotina:"), modulo,
      h("label", { for: "erro" }, "Erro apresentado:"), erro,
      h("label", { for: "acao" }, "Ação que gerou o erro:"), acao,
      radios,
      h("span", { class: "rotulo" }, "Anexo:"), h("p", { class: "dica" }, "Envie um print da tela ou foto da mensagem de erro, se possível."), zona, previas, enviar);
    casca([h("div", { class: "titulo" }, h("h1", {}, "Abrir chamado")), form]);
  }

  function textoErp(c, mensagens) {
    return [`Empresa: ${c.empresa}`, `Filial: ${c.filial}`, `Solicitante: ${c.autor_nome}`, `Prioridade: ${PRIORIDADES[c.prioridade]}`, `Chamado interno: ${num(c)} (${data(c.criado_em)})`, "",
      "Módulo/Rotina:", c.modulo, "", "Erro apresentado:", c.erro, "", "Ação que gerou o erro:", c.acao, "",
      c.anexos.length ? `Anexos: ${c.anexos.length} arquivo(s) em anexo.` : "Anexos: nenhum."].join("\n");
  }

  async function telaChamado(id, vez) {
    const { chamado: c, mensagens } = await DB.obter(id);
    const urls = await Promise.all(c.anexos.map((a) => DB.urlAnexo(a).catch(() => null)));
    if (vez !== tela) return;
    const admin = eu.papel === "admin";
    const bloco = (t, v) => [h("h3", {}, t), h("p", { class: "texto" }, v)];

    const anexos = c.anexos.map((a, i) => {
      const url = urls[i];
      if (!url) return h("figure", {}, h("figcaption", {}, a.nome + " (indisponível)"));
      const abrir = async () => { const b = await (await fetch(url)).blob(); const u = URL.createObjectURL(b); h("a", { href: u, download: a.nome }).click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
      return h("figure", {},
        a.tipo.startsWith("image/") ? h("img", { src: url, alt: a.nome, onclick: () => { const d = h("dialog", { class: "ampliar", onclick: () => d.remove() }, h("img", { src: url, alt: a.nome })); document.body.append(d); d.showModal(); d.addEventListener("close", () => d.remove()); } }) : h("div", { class: "pdf" }, "PDF"),
        h("figcaption", {}, a.nome),
        h("button", { class: "btn", onclick: (e) => tentar(e.target, abrir) }, "Baixar"));
    });

    const conversa = h("div", { class: "conversa" }, mensagens.length ? mensagens.map((m) => m.sistema ?
      h("p", { class: "evento" }, `${m.texto} · ${m.autor_nome} · ${data(m.criado_em)}`) :
      h("div", { class: "msg" + (m.autor_id === eu.id ? " minha" : "") + (m.interna ? " interna" : "") },
        h("small", {}, `${m.autor_nome} · ${data(m.criado_em)}${m.interna ? " · nota interna" : ""}`), h("p", { class: "texto" }, m.texto))) :
      h("p", { class: "vazio" }, "Nenhuma resposta ainda."));

    const resposta = h("textarea", { id: "resposta", rows: 3, maxlength: 5000, placeholder: admin ? "Responder ao solicitante…" : "Escreva uma mensagem para o TI…" });
    const interna = h("input", { type: "checkbox" });
    const enviar = h("button", { class: "btn principal" }, "Enviar");
    const form = c.status === "encerrado" && !admin ?
      h("p", { class: "dica" }, "Chamado encerrado. Se o problema voltar, abra um novo.") :
      h("form", { onsubmit: (e) => { e.preventDefault(); if (!resposta.value.trim()) return; tentar(enviar, async () => { await DB.mensagem(c.id, resposta.value.trim(), admin && interna.checked); await desenhar(); }); } },
        h("label", { for: "resposta" }, "Nova mensagem"), resposta,
        h("div", { class: "acoes" }, admin && h("label", { class: "check" }, interna, " Nota interna (só o TI vê)"), enviar));

    let gestao = null;
    if (admin) {
      const mudar = (botao, m) => tentar(botao, async () => {
        if (resposta.value.trim()) return aviso("Envie ou apague a mensagem digitada antes.", true);
        await DB.atualizar(c.id, m); await desenhar();
      });
      const protocolo = h("input", { id: "prot", value: c.protocolo_erp, placeholder: "Número do chamado no Solution ERP" });
      const texto = h("textarea", { rows: 12, readonly: true, "aria-label": "Texto para o Solution ERP" }, textoErp(c));
      let linkErp = ""; try { linkErp = localStorage.getItem("pioneira_link_erp") || ""; } catch {}
      const link = h("input", { id: "link", type: "url", value: linkErp, placeholder: "Cole o endereço (fica salvo só neste navegador)", onchange: (e) => { try { localStorage.setItem("pioneira_link_erp", e.target.value.trim()); } catch {} } });
      gestao = h("aside", {},
        h("section", { class: "cartao" }, h("h2", {}, "Gerenciar"),
          h("div", { class: "botoes" }, Object.entries(STATUS).map(([k, t]) => h("button", { class: "btn s-" + k + (c.status === k ? " marcado" : ""), disabled: c.status === k, onclick: (e) => mudar(e.target, { status: k }) }, k === "encerrado" ? "Encerrar" : t))),
          h("label", { for: "prio" }, "Prioridade"),
          h("select", { id: "prio", onchange: (e) => mudar(e.target, { prioridade: e.target.value }) }, opcoes(Object.entries(PRIORIDADES), c.prioridade))),
        h("section", { class: "cartao" }, h("h2", {}, "Escalar para o Solution ERP"),
          h("p", { class: "dica" }, "Copie o texto, baixe os anexos, abra o chamado lá e salve o protocolo."),
          texto, h("button", { class: "btn principal", onclick: () => copiar(textoErp(c)) }, "Copiar texto"),
          h("label", { for: "prot" }, "Protocolo no ERP"), protocolo,
          h("button", { class: "btn", onclick: (e) => mudar(e.target, { protocolo_erp: protocolo.value.trim(), status: "erp" }) }, "Salvar protocolo e marcar como enviado"),
          h("label", { for: "link" }, "Link do ERP"), link,
          h("button", { class: "btn", onclick: () => /^https?:\/\//i.test(link.value.trim()) ? window.open(link.value.trim(), "_blank", "noopener") : aviso("Informe um link começando com http.", true) }, "Abrir ERP")));
    }

    casca([
      h("div", { class: "titulo" }, h("h1", {}, `Chamado ${num(c)}`), h("a", { class: "btn", href: "#/chamados" }, "Voltar")),
      h("div", { class: admin ? "colunas" : "" },
        h("div", {},
          h("section", { class: "cartao" },
            h("div", { class: "selos" }, selo("s-" + c.status, STATUS[c.status]), selo("p-" + c.prioridade, PRIORIDADES[c.prioridade]), idade(c)),
            h("p", { class: "meta" }, `${c.autor_nome} · ${c.filial} · ${c.empresa} · ${data(c.criado_em)}`),
            c.protocolo_erp && h("p", {}, h("b", {}, "Protocolo no Solution ERP: "), c.protocolo_erp),
            bloco("Módulo/Rotina:", c.modulo), bloco("Erro apresentado:", c.erro), bloco("Ação que gerou o erro:", c.acao),
            h("h3", {}, "Anexos:"), anexos.length ? h("div", { class: "anexos" }, anexos) : h("p", { class: "dica" }, "Sem anexos.")),
          h("section", { class: "cartao" }, h("h2", {}, "Andamento"), conversa, form)),
        gestao)]);
    // Atualiza sozinho quando chega novidade, sem apagar o que está sendo digitado
    relogio = setInterval(async () => {
      try {
        const n = await DB.obter(id);
        const mudou = n.chamado.atualizado_em !== c.atualizado_em || n.mensagens.length !== mensagens.length;
        const digitando = resposta.value || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
        if (vez === tela && mudou && !digitando) desenhar();
      } catch {}
    }, 20000);
  }

  const gerarSenha = () => {
    const c = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem letras parecidas (l, I, O, 0)
    return [...crypto.getRandomValues(new Uint8Array(10))].map((x) => c[x % c.length]).join("");
  };

  async function telaUsuarios(vez) {
    const perfis = await DB.perfis();
    if (vez !== tela) return;
    const mostrar = (usuario, senha) => { ultimo = { usuario, senha }; desenhar(); };
    const linhas = perfis.map((p) => {
      const nome = h("input", { value: p.nome, "aria-label": "Nome" });
      const filial = h("select", { "aria-label": "Filial" }, opcoes(FILIAIS.map((f) => [f, f]), p.filial));
      const papel = h("select", { "aria-label": "Perfil", disabled: p.id === eu.id }, opcoes([["usuario", "Usuário"], ["admin", "TI (administrador)"]], p.papel));
      const ativo = h("input", { type: "checkbox", checked: p.ativo, disabled: p.id === eu.id });
      const nova = h("input", { type: "text", placeholder: "Nova senha (mín. 8)", autocomplete: "off", maxlength: 72, "aria-label": "Nova senha de " + p.usuario });
      const gerar = h("button", { type: "button", class: "btn", onclick: () => { nova.value = gerarSenha(); } }, "Gerar");
      const trocar = h("button", { type: "button", class: "btn", onclick: (e) => {
        if (nova.value.length < 8) return aviso("A senha precisa ter pelo menos 8 caracteres.", true);
        tentar(e.target, async () => { await DB.redefinirSenha(p.id, nova.value); mostrar(p.usuario, nova.value); });
      } }, "Trocar senha");
      return h("div", { class: "usuario-bloco" },
        h("div", { class: "usuario" }, h("b", {}, p.usuario), nome, filial, papel, h("label", { class: "check" }, ativo, " Ativo"),
          h("button", { class: "btn", onclick: (e) => tentar(e.target, async () => { await DB.salvarPerfil(p.id, { nome: nome.value.trim() || p.nome, filial: filial.value, papel: papel.value, ativo: ativo.checked }); aviso("Salvo."); }) }, "Salvar")),
        h("div", { class: "senha-linha" }, nova, gerar, trocar));
    });
    const i = (n, ph, extra) => h("input", { name: n, placeholder: ph, "aria-label": ph, required: true, autocomplete: "off", ...extra });
    const novo = h("form", { class: "cartao usuario", onsubmit: (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      d.usuario = d.usuario.trim().toLowerCase(); d.nome = d.nome.trim();
      tentar(e.target.querySelector("button"), async () => { await DB.criarUsuario({ ...d, papel: "usuario" }); mostrar(d.usuario, d.senha); });
    } },
      i("usuario", "usuário (ex.: maria.souza)", { pattern: "[a-z0-9._\\-]{3,30}", title: "3 a 30 letras minúsculas, números, ponto, hífen ou _" }),
      i("nome", "Nome completo", { maxlength: 100 }),
      i("senha", "Senha (mín. 8)", { minlength: 8, maxlength: 72, value: gerarSenha() }),
      h("select", { name: "filial", "aria-label": "Filial" }, opcoes(FILIAIS.map((f) => [f, f]))),
      h("button", { class: "btn principal" }, "Criar usuário"));
    const u = ultimo;
    const pronto = u && h("section", { class: "cartao pronto" },
      h("p", {}, h("b", {}, "Pronto. Passe estes dados à pessoa: "), `usuário ${u.usuario} · senha ${u.senha}`),
      h("p", { class: "dica" }, "Anote agora: a senha não aparece de novo. Peça para ela trocar em Minha senha."),
      h("button", { class: "btn principal", onclick: () => copiar(`Usuário: ${u.usuario}\nSenha: ${u.senha}`) }, "Copiar"));
    casca([h("div", { class: "titulo" }, h("h1", {}, "Usuários")), pronto, h("h2", {}, "Novo usuário"), novo, h("h2", {}, "Usuários cadastrados"), h("section", { class: "cartao" }, linhas)]);
  }

  function telaConta() {
    const a = h("input", { id: "n1", type: "password", minlength: 6, required: true, autocomplete: "new-password" });
    const b = h("input", { id: "n2", type: "password", minlength: 6, required: true, autocomplete: "new-password" });
    const ok = h("button", { class: "btn principal" }, "Trocar senha");
    casca([h("div", { class: "titulo" }, h("h1", {}, "Minha senha")),
      h("form", { class: "cartao estreito", onsubmit: (e) => { e.preventDefault(); if (a.value !== b.value) return aviso("As senhas não conferem.", true); tentar(ok, async () => { await DB.trocarSenha(a.value); a.value = b.value = ""; aviso("Senha alterada."); }); } },
        h("label", { for: "n1" }, "Nova senha"), a, h("label", { for: "n2" }, "Repita a nova senha"), b, ok)]);
  }

  async function desenhar() {
    const vez = ++tela;
    clearInterval(relogio); colar = null;
    document.querySelectorAll("dialog").forEach((d) => d.remove());
    document.title = "Chamados de TI · Pioneira";
    try {
      if (!eu) eu = await DB.sessaoAtual();
      if (!eu) return telaLogin();
      const [, pagina, id] = location.hash.split("/");
      if (pagina !== "usuarios") ultimo = null;
      if (pagina === "novo") telaNovo();
      else if (pagina === "chamado" && id) await telaChamado(id, vez);
      else if (pagina === "usuarios" && eu.papel === "admin") await telaUsuarios(vez);
      else if (pagina === "conta") telaConta();
      else { if (pagina !== "chamados") history.replaceState(null, "", "#/chamados"); await telaLista(vez); }
    } catch (e) {
      aviso(e.message || "Erro ao carregar.", true);
      if (eu) casca(h("p", { class: "vazio" }, "Não foi possível carregar. ", h("a", { href: "#/chamados" }, "Voltar aos chamados")));
      else telaLogin();
    }
  }
  document.addEventListener("paste", (e) => colar && colar(e));
  window.addEventListener("hashchange", () => { desenhar(); window.scrollTo(0, 0); });
  desenhar();
})();
