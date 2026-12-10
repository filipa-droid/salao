# Agenda: a app do iPhone

Esta pasta é a app do iPhone. Leva lá dentro a app web deste repositório (a pasta acima de `ios/`),
por isso funciona sem internet. Sempre que fazes **▶ Run** no Xcode, a app web é copiada de novo:
o que mudares em `index.html`, `css/` ou `js/` vai para o iPhone no build seguinte.

Além do que a app web já faz, a app do iPhone:

- abre a folha de partilha do iPhone em **Exportar cópia**;
- guarda uma cópia por dia em **Ficheiros › No meu iPhone › Agenda › Cópias automáticas** (últimos 30 dias);
- em **Definições › Cópia no servidor**, guarda uma cópia no servidor (o NAS do Daniel) sempre que sais da app;
- abre o Telefone nos botões de ligar.

## Instalar a partir do Mac

Precisas do **Xcode** (grátis, na App Store do Mac) e de uma conta Apple. Não é preciso pagar.

> **Antes, se a Agenda já está no iPhone (instalada com o SideInstaller):** a app instalada pelo Xcode
> pode não conseguir substituir essa, e aí tens de apagar a antiga, e os dados vão com ela.
> Por isso, primeiro confirma que tens uma cópia: **Definições › Cópia no servidor › Copiar agora**
> (e, por segurança, **Exportar cópia** para o iCloud Drive). Depois de instalar, em
> **Cópia no servidor** liga outra vez e carrega em **Ir buscar cópia**.

1. No Mac, abre o **Terminal** e descarrega este repositório (só da primeira vez):
   ```bash
   git clone https://github.com/filipa-droid/salao.git
   ```
   (Ou, se usas o GitHub Desktop: File › Clone repository › `filipa-droid/salao`.)
2. Abre `salao/ios/Salao.xcodeproj` (duplo clique).
3. Xcode › Settings › **Accounts** › **+** › Apple ID: entra com a tua conta Apple.
4. À esquerda, carrega em **Salao** (o ícone azul), depois no alvo **Salao** › separador
   **Signing & Capabilities** › **Team**: escolhe a tua conta.
   Se aparecer um erro a dizer que o *bundle identifier* não está disponível, muda
   `pt.salao.agenda` para algo só teu, por exemplo `pt.salao.agenda.filipa`.
5. Liga o iPhone ao Mac com o cabo, desbloqueia-o e carrega em **Confiar**.
   No iPhone: **Definições › Privacidade e segurança › Modo de programador** › ligar (o iPhone reinicia).
6. No topo do Xcode escolhe o teu iPhone e carrega em **▶ Run**.
7. Só da primeira vez: no iPhone, **Definições › Geral › VPN e gestão de dispositivos** › a tua conta › **Confiar**.

**Limite da conta grátis:** a app deixa de abrir ao fim de **7 dias**. Os dados não se perdem:
liga o iPhone ao Mac e carrega em **▶ Run** outra vez (ou renova no SideInstaller, se o usas).

## Atualizar a app

Depois de mudares a app web (ou de fazeres `git pull`), liga o iPhone e carrega em **▶ Run**.
Os dados ficam.

Se mudares as letras (fonts) no `index.html`, corre uma vez no Terminal, dentro de `salao/ios`:
```bash
scripts/update-fonts.sh
```

## App do Mac

É a mesma app (Mac Catalyst), com o menu sempre aberto à esquerda e a semana inteira à vista.
No Xcode, escolhe **My Mac (Mac Catalyst)** no topo e carrega em **▶ Run**; ou, no Terminal, dentro de `salao/ios`:
```bash
xcodebuild -project Salao.xcodeproj -scheme Salao -configuration Release -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath build -allowProvisioningUpdates build
```
e copia `build/Build/Products/Release-maccatalyst/Agenda.app` para Aplicações. No Mac a app não expira.
As cópias automáticas ficam em **Documentos › Agenda › Cópias automáticas**.

## Sincronização entre o Mac e o iPhone

Em cada app, liga **Definições › Cópia no servidor** (o mesmo utilizador nas duas). A partir daí as duas apps
juntam as alterações pelo servidor: ao abrir, poucos segundos depois de mudares algo e de minuto a minuto.
Se o servidor falhar, aparece um aviso no topo; no Mac há um botão para **Exportar cópia** e importá-la à mão no iPhone.

## Fazer o ficheiro .ipa (para o SideInstaller)

Dentro de `salao/ios`, no Terminal:
```bash
scripts/build-ipa.sh
```
Fica em `ios/dist/Agenda.ipa`. Instala-se com o SideInstaller (ver `GUIA-INSTALACAO.md`).

## O que está aqui

| Ficheiro | O que é |
|---|---|
| `Salao/SalaoApp.swift` | Início da app; faz as cópias quando sais dela |
| `Salao/WebController.swift` | A janela com a app web, partilha, telefone e cópias automáticas |
| `Salao/NasBackup.swift` | Cópia no servidor (palavra-passe guardada no Keychain do iPhone) |
| `Salao/LocalSchemeHandler.swift` | Serve a app web dentro da app, em `salao://localhost/` |
| `Salao/Salao-Mac.entitlements` | Acesso ao porta-chaves na app do Mac |
| `Salao/fonts/` | As letras, para funcionar sem internet |
| `scripts/sync-web.sh` | Copia a app web para dentro da app (o Xcode corre-o sozinho) |
