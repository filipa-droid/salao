# Instalar a app Agenda no iPhone

Demora cerca de 30 minutos. Faz tudo com Wi-Fi e com o iPhone carregado.

## 0. Antes de começar

- Vê a versão do iPhone: **Definições › Geral › Informações › Versão do iOS**.
  Tem de ser **27 ou mais**. Se for menos, pára aqui e avisa-me.
- Precisas da tua conta Apple (email e palavra-passe) e do código de verificação que chega aos teus aparelhos.

## 1. Guardar uma cópia dos teus dados (muito importante)

Na app que usas agora:
**Menu › Definições e cópias › Exportar cópia › Guardar em Ficheiros**.
Guarda no iCloud Drive. Não saltes este passo.

## 2. Guardar o ficheiro da app

Abre a mensagem onde te enviei o ficheiro **Agenda.ipa**, carrega nele › botão de partilhar › **Guardar em Ficheiros**.

## 3. Instalar o SideInstaller

Abre **sideinstaller.net/install.html** no Safari e segue os passos.
Atenção: só **sideinstaller.net**. Existe um site falso (sideinstaller.com), não o uses.

Em resumo, os passos são:
1. Instalar da App Store duas apps grátis: **a-Shell mini** e **LocalDevVPN**.
2. Ligar o **Modo de programador** (Definições › Privacidade e segurança › Modo de programador). O iPhone reinicia.
3. Ligar o LocalDevVPN e colar no a-Shell mini o comando que aparece no site.
4. Emparelhar em Definições › Privacidade e segurança › Modo de programador › **Pair with siboot** (código do iPhone + código de 6 números).
5. Pôr a tua conta Apple quando pedir e confiar nela em **Definições › Geral › VPN e gestão de dispositivos**.

## 4. Instalar a Agenda

Com o **LocalDevVPN ligado**, abre o **SideInstaller**, escolhe instalar um **.ipa a partir dos Ficheiros** e escolhe o **Agenda.ipa** que guardaste no passo 2.

## 5. Passar os teus dados para a app nova

Na app nova: **Menu › Definições e cópias › Importar cópia** › escolhe a cópia do passo 1 › **Substituir**.
Confirma que as clientes e as marcações aparecem.

**A partir de agora usa só a app nova.** Põe o ícone antigo numa pasta chamada "Antiga" e não o apagues durante umas semanas, por segurança.

## 6. Renovar todas as semanas (importante)

A Apple só deixa a app abrir durante **7 dias** de cada vez. Para renovar:
ligar o **LocalDevVPN** › abrir o **SideInstaller** › **renovar as apps**. Os teus dados não se perdem.

Para não teres de te lembrar, cria uma automação:
**Atalhos › Automação › Nova › Hora do dia** (ex.: domingo às 21h, todas as semanas) › **Executar imediatamente** ›
ação do SideInstaller **"Refresh All Apps"**.

Se um dia a app não abrir, é só renovar. Se não der, avisa-me.

## Cópias automáticas

A app nova guarda sozinha uma cópia por dia em **Ficheiros › No meu iPhone › Agenda › Cópias automáticas**.
Liga também **Menu › Definições e cópias › Cópia no servidor** (utilizador e palavra-passe que te dei, uma vez só):
a partir daí a app guarda sozinha uma cópia fora do telemóvel sempre que sais dela.
Se tiveres um Mac, também podes instalar e atualizar a app a partir dele: vê `README.md` nesta pasta.
