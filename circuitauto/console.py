"""Fenêtre de lancement réduite (règle commune « Fenêtre de lancement réduite »).

L'application est lancée par un .bat, qui ouvre une fenêtre de console (PowerShell ou invite de
commandes). Dès que la fenêtre de l'application est affichée, la console est réduite dans la barre
des tâches : elle ne masque plus l'application, mais reste à portée de clic pour lire les messages.
On ne la cache pas complètement : la fermer arrête toujours l'application.

Tant que la fenêtre de l'application n'est pas apparue, la console reste visible : un problème au
démarrage (Python ou Flask absent, port pris…) s'y lit comme avant. Si l'application s'arrête sur
une erreur, la console est réaffichée.

Bibliothèque standard seulement : il se copie dans d'autres projets avec instance.py (même dossier),
dont il reprend la recherche de fenêtre par titre. Hors Windows, il ne fait rien.
"""
import ctypes
import sys
import time

SW_MINIMIZE = 6
SW_RESTORE = 9


def _console() -> int:
    """La fenêtre de console de ce processus (0 s'il n'y en a pas, par exemple avec pythonw)."""
    if sys.platform != "win32":
        return 0
    return ctypes.windll.kernel32.GetConsoleWindow() or 0


def reduire_console(titre: str, contient: bool = False, classes=None, attente: float = 30) -> bool:
    """Attend (jusqu'à « attente » secondes) que la fenêtre de l'application apparaisse, puis réduit
    la console. Mêmes paramètres titre / contient / classes que instance.ramener_fenetre.
    False si la console n'a pas été réduite (pas de console, fenêtre de l'application introuvable)."""
    console = _console()
    if not console:
        return False
    try:
        from .instance import NAVIGATEURS, _fenetres
    except ImportError:  # copié hors d'un paquet, à côté de instance.py
        from instance import NAVIGATEURS, _fenetres
    fin = time.monotonic() + attente
    while not _fenetres(titre, contient, classes or NAVIGATEURS):
        if time.monotonic() > fin:
            return False
        time.sleep(0.2)
    ctypes.windll.user32.ShowWindow(console, SW_MINIMIZE)
    return True


def afficher_console():
    """Réaffiche la console (après une erreur, pour qu'on la lise)."""
    console = _console()
    if console:
        ctypes.windll.user32.ShowWindow(console, SW_RESTORE)
        ctypes.windll.user32.SetForegroundWindow(console)
