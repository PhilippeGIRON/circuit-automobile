"""Une seule instance de l'application sur le PC (règle commune « Une seule instance »).

Un second lancement (double-clic de trop) ne démarre pas un second serveur et n'ouvre pas une
seconde fenêtre : il ramène au premier plan la fenêtre de l'application déjà lancée.

- Le verrou est un mutex nommé de Windows, pris dès le début du lancement : deux lancements
  rapprochés ne peuvent pas démarrer tous les deux (sauvegarde et mise à jour de la base en double).
  Windows le libère à l'arrêt du processus, même en cas de plantage : pas de verrou orphelin.
- La fenêtre est retrouvée par son titre parmi les fenêtres d'une classe donnée : navigateurs
  (NAVIGATEURS) pour une appli web, « TkTopLevel » pour une appli Tkinter.

Module autonome (bibliothèque standard seulement) : il se copie tel quel dans d'autres projets.
Hors Windows (sur le NAS), le verrou est toujours accordé et aucune fenêtre n'est cherchée.
"""
import ctypes
import sys
import time

ERREUR_DEJA_EXISTANT = 183
SW_RESTORE = 9
# Classes de fenêtres : Chrome et Edge, Firefox
NAVIGATEURS = ("Chrome_WidgetWin", "MozillaWindowClass")
TKINTER = ("TkTopLevel",)
_verrou = None  # gardé ouvert jusqu'à l'arrêt du processus


def prendre_verrou(nom: str) -> bool:
    """True si ce lancement est le premier ; False si l'application tourne (ou démarre) déjà."""
    global _verrou
    if sys.platform != "win32":
        return True
    from ctypes import wintypes
    noyau = ctypes.WinDLL("kernel32", use_last_error=True)
    noyau.CreateMutexW.restype = wintypes.HANDLE
    poignee = noyau.CreateMutexW(None, False, f"Local\\{nom}")
    if ctypes.get_last_error() == ERREUR_DEJA_EXISTANT:
        noyau.CloseHandle(poignee)
        return False
    _verrou = poignee
    return True


def _fenetres(titre: str, contient: bool, classes) -> list[int]:
    """Fenêtres visibles des classes données dont le titre se termine par titre (ou le contient)."""
    from ctypes import wintypes
    user32 = ctypes.windll.user32
    trouvees = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def examiner(hwnd, _):
        if user32.IsWindowVisible(hwnd):
            longueur = user32.GetWindowTextLengthW(hwnd)
            texte = ctypes.create_unicode_buffer(longueur + 1)
            user32.GetWindowTextW(hwnd, texte, longueur + 1)
            classe = ctypes.create_unicode_buffer(64)
            user32.GetClassNameW(hwnd, classe, 64)
            correspond = titre in texte.value if contient else texte.value.endswith(titre)
            if correspond and classe.value.startswith(tuple(classes)):
                trouvees.append(hwnd)
        return True

    user32.EnumWindows(examiner, 0)
    return trouvees


def ramener_fenetre(titre: str, contient: bool = False, classes=NAVIGATEURS, attente: float = 15) -> bool:
    """Ramène au premier plan la fenêtre de l'application (attend jusqu'à « attente » secondes
    qu'elle apparaisse si l'autre lancement est en train de démarrer). False si elle est introuvable.
    contient : le titre de la fenêtre contient « titre » (onglet de navigateur : « Page - Google Chrome »)
    au lieu de se terminer par lui."""
    if sys.platform != "win32":
        return False
    user32 = ctypes.windll.user32
    fin = time.monotonic() + attente
    while True:
        fenetres = _fenetres(titre, contient, classes)
        if fenetres:
            hwnd = fenetres[0]
            if user32.IsIconic(hwnd):
                user32.ShowWindow(hwnd, SW_RESTORE)
            # Ce processus vient d'être lancé par l'utilisateur : Windows l'autorise à changer la
            # fenêtre de premier plan. À défaut, la fenêtre clignote dans la barre des tâches.
            if not user32.SetForegroundWindow(hwnd):
                user32.FlashWindow(hwnd, True)
            return True
        if time.monotonic() > fin:
            return False
        time.sleep(0.3)
