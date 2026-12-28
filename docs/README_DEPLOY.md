# 📦 Guia de Deploy — CRM Moura Leite

## ✅ Qual arquivo usar?

### Workflow **Publicar versão** — use este
No GitHub: **Actions → Publicar versão → Run workflow**.

Faz o mesmo que o `deploy.bat` em cima do que já está no `main`: incrementa a versão, cria o commit `vX.Y.Z - data`, cria a tag e dá push. A Vercel publica esse push.

O código novo precisa já ter sido enviado ao `main`. O workflow não vê arquivo que ficou só na máquina.

### `deploy.bat` — o mesmo fluxo, na máquina
- Incrementa a versão automaticamente no badge do sistema
- Cria commit com mensagem versionada
- Cria tag no GitHub (snapshot da pasta inteira)
- Faz push para GitHub → Vercel atualiza automaticamente
- Também grava no commit o que ainda não tinha sido enviado

### `ferramentas/servidor-local/upload_config.bat` — Use quando mudar configurações de regras
- Sobe configurações do sistema para o Firebase
- Não é deploy de código — é configuração de dados

### `deploy_emergencia.bat` — Use APENAS se o deploy.bat falhar
- Envia direto para a Vercel via CLI
- **Não cria tag** e **não incrementa versão** no GitHub
- Exige login na Vercel

---

## 🔢 Como funciona o versionamento

```
deploy.bat
  │
  ├─ Lê a versão atual do badge no index.html (ex: v1.0.108)
  ├─ Incrementa o patch: v1.0.109
  ├─ Atualiza o badge na tela lateral do CRM
  ├─ Atualiza o ?v= de cada arquivo com um código do conteúdo dele
  │   (arquivo que não mudou não é baixado de novo pelos usuários)
  ├─ git commit -m "v1.0.109 - DD/MM/AAAA"
  ├─ git tag v1.0.109   ← snapshot de toda a pasta
  ├─ git push           ← GitHub recebe → Vercel atualiza
  └─ git push --tags    ← Tag aparece no GitHub como versão
```

## 📁 Versões no GitHub

Acesse: **github.com/mouraleite/integra → Tags**

Cada tag é uma "foto" completa da pasta. Você pode:
- Navegar o código de qualquer versão anterior
- Baixar o ZIP de uma versão específica
- Ver exatamente o que mudou entre versões

### Restaurar uma versão localmente
```bat
git checkout v1.0.107    ← volta para esta versão
git checkout main        ← volta ao atual
```

---

## Publicação na Vercel
O site publica `index.html`, `vistoria.html`, `js/`, `css/`, `assets/`, `api/`, `lib/` e `ferramentas/robo-pacote/`. Não entram na publicação (ver `.vercelignore`): `arquivo/`, `docs/`, `ferramentas/servidor-local/`, os `.bat` e os `.md`.

Para publicar, rode **Publicar versão** no GitHub. O `deploy.bat` na raiz continua fazendo o mesmo fluxo na máquina. O envio de emergência continua em `deploy_emergencia.bat`.

## Branch `migracao-supabase` (fora do fluxo de deploy)
A branch `migracao-supabase` é a migração do Firebase para o Supabase. Ela publica num projeto separado da Vercel
(time **mouraleite**, projeto `integra`), não no crm-gestao. O `deploy.bat` e o workflow **Publicar versão** não
devem empurrar a `main` para ela: não incluir essa branch na etapa 6 do `deploy.bat`.
Nessa branch o `vercel.json` está sem `crons`, para as rotinas diárias não rodarem em dobro; eles voltam na virada.
Plano: `docs/MIGRACAO_SUPABASE.md`.

## Cópias antigas de deploy
Os antigos `deploy_vercel.bat` (substituído por `deploy.bat`) e `deploy_vercel_direto.bat` (substituído por
`deploy_emergencia.bat`) saíram do repositório em 15/12/2026 e continuam no histórico do Git.
