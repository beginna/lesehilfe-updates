# Lesehilfe: Updates für die Testversion

Firefox liest `updates.json` und lädt von hier neue Versionen der Lesehilfe. Die `.xpi`-Dateien sind von Mozilla signiert.

Bitte `updates.json` und die `.xpi`-Dateien nicht umbenennen oder verschieben, installierte Kopien suchen genau hier.

## Neue Version verteilen
Den Ordner `erweiterung` durch den neuen Stand mit höherer Versionsnummer ersetzen und nach `main` übertragen. Der Ablauf „Neue Version verteilen“ lässt sie bei Mozilla signieren und trägt sie ein. Danach bekommen alle Testpersonen das Update.

Nötige Secrets (Settings, Secrets and variables, Actions): `AMO_JWT_ISSUER` und `AMO_JWT_SECRET` von https://addons.mozilla.org/developers/addon/api/key/. Sie gehören nie in eine Datei.
