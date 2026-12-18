"""Fenêtre de l'application : Chrome (sinon Edge) en mode application (copie de brainstorming/synthese/fenetre.py).

Une page ne peut pas fermer l'onglet ou la fenêtre où l'on a navigué : le
navigateur l'interdit. L'application lance donc elle-même une instance de
Chrome à part (profil réservé, hors de OneDrive), qu'elle sait fermer quand on
clique sur « Quitter ». Inversement, fermer cette fenêtre arrête l'application.
Sans Chrome ni Edge, on se rabat sur le navigateur par défaut.

La position et la taille de la fenêtre sont mémorisées par Chrome dans ce
profil, propre à chaque PC : la fenêtre se rouvre où on l'a laissée. (Il les
range sous le nom de l'adresse : avec « 127.0.0.1 », il découpe le nom aux
points et ne le retrouve plus ; d'où l'adresse « localhost ».)
"""
import json
import os
import subprocess
import tempfile
import threading
import time
import webbrowser
from pathlib import Path
from urllib.parse import urlparse

# Par ordre de préférence
NAVIGATEURS = ("chrome.exe", "msedge.exe")
EMPLACEMENTS = {
    "chrome.exe": [r"%ProgramFiles%\Google\Chrome\Application", r"%ProgramFiles(x86)%\Google\Chrome\Application",
                   r"%LOCALAPPDATA%\Google\Chrome\Application"],
    "msedge.exe": [r"%ProgramFiles(x86)%\Microsoft\Edge\Application", r"%ProgramFiles%\Microsoft\Edge\Application"],
}
# En deçà, le processus lancé a sans doute passé la main à une instance déjà ouverte
DUREE_MINIMALE = 5


def _chemin_enregistre(nom) -> Path | None:
    """Emplacement déclaré par l'installateur (clé « App Paths » du registre)."""
    try:
        import winreg
    except ImportError:
        return None
    for racine in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        try:
            with winreg.OpenKey(racine, rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{nom}") as cle:
                return Path(winreg.QueryValue(cle, None))
        except OSError:
            continue
    return None


def trouver_navigateur() -> Path | None:
    for nom in NAVIGATEURS:
        candidats = [_chemin_enregistre(nom)]
        candidats += [Path(os.path.expandvars(d)) / nom for d in EMPLACEMENTS[nom]]
        for chemin in candidats:
            if chemin and chemin.is_file():
                return chemin
    return None


def dossier_profil() -> Path:
    base = os.environ.get("LOCALAPPDATA") or tempfile.gettempdir()
    return Path(base) / "circuit-automobile" / "navigateur"


class Fenetre:
    def __init__(self, navigateur: Path | None = None, profil: Path | None = None):
        self.navigateur = navigateur if navigateur is not None else trouver_navigateur()
        self.profil = profil or dossier_profil()
        self._processus = None

    def ouvrir(self, url, a_la_fermeture=None):
        """Ouvre l'application dans sa fenêtre. a_la_fermeture : appelée si l'utilisateur
        ferme la fenêtre (seulement si c'est bien cette instance-ci qui l'affiche)."""
        if self.navigateur is None:
            webbrowser.open(url)
            return
        options = [f"--user-data-dir={self.profil}", f"--app={url}",
                   "--no-first-run", "--no-default-browser-check"]
        if not self.position_memorisee(url):
            options.append("--window-size=1280,900")  # premier lancement sur ce PC
        self._processus = subprocess.Popen([str(self.navigateur), *options])
        if a_la_fermeture:
            threading.Thread(target=self._surveiller, args=(a_la_fermeture,), daemon=True).start()

    def position_memorisee(self, url) -> bool:
        """Chrome a-t-il déjà enregistré l'emplacement de la fenêtre de cette adresse ?
        Imposer une taille l'empêcherait de le réutiliser."""
        adresse = urlparse(url)
        nom = f"{adresse.hostname}_{adresse.path or '/'}"  # nom donné par Chrome, sans le port
        try:
            with open(self.profil / "Default" / "Preferences", encoding="utf-8") as f:
                return nom in json.load(f).get("browser", {}).get("app_window_placement", {})
        except (OSError, ValueError, AttributeError, TypeError):
            return False

    def _surveiller(self, a_la_fermeture):
        debut = time.monotonic()
        self._processus.wait()
        if time.monotonic() - debut > DUREE_MINIMALE:
            a_la_fermeture()

    def fermer(self):
        """Ferme la fenêtre comme d'un clic sur la croix (Chrome s'arrête normalement)."""
        if self._processus and self._processus.poll() is None:
            subprocess.run(["taskkill", "/PID", str(self._processus.pid)], capture_output=True)
            try:
                self._processus.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
