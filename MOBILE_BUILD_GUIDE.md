# Guia de Instalação Mobile Offline (APK Android / PWA iOS) + Servidor em Nuvem

Este projeto já está preparado para funcionar **como modelo salvo (cópia mestre)** e ser instalado diretamente nos celulares sem precisar publicar na Google Play ou na App Store, mantendo o **servidor Node.js na nuvem** responsável pelo envio SMTP, geração do PDF oficial e histórico centralizado.

---

## 1. Arquitetura Recomendada

- **Servidor em Nuvem (`server.ts`)**: Fica hospedado no Cloud Run, VPS, Render ou Railway com as variáveis SMTP configuradas em segurança (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SSL`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`, `EMAIL_TO`).
- **Celular (APK Offline / PWA)**: Contém toda a interface React compilada (`dist/`) + fila offline em IndexedDB. Quando há internet, envia para o servidor na nuvem (`VITE_API_BASE_URL`), baixa a cópia do PDF e dispara o e-mail automaticamente. Quando está sem sinal em campo, grava no aparelho e sincroniza assim que reconectar.

---

## 2. Subir o Servidor em Nuvem

1. Faça o deploy deste repositório no seu provedor (ex.: Google Cloud Run, Railway, Render ou VPS com Node 22).
2. Configure as variáveis de ambiente no servidor:
   ```env
   SMTP_HOST=email-ssl.com.br
   SMTP_PORT=465
   SMTP_SSL=true
   SMTP_USER=compras@infolic.com.br
   SMTP_PASSWORD=SUA_SENHA_SMTP
   EMAIL_FROM=compras@infolic.com.br
   EMAIL_TO=aprinfolic@gmail.com
   PORT=3000
   # Opcional: origens extras além de capacitor://localhost e https://localhost
   # CORS_ALLOWED_ORIGINS=https://seu-dominio.com.br
   ```
3. Anote a URL HTTPS gerada para o servidor, por exemplo:
   `https://apr-digital-telecom.run.app`
4. Teste se o servidor está pronto executando `npm run smtp:check` ou acessando `/api/health?checkSmtp=true`.

---

## 3. Gerar o Arquivo APK Offline pelo Modelo Mestre no PC (Com Controle de Acessos)

No seu computador (com Node.js 22+ e Android Studio instalados):

```bash
# 1. Instale as dependências do projeto
npm install

# 2. (Somente na primeira vez) Instale o Capacitor para empacotamento Android
npm install @capacitor/core @capacitor/android
npm install -D @capacitor/cli

# 3. Compile o bundle offline apontando para o servidor em nuvem e já exigindo chave de ativação
npm run apk:build -- --server https://SEU-SERVIDOR-EM-NUVEM.run.app

# 4. (Somente na primeira vez) Crie o projeto Android e sincronize
npx cap add android
npx cap sync android

# 5. Abra no Android Studio para gerar o arquivo .apk
npx cap open android
```

No **Android Studio**:
- Vá em **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
- O arquivo `app-debug.apk` (ou `app-release.apk` assinado com sua chave local) será gerado em `android/app/build/outputs/apk/`.
- Copie esse `.apk` para os celulares da equipe (WhatsApp, USB ou Google Drive) e instale habilitando **"Instalar apps desconhecidos"** no Android.

---

## 4. Controlar Quantidade de Acessos e Liberar Mais Vagas (Painel Mestre)

1. Abra o app no navegador do PC e clique em **Painel Mestre** (defina sua senha mestre no primeiro acesso ou configure `ADMIN_MASTER_PASSWORD` em `Settings → Secrets`).
2. Defina a **cota máxima de acessos** (ex.: `5` celulares), ative **"Exigir chave de liberação ativa nos celulares"** e clique em **Salvar Regras**.
3. Clique em **Gerar Nova Chave** (ex.: `APR-7K4M-9X2P`) e envie a chave ao técnico.
4. Quando precisar liberar mais celulares, basta clicar em **+ Liberar 1 Acesso** ou **+ Liberar 5 Acessos** no Painel Mestre — **sem precisar gerar outro APK**.
5. Se um celular for perdido ou trocado, clique em **Bloquear** ou **Remover** no Painel Mestre para revogar o acesso na hora e liberar a vaga.

---

## 5. Instalação no iOS (iPhone / iPad) Sem App Store

A Apple bloqueia a instalação direta de arquivos `.ipa` avulsos fora da App Store (exceto com conta corporativa/MDM ou assinatura que expira a cada 7 dias). Para iPhone sem loja, a solução oficial e permanente já funciona pronta:

1. Abra a URL do seu servidor em nuvem no **Safari** do iPhone.
2. Toque no ícone **Compartilhar** (quadrado com seta para cima).
3. Toque em **Adicionar à Tela de Início**.
4. O app fica com ícone próprio na tela inicial, abre em tela cheia e mantém a fila offline em campo.

---

## 6. Como Manter Uma Cópia Salva Deste Modelo

- Baixe/exporte o projeto completo (ou envie para um repositório Git privado).
- Guarde separadamente o seu arquivo `.env` com `SMTP_PASSWORD` e `ADMIN_MASTER_PASSWORD` (nunca versione senhas no Git).
- Todos os ativos da APR oficial ISP Serviços (assinatura digital original do supervisor, rodapé Autentique e fontes em `public/template-assets/`) já estão incluídos no projeto.
