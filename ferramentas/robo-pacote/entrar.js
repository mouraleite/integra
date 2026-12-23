const { chromium } = require("playwright");
const cfg = require("./config");
const { abrirSienge, entrarComo } = require("./sessao");

/* Abre o Sienge para o login deste computador (chamado pelo "Ligar robô" do Integra).
   23/12/2026: com o e-mail de quem está no Integra, o robô entra sozinho: clica em "Entrar com Sienge ID",
   escolhe a conta e preenche o e-mail. Se a Microsoft pedir senha ou confirmação, a pessoa digita na janela.
   Logado, a janela fecha sozinha e a sessão fica salva para o robô. */
(async () => {
  const email = String(process.argv[2] || "").trim().toLowerCase();
  const comEmail = cfg.EMAIL_OK.test(email);
  const pasta = comEmail ? cfg.perfilDoUsuario(email) : cfg.PERFIL_DIR;
  const ctx = await chromium.launchPersistentContext(pasta, {
    channel: cfg.CANAL,
    headless: false,
    viewport: null,
    args: ["--start-maximized"],
  });
  const page = ctx.pages()[0] || (await ctx.newPage());

  if (comEmail) {
    console.log(`Entrando no Sienge como ${email}. Se a Microsoft pedir a senha, digite na janela que abriu.`);
    try {
      await entrarComo(ctx, page, email, (m) => console.log(m));
      console.log("Login feito. A sessão ficou salva neste computador; fechando a janela.");
      await page.waitForTimeout(2000);
      await ctx.close().catch(() => {});
      return;
    } catch (e) {
      console.log("Não consegui entrar sozinho: " + e.message);
      console.log("Termine o login na janela que abriu e feche o navegador quando aparecer a tela inicial do Sienge.");
    }
  } else {
    const estado = await abrirSienge(ctx, page, (m) => console.log(m)).catch((e) => "erro: " + e.message);
    if (estado !== "login" && estado !== "ok") console.log(`O Sienge não abriu a tela de login (${estado}). Aperte F5 no navegador; ele continua aberto.`);
    console.log("");
    console.log("Faça o login no Sienge na janela que abriu.");
    console.log("Quando estiver na tela inicial do Sienge, feche o navegador.");
    console.log("A sessão fica salva nesta máquina para a gravação e para o robô.");
    console.log("");
  }

  await new Promise((resolve) => ctx.on("close", resolve));
})().catch((e) => {
  console.error("Erro ao abrir o Sienge:", e.message);
  process.exit(1);
});
