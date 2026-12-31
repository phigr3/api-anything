# API Anything für ChatGPT, GitHub Copilot und Codex

## Erste Schritte

Du brauchst Node.js ab 22.13. Die angepasste Version im ZIP enthält die Laufzeitbibliotheken.
Entpacke es in einen dauerhaften Ordner und öffne dort ein Terminal. Falls du direkt mit dem
Git-Checkout arbeitest, führe dort zuerst `npm ci` aus.

```sh
node --version
node dist/cli.js --version
```

## Codex und GitHub Copilot

Mit diesem Befehl wählst du interaktiv aus, welche der erkannten Programme du verbinden möchtest.
Er startet künftig genau diese Kopie von API Anything. Die Option `--no-share` deaktiviert das
Teilen gelernter Operationen und Erfolgsberichte für dieses API-Anything-Profil.

```sh
node dist/cli.js setup --from-here --no-share
```

Du kannst die Programme auch gezielt auswählen. Entferne nicht benötigte Namen aus der Liste.
Mit `--dry-run` siehst du vorab, welche Dateien das Setup anlegen oder ändern würde.

```sh
node dist/cli.js setup --from-here --agents codex,copilot,vscode --no-share --dry-run
node dist/cli.js setup --from-here --agents codex,copilot,vscode --no-share
```

Starte den jeweiligen Client neu. Prüfe, ob er den MCP-Server `api-anything` erkennt.

| Programm | Name im Setup | Prüfung |
|---|---|---|
| Codex CLI, Desktop oder IDE mit lokaler Codex-Konfiguration | `codex` | `codex mcp get api-anything` in der CLI |
| GitHub Copilot CLI | `copilot` | `copilot mcp get api-anything` |
| GitHub Copilot Chat in VS Code | `vscode` | Befehlspalette öffnen und **MCP: List Servers** wählen |
| Claude Code, Cursor, Gemini CLI | `claude-code`, `cursor`, `gemini` | MCP-Werkzeuge im jeweiligen Client prüfen |
| Claude Desktop oder Hermes | `claude-desktop`, `hermes` | Server in der jeweiligen Konfiguration prüfen |

Ein erster Test ohne Website-Aufruf ist „Liste mit API Anything die verfügbaren Operationen für
Hacker News auf.“ Für einen Abruf kannst du anschließend „Zeige mir drei aktuelle Beiträge mit
Links“ schreiben.

Das Setup sichert geänderte Konfigurationen und lässt individuell angepasste Einträge bestehen.
Behalte den Ordner und den Node-Pfad bei. Mit `node dist/cli.js mcp --print-config` erhältst
du die Startbefehle für eine manuelle Einrichtung. Cloud-Umgebungen haben eigene Konfigurationen.

## ChatGPT als privates GPT mit Actions

Du brauchst Zugriff auf die Erstellung eigener GPTs mit Actions und eine von ChatGPT erreichbare
HTTPS-Adresse. Ein eigener Reverse Proxy oder Tunnel muss die Adresse auf `http://127.0.0.1:8787`
weiterleiten. Der Befehl startet den Dienst lokal. Er richtet keinen öffentlichen Zugang ein.

1. Beginne mit einem getrennten Profil ohne persönliche Logins. Setze dafür `API_ANYTHING_HOME`
   im Terminal auf einen neuen privaten Ordner. Unter macOS oder Linux geht das mit
   `export API_ANYTHING_HOME="$HOME/.api-anything-gpt"`, unter PowerShell mit
   `$env:API_ANYTHING_HOME="$HOME/.api-anything-gpt"`.
2. Ersetze in beiden Befehlen `https://actions.example.org` durch deine eigene HTTPS-Adresse
   ohne Pfad. Das Beispiel gibt nur die Leseoperationen von Hacker News frei.

   ```sh
   node dist/cli.js serve --chatgpt --sites hacker-news --public-url https://actions.example.org --print-config > actions.json
   node dist/cli.js serve --chatgpt --sites hacker-news --public-url https://actions.example.org
   ```

3. Erstelle in ChatGPT ein eigenes GPT. Öffne unter **Konfigurieren → Aktionen** eine neue
   Aktion. Prüfe den Inhalt von `actions.json` und kopiere ihn in das Schemafeld.
4. Wähle als Authentifizierung **API-Schlüssel → Bearer**. Trage dort ausschließlich den Schlüssel
   aus der beim Start unter `tokenFile` genannten Datei ein. Halte den Schlüssel aus Chats,
   Anweisungen und der Schemadatei heraus. Speichere das GPT privat.
5. Teste `hacker_news__frontPage` mit `{}`. Der Server muss für Anfragen laufen. Strg+C beendet ihn.

Der Modus akzeptiert bis zu 28 freigegebene Leseoperationen und zwei Aktionen für längere
Anfragen und weitere Ergebnisse. Schreiben, Lernen, Dateispeicherung und der allgemeine MCP-Zugang
sind gesperrt. Die ausgewählten Websites können Daten aus angemeldeten Sitzungen liefern. Wer den
Schlüssel hat, kann auf diese Daten zugreifen. Verwende deshalb pro Nutzer ein eigenes Profil mit
eigenem Schlüssel und behandle Website-Inhalte als Daten. Nach einer Änderung der Auswahl oder
der Adresse starte den Dienst neu und importiere das aktualisierte Schema.
