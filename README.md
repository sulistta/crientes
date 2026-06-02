# Crientes

Automacao local em Node TypeScript para coletar leads do Google Maps, revisar candidatos sem site e abrir rascunhos no WhatsApp Web.

## Segurança operacional

Este projeto nao clica no botao Send do WhatsApp Web para contatos frios. O fluxo implementado e:

1. Coletar nome, telefone, site e URL do Google Maps.
2. Marcar candidatos sem site.
3. Revisar/aprovar ou ignorar leads localmente.
4. Abrir o chat do WhatsApp Web com a mensagem preenchida como rascunho.
5. Registrar envio manual somente quando o lead tem consentimento aprovado.

Contatos `do_not_contact` sao sempre ignorados e um lead sem consentimento aprovado nao pode entrar em `sent`.

## Setup

```bash
npm install
npm run typecheck
npm test
npm run live:check
```

`npm run live:check` abre Google Maps e WhatsApp Web com Playwright/CloakBrowser e imprime um relatorio JSON dos seletores live usados pela automacao. Ele nao envia mensagens.

## Uso

```bash
npm run cli -- init
npm run cli -- campaign:create --name "Sites locais" --query "dentistas" --city "Sao Paulo" --template-file ./template.txt --limit 10
npm run cli -- campaign:run --campaign-id 1 --limit 1
npm run cli -- review --campaign-id 1
npm run cli -- approve --lead-id 1
npm run cli -- draft:open --campaign-id 1 --limit 1
npm run cli -- consent --lead-id 1 --status approved
npm run cli -- manual-sent --lead-id 1
```

Variaveis opcionais:

- `CRIENTES_DB`: caminho do SQLite. Padrao: `data/crientes.sqlite`.
- `CRIENTES_BROWSER_PROFILE`: perfil persistente do navegador. Padrao: `data/browser-profile`.
- `CRIENTES_PROXY_SERVER`: proxy legitimo para a navegacao do Playwright.

## CloakBrowser

A automacao usa o Chromium do CloakBrowser via `ensureBinary()` e abre um `launchPersistentContext` do Playwright com `headless: false`, mantendo a sessao do WhatsApp Web e duas abas abertas. O pacote JS atual do CloakBrowser nao expoe opcoes documentadas de `geoip` ou `humanize`; quando `CRIENTES_PROXY_SERVER` existe, apenas o proxy legitimo e repassado ao Playwright. Nao ha rotacao de proxy, bypass de CAPTCHA ou tuning manual de fingerprint para evasao.
