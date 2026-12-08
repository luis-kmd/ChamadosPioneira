// Camada de dados: Supabase (produção) ou localStorage (demonstração)
(function () {
  const C = window.CONFIG;
  const DEMO = !C.SUPABASE_URL || !C.SUPABASE_ANON_KEY;
  const agora = () => new Date().toISOString();

  // "Manter conectado": marcado guarda a sessão no navegador; desmarcado, só enquanto a aba existir
  const guardar = (area) => ({
    ler: (k) => { try { return window[area].getItem(k); } catch { return null; } },
    por: (k, v) => { try { window[area].setItem(k, v); } catch {} },
    tirar: (k) => { try { window[area].removeItem(k); } catch {} }
  });
  const fixo = guardar("localStorage"), temporario = guardar("sessionStorage");
  function cofre(chave) {
    let manter = !temporario.ler(chave);
    const area = () => (manter ? fixo : temporario);
    const limpar = (k) => { fixo.tirar(k); temporario.tirar(k); };
    return {
      escolher(v) { limpar(chave); manter = v; },
      getItem: (k) => area().ler(k),
      setItem: (k, v) => area().por(k, v),
      removeItem: limpar
    };
  }

  function demo() {
    const CH = "pioneira_demo", SES = "pioneira_demo_sessao";
    const inicial = () => ({
      seq: 0, chamados: [], mensagens: [],
      perfis: [
        { id: "u1", usuario: "luisao", senha: "1234", nome: "Luisão (TI)", filial: "Matriz", papel: "admin", ativo: true },
        { id: "u2", usuario: "maria", senha: "1234", nome: "Maria", filial: "Matriz", papel: "usuario", ativo: true },
        { id: "u3", usuario: "joao", senha: "1234", nome: "João", filial: "Mossoró", papel: "usuario", ativo: true }
      ]
    });
    let memoria = null;
    const ler = () => { try { return JSON.parse(localStorage.getItem(CH)) || memoria || inicial(); } catch { return memoria || inicial(); } };
    const gravar = (d) => {
      try { localStorage.setItem(CH, JSON.stringify(d)); }
      catch { throw new Error("O armazenamento da demonstração encheu. Use anexos menores."); }
      memoria = d;
    };
    const acesso = cofre(SES);
    let sessao = acesso.getItem(SES);
    const eu = () => ler().perfis.find((p) => p.id === sessao && p.ativo) || null;
    const admin = () => eu()?.papel === "admin";
    const visivel = (c) => admin() || c.autor_id === sessao;
    const dataUrl = (f) => new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = erro; r.readAsDataURL(f); });
    const msg = (d, chamado_id, texto, extra) => d.mensagens.push({ id: crypto.randomUUID(), chamado_id, autor_id: sessao, autor_nome: eu().nome, texto, interna: false, sistema: false, criado_em: agora(), ...extra });

    return {
      async sessaoAtual() { return eu(); },
      async entrar(u, s, manter) {
        const p = ler().perfis.find((x) => x.usuario === u && x.senha === s && x.ativo);
        if (!p) throw new Error("Usuário ou senha incorretos.");
        sessao = p.id; acesso.escolher(manter); acesso.setItem(SES, p.id);
        return p;
      },
      async sair() { sessao = null; acesso.removeItem(SES); },
      async listar() { return ler().chamados.filter(visivel); },
      async obter(id) {
        const d = ler(), c = d.chamados.find((x) => x.id === id && visivel(x));
        if (!c) throw new Error("Chamado não encontrado.");
        return { chamado: c, mensagens: d.mensagens.filter((m) => m.chamado_id === id && (admin() || !m.interna)) };
      },
      async criar(campos, arquivos) {
        const anexos = [];
        for (const f of arquivos) anexos.push({ nome: f.name, tipo: f.type, caminho: await dataUrl(f) });
        const d = ler(), id = crypto.randomUUID();
        d.chamados.push({ ...campos, id, numero: ++d.seq, autor_id: sessao, autor_nome: eu().nome, status: "aberto", protocolo_erp: "", anexos, criado_em: agora(), atualizado_em: agora() });
        gravar(d); return id;
      },
      async mensagem(id, texto, interna) {
        const d = ler(), c = d.chamados.find((x) => x.id === id);
        msg(d, id, texto, { interna });
        if (!interna) { c.atualizado_em = agora(); if (c.status === "aguardando" && c.autor_id === sessao) c.status = "andamento"; }
        gravar(d);
      },
      async atualizar(id, mudancas) {
        if (!admin()) throw new Error("Sem permissão.");
        const d = ler(), c = d.chamados.find((x) => x.id === id);
        if (mudancas.status && mudancas.status !== c.status) msg(d, id, "Status alterado para: " + window.STATUS[mudancas.status], { sistema: true });
        Object.assign(c, mudancas, { atualizado_em: agora() }); gravar(d);
      },
      async urlAnexo(a) { return a.caminho; },
      async perfis() { return ler().perfis; },
      async salvarPerfil(id, m) { const d = ler(); Object.assign(d.perfis.find((p) => p.id === id), m); gravar(d); },
      async criarUsuario(n) {
        const d = ler();
        if (d.perfis.some((p) => p.usuario === n.usuario)) throw new Error("Esse usuário já existe.");
        d.perfis.push({ ...n, id: crypto.randomUUID(), ativo: true }); gravar(d);
      },
      async trocarSenha(s) { const d = ler(); d.perfis.find((p) => p.id === sessao).senha = s; gravar(d); },
      async redefinirSenha(id, s) { const d = ler(); d.perfis.find((p) => p.id === id).senha = s; gravar(d); }
    };
  }

  function nuvem() {
    const CHAVE = "pioneira_auth";
    // apaga sessões salvas pela versão anterior do site
    try { Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).forEach(fixo.tirar); } catch {}
    const acesso = cofre(CHAVE);
    const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, { auth: { storage: acesso, storageKey: CHAVE } });
    const encerrar = () => sb.auth.signOut({ scope: "local" }); // sai só deste navegador
    const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    let uid = null;
    async function perfil() {
      const { data } = await sb.auth.getSession();
      uid = data.session?.user.id || null;
      if (!uid) return null;
      const p = ok(await sb.from("perfis").select("*").eq("id", uid).maybeSingle());
      if (!p || !p.ativo) { await encerrar(); return null; }
      return p;
    }
    async function funcao(corpo) {
      const { data, error } = await sb.functions.invoke("admin-usuarios", { body: corpo });
      if (error) {
        let m = "Sem resposta do servidor (rede, bloqueio ou função não publicada com o nome admin-usuarios).";
        const r = error.context;
        if (r && typeof r.json === "function") {
          m = `Erro ${r.status} do servidor.`;
          try { const j = await r.json(); m = j?.erro || (j?.message ? `${j.message} (código ${r.status})` : m); } catch {}
        }
        throw new Error(m);
      }
      if (data?.erro) throw new Error(data.erro);
      return data;
    }
    return {
      sessaoAtual: perfil,
      async entrar(u, s, manter) {
        acesso.escolher(manter);
        const email = u.includes("@") ? u : `${u}@${C.DOMINIO_LOGIN}`;
        const { error } = await sb.auth.signInWithPassword({ email, password: s });
        if (error) throw new Error(error.message === "Invalid login credentials" ? "Usuário ou senha incorretos." : error.message);
        const p = await perfil();
        if (!p) throw new Error("Usuário desativado ou sem perfil. Fale com o TI.");
        return p;
      },
      async sair() { await encerrar(); },
      async listar() {
        const tudo = [];
        for (let i = 0; ; i += 1000) {
          const parte = ok(await sb.from("chamados").select("*").order("numero", { ascending: false }).range(i, i + 999));
          tudo.push(...parte); if (parte.length < 1000) return tudo;
        }
      },
      async obter(id) {
        const chamado = ok(await sb.from("chamados").select("*").eq("id", id).single());
        const mensagens = ok(await sb.from("mensagens").select("*").eq("chamado_id", id).order("criado_em"));
        return { chamado, mensagens };
      },
      async criar(campos, arquivos) {
        const id = crypto.randomUUID(), anexos = [];
        for (const f of arquivos) {
          const ext = (f.name.split(".").pop() || "bin").replace(/[^a-z0-9]/gi, "");
          const caminho = `${uid}/${id}/${crypto.randomUUID()}.${ext}`;
          ok(await sb.storage.from("anexos").upload(caminho, f, { contentType: f.type }));
          anexos.push({ nome: f.name, tipo: f.type, caminho });
        }
        ok(await sb.from("chamados").insert({ ...campos, id, autor_id: uid, anexos }));
        return id;
      },
      async mensagem(chamado_id, texto, interna) { ok(await sb.from("mensagens").insert({ chamado_id, autor_id: uid, texto, interna })); },
      async atualizar(id, m) { ok(await sb.from("chamados").update(m).eq("id", id).select().single()); },
      async urlAnexo(a) { return ok(await sb.storage.from("anexos").createSignedUrl(a.caminho, 3600)).signedUrl; },
      async perfis() { return ok(await sb.from("perfis").select("*").order("nome")); },
      async salvarPerfil(id, m) { ok(await sb.from("perfis").update(m).eq("id", id).select().single()); },
      async trocarSenha(password) { ok(await sb.auth.updateUser({ password })); },
      // criar usuário e redefinir senha passam pela Edge Function "admin-usuarios" (só admin)
      async criarUsuario(n) { return funcao({ acao: "criar", usuario: n.usuario, nome: n.nome, filial: n.filial, senha: n.senha }); },
      async redefinirSenha(id, senha) { return funcao({ acao: "senha", id, senha }); }
    };
  }

  window.DEMO = DEMO;
  window.DB = DEMO ? demo() : nuvem();
})();
