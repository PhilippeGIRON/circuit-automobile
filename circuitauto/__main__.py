"""Démarrage de l'application : python -m circuitauto (lancer.bat).

Une seule instance (règle commune) : un second lancement ramène la fenêtre déjà ouverte. La fenêtre est une fenêtre
Chrome (ou Edge) en mode application ; la fermer arrête l'application. La console de lancement est réduite dès que la
fenêtre est là, et réaffichée si l'application s'arrête sur une erreur.
"""
import logging
import os
import signal
import socket
import sys
import threading
import time

from . import create_app, vr
from .console import afficher_console, reduire_console
from .fenetre import Fenetre
from .instance import prendre_verrou, ramener_fenetre

PORT = int(os.environ.get("CIRCUIT_AUTOMOBILE_PORT", "5072"))
TITRE_FENETRE = "Circuit automobile"              # début du <title> de la page


def port_occupe(port: int) -> bool:
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", port))
            return False
        except OSError:
            pass
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


def ouvrir_des_que_pret(fenetre, url, a_la_fermeture, maximum=15):
    debut = time.monotonic()
    while not port_occupe(PORT) and time.monotonic() - debut < maximum:
        time.sleep(0.05)
    fenetre.ouvrir(url, a_la_fermeture)
    reduire_console(TITRE_FENETRE, contient=True)


def arreter_tout():
    """La fenêtre est fermée : l'application s'arrête."""
    os._exit(0)


def main():
    url = f"http://localhost:{PORT}/"
    if not prendre_verrou("circuit-automobile") or port_occupe(PORT):
        print("Circuit automobile tourne déjà sur ce PC : sa fenêtre est ramenée au premier plan.")
        if not ramener_fenetre(TITRE_FENETRE, contient=True):
            Fenetre().ouvrir(url)
        return
    if hasattr(signal, "SIGBREAK"):
        signal.signal(signal.SIGBREAK, lambda *_: sys.exit(0))
    logging.getLogger("werkzeug").setLevel(logging.WARNING)
    fenetre = Fenetre()
    app = create_app(fenetre)
    vr.demarrer(app)
    print(f"Circuit automobile : {url} — fermer la fenêtre de l'application (ou Ctrl+C ici) pour l'arrêter.")
    if "--sans-fenetre" not in sys.argv:
        threading.Thread(target=ouvrir_des_que_pret, args=(fenetre, url, arreter_tout), daemon=True).start()
    try:
        app.run(host="127.0.0.1", port=PORT, threaded=True, use_reloader=False)
    except Exception:
        afficher_console()
        raise


if __name__ == "__main__":
    main()
